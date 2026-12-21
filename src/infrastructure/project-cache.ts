import { applyKelosiPpr } from '../kelosiPpr.ts';
import { mergeProjectStates } from '../domain/merge.ts';
import { seedState } from '../seed.ts';
import type { AppState, UserRole } from '../entities/index.ts';
import type { CacheWriteStatus, CachedProject, ProjectCacheFactory, ProjectCachePort, ProjectCacheSession } from '../application/ports.ts';
import { ProjectCacheError } from '../application/ports.ts';

const CACHE_ROOT = 'stroios.work.v17.';
const DATABASE_NAME = 'stroios-work-v17';
const DATABASE_VERSION = 1;
const PROJECT_STORE = 'projects';

export const cloneSeedProject = (): CachedProject => ({ state: structuredClone(seedState), revision: 0, dirty: false });

const scopeHash = (value: string) => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
};

const isAppState = (value: unknown): value is AppState => {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<AppState>;
  return candidate.version === 1 && Boolean(candidate.project?.id)
    && Array.isArray(candidate.stages) && Array.isArray(candidate.financeEntries)
    && Array.isArray(candidate.procurement) && Array.isArray(candidate.checkpoints);
};

export const normalizeCachedProject = (value: unknown, normalizeState: (state: AppState) => AppState, importPpr = true): CachedProject | null => {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<CachedProject>;
  if (!isAppState(candidate.state)) return null;
  const normalize = (state: AppState) => importPpr ? applyKelosiPpr(normalizeState(state)) : normalizeState(state);
  return {
    state: normalize(candidate.state),
    revision: Number.isInteger(candidate.revision) && Number(candidate.revision) >= 0 ? Number(candidate.revision) : 0,
    dirty: candidate.dirty === true,
    ...(candidate.dirty && isAppState(candidate.base) && candidate.base.project.id === candidate.state.project.id
      ? { base: normalize(candidate.base) } : {}),
    updatedAt: typeof candidate.updatedAt === 'string' ? candidate.updatedAt : undefined,
  };
};

const cacheError = (error: unknown) => {
  if (error instanceof ProjectCacheError) return error;
  if (error instanceof DOMException && error.name === 'QuotaExceededError') return new ProjectCacheError('quota_exceeded', error);
  return new ProjectCacheError('unavailable', error);
};

const requestResult = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.addEventListener('success', () => resolve(request.result), { once: true });
  request.addEventListener('error', () => reject(request.error ?? new Error('indexeddb_request_failed')), { once: true });
});

const transactionDone = (transaction: IDBTransaction) => new Promise<void>((resolve, reject) => {
  transaction.addEventListener('complete', () => resolve(), { once: true });
  transaction.addEventListener('abort', () => reject(transaction.error ?? new Error('indexeddb_transaction_aborted')), { once: true });
  transaction.addEventListener('error', () => reject(transaction.error ?? new Error('indexeddb_transaction_failed')), { once: true });
});

const openDatabase = (factory: IDBFactory) => new Promise<IDBDatabase>((resolve, reject) => {
  const request = factory.open(DATABASE_NAME, DATABASE_VERSION);
  request.addEventListener('upgradeneeded', () => {
    if (!request.result.objectStoreNames.contains(PROJECT_STORE)) request.result.createObjectStore(PROJECT_STORE);
  }, { once: true });
  request.addEventListener('success', () => resolve(request.result), { once: true });
  request.addEventListener('error', () => reject(request.error ?? new Error('indexeddb_open_failed')), { once: true });
  request.addEventListener('blocked', () => reject(new Error('indexeddb_open_blocked')), { once: true });
});

type Draft = CachedProject & { token: string };
type StoredProject = CachedProject & { token?: string; pending?: Draft[] };

// Tokens change on every write. A stale tab can acknowledge only the exact
// snapshots it read, never another tab's later edits.
function drafts(record: StoredProject | undefined, id: string): Draft[] {
  if (!record) return [];
  const {pending = [], ...primary} = record;
  const rows = primary.dirty ? [{...primary, token: primary.token ?? 'legacy'}, ...pending] : pending;
  if (!isAppState(primary.state) || primary.state.project.id !== id ||
      rows.some(row => !row.dirty || !row.token || !isAppState(row.state) || row.state.project.id !== id)) {
    throw new ProjectCacheError('corrupt');
  }
  return rows;
}

export const createProjectCache = (identity: string, normalizeState: (state: AppState) => AppState, browser: Pick<Window, 'indexedDB' | 'localStorage'> = window, importPpr = !/\|(sales|coordinator)$/.test(identity)): ProjectCachePort => {
  const scope = scopeHash(identity.trim().toLocaleLowerCase('en-US'));
  const activeProjectKey = `${CACHE_ROOT}${scope}.active-project`;
  const legacyProjectKey = (projectId: string) => `${CACHE_ROOT}${scope}.project.${projectId}`;
  const databaseKey = (projectId: string) => `${scope}:${projectId}`;
  let databasePromise: Promise<IDBDatabase> | null = null;
  const database = () => (databasePromise ??= openDatabase(browser.indexedDB));
  const consumed = new Map<string, Set<string>>();
  const put = async (project: CachedProject) => {
    const db = await database();
    const transaction = db.transaction(PROJECT_STORE, 'readwrite');
    const store = transaction.objectStore(PROJECT_STORE);
    const id = project.state.project.id, key = databaseKey(id);
    const token = project.dirty ? crypto.randomUUID() : undefined;
    const known = consumed.get(id);
    const done = transactionDone(transaction);
    let failure: unknown;
    // Keep both operations inside one readwrite transaction, including on Safari.
    const request = store.get(key);
    request.addEventListener('success', () => {
      try {
        const previous = request.result as StoredProject | undefined;
        const pending = drafts(previous, id).filter(row => !known?.has(row.token));
        const latest = !project.dirty && previous && !previous.dirty && previous.revision > project.revision
          ? previous : project;
        store.put({state: latest.state, revision: latest.revision, updatedAt: latest.updatedAt,
          dirty: latest.dirty, ...(token ? {token, base: project.base} : {}), pending}, key);
      } catch (error) {
        failure = error;
        transaction.abort();
      }
    }, { once: true });
    await done.catch(error => { throw failure ?? error; });
    consumed.set(id, new Set(token ? [token] : []));
  };

  return {
    async load(projectId) {
      try {
        const activeProjectId = projectId ?? browser.localStorage.getItem(activeProjectKey) ?? seedState.project.id;
        const db = await database();
        const transaction = db.transaction(PROJECT_STORE, 'readonly');
        const stored = await requestResult(transaction.objectStore(PROJECT_STORE).get(databaseKey(activeProjectId)));
        const cached = stored === undefined ? null : normalizeCachedProject(stored, normalizeState, importPpr);
        if (stored !== undefined && !cached) throw new ProjectCacheError('corrupt');
        if (cached) {
          const rows = drafts(stored, activeProjectId);
          const used = new Set<string>();
          let result: CachedProject | undefined;
          for (const row of rows) {
            const draft = normalizeCachedProject(row, normalizeState, importPpr);
            if (!draft) throw new ProjectCacheError('corrupt');
            if (!result) result = draft;
            else {
              // No common ancestor, or competing edits to one record: leave
              // this draft in the outbox for separate reconciliation.
              if (!draft.base || !result.base || draft.revision !== result.revision) continue;
              const merged = mergeProjectStates(draft.base, draft.state, result.state);
              if (merged.conflicts.length) continue;
              result = { ...result, state: merged.state };
            }
            used.add(row.token);
          }
          consumed.set(activeProjectId, used);
          if (result && rows.length > used.size) result.deferredDrafts = rows.length - used.size;
          return result ?? cached;
        }
        const legacyRaw = browser.localStorage.getItem(legacyProjectKey(activeProjectId));
        if (!legacyRaw) return cloneSeedProject();
        let legacy: CachedProject | null;
        try { legacy = normalizeCachedProject(JSON.parse(legacyRaw), normalizeState, importPpr); }
        catch (error) { throw new ProjectCacheError('corrupt', error); }
        if (!legacy) throw new ProjectCacheError('corrupt');
        await put(legacy);
        browser.localStorage.removeItem(legacyProjectKey(activeProjectId));
        return legacy;
      } catch (error) { throw cacheError(error); }
    },
    async save(project) {
      try {
        await put(project);
        browser.localStorage.setItem(activeProjectKey, project.state.project.id);
      } catch (error) { throw cacheError(error); }
    },
  };
};

export const clearProjectCache = async (browser: Pick<Window, 'indexedDB' | 'localStorage'> = window) => {
  try {
    Object.keys(browser.localStorage).filter((key) => key.startsWith(CACHE_ROOT)).forEach((key) => browser.localStorage.removeItem(key));
  } catch { /* Очистка IndexedDB всё равно продолжается. */ }
  await new Promise<void>((resolve) => {
    try {
      const request = browser.indexedDB.deleteDatabase(DATABASE_NAME);
      request.addEventListener('success', () => resolve(), { once: true });
      request.addEventListener('error', () => resolve(), { once: true });
      request.addEventListener('blocked', () => resolve(), { once: true });
    } catch { resolve(); }
  });
};

export class ProjectCacheWriter {
  private pending = new Map<string, CachedProject>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private flushing: Promise<void> | null = null;
  private readonly cache: ProjectCachePort;
  private readonly onStatus: (status: CacheWriteStatus, projectId: string, error?: ProjectCacheError) => void;
  private readonly delayMs: number;

  constructor(cache: ProjectCachePort, onStatus: (status: CacheWriteStatus, projectId: string, error?: ProjectCacheError) => void, delayMs = 120) {
    this.cache = cache;
    this.onStatus = onStatus;
    this.delayMs = delayMs;
  }

  schedule(project: CachedProject) {
    const projectId = project.state.project.id;
    this.pending.set(projectId, project);
    this.onStatus('saving', projectId);
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.delayMs);
  }

  flush(): Promise<void> {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    if (this.flushing) return this.flushing;
    this.flushing = this.drain().finally(() => {
      this.flushing = null;
      if (this.pending.size) void this.flush();
    });
    return this.flushing;
  }

  private async drain() {
    while (this.pending.size) {
      const batch = [...this.pending.entries()];
      this.pending.clear();
      for (const [projectId, project] of batch) {
        try {
          await this.cache.save(project);
          if (!this.pending.has(projectId)) this.onStatus('saved', projectId);
        } catch (error) { this.onStatus('failed', projectId, cacheError(error)); }
      }
    }
  }
}

export const projectCacheFactory: ProjectCacheFactory = {
  create(identity, normalizeState, onStatus) {
    const cache = createProjectCache(identity, normalizeState);
    const writer = new ProjectCacheWriter(cache, onStatus);
    return {
      load: (projectId) => cache.load(projectId),
      schedule: (project) => writer.schedule(project),
      flush: () => writer.flush(),
    };
  },
};

// Keep existing per-role cache keys (and drafts) when a person has roles in
// several projects. Only the server-confirmed role of the specific project
// may select its cache. Never read a former management copy as a coordinator.
export const scopedProjectCacheFactory = (
  resolveRole: (projectId?: string) => UserRole | undefined,
  factory: ProjectCacheFactory = projectCacheFactory,
): ProjectCacheFactory => ({
  create(identity, normalizeState, onStatus) {
    const sessions = new Map<UserRole, ProjectCacheSession>();
    const forRole = (role: UserRole) => {
      let session = sessions.get(role);
      if (!session) {
        session = factory.create(identity + '|' + role, normalizeState, onStatus);
        sessions.set(role, session);
      }
      return session;
    };
    return {
      async load(projectId) {
        const role = resolveRole(projectId);
        if (!role) return cloneSeedProject();
        const cached = await forRole(role).load(projectId);
        if (cached.revision > 0 && resolveRole(cached.state.project.id) !== role) return cloneSeedProject();
        return cached;
      },
      schedule(project) {
        const role = resolveRole(project.state.project.id);
        if (role) forRole(role).schedule(project);
      },
      async flush() { await Promise.all([...sessions.values()].map(item => item.flush())); },
    };
  },
});
