import { useEffect, useMemo, useRef, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { AuthenticatedUser, ProjectAccessGrant, UserRole } from '../entities/index';
import type { ProjectListItem } from '../application/ports';
import { allowedPages, pageForRole, readWorkspaceRoute, workspacePath } from './navigation';
import { pauseProjectSwitch } from './sync-status';
import { useProjectState } from '../useProjectState';
import { normalizeAppState, projectRepository } from '../infrastructure/project-http';
import { scopedProjectCacheFactory } from '../infrastructure/project-cache';

export function useWorkspaceProject(session: AuthenticatedUser | null, defaultRole: UserRole) {
  const location = useLocation();
  const changeLocation = useNavigate();
  const route = useMemo(() => readWorkspaceRoute(location.pathname, location.search), [location.pathname, location.search]);
  const attemptedProject = useRef<string | null>(null);
  const identityRef = useRef<AuthenticatedUser | null>(null);
  const directoryRef = useRef<Map<string, ProjectAccessGrant> | null>(null);
  // A fresh session carries project grants before any local cache is opened.
  if (identityRef.current !== session) {
    identityRef.current = session;
    directoryRef.current = session?.projectAccess ? new Map(session.projectAccess.map(item => [item.projectId, item])) : null;
  }
  const roleForProject = useCallback((projectId?: string): UserRole | undefined => {
    const current = identityRef.current;
    if (!current) return undefined;
    if (current.isOwner || !projectId) return current.role;
    if (directoryRef.current) return directoryRef.current.get(projectId)?.role;
    return current.role; // legacy SSO / dev fallback until directory loads
  }, []);
  const onDirectory = useCallback((items: ProjectListItem[]) => {
    const current = identityRef.current;
    if (!current || current.isOwner) return;
    if (items.every(item => item.role && item.userId)) directoryRef.current = new Map(items.map(item => [
      item.id, { projectId:item.id, userId:item.userId!, role:item.role! },
    ]));
  }, []);
  const cacheFactory = useMemo(() => scopedProjectCacheFactory(roleForProject), [roleForProject]);
  const projectStateDependencies = useMemo(() => ({ repository: projectRepository, cacheFactory, normalizeState: normalizeAppState, onDirectory, roleForProject }), [cacheFactory, onDirectory, roleForProject]);
  const {
    state,
    updateState,
    sync,
    localCache,
    conflict,
    retry: retrySync,
    hasPendingChanges,
    useServerVersion,
    keepLocalVersion,
    applyServerSnapshot,
    reconcileServerSnapshot,
    projects: workspaceProjects,
    refreshAccess,
    switchProject,
    createProject,
  } = useProjectState(defaultRole, session?.name ?? 'Виталий Озолин', session?.email ?? '', projectStateDependencies, session?.isOwner === true, route.valid ? route.projectId : undefined);
  const projects = session && !session.isOwner && directoryRef.current
    ? workspaceProjects.filter(project => directoryRef.current?.has(project.id))
    : workspaceProjects;
  // Grant additions/revocations are reflected on the next session check too,
  // even when a user never switches tabs or opens the project picker.
  useEffect(() => { if (session?.projectAccess) void refreshAccess(); }, [session?.projectAccess, refreshAccess]);
  const membership = projects.find(project => project.id === state.project.id);
  const role = membership?.role ?? roleForProject(state.project.id) ?? defaultRole;
  const projectSession = session ? { ...session, role, id: membership?.userId ?? directoryRef.current?.get(state.project.id)?.userId ?? session.id } : null;
  const page = route.page ?? allowedPages(role)[0];
  const targetRole = (projectId: string) => projects.find(project => project.id === projectId)?.role ?? roleForProject(projectId) ?? role;

  useEffect(() => {
    if (!session || !route.valid) return;
    if (pauseProjectSwitch(sync.phase, hasPendingChanges())) {
      attemptedProject.current = null;
      return;
    }
    if (sync.phase === 'loading' || !projects.some(project => project.id === state.project.id)) return;
    if (route.projectId && !projects.some(project => project.id === route.projectId)) {
      void changeLocation(workspacePath(state.project.id, pageForRole(role, page)), { replace: true });
      return;
    }
    // Switch data first, not merely navigation. The target's own role controls
    // the initial page, even if the previous project permits a different page.
    if (route.projectId && route.projectId !== state.project.id) {
      if (attemptedProject.current === route.projectId) return;
      attemptedProject.current = route.projectId;
      void switchProject(route.projectId);
      return;
    }
    attemptedProject.current = null;
    if (!allowedPages(role).includes(page) || location.pathname === '/') {
      void changeLocation(workspacePath(state.project.id, pageForRole(role, page), allowedPages(role).includes(page) ? route.entityId : undefined), { replace: true });
    }
  }, [session, role, page, route, projects, state.project.id, sync.phase, hasPendingChanges, switchProject, changeLocation, location.pathname]);

  const retry = () => {
    const target = route.projectId;
    if (sync.phase === 'offline' && !hasPendingChanges() && target && target !== state.project.id &&
        projects.some(project => project.id === target)) {
      attemptedProject.current = target;
      void switchProject(target);
      return;
    }
    retrySync();
  };

  return { state, updateState, sync, localCache, conflict, retry, useServerVersion, keepLocalVersion, applyServerSnapshot, reconcileServerSnapshot, projects, refreshAccess, switchProject, createProject, route, page, role, projectSession, targetRole };
}
