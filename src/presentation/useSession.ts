import { useEffect, useState } from 'react';
import type { AuthenticatedUser, UserRole } from '../entities/index';
import { requestApi } from '../infrastructure/api-http';
import { clearProjectCache } from '../infrastructure/project-cache';

export function useSession() {
  const [session, setSession] = useState<AuthenticatedUser | null>(null);
  const [role, setRole] = useState<UserRole>('client');
  const [sessionError, setSessionError] = useState('');
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let active = true, busy = false, recovering = false, delay = 2000;
    let timer: number | undefined;
    const connect = () => {
      if (!active || busy) return;
      busy = true;
      window.clearTimeout(timer);
      let temporary = true;
      void requestApi('/api/session', { headers: { Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout?.(15000) })
      .then(async (response) => {
        temporary = response.status >= 500 || response.status === 408;
        const body = await response.json() as { user?: AuthenticatedUser; error?: string };
        if (!response.ok || !body.user) throw new Error(body.error ?? 'session_unavailable');
        if (!active) return;
        recovering = false;
        setSessionError('');
        setUnavailable(false);
        setSession(body.user);
        setRole(body.user.role);
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (import.meta.env.DEV) {
          setSession({
            id: 'owner',
            email: 'vitaliyozolin@gmail.com',
            name: 'Виталий Озолин',
            role: 'management',
            isOwner: true,
          });
          setRole('management');
          return;
        }
        recovering = temporary;
        setUnavailable(temporary);
        if (temporary) {
          setSessionError('Не удалось связаться с сервером. Повторим подключение автоматически.');
          timer = window.setTimeout(connect, delay);
          delay = Math.min(30000, delay * 2);
          return;
        }
        setSessionError(error instanceof Error && error.message === 'access_not_assigned'
          ? 'Ваш аккаунт разрешён на сайте, но роль в проекте ещё не назначена.'
          : 'Не удалось подтвердить рабочий доступ. Обновите страницу или обратитесь к владельцу.');
      }).finally(() => { busy = false; });
    };
    const resume = () => { if (recovering) connect(); };
    window.addEventListener('online', resume);
    connect();
    return () => {
      active = false;
      window.clearTimeout(timer);
      window.removeEventListener('online', resume);
    };
  }, []);

  useEffect(() => {
    if (!session) return undefined;
    const verifySession = async () => {
      try {
        const response = await requestApi('/api/session', { headers: { Accept: 'application/json' }, cache: 'no-store' });
        if (response.ok) {
          const body = await response.json() as { user?: AuthenticatedUser };
          if (body.user) {
            const updated = body.user;
            setSession(current => {
              if (!current) return updated;
              // Project grants may change while a session remains valid. Do not
              // reset a working session merely because directory order changed.
              const key = (user: AuthenticatedUser) => JSON.stringify((user.projectAccess ?? []).slice().sort((a,b) => a.projectId.localeCompare(b.projectId)));
              return key(current) === key(updated) && current.id === updated.id && current.name === updated.name ? current : updated;
            });
          }
          return;
        }
        if (response.status !== 401 && response.status !== 403) return;
      } catch {
        return;
      }
      await clearProjectCache();
      window.location.assign('/login');
    };
    const verifyVisibleSession = () => {
      if (document.visibilityState === 'visible') void verifySession();
    };
    const timer = window.setInterval(() => void verifySession(), 30_000);
    window.addEventListener('focus', verifyVisibleSession);
    window.addEventListener('pageshow', verifyVisibleSession);
    document.addEventListener('visibilitychange', verifyVisibleSession);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', verifyVisibleSession);
      window.removeEventListener('pageshow', verifyVisibleSession);
      document.removeEventListener('visibilitychange', verifyVisibleSession);
    };
  }, [session]);

  return { session, role, sessionError, unavailable };
}
