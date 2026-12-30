import { displayCode } from './domain/task-coverage.js';
import { useAgencyAccess } from './presentation/useAgencyAccess';
import { ChartColumn } from 'lucide-react';
import { fundingAlerts } from './domain/finance-calendar';
import { useScheduleToday } from './components/ProjectScheduleDates';
import { projectDisplayName } from './domain/project-naming.js';
import { useSession } from './presentation/useSession';
import { useWorkspaceProject } from './presentation/useWorkspaceProject';
import { CreateProjectDialog } from './presentation/CreateProjectDialog';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { EntryHelp } from './components/EntryHelp';
import { WorkspacePages } from './presentation/WorkspacePages';
import {
  AlertTriangle,
  Bell,
  BookOpen,
  CalendarRange,
  ClipboardList,
  ChevronDown,
  Cloud,
  CloudOff,
  House,
  FolderKanban,
  LayoutDashboard,
  ListTodo,
  LoaderCircle,
  Menu,
  Megaphone,
  PackageSearch,
  PanelLeftClose,
  Plus,
  RefreshCw,
  LogOut,
  Settings2,
  ShieldCheck,
  UserRound,
  UsersRound,
  WalletCards,
  X,
} from 'lucide-react';
import { AppInstall } from './components/AppInstall';
import { HelpCenter } from './components/HelpCenter';
import { QuestionRegistry } from './components/QuestionRegistry';
import { Modal, StatusBadge } from './components/Ui';
import type { UserRole } from './entities/index';
import { allowedPages, pageForRole, pageLabels, workspacePath, type PageId } from './presentation/navigation';
import type { SyncPhase } from './useProjectState';
import { isTaskOverdue, projectProgressTotals } from './domain/index';

const roleLabels: Record<UserRole, string> = {
  management: 'Управление', sales: 'Воронка и клиенты', coordinator: 'Задачи и ввод финансов',
  foreman: 'Прораб',
  client: 'Клиент',
};

const fullNavigation: Array<{ id: PageId; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Главная', icon: LayoutDashboard },
  { id: 'project', label: 'Карточка проекта', icon: FolderKanban },
  { id: 'customers', label: 'Заказчики и заказы', icon: UsersRound },
  { id: 'all-tasks', label: 'Все задачи', icon: ListTodo },
  { id: 'tasks', label: 'Задачи проекта', icon: ListTodo },
  { id: 'brand-tasks', label: 'Общие задачи', icon: ClipboardList },
  { id: 'marketing', label: 'Клиенты и воронка', icon: Megaphone },
  { id: 'agency', label: 'Маркетинг', icon: ChartColumn },
  { id: 'finance', label: 'Финансы', icon: WalletCards },
  { id: 'schedule', label: 'График строительства', icon: CalendarRange },
  { id: 'procurement', label: 'Снабжение', icon: PackageSearch },
  { id: 'counterparties', label: 'Подрядчики и поставщики', icon: UsersRound },
  { id: 'quality', label: 'Качество', icon: ShieldCheck },
  { id: 'land', label: 'Банк земли', icon: House },
  { id: 'client', label: 'Кабинет клиента', icon: UserRound },
];

const syncLabels: Record<SyncPhase, string> = {
  loading: 'Подключаем базу',
  saved: 'Сохранено',
  saving: 'Сохраняем',
  offline: 'Нет синхронизации',
  conflict: 'Есть конфликт',
};

const shortTime = (value?: string) => {
  if (!value) return 'облачное хранение';
  return new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' }).format(new Date(value));
};

const initials = (name: string) => name.split(/\s+/).filter(Boolean).map((part) => part[0]).slice(0, 2).join('').toLocaleUpperCase('ru');

function App({offerTraining=false}:{offerTraining?:boolean} = {}) {
  const [trainingInvite,setTrainingInvite] = useState(offerTraining);
  const [trainingOpen,setTrainingOpen] = useState(false);
  const showTraining = () => {
    setProfileOpen(false);
    setTrainingInvite(false);
    setTrainingOpen(true);
  };
  const todayKey = useScheduleToday();
  const location = useLocation();
  const changeLocation = useNavigate();
  const { session: accountSession, role: defaultRole, sessionError, unavailable } = useSession();
  const { state, updateState, sync, localCache, conflict, retry, useServerVersion, keepLocalVersion, applyServerSnapshot, reconcileServerSnapshot, projects, refreshAccess, createProject, route, page, role, projectSession: session, targetRole } = useWorkspaceProject(accountSession, defaultRole);
  const focusEntityId = route.entityId;
  const [mobileMenu, setMobileMenu] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [guideOpen,setGuideOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);
  const [questionsOpen, setQuestionsOpen] = useState<boolean | "support">(false);
  const [projectOpen, setProjectOpen] = useState(false);
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [newOrderCustomerId, setNewOrderCustomerId] = useState<string | undefined>();

  useEffect(() => {
    setMobileMenu(false);
    setProfileOpen(false);
    document.title = `${pageLabels[page]} · ИКИОМА ОС`;
    document.getElementById('workspace-page')?.focus();
  }, [location.key, page]);

  useEffect(() => {
    const menu = profileRef.current;
    if (!profileOpen || !menu) return;
    const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    items[0]?.focus();
    const dismissOutside = (event: Event) => {
      if (event.target instanceof Node && !menu.contains(event.target)) setProfileOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      const current = items.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key === 'Escape') {
        setProfileOpen(false);
        menu.querySelector<HTMLButtonElement>('[aria-haspopup]')?.focus();
      } else if (items.length && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        const index = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
          : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items[index].focus();
      } else return;
      event.preventDefault();
    };
    menu.addEventListener('keydown', handleKey);
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('focusin', dismissOutside);
    return () => {
      menu.removeEventListener('keydown', handleKey);
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('focusin', dismissOutside);
    };
  }, [profileOpen]);

  const reader=useAgencyAccess(role==='management' && !session?.isOwner ? session?.email : undefined);
  const canReadAgency=Boolean(session?.isOwner || reader);
  const navigation = useMemo(() => {
    if (role === 'sales' || role === 'coordinator') return fullNavigation.filter(item=>allowedPages(role).includes(item.id));
    if (role === 'client') return fullNavigation.filter((item) => item.id === 'client');
    if (role === 'foreman') return fullNavigation.filter((item) => ['overview', 'project', 'tasks', 'brand-tasks', 'all-tasks', 'schedule', 'procurement', 'quality'].includes(item.id));
    return fullNavigation.filter((item) => item.id !== 'settings' && item.id !== 'client').filter(item=>item.id !== 'agency' || canReadAgency);
  }, [role,canReadAgency]);

  const funding = useMemo(() => fundingAlerts(state, todayKey, role), [state, todayKey, role]);
  const notificationCount = useMemo(() => {
    const overdue = role === 'client' ? 0 : state.tasks.filter((task) => isTaskOverdue(task, todayKey)).length;
    const quality = state.checkpoints.filter((item) => item.status === 'rework').length;
    const supply = role === 'client' ? 0 : state.procurement.filter((item) => item.risk).length;
    const schedule = role === 'client' ? 0 : state.stages.filter((item) => ['blocked', 'rework', 'awaiting_inspection'].includes(item.status)).length;
    const leads = role === 'management' ? state.leads.filter((item) => item.stage === 'new').length : 0;
    return funding.length + overdue + quality + supply + schedule + leads;
  }, [funding.length, role, state.checkpoints, state.leads, state.procurement, state.stages, state.tasks, todayKey]);

  const navigate = (nextPage: PageId, entityId?: string) => {
    setProfileOpen(false);
    setMobileMenu(false);
    if (allowedPages(role).includes(nextPage)) {
      void changeLocation(workspacePath(state.project.id, nextPage, entityId));
    }
  };


  if (!session) {
    return <div className="session-gate"><span><ShieldCheck size={28} /></span><h1>{unavailable ? 'Нет связи с сервером' : sessionError ? 'Доступ не назначен' : 'Проверяем рабочий доступ'}</h1><p>{sessionError || 'ИКИОМА ОС определяет ваш аккаунт и роль в проектах.'}</p>{sessionError && <button type="button" className="button button--primary" onClick={() => window.location.reload()}>Повторить</button>}</div>;
  }

  if (!projects.some(project => project.id === state.project.id)) {
    const loading = sync.phase === 'loading' || sync.phase === 'saving';
    return <div className="session-gate" role="status"><span><House size={28} /></span>
      <h1>{loading ? 'Открываем проекты' : 'Не удалось открыть рабочий проект'}</h1>
      <p>{loading ? 'Загружаем доступные объекты.' : sync.message}</p>
      {!loading && <button type="button" className="button button--primary" onClick={retry}>Повторить</button>}
    </div>;
  }

  return (
    <div className={`app-shell ${page === 'overview' ? 'app-shell--overview' : ''} ${sidebarCollapsed ? 'app-shell--collapsed' : ''}`}>
      {mobileMenu && <button className="mobile-scrim" type="button" aria-label="Закрыть меню" onClick={() => setMobileMenu(false)} />}
      <aside className={`sidebar ${mobileMenu ? 'sidebar--open' : ''}`}>
        <div className="sidebar__brand">
          <span className="brand-mark" aria-hidden="true"><img src="/brand/ikioma-mark-20261019.png" alt="" width="27" height="32" /></span>
          <span className="brand-copy"><strong>ИКИОМА <span>ОС</span></strong></span>
          <button type="button" className="sidebar__mobile-close" onClick={() => setMobileMenu(false)} aria-label="Закрыть меню"><X size={19} /></button>
        </div>

        <button className="project-switcher" data-tour="project-switcher" type="button" onClick={() => { setProjectOpen(true); void refreshAccess(); }}>
          <span className="project-switcher__icon"><House size={19} /></span>
           {page==='all-tasks'||page==='brand-tasks' ? <span><small>ИКИОМА</small><strong>{page==='all-tasks'?'Все проекты':'Общие задачи'}</strong></span> : <span><small>{displayCode(state.project)}</small><strong>{projectDisplayName(state.project, projects)}</strong>
            {role!=='sales' && state.project.status !== 'workspace' && <small className="project-switcher__progress" title="Выполнение внесённых этапов и задач ППР, не готовность всего дома">ППР · {state.stages.length ? `${projectProgressTotals(state).physical}%` : '—'}</small>}
          </span>}
          <ChevronDown size={15} />
        </button>

        <nav className="sidebar__nav" aria-label="Основная навигация">
          <small className="sidebar__label">{role === 'client' ? 'Мой дом' : 'Проект'}</small>
          {navigation.map((item) => {
            const Icon = item.icon;
            return (
              <Link to={item.id === 'brand-tasks' ? '/brand-tasks' : workspacePath(state.project.id, item.id)} key={item.id} data-tour={`nav-${item.id}`} className={page === item.id ? 'active' : ''} aria-current={page === item.id ? 'page' : undefined} title={item.label}>
                <Icon size={19} strokeWidth={1.6} /><span>{item.label}</span>
                {item.id === 'quality' && state.checkpoints.some((checkpoint) => checkpoint.status === 'rework') && <i className="nav-alert" />}
                {item.id === 'tasks' && state.tasks.some((task) => isTaskOverdue(task, todayKey)) && <i className="nav-alert" />}
              </Link>
            );
          })}
        </nav>

        {role === 'management' && <div className="sidebar__footer"><Link to={workspacePath(state.project.id, 'settings')} data-tour="nav-settings" title="Настройки" className={page === 'settings' ? 'active' : ''} aria-current={page === 'settings' ? 'page' : undefined}><Settings2 size={18} /><span>Настройки</span></Link></div>}
        <AppInstall />
        <button type="button" className="sidebar-toggle" onClick={() => setSidebarCollapsed((value) => !value)} aria-label={sidebarCollapsed ? 'Развернуть меню' : 'Свернуть меню'} aria-expanded={!sidebarCollapsed} title={sidebarCollapsed ? 'Развернуть меню' : 'Свернуть меню'}><PanelLeftClose size={18} strokeWidth={1.6} /><span>Свернуть меню</span></button>
      </aside>

      <div className="app-main">
        <header className="topbar">
          <div className="topbar__left">
            <button type="button" className="mobile-menu-button" onClick={() => setMobileMenu(true)} aria-label="Открыть меню"><Menu size={21} /></button>
            <div className="mobile-app-title"><img src="/brand/ikioma-mark-20261019.png" alt="" width="20" height="24" /><span><strong>ИКИОМА</strong><small>{pageLabels[page]}</small></span></div>
            <div className="breadcrumbs"><span>{page === 'brand-tasks' || page === 'all-tasks' ? 'ИКИОМА' : displayCode(state.project)}</span><i>/</i><strong>{pageLabels[page]}</strong></div>
          </div>
          <div className="topbar__right">
            <button
              type="button"
              className={`sync-chip sync-chip--${sync.phase}`}
              onClick={sync.phase === 'offline' ? retry : undefined}
              aria-label={sync.message ?? syncLabels[sync.phase]}
              title={sync.message ?? `${syncLabels[sync.phase]} · ревизия ${sync.revision}`}
            >
              {sync.phase === 'loading' || sync.phase === 'saving'
                ? <LoaderCircle className="spin" size={17} />
                : sync.phase === 'offline'
                  ? <CloudOff size={17} />
                  : sync.phase === 'conflict'
                    ? <AlertTriangle size={17} />
                    : <Cloud size={17} />}
              <span><strong>{syncLabels[sync.phase]}</strong><small>{sync.phase === 'offline' ? 'нажмите повторить' : `рев. ${sync.revision} · ${shortTime(sync.updatedAt)}`}</small></span>
              {sync.phase === 'offline' && <RefreshCw size={14} />}
            </button>
            {localCache.phase === 'failed' && (
              <div className="local-cache-alert" role="status" aria-live="assertive" title={localCache.message}>
                <AlertTriangle size={16} />
                <span><strong>Локальная копия не сохранена</strong><small>{sync.phase === 'offline' ? 'не закрывайте вкладку' : 'серверная копия работает'}</small></span>
              </div>
            )}
            <button type="button" className="notification-button" aria-label={`Уведомления: ${notificationCount}`} onClick={() => setNotificationsOpen(true)}><Bell size={19} />{notificationCount > 0 && <i />}</button>
            <div className="profile-menu" ref={profileRef}>
              <button type="button" className="user-chip" data-tour="profile-menu" aria-haspopup="menu" aria-expanded={profileOpen} onClick={() => setProfileOpen((value) => !value)}>
                <span>{initials(session.name)}</span><div><strong>{session.name}</strong><small>{session.email}</small></div><ChevronDown size={15} />
              </button>
              {profileOpen && <div className="profile-menu__dropdown" role="menu">
                <div><strong>{session.name}</strong><small>{session.email}</small><small>Роль в проекте — {roleLabels[role]}</small></div>
                {role !== 'client' && <button type="button" role="menuitem" onClick={showTraining}><BookOpen size={17}/> Обучение</button>}
                {(role==='management'||role==='foreman') && <button type="button" role="menuitem" onClick={()=>{setProfileOpen(false);setGuideOpen(true)}}><BookOpen size={17}/>Как внести данные</button>}
                {role === 'management' && <button type="button" role="menuitem" onClick={() => navigate('settings')}><Settings2 size={17} /> Настройки</button>}
                <form action="/api/auth/logout" method="post"><button type="submit" role="menuitem"><LogOut size={17} /> Выйти из аккаунта</button></form>
              </div>}
            </div>
          </div>
        </header>
        {sync.phase === 'offline' && !conflict && (
          <section className="sync-conflict" role="alert">
            <span><AlertTriangle size={20} /></span>
            <div>
              <strong>Синхронизация приостановлена</strong>
              <p>{sync.message}</p>
              {localCache.phase === 'failed' && <p>Не закрывайте вкладку. {localCache.message}</p>}
            </div>
            <div className="sync-conflict__actions">
              <button type="button" className="button button--secondary" onClick={retry}>Повторить</button>
            </div>
          </section>
        )}
        {localCache.deferred > 0 && <section className="sync-conflict" role="alert">
          <span><AlertTriangle size={20} /></span>
          <div><strong>Есть другие черновики этого проекта · {localCache.deferred}</strong>
            <p>{conflict ? 'Показан один из черновиков. Выбор серверной версии отменит показанные правки. Остальные черновики хранятся отдельно.' : 'После завершения синхронизации обновите страницу для проверки следующего черновика.'}</p>
          </div>
        </section>}
        {conflict && (
          <section className="sync-conflict" role="alert">
            <span><AlertTriangle size={20} /></span>
            <div>
              <strong>{localCache.deferred ? 'Сверьте текущий черновик с сервером' : 'Версии проекта различаются'}</strong>
              <p>Серверная версия: рев. {conflict.revision}, {conflict.updatedBy}, {shortTime(conflict.updatedAt)}. Выберите, какую версию оставить.</p>
            </div>
            <div className="sync-conflict__actions">
              <button type="button" className="button button--secondary" onClick={useServerVersion}>Загрузить серверную</button>
              <button type="button" className="button button--primary" onClick={keepLocalVersion}>Оставить мою</button>
            </div>
          </section>
        )}
        <main className="page-container" id="workspace-page" tabIndex={-1}>
          {!route.valid ? <div className="task-empty" role="alert"><strong>Раздел не найден</strong><button type="button" className="button button--primary" onClick={() => navigate(allowedPages(role)[0])}>На главную</button></div>
            : route.projectId && route.projectId !== state.project.id ? <div className="task-empty" role="status" aria-live="polite">
              <strong>{sync.phase === 'saving' ? 'Сохраняем изменения перед переходом…'
                : sync.phase === 'conflict' ? 'Сначала разрешите конфликт версий'
                : sync.phase === 'offline' ? 'Переход приостановлен'
                : 'Загружаем проект…'}</strong>
              {(sync.phase === 'offline' || sync.phase === 'conflict') &&
                <button type="button" className="button button--primary" onClick={() => navigate(allowedPages(role)[0])}>К текущему проекту</button>}
            </div>
            : !allowedPages(role).includes(page) ? <div role="status">Открываем доступный раздел…</div>
            : location.pathname === '/' ? <div role="status">Открываем раздел…</div>
            : <WorkspacePages canReadAgency={canReadAgency} key={`${state.project.id}:${page}`} state={state} session={session} role={role} focusEntityId={focusEntityId} updateState={updateState} navigate={navigate} applyServerSnapshot={applyServerSnapshot} reconcileServerSnapshot={reconcileServerSnapshot} openQuestions={() => setQuestionsOpen(true)} openProjects={() => { if (state.project.status !== 'workspace') { setProjectOpen(true); void refreshAccess(); return; } if (session.isOwner) { setNewOrderCustomerId(undefined); setCreateProjectOpen(true); } }} openProject={(projectId, targetPage = 'customers') => { if (session.isOwner || projects.some(project => project.id === projectId)) void changeLocation(workspacePath(projectId, pageForRole(targetRole(projectId), targetPage))); }} createOrder={customerId => { if (session.isOwner) { setNewOrderCustomerId(customerId); setCreateProjectOpen(true); } }} syncPhase={sync.phase} />}
        </main>
      </div>

      <nav className="mobile-bottom-nav" aria-label="Разделы приложения">
        {(role === 'management' ? ['overview','project','schedule','finance','all-tasks'].flatMap(id=>navigation.filter(item=>item.id===id)) : navigation.slice(0,4)).map((item) => {
          const Icon = item.icon;
          return <Link to={item.id === 'brand-tasks' ? '/brand-tasks' : workspacePath(state.project.id, item.id)} key={item.id} className={page === item.id ? 'active' : ''} aria-current={page === item.id ? 'page' : undefined}><Icon size={20} /><span>{item.id==='all-tasks'?'Задачи':item.id==='schedule'?'ППР':item.id==='project'?'Проект':item.label.split(' ')[0]}</span></Link>;
        })}
      </nav>

      {guideOpen && (role==='management'||role==='foreman') && <EntryHelp role={role} current={page} project={displayCode(state.project)+' · '+projectDisplayName(state.project,projects)} close={()=>setGuideOpen(false)} go={navigate}/>}
      {trainingInvite && role !== 'client' && <Modal title="Познакомиться с ИКИОМА ОС?" onClose={()=>setTrainingInvite(false)}>
        <p>Покажем, с чего начать работу. Вернуться к обучению можно в меню профиля.</p>
        <div className="modal__actions">
          <button type="button" className="button button--secondary" onClick={()=>setTrainingInvite(false)}>Пропустить</button>
          <button type="button" className="button button--primary" onClick={showTraining}>Начать обучение</button>
        </div>
      </Modal>}
      {trainingOpen && role !== 'management' && role !== 'client' && <Modal title="Обучение ИКИОМА ОС" onClose={()=>setTrainingOpen(false)}>
        {role === 'sales' ? <>
          <h3>Клиенты и воронка</h3><p>Откройте заявки сайта и проверьте, к какому объекту относится обращение. Если карточка уже есть, откройте её.</p>
          <p>После разговора укажите менеджера, следующий шаг и дату контакта. Обновите статус заявки.</p>
        </> : role === 'coordinator' ? <>
          <h3>Задачи</h3><p>В «Общие задачи» вносите дела бренда без привязки к дому. Для работ на объекте откройте «Задачи проекта».</p>
          <h3>Финансы</h3><p>Проверьте, есть ли платёж в реестре. Для новой записи выберите поступление или расход, укажите счёт, сумму, дату и назначение. Исправления проводит руководитель.</p>
        </> : <>
          <h3>Работы на объекте</h3><p>Проверьте объект и задачи на сегодня. Откройте этап в графике, отметьте результат и приложите нужные фотографии в разделе «Качество».</p>
          <button type="button" className="text-button" onClick={()=>{setTrainingOpen(false);setGuideOpen(true)}}>Как внести данные</button>
        </>}
        <div className="modal__actions"><button type="button" className="button button--primary" onClick={()=>setTrainingOpen(false)}>Готово</button></div>
      </Modal>}
      {role === 'management' && <HelpCenter
        open={trainingOpen}
        setOpen={setTrainingOpen}
        key={state.project.id}
        currentPage={page}
        pages={allowedPages(role)}
        onNavigate={navigate}
        onOpenQuestions={() => setQuestionsOpen("support")}
        onOpenProjects={() => setProjectOpen(true)}
        onCloseProjects={() => setProjectOpen(false)}
      />}

      {notificationsOpen && (
        <Modal title="Центр уведомлений" subtitle="Каждое событие открывает конкретную задачу, этап, закупку или карточку." onClose={() => setNotificationsOpen(false)}>
          <div className="notification-list">
            {funding.map(item => <button key={'ppr-' + item.id} type="button" onClick={() => { setNotificationsOpen(false); navigate('finance', 'funding-calendar'); }}>
              <span><CalendarRange size={18} /></span>
              <div><strong>{item.title}</strong><small>{item.detail}</small></div>
              <StatusBadge label={item.label} tone={item.days === null || item.days <= 1 ? 'danger' : item.days <= 7 ? 'warning' : 'blue'} />
            </button>)}
            {role !== 'client' && state.tasks.filter((task) => isTaskOverdue(task, todayKey)).map((task) => <button type="button" key={task.id} onClick={() => { setNotificationsOpen(false); navigate('tasks', task.id); }}><span><ListTodo size={18} /></span><div><strong>{task.title}</strong><small>{task.assigneeName} · срок {new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' }).format(new Date(task.dueDate))}</small></div><StatusBadge label="Просрочено" tone="danger" /></button>)}
            {state.checkpoints.filter((item) => item.status === 'rework').map((item) => <button type="button" key={item.id} onClick={() => { setNotificationsOpen(false); navigate('quality', item.id); }}><span><AlertTriangle size={18} /></span><div><strong>{item.title}</strong><small>Контроль качества · требуется доработка</small></div><StatusBadge label="Важно" tone="danger" /></button>)}
            {role !== 'client' && state.stages.filter((item) => ['blocked', 'rework', 'awaiting_inspection'].includes(item.status)).map((item) => <button type="button" key={item.id} onClick={() => { setNotificationsOpen(false); navigate('schedule', item.id); }}><span><CalendarRange size={18} /></span><div><strong>{item.name}</strong><small>{item.status === 'blocked' ? item.blocker ?? 'Этап заблокирован' : item.status === 'rework' ? 'Этап возвращён на доработку' : 'Этап ожидает приёмки'}</small></div><StatusBadge label={item.status === 'awaiting_inspection' ? 'Проверить' : 'График'} tone={item.status === 'awaiting_inspection' ? 'blue' : 'danger'} /></button>)}
            {role !== 'client' && state.procurement.filter((item) => item.risk).map((item) => <button type="button" key={item.id} onClick={() => { setNotificationsOpen(false); navigate('procurement', item.id); }}><span><PackageSearch size={18} /></span><div><strong>{item.item}</strong><small>{item.risk}</small></div><StatusBadge label="Риск" tone="warning" /></button>)}
            {role === 'management' && state.leads.filter((item) => item.stage === 'new').map((item) => <button type="button" key={item.id} onClick={() => { setNotificationsOpen(false); navigate('marketing', item.id); }}><span><Megaphone size={18} /></span><div><strong>Новая заявка: {item.name}</strong><small>{item.nextAction}</small></div><StatusBadge label="CRM" tone="blue" /></button>)}
            {notificationCount === 0 && <div className="task-empty"><Bell size={27} /><strong>Новых уведомлений нет</strong><p>События проекта появятся здесь и откроются сразу в нужной карточке.</p></div>}
          </div>
        </Modal>
      )}

      {projectOpen && (
        <Modal title="Проекты и заказы" subtitle="Откройте существующий заказ или создайте новый." onClose={() => setProjectOpen(false)}>
          {allowedPages(role).includes('project') && <button type="button" className="project-picker__open-card" onClick={() => { setProjectOpen(false); navigate('project'); }}><FolderKanban size={18} /><span><strong>Открыть карточку текущего проекта</strong><small>Реквизиты объекта, команда и документы</small></span></button>}
          <div className="project-picker__list" data-tour="project-list">{projects.map((project) => <button type="button" key={project.id} className={project.id === state.project.id ? 'project-picker__item project-picker__item--active' : 'project-picker__item'} onClick={() => { setProjectOpen(false); void changeLocation(workspacePath(project.id, pageForRole(targetRole(project.id), page==='all-tasks'||page==='brand-tasks'?'tasks':page))); }}><span><House size={20} /></span><div><small>{displayCode(project)}{project.id === state.project.id ? ' · активный проект' : ''}</small><strong>{projectDisplayName(project, projects)}</strong><p>{[project.model].filter(Boolean).join(' · ')}</p></div><StatusBadge label={project.id === state.project.id ? 'Выбран' : 'Открыть'} tone={project.id === state.project.id ? 'positive' : 'neutral'} /></button>)}</div>
          {session.isOwner && <button type="button" data-tour="new-project" className="project-picker__add" onClick={() => {
            setProjectOpen(false);
            setNewOrderCustomerId(undefined);
            setCreateProjectOpen(true);
          }}><Plus size={18} /> Новый заказ <small>черновик или шаблон строительства</small></button>}
        </Modal>
      )}

      {createProjectOpen && session.isOwner && <CreateProjectDialog nextCode={`H-${String(projects.filter(project => project.id !== 'workspace-initial').length + 1).padStart(3, '0')}`} initialCustomerId={newOrderCustomerId} state={state} actor={session.name} onClose={() => setCreateProjectOpen(false)} onCreate={async next => {
        try { await createProject(next); }
        catch (error) { const message = error instanceof Error ? error.message : ''; throw new Error(/[А-Яа-яЁё]/.test(message) ? message : 'Сервер не подтвердил создание заказа. Проверьте связь и повторите — запись не продублируется.'); }
        setCreateProjectOpen(false); setProjectOpen(false); void changeLocation(workspacePath(next.project.id, 'customers'));
      }} />}

      {role === 'management' && questionsOpen && <QuestionRegistry key={state.project.id} projectId={questionsOpen==="support"?undefined:state.project.id} currentPage={page} onClose={() => setQuestionsOpen(false)} />}
    </div>
  );
}

export default App;
