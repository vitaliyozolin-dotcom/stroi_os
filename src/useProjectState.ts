import { useCallback, useEffect, useRef, useState } from 'react';
import { seedState } from './seed';
import { synchronizeDerivedProgress } from './domain/index';
import type { ChangeMetadata } from './domain/change';
import type { AppState, UserRole } from './entities/index';
import { cacheErrorMessage, syncErrorMessage, type LocalCacheView, type SyncPhase, type SyncView } from './presentation/sync-status';
export type { SyncPhase } from './presentation/sync-status';

import {
  applyLocalChange,
  applyProjectRemote,
  reconcileProjectExternalUpdate,
  createProjectWorkflow,
  createSyncModel,
  flushProjectChanges,
  hydrateProject,
  keepProjectLocalVersion,
  ProjectCacheError,
  switchProjectWorkflow,
  useProjectServerVersion,
  type CachedProject,
  type ProjectCacheFactory,
  type ProjectCacheSession,
  type RemoteProjectSnapshot,
  type ProjectListItem,
  type ProjectRepository,
  type ProjectSyncEvent,
  type ProjectSyncWorkflow,
  type SyncModel,
} from './application';

export interface ProjectStateDependencies {
  repository: ProjectRepository;
  cacheFactory: ProjectCacheFactory;
  normalizeState: (state: AppState) => AppState;
  onDirectory?: (items: ProjectListItem[]) => void;
  roleForProject?: (projectId: string) => UserRole | undefined;
}

const cloneSeedProject = (): CachedProject => ({ state: structuredClone(seedState), revision: 0, dirty: false });

export function useProjectState(role: UserRole, actor: string, storageIdentity: string, dependencies: ProjectStateDependencies, isOwner: boolean, requestedId?: string | null) {
  const { repository, cacheFactory, normalizeState, onDirectory, roleForProject } = dependencies;
  const initial = useRef(cloneSeedProject());
  initial.current.state = synchronizeDerivedProgress(initial.current.state);
  const [state, setState] = useState<AppState>(initial.current.state);
  const [sync, setSync] = useState<SyncView>({
    phase: 'loading',
    revision: initial.current.revision,
    updatedAt: initial.current.updatedAt,
  });
  const [localCache, setLocalCache] = useState<LocalCacheView>({ phase: 'idle' });
  const [conflict, setConflict] = useState<RemoteProjectSnapshot | null>(null);
  const [projects, setProjects] = useState<ProjectListItem[]>([]);

  const stateRef = useRef(state);
  const restoredDraftRef = useRef(false);
  const deferredRef = useRef<number | undefined>(undefined);
  const [pendingReview, setPendingReview] = useState<{id:string; count:number} | null>(null);
  const baseRef = useRef(initial.current.state);
  const roleRef = useRef(role);
  const actorRef = useRef(actor);
  const revisionRef = useRef(initial.current.revision);
  const updatedAtRef = useRef(initial.current.updatedAt);
  const dirtyRef = useRef(initial.current.dirty);
  const readyRef = useRef(false);
  const savingRef = useRef(false);
  const externalRemoteRef = useRef<RemoteProjectSnapshot | null>(null);
  const conflictRef = useRef<RemoteProjectSnapshot | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const cacheSessionRef = useRef<ProjectCacheSession | null>(null);
  const cachePhaseRef = useRef<LocalCacheView['phase']>('idle');
  const pendingSummaryRef = useRef('Обновлены данные проекта');
  const pendingActionRef = useRef('project_update');
  const flushRef = useRef<() => Promise<void>>(async () => undefined);
  const workflowRef = useRef<ProjectSyncWorkflow | null>(null);

  const readModel = useCallback((): SyncModel => ({
    state: stateRef.current,
    base: baseRef.current,
    restoredDraft: restoredDraftRef.current,
    deferredDrafts: deferredRef.current,
    revision: revisionRef.current,
    updatedAt: updatedAtRef.current,
    dirty: dirtyRef.current,
    ready: readyRef.current,
    pendingAction: pendingActionRef.current,
    pendingSummary: pendingSummaryRef.current,
  }), []);

  const writeModel = useCallback((model: SyncModel, render = true) => {
    if (model.deferredDrafts) setPendingReview({ id: model.state.project.id, count: model.deferredDrafts });
    else if (model.state.project.id !== stateRef.current.project.id) setPendingReview(null);
    deferredRef.current = model.deferredDrafts;
    stateRef.current = model.state;
    baseRef.current = model.base;
    restoredDraftRef.current = Boolean(model.restoredDraft);
    revisionRef.current = model.revision;
    updatedAtRef.current = model.updatedAt;
    dirtyRef.current = model.dirty;
    readyRef.current = model.ready;
    pendingActionRef.current = model.pendingAction;
    pendingSummaryRef.current = model.pendingSummary;
    if (render) setState(model.state);
  }, []);

  const hydrateRef = useRef<() => Promise<void>>(async () => undefined);

  const queueCache = useCallback((project: CachedProject) => {
    cacheSessionRef.current?.schedule(project);
  }, []);

  const refreshProjects = useCallback(async () => {
    const items = await repository.list();
    onDirectory?.(items);
    setProjects(items);
    return items;
  }, [repository, onDirectory]);

  useEffect(() => {
    roleRef.current = role;
    actorRef.current = actor;
  }, [actor, role]);

  const lastOfflineEvent = useRef<Extract<ProjectSyncEvent, { phase: 'offline' }> | null>(null);
  const emitSync = useCallback((event: ProjectSyncEvent) => {
    lastOfflineEvent.current = event.phase === 'offline' ? event : null;
    // A route switch may flush a pending edit before its debounce expires.
    if (event.phase === 'saving' && saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (event.phase === 'loading') setSync({ phase: 'loading', revision: event.revision, updatedAt: event.updatedAt });
    else if (event.phase === 'saving') setSync({ phase: 'saving', revision: event.revision, updatedAt: event.updatedAt });
    else if (event.phase === 'saved') setSync({ phase: event.dirty ? 'saving' : 'saved', revision: event.revision, updatedAt: event.updatedAt });
    else if (event.phase === 'conflict') setSync({ phase: 'conflict', revision: event.revision, updatedAt: event.updatedAt, message: `Одновременно изменена одна и та же запись: ${event.conflicts.join(', ')}.` });
    else if (event.context === 'switch_cache') {
      const error = event.error instanceof ProjectCacheError ? event.error : new ProjectCacheError('unavailable', event.error);
      cachePhaseRef.current = 'failed';
      setLocalCache({ phase: 'failed', message: cacheErrorMessage(error) });
      setSync({ phase: 'offline', revision: event.revision, updatedAt: event.updatedAt, message: 'Не удалось загрузить выбранный проект: локальная копия недоступна.' });
    } else setSync({
      phase: 'offline',
      revision: event.revision,
      updatedAt: event.updatedAt,
      message: event.context === 'switch_retry' ? 'Нет связи с выбранным проектом. Повторим подключение автоматически.' : event.context === 'switch_missing' ? 'Не удалось загрузить выбранный проект.' : event.context === 'switch_cached' ? 'Показана локальная копия проекта.' : syncErrorMessage(event.error, cachePhaseRef.current),
    });
  }, []);

  const workflow: ProjectSyncWorkflow = {
    repository,
    actor: () => actorRef.current,
    role: () => roleForProject?.(stateRef.current.project.id) ?? roleRef.current,
    readModel,
    writeModel,
    queueCache,
    cache: () => cacheSessionRef.current,
    conflict: () => conflictRef.current,
    setConflict: (next) => { conflictRef.current = next; setConflict(next); },
    saving: () => savingRef.current,
    setSaving: (next) => {
      savingRef.current = next;
      if (!next && externalRemoteRef.current) {
        const remote = externalRemoteRef.current; externalRemoteRef.current = null;
        const current = workflowRef.current;
        if (current) {
          reconcileProjectExternalUpdate(current, remote);
          if (current.readModel().dirty && !current.conflict()) window.setTimeout(() => void flushRef.current(), 0);
        }
      }
    },
    emit: emitSync,
  };
  workflowRef.current = workflow;
  flushRef.current = () => flushProjectChanges(workflow);
  hydrateRef.current = () => hydrateProject(workflow, refreshProjects, isOwner ? seedState : undefined);

  const reconcileServerSnapshot = useCallback((remote: RemoteProjectSnapshot) => {
    const current = workflowRef.current;
    if (!current) return;
    const result = reconcileProjectExternalUpdate(current, remote);
    if (result === 'deferred' && (!externalRemoteRef.current || remote.projectId !== externalRemoteRef.current.projectId || remote.revision > externalRemoteRef.current.revision)) externalRemoteRef.current = remote;
    if (result === 'applied' && current.readModel().dirty && !current.conflict()) window.setTimeout(() => void flushRef.current(), 0);
  }, []);

  const applyRemote = useCallback((remote: RemoteProjectSnapshot) => {
    const current = workflowRef.current;
    if (current) applyProjectRemote(current, remote);
  }, []);

  useEffect(() => {
    if (!storageIdentity) return undefined;
    let active = true;
    const cache = cacheFactory.create(storageIdentity, normalizeState, (phase, projectId, error) => {
      if (!active || projectId !== stateRef.current.project.id) return;
      cachePhaseRef.current = phase;
      setLocalCache({ phase, message: phase === 'failed' ? cacheErrorMessage(error) : undefined });
      const failure = lastOfflineEvent.current;
      setSync((current) => current.phase === 'offline' && failure && !failure.context
        ? { ...current, message: syncErrorMessage(failure.error, phase) }
        : current);
    });
    cacheSessionRef.current = cache;
    cachePhaseRef.current = 'idle';
    setLocalCache({ phase: 'idle' });

    const initialize = async () => {
      let cached = cloneSeedProject();
      try {
        cached = await cache.load();
      } catch (error) {
        const cacheError = error instanceof ProjectCacheError ? error : new ProjectCacheError('unavailable', error);
        cachePhaseRef.current = 'failed';
        setLocalCache({ phase: 'failed', message: cacheErrorMessage(cacheError) });
      }
      if (!active) return;
      const cachedModel = createSyncModel(cached, cached.dirty, false);
      writeModel({ ...cachedModel, deferredDrafts: cached.deferredDrafts, base: cached.base ?? cachedModel.base, restoredDraft: cached.dirty && !cached.base });
      const normalizedCached = cachedModel.state;
      setProjects(cached.revision > 0 && normalizedCached.project.status !== 'workspace' ? [{
        id: normalizedCached.project.id,
        role: roleForProject?.(normalizedCached.project.id),
        code: normalizedCached.project.code,
        name: normalizedCached.project.name,
        model: normalizedCached.project.model,
        area: normalizedCached.project.area,
        address: normalizedCached.project.address,
        targetDate: normalizedCached.project.targetDate,
        revision: cached.revision,
        updatedAt: cached.updatedAt,
      }] : []);
      setSync({ phase: 'loading', revision: cached.revision, updatedAt: cached.updatedAt });
      await hydrateRef.current();
    };
    const flushCache = () => { void cache.flush(); };
    window.addEventListener('pagehide', flushCache);
    document.addEventListener('visibilitychange', flushCache);
    void initialize();
    return () => {
      active = false;
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
      window.removeEventListener('pagehide', flushCache);
      document.removeEventListener('visibilitychange', flushCache);
      void cache.flush();
      if (cacheSessionRef.current === cache) cacheSessionRef.current = null;
    };
  }, [cacheFactory, normalizeState, refreshProjects, storageIdentity, writeModel]);

  const updateState = useCallback((next: AppState, metadata?: ChangeMetadata) => {
    const model = applyLocalChange(readModel(), next, metadata);
    writeModel(model);
    queueCache({
      state: model.state,
      base: model.restoredDraft ? undefined : model.base,
      revision: revisionRef.current,
      dirty: true,
      updatedAt: updatedAtRef.current,
    });

    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => void flushRef.current(), 650);
  }, [queueCache, readModel, writeModel]);

  const hasPendingChanges = useCallback(() => dirtyRef.current, []);

  const retry = useCallback(() => {
    if (!lastOfflineEvent.current) return;
    const current = workflowRef.current;
    if (!current) return;
    if (current.saving() || current.conflict()) return;
    const target = lastOfflineEvent.current.targetId;
    if (target && target === requestedId && !current.readModel().dirty && projects.some(p => p.id === target)) {
      lastOfflineEvent.current = null;
      void switchProjectWorkflow(current, target);
    } else if (current.readModel().ready && current.readModel().dirty) void flushProjectChanges(current);
    else void hydrateRef.current();
  }, [projects, requestedId]);

  const retryDelay = useRef(2000);
  useEffect(() => {
    if (sync.phase === 'saved') retryDelay.current = 2000;
    const failure = lastOfflineEvent.current;
    if (!storageIdentity || sync.phase !== 'offline' || !failure || failure.context === 'switch_missing') return;
    if (failure.targetId && failure.targetId !== requestedId) return;
    if (failure.context !== 'switch_cache' && !(failure.error instanceof Error && /^(network_error|http_(408|50[0234]))$/.test(failure.error.message))) return;
    const reconnect = () => {
      if (lastOfflineEvent.current !== failure || navigator.onLine === false) return;
      retryDelay.current = Math.min(30000, retryDelay.current * 2);
      retry();
    };
    const timer = window.setTimeout(reconnect, retryDelay.current);
    window.addEventListener('online', reconnect);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', reconnect);
    };
  }, [storageIdentity, sync, retry, requestedId]);

  const refreshAccess = useCallback(async () => {
    const current = workflowRef.current;
    if (!current || !storageIdentity || !current.readModel().ready || current.saving()) return;
    try {
      const items = await refreshProjects();
      if (!items.some(item => item.id === current.readModel().state.project.id)) {
        await current.cache()?.flush();
        await hydrateRef.current();
      }
    } catch { /* Keep the last known directory during a network interruption. */ }
  }, [refreshProjects, storageIdentity]);

  useEffect(() => {
    const visible = () => { if (document.visibilityState === 'visible') void refreshAccess(); };
    window.addEventListener('focus', visible);
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.removeEventListener('focus', visible);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [refreshAccess]);

  const useServerVersion = useCallback(() => {
    const current = workflowRef.current;
    if (current) useProjectServerVersion(current);
  }, []);

  const keepLocalVersion = useCallback(() => {
    const current = workflowRef.current;
    if (current) void keepProjectLocalVersion(current);
  }, []);

  const switchProject = useCallback(async (projectId: string) => {
    const current = workflowRef.current;
    if (current) await switchProjectWorkflow(current, projectId);
  }, []);

  const createProject = useCallback(async (nextState: AppState) => {
    const current = workflowRef.current;
    if (!current) throw new Error('Проект ещё загружается. Повторите создание после подключения.');
    await createProjectWorkflow(current, nextState, refreshProjects);
  }, [refreshProjects]);

  return {
    state,
    updateState,
    sync,
    localCache: { ...localCache, deferred: pendingReview?.id === state.project.id ? pendingReview.count : 0 },
    conflict,
    retry,
    hasPendingChanges,
    useServerVersion,
    keepLocalVersion,
    applyServerSnapshot: applyRemote,
    reconcileServerSnapshot,
    projects,
    refreshAccess,
    switchProject,
    createProject,
  };
}
