export type PageId =
  | 'overview'
  | 'land'
  | 'all-tasks'
  | 'brand-tasks'
  | 'project'
  | 'tasks'
  | 'marketing'
  | 'agency'
  | 'counterparties'
  | 'customers'
  | 'finance'
  | 'schedule'
  | 'procurement'
  | 'quality'
  | 'client'
  | 'settings';

export const pageLabels: Record<PageId, string> = {
  overview: 'Главная', land: 'Банк земли', 'all-tasks': 'Все задачи', 'brand-tasks': 'Общие задачи', project: 'Карточка проекта', tasks: 'Задачи',
  agency: 'Маркетинг', marketing: 'Клиенты и воронка', counterparties: 'Подрядчики и поставщики',
  customers: 'Заказчики и заказы',
  finance: 'Финансы', schedule: 'График строительства', procurement: 'Снабжение',
  quality: 'Контроль качества', client: 'Кабинет клиента', settings: 'Настройки',
};

export const isPageId = (value: string | null): value is PageId =>
  value !== null && Object.hasOwn(pageLabels, value);

export const pageLabel = (page: string) => isPageId(page) ? pageLabels[page] : page;

export const allowedPages = (role: 'management' | 'foreman' | 'client' | 'sales' | 'coordinator'): PageId[] => {
  if (role === 'sales') return ['marketing'];
  if (role === 'coordinator') return ['tasks','brand-tasks','finance'];
  if (role === 'client') return ['client'];
  if (role === 'foreman') return ['overview', 'project', 'tasks', 'brand-tasks', 'all-tasks', 'schedule', 'procurement', 'quality'];
  return (Object.keys(pageLabels) as PageId[]).filter((page) => page !== 'client');
};

export const pageForRole = (role: Parameters<typeof allowedPages>[0], requested?: PageId | null): PageId =>
  requested && allowedPages(role).includes(requested) ? requested : allowedPages(role)[0];

export interface WorkspaceRoute {
  projectId: string | null;
  page: PageId | null;
  entityId: string | null;
  valid: boolean;
}

// Root query links remain supported for notifications and existing bookmarks.
export const readWorkspaceRoute = (pathname: string, search: string): WorkspaceRoute => {
  const params = new URLSearchParams(search);
  if (pathname === '/brand-tasks' || pathname === '/brand-tasks/') {
    return { projectId: null, page: 'brand-tasks', entityId: params.get('entity'), valid: true };
  }
  if (pathname === '/') {
    const page = params.get('page');
    return {
      projectId: params.get('projectId') === 'ikioma-sales' ? null : params.get('projectId'),
      page: isPageId(page) ? page : null,
      entityId: params.get('entity'),
      valid: (page === null || isPageId(page)) && (!params.get('projectId') || /^[a-zA-Z0-9._:-]{1,100}$/.test(params.get('projectId')!)),
    };
  }
  const match = /^\/projects\/([^/]+)\/([^/]+)\/?$/.exec(pathname);
  try {
    const projectId = match ? decodeURIComponent(match[1]) : '';
    const page = match ? match[2] : null;
    return {
      projectId: projectId || null,
      page: isPageId(page) ? page : null,
      entityId: params.get('entity'),
      valid: /^[a-zA-Z0-9._:-]{1,100}$/.test(projectId) && isPageId(page),
    };
  } catch {
    return { projectId: null, page: null, entityId: null, valid: false };
  }
};

export const workspacePath = (projectId: string, page: PageId, entityId?: string | null) =>
  `/projects/${encodeURIComponent(projectId)}/${page}${entityId ? `?entity=${encodeURIComponent(entityId)}` : ''}`;
