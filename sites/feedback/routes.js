import { SUPPORT, supportAccess, readSupport, saveSupport } from './support.js';
import { authenticatedIdentity, projectIdentity } from '../access-control.js';
import { json } from '../lib/http.js';
import { readJsonBodyLimited } from '../lib/request-body.js';
import { clean, validProjectId } from '../lib/validation.js';

const MAX_JSON_BODY_BYTES = 32 * 1024;

export const createDeveloperFeedbackHandler = ({ ensureSchema, readSnapshot }) => async (request, env) => {
  if (!env.DB) return json({ ok: false, error: 'storage_unavailable' }, 503);
  const url = new URL(request.url);
  const shared = url.searchParams.get('scope') === 'support';
  let projectId = clean(url.searchParams.get('projectId'), 120);
  let payload = null;
  if (request.method === 'POST') {
    try {
      payload = await readJsonBodyLimited(request, shared ? 1024 * 1024 : MAX_JSON_BODY_BYTES);
    } catch (error) {
      return json({ ok: false, error: error?.message === 'payload_too_large' ? 'payload_too_large' : 'invalid_json' }, error?.message === 'payload_too_large' ? 413 : 400);
    }
    projectId = clean(payload?.projectId, 120);
  }
  if (shared) projectId = SUPPORT;
  else if (!validProjectId(projectId)) return json({ ok: false, error: 'invalid_project' }, 422);
  try {
    await ensureSchema(env.DB);
    const access = shared ? await supportAccess(request, env) : null;
    const snapshot = shared ? null : await readSnapshot(env.DB, projectId);
    const identity = shared ? access?.identity : snapshot ? projectIdentity(request, env, snapshot.state) : authenticatedIdentity(request, env);
    if (!identity || identity.role !== 'management') return json({ ok: false, error: 'project_access_denied' }, 403);
    if (request.method === 'GET') {
      if (shared) return await readSupport(env.DB, url, access.projects);
      const questionsOnly = url.searchParams.get('category') === 'Вопрос';
      const offset = Math.min(100000, Math.max(0, Number.parseInt(url.searchParams.get('offset') || '0', 10) || 0));
      const query = questionsOnly ? env.DB.prepare(`
        SELECT id, project_id, created_at, created_by, page, category, title, details, status
        FROM developer_feedback WHERE project_id = ? AND category = ? ORDER BY created_at DESC, id DESC LIMIT 51 OFFSET ?
      `).bind(projectId, 'Вопрос', offset) : env.DB.prepare(`
        SELECT id, project_id, created_at, created_by, page, category, title, details, status
        FROM developer_feedback WHERE project_id = ? ORDER BY created_at DESC LIMIT 50
      `).bind(projectId);
      const result = await query.all();
      return json({ ok: true, hasMore: questionsOnly && (result.results?.length ?? 0) > 50, items: (result.results ?? []).slice(0, 50).map((row) => ({
        id: row.id, projectId: row.project_id, createdAt: row.created_at, createdBy: row.created_by,
        page: row.page, category: row.category, title: row.title, details: row.details, status: row.status,
      })) });
    }
    if (request.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405);
    const page = clean(payload?.page, 60);
    const category = clean(payload?.category, 60);
    const title = clean(payload?.title, 160);
    const details = clean(payload?.details, 3000);
    if (!page || !category || !title || !details) return json({ ok: false, error: 'invalid_feedback' }, 422);
    const item = {
      id: crypto.randomUUID(),
      projectId,
      createdAt: new Date().toISOString(),
      createdBy: clean(identity.name || identity.email, 160) || 'Пользователь',
      page,
      category,
      title,
      details,
      status: 'new',
    };
    const insert = env.DB.prepare(`
      INSERT INTO developer_feedback (id, project_id, created_at, created_by, page, category, title, details, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(item.id, item.projectId, item.createdAt, item.createdBy, item.page, item.category, item.title, item.details, item.status);
    if (shared) return await saveSupport(env.DB, insert, item, payload.image);
    await insert.run();
    return json({ ok: true, item }, 201);
  } catch {
    return json({ ok: false, error: 'storage_error' }, 500);
  }
};
