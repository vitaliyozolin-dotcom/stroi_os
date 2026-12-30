import { authenticatedIdentity, projectIdentity, readProjectDirectory } from '../access-control.js';
import { detectRasterImageType } from '../lib/validation.js';
import { json } from '../lib/http.js';

// Outside the project ID alphabet, so the project-only API cannot address this queue.
export const SUPPORT = '@support';

export async function supportAccess(request, env) {
  const account = authenticatedIdentity(request, env);
  if (!account) return null;
  if (account.isOwner) return { identity: { ...account, role: 'management' }, projects: null };
  const projects = [];
  let identity;
  for (const row of await readProjectDirectory(request, env)) {
    const state = JSON.parse(row.state_json);
    const user = projectIdentity(request, env, state);
    if (user?.role !== 'management' || state.project?.id !== row.project_id) continue;
    projects.push(row.project_id);
    identity = user;
  }
  return identity ? { identity, projects } : null;
}

function jpeg(data) {
  if (typeof data !== 'string' || data.length > 950000 || !data.startsWith('data:image/jpeg;base64,')) return null;
  try {
    const bytes = Uint8Array.from(atob(data.slice(23)), c => c.charCodeAt(0));
    return detectRasterImageType(bytes) === 'image/jpeg' && bytes.at(-2) === 255 && bytes.at(-1) === 217 ? bytes : null;
  } catch { return null; }
}

export async function readSupport(db, url, projects) {
  const image = url.searchParams.get('image');
  if (image) {
    const row = await db.prepare('SELECT data_url FROM support_images WHERE feedback_id = ?').bind(image).first();
    const bytes = jpeg(row?.data_url);
    if (!bytes) return json({error:'not_found'},404);
    return new Response(bytes, { headers: {
      'Content-Type':'image/jpeg', 'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'none'; sandbox"
    }});
  }
  const allowed = [SUPPORT, ...(projects ?? [])];
  const where = projects ? 'WHERE f.project_id IN (' + allowed.map(()=>'?').join(',') + ')' : '';
  const questions=url.searchParams.get('category')==='Вопрос';
  const category=questions?(where?' AND ':' WHERE ')+'f.category = ?':'';
  const offset = Math.max(0,parseInt(url.searchParams.get('offset'),10)||0);
  const {results} = await db.prepare(`
    SELECT f.id, f.created_at, f.created_by, f.page, f.category, f.title, f.details, f.status, i.feedback_id
    FROM developer_feedback f LEFT JOIN support_images i ON i.feedback_id = f.id
    ${where}${category} ORDER BY f.created_at DESC, f.id DESC LIMIT 51 OFFSET ?
  `).bind(...(projects ? allowed : []),...(questions?['Вопрос']:[]),offset).all();
  return json({ok:true,hasMore:results.length>50,items:results.slice(0,50).map(row=>({
    id:row.id, createdAt:row.created_at, createdBy:row.created_by, page:row.page,
    title:row.title, details:row.details, category:row.category, status:row.status, hasImage:!!row.feedback_id
  }))});
}

export async function saveSupport(db, insert, item, image) {
  if (image != null) {
    if (!jpeg(image)) return json({error:'invalid_image'},422);
    await db.batch([insert, db.prepare('INSERT INTO support_images (feedback_id, data_url) VALUES (?, ?)').bind(item.id,image)]);
  } else await insert.run();
  const {projectId, ...entry}=item;
  return json({ok:true,item:{...entry,hasImage:!!image}},201);
}
