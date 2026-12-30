import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { initializeBrandTasks } from '../server/brand-tasks.js';
import { PostgresDatabase } from '../server/postgres.js';
import { UserAccessService } from '../server/user-access.js';
import { workspaceCatalog } from '../server/workspace-catalog.js';
import { restrictedRoute } from '../sites/restricted-access.js';
import { ensureSchema } from '../sites/runtime/initialization.js';

const url = 'https://os.example.test';
const board = '/api/workspace/brand-tasks';
const portfolio = '/api/workspace/tasks';
const roles = ['management', 'coordinator', 'foreman', 'client', 'sales'];
const projects = ['a', 'b'];
const config = { OWNER_EMAIL: 'owner@example.test', OWNER_NAME: 'Owner', AUTH_ROSTER_MODE: 'local_password' };
const member = (role: string, projectId: string) => ({
  id: role + '-' + projectId, name: role, email: role + '@example.test', role, status: 'active',
});
const snapshots = projects.map(id => ({
  project_id: id,
  state_json: JSON.stringify({
    project: { id, name: id, code: id },
    settings: { users: roles.map(role => member(role, id)) },
    tasks: [{ id: 'local-' + id, title: 'Local', assigneeId: member('foreman', id).id }],
  }),
}));
const draft = () => ({ id: randomUUID(), revision: 0, action: 'save', title: '  Brand task  ' });
const read = (request: Request) => request.json();
function request(role: string, body?: unknown, path = board) {
  const headers = new Headers({ 'content-type': 'application/json', 'oai-authenticated-user-email': role + '@example.test' });
  if (role !== 'owner') {
    headers.set('oai-authenticated-user-access-mode', 'local-membership');
    headers.set('oai-authenticated-user-id', 'account-' + role);
    headers.set('oai-authenticated-user-memberships', encodeURIComponent(JSON.stringify(
      projects.map(projectId => ({ projectId, userId: member(role, projectId).id, role })),
    )));
  }
  return new Request(url + path, { method: body === undefined ? 'GET' : 'PUT', headers, body: JSON.stringify(body) });
}

// Exercise authorization before any task or employee data can be queried.
const directory = { ...config, DB: { prepare: () => {
  const query = { bind: () => query, all: async () => ({ results: snapshots }) };
  return query;
} } };
test('brand access requires an eligible role and matching active membership, even on direct requests', async () => {
  for (const method of ['GET', 'PUT']) {
    assert.equal(restrictedRoute('coordinator', method, board), true);
    assert.equal(restrictedRoute('coordinator', method, portfolio), false);
    assert.equal(restrictedRoute('sales', method, board), false);
  }
  for (const role of ['sales', 'client']) {
    for (const body of [undefined, draft()]) {
      assert.equal((await workspaceCatalog(request(role, body), directory, read)).status, 403);
    }
    const response = await workspaceCatalog(request(role, undefined, portfolio), directory, read);
    assert.deepEqual(await response.json(), { projects: [], brand: [] });
  }
  for (const override of [{ role: 'management' }, { userId: 'other' }, { projectId: 'missing' }]) {
    const req = request('foreman');
    const grant = { projectId: 'a', userId: 'foreman-a', role: 'foreman', ...override };
    req.headers.set('oai-authenticated-user-memberships', encodeURIComponent(JSON.stringify([grant])));
    assert.equal((await workspaceCatalog(req, directory, read)).status, 403);
  }
});

test('rejects invalid brand task commands and foreman edits before querying saved tasks', async () => {
  const call = (req: Request) => workspaceCatalog(req, directory, read);
  for (const change of [{ id: 'local-a' }, { revision: -1 }, { revision: 1.5 }, { action: 'delete' }, { action: 'comment' }]) {
    assert.equal((await call(request('owner', { ...draft(), ...change }))).status, 400);
  }
  const req = request('owner', draft());
  req.headers.set('content-type', 'text/plain');
  assert.equal((await call(req)).status, 415);
  assert.equal((await call(request('foreman', draft()))).status, 403);
});

const connectionString = process.env.AUTH_TEST_DATABASE_URL || '';
test('PostgreSQL brand tasks stay independent of objects, preserve history and enforce account-level access', {
  skip: !connectionString, timeout: 60_000,
}, async () => {
  const parsed = new URL(connectionString);
  assert.ok(['postgres:', 'postgresql:'].includes(parsed.protocol));
  assert.equal(parsed.pathname, '/stroios_auth_test');
  const schema = 'ikioma_brand_' + process.pid + '_' + randomUUID().replaceAll('-', '');
  assert.match(schema, /^ikioma_brand_[0-9]+_[a-f0-9]{32}$/);
  const control = new PostgresDatabase(connectionString);
  let scoped: PostgresDatabase | undefined;
  let created = false;
  try {
    assert.equal((await control.pool.query('SELECT current_database() AS name')).rows[0].name, 'stroios_auth_test');
    await control.pool.query('CREATE SCHEMA "' + schema + '"');
    created = true;
    parsed.searchParams.set('options', '-c search_path=' + schema + ' -c statement_timeout=15000 -c lock_timeout=10000');
    scoped = new PostgresDatabase(parsed.toString());
    const db = scoped;
    assert.deepEqual((await db.pool.query('SELECT current_database() AS db, current_schema() AS name')).rows[0],
      { db: 'stroios_auth_test', name: schema });
    await ensureSchema(db);
    await new UserAccessService({ database: db, ownerEmail: config.OWNER_EMAIL, ownerName: config.OWNER_NAME,
      ownerUsername: 'owner', ownerPassword: randomUUID(), publicUrl: url }).initialize();
    await initializeBrandTasks(db);
    const now = new Date().toISOString();
    for (const row of snapshots) {
      await db.pool.query(`INSERT INTO project_state (project_id,state_json,revision,created_at,updated_at,updated_by,updated_role)
        VALUES ($1,$2,1,$3,$3,'Owner','management')`, [row.project_id, row.state_json, now]);
    }
    for (const role of [...roles, 'stale']) {
      const account = 'account-' + role;
      await db.pool.query(`INSERT INTO auth_users (id,email_normalized,email,name,status,created_at,updated_at)
        VALUES ($1,$2,$2,$3,'active',$4,$4)`, [account, role + '@example.test', role, now]);
      for (const project of projects) {
        await db.pool.query(`INSERT INTO auth_memberships (id,project_id,system_user_id,auth_user_id,role,status,created_at,updated_at)
          VALUES ($1,$2,$3,$4,$5,'active',$6,$6)`,
        [randomUUID(), project, member(role, project).id, account, role === 'stale' ? 'management' : role, now]);
      }
    }
    const env = { ...config, DB: db };
    const call = (role: string, body?: unknown, path = board) => workspaceCatalog(request(role, body, path), env, read);
    const ok = async (result: Promise<Response>, status = 200) => {
      const res = await result;
      assert.equal(res.status, status, await res.clone().text());
      assert.match(res.headers.get('cache-control') || '', /no-store/);
      return res.json();
    };
    const initial = await ok(call('coordinator'));
    assert.equal(initial.canManage, true);
    assert.deepEqual(initial.users.map(u => u.id).sort(), ['account-coordinator', 'account-foreman', 'account-management', 'owner']);
    assert.ok(initial.users.every(u => !('email' in u)));
    const task = { ...draft(), description: 'Brief', dueDate: '2027-01-05', assigneeId: 'account-foreman' };
    for (const change of [{ title: ' ' }, { title: 'x'.repeat(181) }, { description: 'bad\0text' }, { priority: 'invalid' },
      { dueDate: '2027-02-29' }, { assigneeId: 'foreman-a' }, { assigneeId: 'account-stale' }, { assigneeId: 'account-sales' }]) {
      assert.equal((await call('management', { ...task, ...change })).status, 400);
    }
    const forged = { ...task, projectId: 'a', stageId: 'local-a', status: 'done', createdBy: 'Owner',
      assigneeName: 'Owner', history: [{ actor: 'Owner' }], completedAt: now };
    const saved = (await ok(call('coordinator', forged, board + '?projectId=a'), 201)).task;
    assert.equal(saved.revision, 1);
    assert.equal(saved.title, 'Brand task');
    assert.equal(saved.createdBy, 'coordinator@example.test');
    assert.equal(saved.assigneeName, 'foreman');
    assert.equal(saved.status, 'todo');
    assert.deepEqual(saved.history.map(h => h.kind), ['created']);
    for (const key of ['projectId', 'stageId', 'completedAt']) assert.ok(!(key in saved));
    assert.equal((await call('owner', task)).status, 409);
    const other = (await ok(call('owner', draft()), 201)).task;
    await initializeBrandTasks(db);
    const mine = await ok(call('foreman', undefined, board + '?projectId=b'));
    assert.deepEqual(mine.tasks, [saved]);
    assert.deepEqual(mine.users, []);
    assert.equal(mine.canManage, false);
    const comment = { id: task.id, action: 'comment', revision: 1, text: '  Ready  ', actor: 'Owner' };
    const move = { id: task.id, action: 'status', revision: 1 };
    assert.equal((await call('foreman', { ...comment, id: other.id })).status, 404);
    assert.equal((await call('foreman', { ...move, id: other.id, status: 'in_progress' })).status, 404);
    assert.equal((await call('foreman', { ...task, revision: 1 })).status, 403);
    assert.equal((await call('foreman', { ...move, status: 'done' })).status, 403);
    assert.equal((await call('owner', { ...move, status: 'waiting' })).status, 400);
    assert.equal((await call('owner', { ...move, status: '__proto__' })).status, 400);
    assert.equal((await call('owner', { ...comment, text: ' ' })).status, 400);
    const annotated = (await ok(call('foreman', comment))).task;
    assert.equal(annotated.history[0].actor, 'foreman@example.test');
    assert.equal(annotated.history[0].text, 'Ready');
    assert.deepEqual(annotated.history.slice(1), saved.history);
    assert.equal((await call('owner', { ...task, revision: 1 })).status, 409);
    await ok(call('foreman', { ...move, revision: 2, status: 'review' }));
    assert.equal((await call('foreman', { ...move, revision: 3, status: 'in_progress' })).status, 403);
    const done = (await ok(call('management', { ...move, revision: 3, status: 'done' }))).task;
    assert.ok(done.completedAt);
    const results = await Promise.all(['One', 'Two'].map(title =>
      call('management', { ...task, revision: 4, title, dueDate: '2027-01-09', history: [] })));
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
    const updated = (await ok(call('owner'))).tasks.find(row => row.id === task.id);
    assert.equal(updated.revision, 5);
    assert.equal(updated.originalDueDate, task.dueDate);
    assert.equal(updated.rescheduleCount, 1);
    assert.equal(updated.completedAt, done.completedAt);
    assert.deepEqual(updated.history.slice(-done.history.length), done.history);
    const all = await ok(call('management', undefined, portfolio));
    assert.deepEqual(all.brand.map(row => row.id).sort(), [task.id, other.id].sort());
    assert.ok(all.brand.every(row => !('history' in row) && !('description' in row)));
    assert.deepEqual(all.projects.flatMap(p => p.tasks.map(t => t.id)).sort(), ['local-a', 'local-b']);
    assert.deepEqual((await ok(call('foreman', undefined, portfolio))).brand.map(row => row.id), [task.id]);
    assert.deepEqual((await db.pool.query('SELECT project_id,state_json FROM project_state ORDER BY project_id')).rows, snapshots);
  } finally {
    try { if (scoped) await scoped.close(); }
    finally {
      try { if (created) await control.pool.query('DROP SCHEMA "' + schema + '" CASCADE'); }
      finally { await control.close(); }
    }
  }
});
