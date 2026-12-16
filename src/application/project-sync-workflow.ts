import { mergeProjectStates, synchronizeDerivedProgress } from '../domain/index.ts';
import type { AppState, UserRole } from '../entities/index.ts';
import { ProjectRevisionConflict } from './ports.ts';
import type { CachedProject, ProjectCacheSession, ProjectListItem, ProjectRepository, RemoteProjectSnapshot } from './ports.ts';
import {
  applyRemoteSnapshot,
  createSyncModel,
  reconcileRemoteSnapshot,
  reconcileRevisionConflict,
  reconcileSavedSnapshot,
  type SyncModel,
} from './project-sync.ts';

export type ProjectSyncEvent =
  | { phase: 'loading'; revision: number; updatedAt?: string }
  | { phase: 'saving'; revision: number; updatedAt?: string }
  | { phase: 'saved'; revision: number; updatedAt?: string; dirty: boolean }
  | { phase: 'offline'; revision: number; updatedAt?: string; error: unknown; targetId?: string; context?: 'switch_retry' | 'switch_cache' | 'switch_missing' | 'switch_cached' }
  | { phase: 'conflict'; revision: number; updatedAt?: string; conflicts: string[] };

export interface ProjectSyncWorkflow {
  repository: ProjectRepository;
  actor(): string;
  role(): UserRole;
  readModel(): SyncModel;
  writeModel(model: SyncModel, render?: boolean): void;
  queueCache(project: CachedProject): void;
  cache(): ProjectCacheSession | null;
  conflict(): RemoteProjectSnapshot | null;
  setConflict(conflict: RemoteProjectSnapshot | null): void;
  saving(): boolean;
  setSaving(saving: boolean): void;
  emit(event: ProjectSyncEvent): void;
}

const cached = (model: SyncModel): CachedProject => ({
  state: model.state,
  revision: model.revision,
  dirty: model.dirty,
  ...(model.dirty && !model.restoredDraft ? {base: model.base} : {}),
  updatedAt: model.updatedAt,
});

const restoreDraft = (local: CachedProject, ready: boolean) => {
  const model = createSyncModel(local, local.dirty, ready);
  return { ...model, deferredDrafts: local.deferredDrafts, base: local.base ?? model.base, restoredDraft: local.dirty && !local.base };
};

export const applyProjectRemote = (workflow: ProjectSyncWorkflow, remote: RemoteProjectSnapshot) => {
  const model = applyRemoteSnapshot(workflow.readModel(), remote);
  workflow.writeModel(model);
  workflow.setConflict(null);
  workflow.emit({ phase: 'saved', revision: remote.revision, updatedAt: remote.updatedAt, dirty: false });
  workflow.queueCache(cached(model));
};

/** External atomic commands must merge into local drafts, never discard them. */
export const reconcileProjectExternalUpdate = (workflow: ProjectSyncWorkflow, remote: RemoteProjectSnapshot): 'ignored' | 'deferred' | 'applied' | 'conflict' => {
  const current = workflow.readModel();
  if (remote.projectId !== current.state.project.id || remote.revision <= current.revision) return 'ignored';
  const conflict = workflow.conflict();
  if (conflict?.projectId === remote.projectId && conflict.revision >= remote.revision) return 'ignored';
  // During save, dirty=false can mean a submitted, unacknowledged local edit.
  if (workflow.saving()) return 'deferred';
  const resolution = reconcileRemoteSnapshot(conflict ? { ...current, dirty: true } : current, remote);
  if (resolution.kind === 'conflict') {
    workflow.setConflict(remote);
    workflow.emit({ phase: 'conflict', revision: current.revision, updatedAt: current.updatedAt, conflicts: resolution.conflicts });
    return 'conflict';
  }
  workflow.writeModel(resolution.model);
  workflow.setConflict(null);
  workflow.queueCache(cached(resolution.model));
  workflow.emit({ phase: 'saved', revision: resolution.model.revision, updatedAt: resolution.model.updatedAt, dirty: resolution.model.dirty });
  return 'applied';
};

export const flushProjectChanges = async (workflow: ProjectSyncWorkflow) => {
  let model = workflow.readModel();
  if (!model.ready || workflow.saving() || workflow.conflict() || !model.dirty) return;
  workflow.setSaving(true);
  try {
    while ((model = workflow.readModel()).dirty && !workflow.conflict()) {
      const snapshot = synchronizeDerivedProgress(model.state);
      workflow.writeModel({ ...model, state: snapshot, dirty: false }, false);
      workflow.emit({ phase: 'saving', revision: model.revision, updatedAt: model.updatedAt });
      try {
        const result = await workflow.repository.save({
          state: snapshot,
          expectedRevision: model.revision,
          actor: workflow.actor(),
          role: workflow.role(),
          action: model.pendingAction,
          summary: model.pendingSummary,
        });
        const saved = reconcileSavedSnapshot(workflow.readModel(), snapshot, { ...result, state: result.state ?? snapshot });
        workflow.writeModel(saved);
        workflow.queueCache(cached(saved));
        workflow.emit({ phase: 'saved', revision: saved.revision, updatedAt: saved.updatedAt, dirty: saved.dirty });
      } catch (error) {
        const dirty = { ...workflow.readModel(), dirty: true };
        workflow.writeModel(dirty, false);
        if (error instanceof ProjectRevisionConflict) {
          const resolution = reconcileRevisionConflict(dirty, snapshot, error.current);
          if (resolution.kind === 'save') {
            workflow.writeModel(resolution.model);
            workflow.queueCache(cached(resolution.model));
            continue;
          }
          workflow.setConflict(error.current);
          workflow.emit({ phase: 'conflict', revision: dirty.revision, updatedAt: dirty.updatedAt, conflicts: resolution.conflicts });
        } else {
          workflow.emit({ phase: 'offline', revision: dirty.revision, updatedAt: dirty.updatedAt, error });
        }
        break;
      }
    }
  } finally {
    workflow.setSaving(false);
  }
};

export const hydrateProject = async (
  workflow: ProjectSyncWorkflow, refreshProjects: () => Promise<ProjectListItem[]>, emptyOwnerWorkspace?: AppState,
) => {
  const before = workflow.readModel();
  workflow.emit({ phase: 'loading', revision: before.revision, updatedAt: before.updatedAt });
  try {
    const projects = await refreshProjects();
    const previousId = before.state.project.id;
    const projectId = projects.find(project => project.id === previousId)?.id ?? projects[0]?.id ?? emptyOwnerWorkspace?.project.id;
    if (!projectId) throw new Error('no_assigned_projects');
    const remote = await workflow.repository.load(projectId);
    if (!remote) {
      // Only a new installation may create its owner's first workspace.
      if (projects.length || projectId !== emptyOwnerWorkspace?.project.id) throw new Error('project_not_found');
      const initial = previousId === projectId ? before : createSyncModel({ state: emptyOwnerWorkspace, revision: 0 }, false, false);
      workflow.writeModel({ ...initial, ready: true, dirty: true });
      await flushProjectChanges(workflow);
      await refreshProjects();
      return;
    }
    let current = workflow.readModel();
    if (workflow.saving() || workflow.conflict() || current.revision !== before.revision || current.state.project.id !== previousId) return;
    if (projectId !== current.state.project.id) {
      // An old active-project pointer must never merge edits into a different order.
      const local = await workflow.cache()?.load(projectId).catch(() => undefined);
      if (!local?.dirty || local.state.project.id !== projectId) {
        applyProjectRemote(workflow, remote);
        return;
      }
      current = restoreDraft(local, true);
    }
    current = { ...current, ready: true };
    workflow.writeModel(current, current.dirty);
    if (current.dirty) {
      const resolution = reconcileRemoteSnapshot(current, remote);
      if (resolution.kind === 'remote') {
        applyProjectRemote(workflow, remote);
        return;
      }
      if (resolution.kind === 'save') {
        workflow.writeModel(resolution.model);
        await flushProjectChanges(workflow);
        return;
      }
      workflow.setConflict(remote);
      workflow.emit({ phase: 'conflict', revision: current.revision, updatedAt: current.updatedAt, conflicts: resolution.conflicts });
      return;
    }
    applyProjectRemote(workflow, remote);
  } catch (error) {
    const model = { ...workflow.readModel(), ready: false };
    workflow.writeModel(model, false);
    workflow.emit({ phase: 'offline', revision: model.revision, updatedAt: model.updatedAt, error });
  }
};

export const useProjectServerVersion = (workflow: ProjectSyncWorkflow) => {
  const remote = workflow.conflict();
  if (remote) applyProjectRemote(workflow, remote);
};

export const keepProjectLocalVersion = async (workflow: ProjectSyncWorkflow) => {
  const remote = workflow.conflict();
  if (!remote) return;
  const current = workflow.readModel();
  // Choosing local resolves overlapping records only; retain unrelated server edits.
  const state = current.restoredDraft ? current.state : mergeProjectStates(current.base, current.state, remote.state).state;
  const model = { ...current, state, deferredDrafts: undefined, base: remote.state, restoredDraft: false, revision: remote.revision, updatedAt: remote.updatedAt, dirty: true, pendingSummary: 'Конфликт разрешён: сохранена локальная версия' };
  workflow.setConflict(null);
  workflow.writeModel(model);
  workflow.queueCache(cached(model));
  await flushProjectChanges(workflow);
};

export const switchProjectWorkflow = async (workflow: ProjectSyncWorkflow, projectId: string) => {
  if (projectId === workflow.readModel().state.project.id) return;
  if (workflow.conflict() || workflow.saving()) return;
  await workflow.cache()?.flush();
  const before = workflow.readModel();
  if (before.dirty && before.ready) await flushProjectChanges(workflow);
  // Keep the source project and its conflict visible if flushing did not succeed.
  if (workflow.conflict() || workflow.saving() || workflow.readModel().dirty) return;
  workflow.setConflict(null);
  workflow.emit({ phase: 'loading', revision: 0 });
  try {
    const remote = await workflow.repository.load(projectId);
    if (!remote) throw new Error('not_found');
    const local = await workflow.cache()?.load(projectId).catch(() => undefined);
    const latest = workflow.readModel();
    if (latest.state.project.id !== before.state.project.id || latest.dirty || workflow.saving() || workflow.conflict()) return;
    if (local?.dirty && local.state.project.id === projectId) {
      const draft = restoreDraft(local, true);
      const resolution = reconcileRemoteSnapshot(draft, remote);
      if (resolution.kind !== 'remote') {
        workflow.writeModel(resolution.model);
        workflow.queueCache(cached(resolution.model));
        if (resolution.kind === 'save') await flushProjectChanges(workflow);
        else {
          workflow.setConflict(remote);
          workflow.emit({ phase: 'conflict', revision: draft.revision, conflicts: resolution.conflicts });
        }
        return;
      }
    }
    applyProjectRemote(workflow, remote);
  } catch (error) {
    if (error instanceof Error && ['project_access_denied', 'authentication_required', 'not_found'].includes(error.message)) {
      workflow.emit({ phase: 'offline', revision: before.revision, updatedAt: before.updatedAt, error, context: 'switch_missing' });
      return;
    }
    try {
      const local = workflow.cache();
      if (!local) throw new Error('cache_unavailable');
      const project = await local.load(projectId);
      if (project.state.project.id !== projectId) {
        workflow.emit({ phase: 'offline', revision: workflow.readModel().revision, updatedAt: workflow.readModel().updatedAt, error, targetId: projectId, context: 'switch_retry' });
        return;
      }
      if (workflow.readModel().dirty || workflow.saving() || workflow.conflict() || workflow.readModel().state.project.id !== before.state.project.id) return;
      const model = restoreDraft(project, false);
      workflow.writeModel(model);
      workflow.emit({ phase: 'offline', revision: project.revision, updatedAt: project.updatedAt, error: new Error('network_error'), context: 'switch_cached' });
    } catch (cacheError) {
      workflow.emit({ phase: 'offline', revision: workflow.readModel().revision, updatedAt: workflow.readModel().updatedAt,
        error: cacheError, targetId: projectId, context: 'switch_cache' });
    }
  }
};

export const createProjectWorkflow = async (workflow: ProjectSyncWorkflow, state: AppState, refreshProjects: () => Promise<unknown>) => {
  if (workflow.saving() || workflow.conflict()) throw new Error('Сначала завершите сохранение текущего проекта или разрешите конфликт.');
  const before = workflow.readModel();
  if (before.dirty && before.ready) await flushProjectChanges(workflow);
  const source = workflow.readModel();
  if (!source.ready || source.dirty || workflow.saving() || workflow.conflict()) {
    throw new Error('Текущий проект ещё не сохранён на сервере. Восстановите связь и повторите создание заказа.');
  }
  workflow.setSaving(true);
  try {
    let remote: RemoteProjectSnapshot;
    try {
      const saved = await workflow.repository.save({ state, expectedRevision: 0, actor: workflow.actor(), role: workflow.role(), action: 'project_created', summary: `Создан заказ ${state.project.code}` });
      remote = { ...saved, state: saved.state ?? state };
    } catch (error) {
      // The same stable request can have committed even when its response was lost.
      if (error instanceof ProjectRevisionConflict && state.project.creationRequestId && error.current.state.project.creationRequestId === state.project.creationRequestId && error.current.projectId === state.project.id) {
        remote = error.current;
      } else throw error;
    }
    const latest = workflow.readModel();
    if (latest.state.project.id !== source.state.project.id || latest.dirty || workflow.conflict()) {
      await refreshProjects().catch(() => undefined);
      throw new Error('Заказ создан на сервере. Сначала сохраните изменения текущего проекта, затем повторите открытие этого заказа.');
    }
    applyProjectRemote(workflow, remote);
    await refreshProjects().catch(() => undefined);
  } finally {
    workflow.setSaving(false);
  }
};
