import { authenticatedIdentity, projectIdentity, readProjectDirectory } from '../access-control.js';
import { json } from '../lib/http.js';

export const createSessionHandler = ({ ensureSchema }) => {
  const findIdentityAcrossProjects = async (request, env) => {
    const authenticated = authenticatedIdentity(request, env);
    if (!authenticated) return null;
    if (authenticated.isOwner) return { ...authenticated, id: 'owner', role: 'management', status: 'active', projectAccess: [] };
    if (!env.DB) return null;
    await ensureSchema(env.DB);
    const rows = await readProjectDirectory(request, env);
    const projectAccess = [];
    let first = null;
    for (const row of rows) {
      try {
        const state = JSON.parse(row.state_json);
        const identity = projectIdentity(request, env, state);
        if (identity && state.project?.id === row.project_id && !String(row.project_id).startsWith('__')) {
          first ??= identity;
          projectAccess.push({ projectId: row.project_id, userId: identity.id, role: identity.role });
        }
      } catch {
        // Повреждённый снимок не должен раскрывать содержимое или ломать остальные membership.
      }
    }
    return first ? { ...first, projectAccess } : null;
  };

  return async (request, env) => {
    try {
      const identity = await findIdentityAcrossProjects(request, env);
      if (!identity) return json({ ok: false, error: 'access_not_assigned' }, 403);
      return json({
        ok: true,
        user: {
          id: identity.id,
          email: identity.email,
          name: identity.name,
          role: identity.role,
          isOwner: identity.isOwner,
          projectAccess: identity.projectAccess,
        },
      });
    } catch {
      return json({ ok: false, error: 'session_unavailable' }, 503);
    }
  };
};
