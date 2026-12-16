import assert from 'node:assert/strict';
import test from 'node:test';
import { pauseProjectSwitch } from '../src/presentation/sync-status.ts';

import { applyLocalChange, createSyncModel } from '../src/application/project-sync.ts';
import { hydrateProject, flushProjectChanges, switchProjectWorkflow, createProjectWorkflow, type ProjectSyncEvent, type ProjectSyncWorkflow } from '../src/application/project-sync-workflow.ts';
import { ProjectRevisionConflict } from '../src/application/ports.ts';
import type { CachedProject, ProjectCacheSession, ProjectRepository, RemoteProjectSnapshot } from '../src/application/ports.ts';
import type { AppState } from '../src/entities/index.ts';
import { seedState, createDraftOrderState } from '../src/seed.ts';

const remote = (state: AppState, revision: number): RemoteProjectSnapshot => ({
  projectId: state.project.id,
  state,
  revision,
  updatedAt: `revision-${revision}`,
  updatedBy: 'Сервер',
  updatedRole: 'management',
});

const harness = (repository: ProjectRepository, initial = createSyncModel({ state: structuredClone(seedState), revision: 1 }, false, true), cache: ProjectCacheSession | null = null) => {
  let model = initial;
  let conflict: RemoteProjectSnapshot | null = null;
  let saving = false;
  const events: ProjectSyncEvent[] = [];
  const cached: CachedProject[] = [];
  const workflow: ProjectSyncWorkflow = {
    repository,
    actor: () => 'Проверяющий',
    role: () => 'management',
    readModel: () => model,
    writeModel: (next) => { model = next; },
    queueCache: (project) => { cached.push(project); },
    cache: () => cache,
    conflict: () => conflict,
    setConflict: (next) => { conflict = next; },
    saving: () => saving,
    setSaving: (next) => { saving = next; },
    emit: (event) => { events.push(event); },
  };
  return { workflow, events, cached, model: () => model, conflict: () => conflict };
};

test('workflow saves the expected revision and keeps audit metadata', async () => {
  const saves: Array<{ revision: number; action?: string; summary?: string }> = [];
  const repository: ProjectRepository = {
    list: async () => [],
    load: async () => null,
    save: async (input) => {
      saves.push({ revision: input.expectedRevision, action: input.action, summary: input.summary });
      return { ...remote(input.state, 2), state: input.state };
    },
  };
  const current = createSyncModel({ state: structuredClone(seedState), revision: 1 }, false, true);
  const next = structuredClone(current.state);
  next.project.name = 'Обновлённый проект';
  const setup = harness(repository, applyLocalChange(current, next, { action: 'project_renamed', summary: 'Проект переименован' }));

  await flushProjectChanges(setup.workflow);

  assert.deepEqual(saves, [{ revision: 1, action: 'project_renamed', summary: 'Проект переименован' }]);
  assert.equal(setup.model().revision, 2);
  assert.equal(setup.model().dirty, false);
  assert.equal(setup.cached.at(-1)?.revision, 2);
  assert.equal(setup.events.at(-1)?.phase, 'saved');
});

test('workflow merges a non-overlapping revision conflict and retries against the new revision', async () => {
  const base = structuredClone(seedState);
  base.tasks.push({ id: 'task-1', title: 'Задача', status: 'todo', priority: 'normal', assigneeId: 'u1', assigneeName: 'Прораб', createdBy: 'Прораб', createdAt: '2026-08-20T09:00:00Z', updatedAt: '2026-08-20T09:00:00Z', dueDate: '2026-08-21', originalDueDate: '2026-08-21', rescheduleCount: 0, history: [] });
  base.procurement.push({ id: 'supply-1', stageId: 'stage-1', item: 'Бетон', quantity: 1, unit: 'м³', neededBy: '2026-08-21', status: 'need', budget: 0, supplier: 'Не выбран', owner: 'Прораб' });
  const local = structuredClone(base);
  local.tasks[0].status = 'in_progress';
  const server = structuredClone(base);
  server.procurement[0].status = 'rfq';
  const revisions: number[] = [];
  const repository: ProjectRepository = {
    list: async () => [],
    load: async () => null,
    save: async (input) => {
      revisions.push(input.expectedRevision);
      if (revisions.length === 1) throw new ProjectRevisionConflict(remote(server, 2));
      return { ...remote(input.state, 3), state: input.state };
    },
  };
  const setup = harness(repository, applyLocalChange(createSyncModel({ state: base, revision: 1 }, false, true), local));

  await flushProjectChanges(setup.workflow);

  assert.deepEqual(revisions, [1, 2]);
  assert.equal(setup.model().state.tasks[0].status, 'in_progress');
  assert.equal(setup.model().state.procurement[0].status, 'rfq');
  assert.equal(setup.model().revision, 3);
  assert.equal(setup.conflict(), null);
});

test('project switching falls back to the selected cached project when remote loading fails', async () => {
  const cachedState = structuredClone(seedState);
  cachedState.project.id = 'project-2';
  const cache: ProjectCacheSession = {
    load: async () => ({ state: cachedState, revision: 7, dirty: true }),
    schedule: () => undefined,
    flush: async () => undefined,
  };
  const repository: ProjectRepository = {
    list: async () => [],
    load: async () => { throw new Error('network_error'); },
    save: async () => { throw new Error('unexpected_save'); },
  };
  const setup = harness(repository, undefined, cache);

  await switchProjectWorkflow(setup.workflow, 'project-2');

  assert.equal(setup.model().state.project.id, 'project-2');
  assert.equal(setup.model().revision, 7);
  assert.equal(setup.model().ready, false);
  assert.equal(setup.events.at(-1)?.phase, 'offline');
  assert.equal(setup.events.at(-1)?.phase === 'offline' ? setup.events.at(-1)?.context : undefined, 'switch_cached');
});

test('a project that the server no longer grants cannot be opened from cache', async () => {
  const repository: ProjectRepository = {
    list: async () => [],
    load: async () => { throw new Error('project_access_denied'); },
    save: async () => { throw new Error('unexpected write'); },
  };
  let cacheReads = 0;
  const setup = harness(repository, undefined, {
    load: async () => { cacheReads++; throw new Error('unexpected cache read'); },
    schedule: () => undefined, flush: async () => undefined,
  });
  await switchProjectWorkflow(setup.workflow, 'revoked-project');
  assert.equal(cacheReads, 0);
  assert.equal(setup.model().state.project.id, seedState.project.id);
});

test('project switching preserves an unresolved revision conflict and local changes', async () => {
  const base = structuredClone(seedState);
  const local = structuredClone(base);
  local.project.name = 'Локальное имя';
  const server = structuredClone(base);
  server.project.name = 'Имя на сервере';
  let loads = 0;
  const repository: ProjectRepository = {
    list: async () => [],
    load: async () => { loads += 1; return null; },
    save: async () => { throw new ProjectRevisionConflict(remote(server, 2)); },
  };
  const setup = harness(repository, applyLocalChange(createSyncModel({ state: base, revision: 1 }, false, true), local));
  await switchProjectWorkflow(setup.workflow, 'project-2');
  assert.equal(loads, 0);
  assert.equal(setup.model().state.project.name, 'Локальное имя');
  assert.equal(setup.model().dirty, true);
  assert.equal(setup.conflict()?.revision, 2);
  assert.equal(setup.events.at(-1)?.phase, 'conflict');
});

test('a failed save keeps the source project selected during a route switch', async () => {
  let loads = 0;
  const repository: ProjectRepository = {
    list: async () => [],
    load: async () => { loads += 1; return null; },
    save: async () => { throw new Error('network_error'); },
  };
  const current = createSyncModel({ state: structuredClone(seedState), revision: 1 }, true, true);
  const setup = harness(repository, current);
  await switchProjectWorkflow(setup.workflow, 'project-2');
  assert.equal(loads, 0);
  assert.equal(setup.model().state.project.id, current.state.project.id);
  assert.equal(setup.model().dirty, true);
  assert.equal(setup.events.at(-1)?.phase, 'offline');
});

test('creating an order stops when the source save fails and retains every local edit', async () => {
  const repository: ProjectRepository = { list: async () => [], load: async () => null, save: async () => { throw new Error('network_error'); } };
  const initial = createSyncModel({ state: structuredClone(seedState), revision: 1 }, true, true);
  initial.state.project.name = 'Несохранённое имя';
  const setup = harness(repository, initial);
  const draft = createDraftOrderState(initial.state, { code: 'O-1', name: 'Новый заказ', actor: 'Владелец' });
  await assert.rejects(createProjectWorkflow(setup.workflow, draft, async () => {}), /не сохранён/);
  assert.equal(setup.model().state.project.name, 'Несохранённое имя');
  assert.equal(setup.model().state.project.id, initial.state.project.id);
  assert.equal(setup.model().dirty, true);
});

test('a failed creation never replaces the source; retry after lost response opens the same committed order', async () => {
  let saved: AppState | undefined;
  let calls = 0;
  const repository: ProjectRepository = { list: async () => [], load: async () => null, save: async input => {
    calls++;
    if (!saved) { saved = structuredClone(input.state); throw new Error('response_lost'); }
    assert.equal(input.state.project.id, saved.project.id);
    assert.equal(input.expectedRevision, 0);
    throw new ProjectRevisionConflict(remote(saved, 1));
  } };
  const setup = harness(repository);
  const draft = createDraftOrderState(seedState, { code: 'O-2', name: 'Новый заказ', actor: 'Владелец' });
  await assert.rejects(createProjectWorkflow(setup.workflow, draft, async () => {}), /response_lost/);
  assert.equal(setup.model().state.project.id, seedState.project.id);
  await createProjectWorkflow(setup.workflow, draft, async () => {});
  assert.equal(calls, 2);
  assert.equal(setup.model().state.project.id, draft.project.id);
  assert.equal(setup.model().revision, 1);
  assert.equal(setup.model().dirty, false);
});

test('a newer source edit made during order creation is not discarded', async () => {
  let release: (() => void) | undefined;
  const repository: ProjectRepository = { list: async () => [], load: async () => null, save: async input => {
    await new Promise<void>(resolve => { release = resolve; });
    return remote(input.state, 1);
  } };
  const setup = harness(repository);
  const draft = createDraftOrderState(seedState, { code: 'O-3', name: 'Новый заказ', actor: 'Владелец' });
  const saving = createProjectWorkflow(setup.workflow, draft, async () => {});
  const newer = structuredClone(setup.model().state); newer.project.name = 'Правка во время отправки';
  setup.workflow.writeModel(applyLocalChange(setup.model(), newer));
  release!();
  await assert.rejects(saving, /Заказ создан на сервере/);
  assert.equal(setup.model().state.project.name, 'Правка во время отправки');
  assert.equal(setup.model().dirty, true);
});

test('first login and a stale workspace pointer open an assigned order without writing a template', async () => {
  const assigned = ['order-a', 'order-b'].map((id) => {
    const state = structuredClone(seedState);
    state.project.id = id;
    state.project.status = 'draft';
    return state;
  });
  const directory = assigned.map(state => ({ ...state.project, revision: 3 }));
  for (const previous of [seedState.project.id, 'revoked-order', 'order-b']) {
    const calls: string[] = [];
    const repository: ProjectRepository = {
      list: async () => { calls.push('list'); return directory; },
      load: async id => { calls.push(id); return remote(assigned.find(state => state.project.id === id)!, 3); },
      save: async () => { throw new Error('unexpected write'); },
    };
    const previousState = structuredClone(seedState);
    previousState.project.id = previous;
    const setup = harness(repository, createSyncModel({ state: previousState, revision: 0 }, false, false));
    await hydrateProject(setup.workflow, repository.list);
    const expected = previous === 'order-b' ? 'order-b' : 'order-a';
    assert.deepEqual(calls, ['list', expected]);
    assert.equal(setup.model().state.project.id, expected);
    assert.equal(setup.model().ready, true);
  }
});

test('an empty or temporarily unavailable employee directory never creates a project', async () => {
  for (const unavailable of [false, true]) {
    const requests: string[] = [];
    const repository: ProjectRepository = {
      list: async () => { if (unavailable) throw new Error('network_error'); return []; },
      load: async id => { requests.push(id); return null; },
      save: async input => { requests.push(input.state.project.id); throw new Error('unexpected write'); },
    };
    const setup = harness(repository);
    await hydrateProject(setup.workflow, repository.list);
    assert.deepEqual(requests, []);
    assert.equal(setup.model().ready, false);
    assert.equal(setup.events.at(-1)?.phase, 'offline');
  }
});

test('route retries stop after a failed write and resume only after the draft is saved', async () => {
  let writes = 0;
  let loads = 0;
  const target = structuredClone(seedState);
  target.project.id = 'project-2';
  const setup = harness({
    list: async () => [],
    load: async () => { loads++; return remote(target, 3); },
    save: async ({ state }) => {
      if (++writes === 1) throw new Error('network_error');
      return remote(state, 2);
    },
  }, createSyncModel({ state: structuredClone(seedState), revision: 1 }, true, true));
  const route = async () => {
    const event = setup.events.at(-1);
    if (!pauseProjectSwitch(event?.phase ?? 'saved', setup.model().dirty)) {
      await switchProjectWorkflow(setup.workflow, target.project.id);
    }
  };
  await route();
  for (let i = 0; i < 5; i++) await route();
  assert.equal(writes, 1);
  assert.equal(loads, 0);
  assert.equal(setup.model().dirty, true);
  assert.equal(setup.model().state.project.id, seedState.project.id);
  await flushProjectChanges(setup.workflow);
  await route();
  assert.equal(writes, 2);
  assert.equal(loads, 1);
  assert.equal(setup.model().state.project.id, target.project.id);
  assert.equal(pauseProjectSwitch('offline', false), false);
  assert.equal(pauseProjectSwitch('saving', false), true);
  assert.equal(pauseProjectSwitch('conflict', false), true);
});

test('a late local edit survives a rejected write and an unrelated remote change', async () => {
  const base = structuredClone(seedState);
  const local = structuredClone(base);
  local.project.name = 'Первая правка';
  const server = structuredClone(base);
  server.procurement.push({ id: 'delivery', stageId: 's', item: 'Бетон', quantity: 1, unit: 'м³', neededBy: '2026-12-20', status: 'need', budget: 0, supplier: '', owner: 'Прораб' });
  let saves = 0;
  const setup = harness({
    list: async () => [], load: async () => null,
    save: async input => {
      if (++saves === 1) {
        const newer = structuredClone(input.state);
        newer.project.name = 'Последняя правка';
        setup.workflow.writeModel(applyLocalChange(setup.model(), newer));
        throw new ProjectRevisionConflict(remote(server, 2));
      }
      return remote(input.state, 3);
    },
  }, applyLocalChange(createSyncModel({ state: base, revision: 1 }, false, true), local));
  await flushProjectChanges(setup.workflow);
  assert.equal(saves, 2);
  assert.equal(setup.model().state.project.name, 'Последняя правка');
  assert.ok(setup.model().state.procurement.some(row => row.id === 'delivery'));
});

test('switching back to a cached draft never silently takes a newer server version', async () => {
  const state = structuredClone(seedState);
  state.project.id = 'other';
  const draft = structuredClone(state);
  draft.project.name = 'Локальная правка';
  const setup = harness({
    list: async () => [], load: async () => remote(state, 3),
    save: async () => { throw new Error('unexpected_save'); },
  }, undefined, {
    load: async () => ({ state: draft, revision: 2, dirty: true }),
    flush: async () => undefined, schedule: () => undefined,
  });
  await switchProjectWorkflow(setup.workflow, 'other');
  assert.equal(setup.model().state.project.name, draft.project.name);
  assert.equal(setup.conflict()?.revision, 3);
  assert.equal(setup.events.at(-1)?.phase, 'conflict');
});

test('a transient switch failure without a cached copy retains the requested target for retry', async () => {
  let offline = true;
  const target = structuredClone(seedState);
  target.project.id = 'destination';
  const setup = harness({
    list: async () => [],
    load: async () => {
      if (offline) throw new Error('network_error');
      return remote(target, 3);
    },
    save: async () => { throw new Error('unexpected_save'); },
  }, undefined, {
    load: async () => ({state: structuredClone(seedState), revision:0, dirty:false}),
    schedule: () => undefined, flush: async () => undefined,
  });
  await switchProjectWorkflow(setup.workflow, target.project.id);
  const event = setup.events.at(-1);
  assert.ok(event?.phase === 'offline' && event.context === 'switch_retry');
  assert.equal(event.targetId, target.project.id);
  offline = false;
  await switchProjectWorkflow(setup.workflow, event.targetId);
  assert.equal(setup.model().state.project.id, target.project.id);
});
