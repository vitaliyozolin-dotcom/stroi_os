import { stageCoverage, displayCode } from '../src/domain/task-coverage.js';
import { directions, brandAccess, brandTasks, listBrandTasks } from './brand-tasks.js';
import { projectIdentity, readProjectDirectory } from '../sites/access-control.js';

const reply = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
const fields = ['title', 'location', 'map', 'from', 'transport', 'minutes', 'area', 'cadastre', 'price', 'electricity', 'power', 'electricTerms', 'water', 'depth', 'estimatedDepth', 'source', 'contact', 'received', 'notes'];
const numeric = ['minutes', 'area', 'price', 'power', 'depth', 'estimatedDepth'];

export async function initializeLandBank(db) {
  await db.pool.query(`CREATE TABLE IF NOT EXISTS land_plots (
    id UUID PRIMARY KEY, revision INTEGER NOT NULL, cadastre TEXT UNIQUE,
    details JSONB NOT NULL, photos JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
}

export function projectTaskGroups(records) {
  // Use the same project list as the navigation. Internal snapshots and the
  // initial workspace are not construction sites or task destinations.
  const visible = records.filter(({ user, state }) => user && user.role !== 'client'
    && state?.project?.id && !String(state.project.id).startsWith('__'));
  const sites = visible.filter(({state}) => state.project.status !== 'workspace');
  return (sites.length ? sites : visible).map(({ user, state }) => ({
    id: state.project.id, name: displayCode(state.project)==='Н-000'?'Келози':state.project.name, code: displayCode(state.project),
    ...(user.role==='management' ? { coverage: stageCoverage(state.stages,state.tasks) } : {}), canCreate: user.role === 'management',
    tasks: (state.tasks || []).filter(t => user.role === 'management' || t.assigneeId === user.id)
      .map(({ id, title, status, dueDate, assigneeName, assigneeId, reviewerId, priority, createdAt, updatedAt }) => ({ mine: !!user.id && assigneeId===user.id, id, title, status, dueDate, assigneeName, reviewerId, priority, createdAt, updatedAt })),
  }));
}

export function validatePlot(body) {
  if (!body || !Number.isSafeInteger(body.revision) || body.revision < 0 || !Array.isArray(body.photos) || body.photos.length > 6) return null;
  const details = {};
  for (const key of fields) {
    const value = body.details?.[key] ?? '';
    if (typeof value !== 'string' || value.length > (key === 'notes' ? 4000 : 500)) return null;
    details[key] = value.trim();
  }
  if (!details.title && !details.location) return null;
  if (numeric.some(k => details[k] && (!/^\d+(\.\d+)?$/.test(details[k]) || !Number.isFinite(Number(details[k]))))) return null;
  if (details.area && Number(details.area) <= 0) return null;
  if (details.map && !/^https?:\/\//i.test(details.map)) return null;
  if (body.photos.some(p => typeof p !== 'string' || p.length > 480000 || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/=]+$/.test(p))) return null;
  details.cadastre = details.cadastre.replace(/\s/g, '');
  return { details, photos: body.photos, revision: body.revision };
}

export async function workspaceCatalog(request, env, readJson) {
  const url = new URL(request.url);
  const records = (await readProjectDirectory(request, env)).map(row => {
    const state = JSON.parse(row.state_json);
    return { state, user: projectIdentity(request, env, state) };
  });
  if (url.pathname === '/api/workspace/brand-tasks') return brandTasks(request, env, records, readJson);
  if (url.pathname === '/api/workspace/tasks' && request.method === 'GET') {
    const actor = brandAccess(request, env, records);
    const brand = await listBrandTasks(env.DB.pool, actor, true);
    return reply({ projects: projectTaskGroups(records), brand, ...(actor ? {
      directions:await directions(env.DB.pool), canBrand:actor.canManage, viewerId:actor.id
    } : {}) });
  }
  if (url.pathname !== '/api/workspace/land') return reply({}, 404);
  if (!records.some(row => row.user?.role === 'management')) return reply({ error: 'Доступ к банку земли не назначен' }, 403);
  const db = env.DB.pool;
  const id = url.searchParams.get('id');
  if (id !== null && !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) return reply({}, 400);
  if (request.method === 'GET') {
    if (!id) {
      const result = await db.query("SELECT id, revision, details->>'title' AS title, details->>'location' AS location, details->>'area' AS area, details->>'price' AS price, jsonb_array_length(photos) > 0 AS cover FROM land_plots ORDER BY updated_at DESC,id");
      return reply({ plots: result.rows });
    }
    if (url.searchParams.has('cover')) {
      const row = (await db.query('SELECT photos->>0 AS cover FROM land_plots WHERE id=$1', [id])).rows[0];
      if (!row?.cover) return reply({}, 404);
      return new Response(Buffer.from(row.cover.split(',')[1], 'base64'), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, no-store' } });
    }
    const result = await db.query('SELECT id,revision,details,photos FROM land_plots WHERE id=$1', [id]);
    return result.rowCount ? reply(result.rows[0]) : reply({}, 404);
  }
  if (request.method !== 'PUT' || !id) return reply({}, 405);
  const plot = validatePlot(await readJson(request, 3000000));
  if (!plot) return reply({ error: 'Проверьте параметры участка и фотографии' }, 400);
  const args = [id, plot.details.cadastre || null, JSON.stringify(plot.details), JSON.stringify(plot.photos)];
  try {
    const result = plot.revision === 0
      ? await db.query('INSERT INTO land_plots (id,revision,cadastre,details,photos) VALUES ($1,1,$2,$3,$4) ON CONFLICT (id) DO NOTHING RETURNING revision', args)
      : await db.query('UPDATE land_plots SET revision=revision+1,cadastre=$2,details=$3,photos=$4,updated_at=now() WHERE id=$1 AND revision=$5 RETURNING revision', [...args,plot.revision]);
    return result.rowCount ? reply({ id, revision: result.rows[0].revision }) : reply({ error: 'Карточка уже изменилась. Откройте свежую версию.' }, 409);
  } catch (error) {
    if (error.code !== '23505') throw error;
    const duplicate = await db.query('SELECT id FROM land_plots WHERE cadastre=$1', [plot.details.cadastre]);
    return reply({ error: 'Участок с таким кадастровым номером уже есть', existing: duplicate.rows[0]?.id }, 409);
  }
}
