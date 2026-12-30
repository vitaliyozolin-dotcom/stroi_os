import { randomUUID } from 'node:crypto';
import { authenticatedIdentity } from '../sites/access-control.js';
import { validPlanDate } from '../src/domain/construction/plan-baseline.js';
import { addTaskComment, changeTaskStatus } from '../src/domain/task-mutations.js';

const reply = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'private, no-store' } });
const error = (text, status = 400) => reply({ error: text }, status);
const conflict = () => error('Задачу уже изменили. Обновите список и проверьте новую версию.', 409);
const denied = () => error('Нет доступа к общим задачам.', 403);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const validText = (value, limit) => typeof value === 'string' && value.length <= limit && !value.includes('\0');
const statuses = {
  todo: 'К выполнению', in_progress: 'В работе',
  review: 'На согласовании', done: 'Выполнена', canceled: 'Отменена',
};

export async function initializeBrandTasks(database) {
  await database.pool.query(`CREATE TABLE IF NOT EXISTS brand_directions (
    id INTEGER GENERATED ALWAYS AS IDENTITY (START WITH 4) PRIMARY KEY,
    name TEXT NOT NULL, normalized TEXT NOT NULL UNIQUE)`);
  await database.pool.query(`CREATE TABLE IF NOT EXISTS brand_tasks (
    id UUID PRIMARY KEY, revision INTEGER NOT NULL CHECK (revision > 0),
    task JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
}

// Never use project-local staff IDs or names as identities on the shared board.
export function brandAccess(request, env, records) {
  const identity = authenticatedIdentity(request, env);
  if (!identity) return null;
  if (identity.isOwner) return { id: 'owner', name: identity.name, canManage: true };
  const id = request.headers.get('oai-authenticated-user-id');
  if (!id || id === 'owner' || request.headers.get('oai-authenticated-user-access-mode') !== 'local-membership') return null;
  const roles = records.map(record => record.user?.role);
  const canManage = roles.some(role => role === 'management' || role === 'coordinator');
  if (!canManage && !roles.includes('foreman')) return null;
  return { id, name: identity.name, canManage };
}

const defaults = ['Маркетинг','Продажи','Административные вопросы'].map((name,i)=>({id:i+1,name}));
const fold = name => name.trim().replace(/\s+/gu,' ').toLowerCase();
export async function directions(pool) {
  return defaults.concat((await pool.query('SELECT id,name FROM brand_directions ORDER BY id')).rows);
}

async function team(pool, env) {
  const { rows } = await pool.query(`
    SELECT DISTINCT u.id, u.name FROM auth_users u
      JOIN auth_memberships m ON m.auth_user_id=u.id
      JOIN project_state p ON p.project_id=m.project_id
    WHERE u.status='active' AND m.status='active' AND m.role IN ('management','coordinator','foreman')
      AND u.email_normalized <> $1 AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(p.state_json::jsonb->'settings'->'users') AS person
        WHERE person->>'id'=m.system_user_id AND person->>'role'=m.role
        AND person->>'status'='active' AND lower(trim(person->>'email'))=u.email_normalized)
    ORDER BY u.name, u.id`, [env.OWNER_EMAIL.trim().toLowerCase()]);
  return [{ id: 'owner', name: env.OWNER_NAME || 'Владелец' }, ...rows];
}

export async function listBrandTasks(pool, actor, summary = false) {
  if (!actor) return [];
  const columns = summary ? "task - 'history' - 'description'" : 'task';
  const { rows } = await pool.query(`SELECT revision, ${columns} AS task FROM brand_tasks
    WHERE $1::boolean OR task->>'assigneeId'=$2 ORDER BY updated_at DESC,id`, [actor.canManage, actor.id]);
  return rows.map(({ task, revision }) => ({ ...task, revision }));
}

function saveDetails(body, previous, users, context) {
  const { title, description = '', dueDate = '', assigneeId = '', priority = 'normal' } = body;
  const assignee = users.find(user => user.id === assigneeId);
  if (!validText(title, 180) || !title.trim() || !validText(description, 4000)
    || (assigneeId !== '' && !assignee) || !['low', 'normal', 'high', 'critical'].includes(priority)
    || (dueDate !== '' && !validPlanDate(dueDate))) return null;

  const { actor, timestamp } = context;
  const fields = { directionId: body.directionId ?? previous?.directionId ?? 0, title: title.trim(), description: description.trim(), dueDate, priority, assigneeId, assigneeName: assignee?.name || '' };
  const history = (kind, text) => ({ id: randomUUID(), timestamp, actor, kind, text });
  if (!previous) return {
    id: body.id, ...fields, status: 'todo', createdAt: timestamp, createdBy: actor,
    updatedAt: timestamp, originalDueDate: dueDate, rescheduleCount: 0,
    history: [history('created', 'Создана общая задача' + (assignee ? ' · ' + assignee.name : ''))],
  };

  const changes = [];
  if ((previous.directionId || 0)!==fields.directionId) changes.push(history('edited','Изменено направление задачи'));
  if (previous.assigneeId !== assigneeId) changes.push(history('assignee',
    'Ответственный изменён · ' + (previous.assigneeName || 'Не назначен') + ' → ' + (fields.assigneeName || 'Не назначен')));
  const moved = previous.dueDate !== dueDate;
  if (moved) {
    const date = value => value ? value.split('-').reverse().join('.') : 'Без срока';
    changes.push(history('due_date', 'Срок изменён · ' + date(previous.dueDate) + ' → ' + date(dueDate)));
  }
  if (previous.title !== fields.title) changes.push(history('edited', 'Название изменено · ' + previous.title + ' → ' + fields.title));
  if (previous.description !== fields.description) changes.push(history('edited', 'Обновлено описание'));
  if (previous.priority !== priority) changes.push(history('edited', 'Изменён приоритет'));
  return {
    ...previous, ...fields, updatedAt: timestamp, originalDueDate: previous.originalDueDate || dueDate,
    rescheduleCount: previous.rescheduleCount + Number(moved && Boolean(previous.dueDate)),
    history: [...changes, ...previous.history],
  };
}

export async function brandTasks(request, env, records, readJson) {
  const actor = brandAccess(request, env, records);
  if (!actor) return denied();
  const pool = env.DB.pool;
  if (request.method === 'GET') {
    const [tasks, users] = await Promise.all([listBrandTasks(pool, actor), actor.canManage ? team(pool, env) : []]);
    return reply({ tasks, users, directions:await directions(pool), viewerId: actor.id, canManage: actor.canManage });
  }
  if (request.method !== 'PUT') return error('Метод недоступен.', 405);
  if (!request.headers.get('content-type')?.startsWith('application/json')) return error('Нужны данные задачи.', 415);
  const body = await readJson(request);
  if (body?.action==='direction') {
    if (!actor.canManage) return denied();
    if (!validText(body.name,60) || !body.name.trim()) return error('Укажите название направления.');
    const name=body.name.trim().replace(/\s+/gu,' ');
    const key=fold(name);
    if (defaults.some(row=>fold(row.name)===key) || ['без проекта','все проекты','общие задачи'].includes(key)) return error('Это название уже используется.');
    const result=await pool.query('INSERT INTO brand_directions(name,normalized) VALUES($1,$2) ON CONFLICT(normalized) DO NOTHING RETURNING id,name',[name,key]);
    return result.rowCount ? reply(result.rows[0],201) : error('Такое направление уже есть.');
  }
  if (!body || typeof body.id !== 'string' || !uuid.test(body.id) || !Number.isSafeInteger(body.revision) || body.revision < 0
    || !['save', 'status', 'comment'].includes(body.action) || (!body.revision && body.action !== 'save'))
    return error('Проверьте данные задачи.');
  if (body.action === 'save' && !actor.canManage) return denied();

  let previous;
  if (body.revision) {
    const result = await pool.query(`SELECT task,revision FROM brand_tasks WHERE id=$1
      AND ($2::boolean OR task->>'assigneeId'=$3)`, [body.id, actor.canManage, actor.id]);
    if (!result.rowCount) return error('Задача недоступна.', 404);
    if (result.rows[0].revision !== body.revision) return conflict();
    previous = result.rows[0].task;
  }

  const context = { actor: actor.name, timestamp: new Date().toISOString(), nextId: () => randomUUID() };
  let task;
  if (body.action === 'save') {
    if ('directionId' in body && body.directionId!==0 && !(await directions(pool)).some(d=>d.id===body.directionId)) return error('Выберите направление.');
    task = saveDetails(body, previous, await team(pool, env), context);
    if (!task) return error('Проверьте название, описание, срок, приоритет и ответственного.');
  } else if (body.action === 'comment') {
    if (!validText(body.text, 3000) || !body.text.trim()) return error('Напишите комментарий.');
    task = addTaskComment({ tasks: [previous] }, { taskId: previous.id, text: body.text.trim() }, context).patch.tasks[0];
  } else {
    const { status } = body;
    if (typeof status !== 'string' || !Object.hasOwn(statuses, status) || previous.status === status) return error('Проверьте статус задачи.');
    if (!actor.canManage && (['canceled', 'done', 'review'].includes(previous.status) || !['in_progress','review'].includes(status))) return denied();
    task = changeTaskStatus({ tasks: [previous] }, {
      taskId: previous.id, status, text: (previous.status === 'waiting' ? 'В работе' : statuses[previous.status]) + ' → ' + statuses[status],
    }, context).patch.tasks[0];
  }

  // The revision covers both the task and its history. A retried create cannot add a second row.
  const args = [body.id, JSON.stringify(task)];
  const saved = previous
    ? await pool.query('UPDATE brand_tasks SET task=$2, revision=revision+1, updated_at=now() WHERE id=$1 AND revision=$3 RETURNING revision', [...args, body.revision])
    : await pool.query('INSERT INTO brand_tasks (id,task,revision) VALUES ($1,$2,1) ON CONFLICT (id) DO NOTHING RETURNING revision', args);
  if (!saved.rowCount) return conflict();
  return reply({ task: { ...task, revision: saved.rows[0].revision } }, previous ? 200 : 201);
}
