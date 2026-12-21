import { configureLeadChat, savedLeadChat } from './channel.js';
import { prepareTelegramMessage, deliverTelegramOutbox } from '../telegram/outbox.js';
import { authenticatedIdentity, projectIdentity, readProjectDirectory } from '../access-control.js';
import { json, publicLeadResponse } from '../lib/http.js';
import { readJsonBodyLimited } from '../lib/request-body.js';
import { clean, normalizeClientAddress, validProjectId } from '../lib/validation.js';

const MAX_JSON_BODY_BYTES = 32 * 1024;
const PUBLIC_LEAD_PROJECT_ID = 'ikioma-sales';
const PUBLIC_LEAD_ORIGINS = new Set(['https://ikioma.ru', 'https://www.ikioma.ru']);
const PUBLIC_LEAD_CLIENT_LIMIT = 5;
const PUBLIC_LEAD_RATE_WINDOW_MS = 60_000;
const PUBLIC_LEAD_BODY_LIMIT = 32 * 1024;

const sha256 = async (value) => {
  const bytes = new TextEncoder().encode(String(value));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
};

const incrementPublicLeadRateLimit = async (db, key, windowStart, updatedAt) => {
  await db.prepare(`
    INSERT INTO public_lead_rate_limits (key, window_start, attempts, updated_at)
    VALUES (?, ?, 1, ?)
    ON CONFLICT(key, window_start) DO UPDATE SET
      attempts = public_lead_rate_limits.attempts + 1,
      updated_at = excluded.updated_at
  `).bind(key, windowStart, updatedAt).run();
  const row = await db.prepare(`
    SELECT attempts
    FROM public_lead_rate_limits
    WHERE key = ? AND window_start = ?
  `).bind(key, windowStart).first();
  return Number(row?.attempts) || 0;
};

export const claimPublicLeadRateLimit = async (db, clientAddress, now = Date.now()) => {
  const windowTime = Math.floor(now / PUBLIC_LEAD_RATE_WINDOW_MS) * PUBLIC_LEAD_RATE_WINDOW_MS;
  const windowStart = new Date(windowTime).toISOString();
  const updatedAt = new Date(now).toISOString();
  const retryAfter = Math.max(1, Math.ceil((windowTime + PUBLIC_LEAD_RATE_WINDOW_MS - now) / 1000));
  const expiredBefore = new Date(windowTime - 24 * 60 * 60 * 1000).toISOString();
  await db.prepare(`
    DELETE FROM public_lead_rate_limits
    WHERE window_start < ?
  `).bind(expiredBefore).run();

  const clientHash = await sha256(normalizeClientAddress(clientAddress));
  const clientAttempts = await incrementPublicLeadRateLimit(db, `client:${clientHash}`, windowStart, updatedAt);
  if (clientAttempts > PUBLIC_LEAD_CLIENT_LIMIT) return { allowed: false, retryAfter, scope: 'client' };
  return { allowed: true, retryAfter, scope: '' };
};

export const createLeadHandlers = ({
  readObservedTelegramChats,
  ensureSchema,
  readSnapshot,
  resolveTelegramConnection,
  telegramSend,
  deepLink,
}) => {
  const telegramOrigin = (env) => clean(env.APP_PUBLIC_URL, 500) || 'https://stroios-work-2026.ozolin.chatgpt.site';

  const inbox = async (request, env) => {
    if (!env.DB) return json({ ok: false, error: 'storage_unavailable' }, 503);
    await ensureSchema(env.DB);
    if(new URL(request.url).searchParams.get('destination')==='telegram'){
      try { return await configureLeadChat(request,env,authenticatedIdentity(request,env),readSnapshot,readObservedTelegramChats); }
      catch {return json({ok:false,error:'chat_unavailable'},503);}
    }
    if (request.method === 'GET') {
      const projectId = clean(new URL(request.url).searchParams.get('projectId'), 100);
      if (!validProjectId(projectId)) return json({ ok: false, error: 'invalid_project' }, 422);
      try {
        const snapshot = await readSnapshot(env.DB, projectId);
        const identity = projectId === PUBLIC_LEAD_PROJECT_ID
          ? authenticatedIdentity(request, env)
          : snapshot ? projectIdentity(request, env, snapshot.state) : null;
        let salesAccess = false;
        if (projectId === PUBLIC_LEAD_PROJECT_ID && identity && !identity.isOwner && env.AUTH_ROSTER_MODE === 'local_password') {
          salesAccess = (await readProjectDirectory(request, env)).some(row => {
            try { return projectIdentity(request, env, JSON.parse(row.state_json))?.role === 'sales'; }
            catch { return false; }
          });
        }
        if (!identity || (projectId === PUBLIC_LEAD_PROJECT_ID ? !identity.isOwner && !salesAccess : identity.role !== 'management')) {
          return json({ ok: false, error: 'project_access_denied' }, 403);
        }
        const result = await env.DB.prepare(`SELECT i.id, i.project_id, i.created_at, i.name, i.phone, i.email, i.source, i.message, i.status, c.entered_at FROM lead_inbox i LEFT JOIN lead_status_clock c ON c.lead_id = i.id WHERE i.project_id = ? ORDER BY i.created_at DESC`).bind(projectId).all();
        const leads = result?.results ?? [];
        // Owner and sales may see the shared website inbox. Return references, never other projects' private notes.
        if (projectId === PUBLIC_LEAD_PROJECT_ID && new URL(request.url).searchParams.get('links') === '1') {
          const ids = new Set(leads.map(row => row.id));
          const links = [];
          const projects = await env.DB.prepare('SELECT project_id, state_json FROM project_state ORDER BY project_id').all();
          for (const row of projects.results ?? []) {
            const state = JSON.parse(row.state_json);
            if (state.project?.id !== row.project_id || !Array.isArray(state.leads)) continue;
            if (!identity.isOwner && !['sales','management'].includes(projectIdentity(request, env, state)?.role)) continue;
            for (const lead of state.leads) if (ids.has(lead.id)) links.push({ id:lead.id, project:row.project_id,
              title:state.project.name || state.project.code || row.project_id, linked:!!lead.projectId || state.project.lifecycle?.sourceLeadId === lead.id });
          }
          return json({ ok:true, leads, links });
        }
        return json({ ok: true, leads });
      } catch {
        return json({ ok: false, error: 'storage_error' }, 500);
      }
    }
    let payload;
    try {
      payload = await readJsonBodyLimited(request, MAX_JSON_BODY_BYTES);
    } catch (error) {
      return json({ ok: false, error: error?.message === 'payload_too_large' ? 'payload_too_large' : 'invalid_json' }, error?.message === 'payload_too_large' ? 413 : 400);
    }
    const projectId = clean(payload?.projectId, 100);
    const name = clean(payload?.name, 120);
    const phone = clean(payload?.phone, 60);
    const email = clean(payload?.email, 240);
    const source = clean(payload?.source, 40) || 'website';
    const message = clean(payload?.message, 1000);
    if (!validProjectId(projectId) || !name || !phone) return json({ ok: false, error: 'invalid_lead' }, 422);
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    try {
      const snapshot = await readSnapshot(env.DB, projectId);
      const identity = snapshot ? projectIdentity(request, env, snapshot.state) : null;
      if (!identity || identity.role !== 'management') return json({ ok: false, error: 'project_access_denied' }, 403);
      await env.DB.prepare(`INSERT INTO lead_inbox (id, project_id, created_at, name, phone, email, source, message, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new')`).bind(id, projectId, createdAt, name, phone, email || null, source, message || null).run();
      return json({ ok: true, lead: { id, projectId, createdAt, name, phone, email, source, message, status: 'new' } }, 201);
    } catch {
      return json({ ok: false, error: 'storage_error' }, 500);
    }
  };

  const publicLead = async (request, env) => {
    const origin = clean(request.headers.get('origin'), 500);
    if (!PUBLIC_LEAD_ORIGINS.has(origin)) return json({ ok: false, error: 'forbidden_origin' }, 403);
    if (request.method === 'OPTIONS') return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '86400',
        'Vary': 'Origin',
      },
    });
    if (request.method !== 'POST') return publicLeadResponse({ ok: false, error: 'method_not_allowed' }, 405, origin);
    if (!env.DB) return publicLeadResponse({ ok: false, error: 'storage_unavailable' }, 503, origin);

    let payload;
    try {
      payload = await readJsonBodyLimited(request, PUBLIC_LEAD_BODY_LIMIT);
    } catch (error) {
      return publicLeadResponse(
        { ok: false, error: error?.message === 'payload_too_large' ? 'payload_too_large' : 'invalid_json' },
        error?.message === 'payload_too_large' ? 413 : 400,
        origin,
      );
    }

    const name = clean(payload?.name, 120);
    const phone = clean(payload?.phone, 60);
    const email = clean(payload?.email, 240);
    const source = clean(payload?.source, 40) || 'website';
    const message = clean(payload?.message, 1000);
    const trap = clean(payload?.company, 120);
    if (trap) return publicLeadResponse({ ok: true }, 202, origin);
    if (!name || phone.replace(/\D/g, '').length < 10 || (email && !/^\S+@\S+\.\S+$/.test(email))) {
      return publicLeadResponse({ ok: false, error: 'invalid_lead' }, 422, origin);
    }

    try {
      await ensureSchema(env.DB);
      const clientAddress = clean(
        request.headers.get('oai-client-ip') || request.headers.get('cf-connecting-ip'),
        200,
      ) || 'unknown';
      const rateLimit = await claimPublicLeadRateLimit(env.DB, clientAddress);
      if (!rateLimit.allowed) {
        return publicLeadResponse(
          { ok: false, error: 'rate_limit_exceeded' },
          429,
          origin,
          { 'Retry-After': String(rateLimit.retryAfter) },
        );
      }
    } catch {
      return publicLeadResponse({ ok: false, error: 'storage_error' }, 500, origin);
    }

    try {
      const duplicateAfter = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const duplicate = await env.DB.prepare(`
        SELECT id FROM lead_inbox
        WHERE project_id = ? AND phone = ? AND created_at >= ?
        LIMIT 1
      `).bind(PUBLIC_LEAD_PROJECT_ID, phone, duplicateAfter).first();
      if (duplicate?.id) return publicLeadResponse({ ok: true, duplicate: true }, 200, origin);

      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const insert = env.DB.prepare(`
        INSERT INTO lead_inbox (id, project_id, created_at, name, phone, email, source, message, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new')
      `).bind(id, PUBLIC_LEAD_PROJECT_ID, createdAt, name, phone, email || null, source, message || null);
      const dedicated = readObservedTelegramChats ? await savedLeadChat(env.DB,readSnapshot) : null;
          const details = [
            '🏠 Новая заявка с ikioma.ru',
            `Имя: ${name}`,
            `Телефон: ${phone}`,
            email ? `Email: ${email}` : '',
            `Источник: ${source}`,
            message ? `Комментарий: ${message}` : '',
            `Открыть воронку: ${deepLink(telegramOrigin(env), PUBLIC_LEAD_PROJECT_ID, 'marketing', id)}`,
          ].filter(Boolean).join('\n');
      const deliveryId = 'website-lead-'+id;
      if (dedicated) {
        const queued = prepareTelegramMessage(env.DB, dedicated.id, details, {}, deliveryId);
        await env.DB.batch([insert, queued.statement]);
      } else {
        await insert.run();
      }
      let telegramNotified = false;
      try {
        if (dedicated && env.TELEGRAM_BOT_TOKEN) {
          const pending = await env.DB.prepare('SELECT * FROM telegram_outbox WHERE id = ?').bind(deliveryId).first();
          telegramNotified = pending?.status === 'sent' || await deliverTelegramOutbox(env,pending);
        } else if (!dedicated && env.TELEGRAM_BOT_TOKEN) {
          const connection = await resolveTelegramConnection(env, { discover:false });
          if (connection.chat?.id) {
            const notification = await telegramSend(env.TELEGRAM_BOT_TOKEN, connection.chat.id, details, { timeoutMs: 3_000 });
            telegramNotified = notification.ok;
          }
        }
      } catch {
        // The committed outbox entry remains available to the delivery worker.
        telegramNotified = false;
      }
      return publicLeadResponse({ ok: true, leadId: id, telegramNotified }, 201, origin);
    } catch {
      return publicLeadResponse({ ok: false, error: 'storage_error' }, 500, origin);
    }
  };

  return { inbox, publicLead };
};
