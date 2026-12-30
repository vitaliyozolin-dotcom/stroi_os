import { displayCode } from '../domain/task-coverage.js';
import { WorkCalendar } from '../components/WorkCalendar';
import { EntryCheck, normalized, useQuickEntry } from '../components/EntryCheck';
import { useScheduleToday } from '../components/ProjectScheduleDates';
import { Link, useLocation, useNavigate } from 'react-router';
import { useRef } from 'react';
import { planDays, planToday, taskBaselineDelay, taskBaselineEnd } from '../domain/construction/index.js';
import { planShiftLabel } from '../components/BaselinePanel';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronRight,
  CirclePause,
  ClipboardList,
  Clock3,
  History,
  Link2,
  Kanban,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  UserRound,
  UsersRound,
} from 'lucide-react';
import { isTaskClosed, isTaskOverdue } from '../domain/index';
import { createTaskUseCases, taskSnapshot } from '../application/tasks';
import { previewTaskSave, previewTaskStatus } from '../application/task-payment-preview';
import { TaskKanban } from '../components/TaskKanban';
import { SchedulePaymentImpact } from '../components/SchedulePaymentImpact';
import { useModuleRepository } from '../useModuleRepository';
import { createConstructionRepository } from '../infrastructure/module-project';
import { formatDate, formatDateTime } from '../presentation/formatting';
import { taskPriorityLabel, taskStatusLabel } from '../presentation/status-labels';
import { TaskCoverage } from '../components/TaskCoverage';
import { stageCoverage, type Coverage } from '../domain/task-coverage.js';
import { taskColumns, type TaskColumn } from '../presentation/task-board';
import type { StateChangeSink } from '../application';
import { runtimeIdGenerator, systemClock } from '../infrastructure/runtime';
import type {
  AppState,
  AuthenticatedUser,
  ProjectTask,
  TaskPriority,
  TaskStatus,
  UserRole,
} from '../entities/index';
import type { PageId } from '../presentation/navigation';
import { Field, MetricCard, Modal, SectionHeader, StatusBadge } from '../components/Ui';

type TaskScope = 'all' | 'mine' | 'today' | 'overdue' | 'review' | 'done' | 'unassigned' | 'undated';
type TaskView = 'calendar' | 'tasks' | 'kanban' | 'people';

const today = planToday;
const activeStatuses: TaskStatus[] = ['todo', 'in_progress', 'waiting', 'review'];
const priorityWeight: Record<TaskPriority, number> = { critical: 4, high: 3, normal: 2, low: 1 };
const roleLabels: Record<UserRole, string> = { management: 'Управление', sales: 'Воронка и клиенты', coordinator: 'Задачи и ввод финансов', foreman: 'Прораб', client: 'Клиент' };

const statusTone = (status: TaskStatus): 'neutral' | 'positive' | 'warning' | 'danger' | 'blue' => {
  if (status === 'done') return 'positive';
  if (status === 'in_progress' || status === 'review') return 'blue';
  if (status === 'waiting') return 'warning';
  if (status === 'canceled') return 'neutral';
  return 'neutral';
};

const priorityTone = (priority: TaskPriority): 'neutral' | 'warning' | 'danger' | 'blue' => {
  if (priority === 'critical') return 'danger';
  if (priority === 'high') return 'warning';
  if (priority === 'normal') return 'blue';
  return 'neutral';
};

const initials = (name: string) => name.split(/\s+/).filter(Boolean).map((part) => part[0]).slice(0, 2).join('').toUpperCase();

const lateDays = (dueDate: string) => Math.max(1, Math.ceil((new Date(`${today()}T12:00:00Z`).getTime() - new Date(`${dueDate}T12:00:00Z`).getTime()) / 86_400_000));

const emptyForm = (assigneeId = '') => ({
  title: '',
  description: '',
  priority: 'normal' as TaskPriority,
  assigneeId,
  reviewerId: '',
  dueDate: today(),
  plannedStart: '',
  baselineEnd: '',
  baselineNote: '',
  reason: '',
  stageId: '',
  counterpartyId: '',
  procurementItemId: '',
  checkpointId: '',
});

export function TasksPage({
  state,
  role,
  session,
  focusId,
  onChange,
  onNavigate,
}: {
  state: AppState;
  role: UserRole;
  session: AuthenticatedUser;
  focusId?: string | null;
  onChange: StateChangeSink;
  onNavigate: (page: PageId, entityId?: string) => void;
}) {
  const taskCommands = createTaskUseCases(useModuleRepository(createConstructionRepository, state, onChange), { identity: { name: session.name, role, id: session.id }, clock: systemClock, ids: runtimeIdGenerator });
  const [openedTask, setOpenedTask] = useState('');
  const [taskError, setTaskError] = useState('');
  const internalUsers = state.settings.users.filter((user) => user.role !== 'client' && user.role!=='sales' && user.status !== 'disabled');
  const coordinators=internalUsers.filter(user=>user.role==='coordinator' && user.status==='active');
  const intakeId=coordinators.length===1 ? coordinators[0].id : '';
  const currentUser = internalUsers.find((user) => user.id === session.id)
    ?? internalUsers.find((user) => user.name === session.name)
    ?? internalUsers.find((user) => user.role === role && user.status === 'active')
    ?? internalUsers[0];
  const actor = session.name;
  const visibleTasks = role === 'management'
    ? state.tasks
    : state.tasks.filter((task) => task.assigneeId === session.id);

  const viewKey = `ikioma.tasks.view:${state.project.id}:${session.id}`;
  const [view, setStoredView] = useState<TaskView>(() => { try { const saved = localStorage.getItem(viewKey); return ['tasks', 'kanban', 'people', 'calendar'].includes(saved || '') ? saved as TaskView : 'tasks'; } catch { return 'tasks'; } });
  useEffect(() => { try { const saved = localStorage.getItem(viewKey); setStoredView(['tasks', 'kanban', 'people', 'calendar'].includes(saved || '') ? saved as TaskView : 'tasks'); } catch { setStoredView('tasks'); } }, [viewKey]);
  const setView = (next: TaskView) => { setStoredView(next); try { localStorage.setItem(viewKey, next); } catch { /* The board also works without storage. */ } };
  const [scope, setScope] = useState<TaskScope>(role === 'management' ? 'all' : 'mine');
  const [search, setSearch] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  useEffect(() => { setTaskError(''); }, [selectedId]);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(() => emptyForm(currentUser?.id));
  const [comment, setComment] = useState('');
  const [completionNote, setCompletionNote] = useState('');
  const [formError, setFormError] = useState('');
  useEffect(() => { setShowForm(false); setEditingId(null); setSelectedId(null); }, [state.project.id]);

  const todayKey = useScheduleToday();
  const location = useLocation();
  const navigate = useNavigate();
  const handled = useRef<string | null>(null);
  const canFocus = Boolean(focusId && visibleTasks.some(task => task.id === focusId));
  useEffect(() => {
    if (!focusId || !canFocus || handled.current === location.key) return;
    handled.current = location.key;
    setSelectedId(focusId);
  }, [focusId, canFocus, location.key]);
  const closeTask = () => {
    setSelectedId(null);
    const query = new URLSearchParams(location.search);
    if (query.has('entity')) {
      query.delete('entity');
      navigate({ pathname: location.pathname, search: query.toString(), hash: location.hash }, { replace: true });
    }
  };

  const openTasks = visibleTasks.filter((task) => !isTaskClosed(task.status));
  const overdueTasks = openTasks.filter((task) => isTaskOverdue(task, todayKey));
  const todayTasks = openTasks.filter((task) => task.dueDate === todayKey || isTaskOverdue(task,todayKey));
  const reviewTasks = openTasks.filter((task) => task.status === 'review');

  const filteredTasks = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('ru');
    return [...visibleTasks]
      .filter((task) => {
        if (scope === 'mine' && task.assigneeId !== currentUser?.id) return false;
        if (scope === 'today' && (isTaskClosed(task.status) || (task.dueDate !== todayKey && !isTaskOverdue(task,todayKey)))) return false;
        if (scope === 'overdue' && !isTaskOverdue(task, todayKey)) return false;
        if (scope === 'review' && task.status !== 'review') return false;
        if (scope === 'unassigned' && (isTaskClosed(task.status) || task.assigneeId)) return false;
        if (scope === 'undated' && (isTaskClosed(task.status) || task.dueDate)) return false;
        if (scope === 'done' && task.status !== 'done') return false;
        if (assigneeFilter && task.assigneeId !== assigneeFilter) return false;
        if (!query) return true;
        const stage = state.stages.find((item) => item.id === task.stageId)?.name ?? '';
        return [task.title, task.description, task.assigneeName, stage].some((value) => value?.toLocaleLowerCase('ru').includes(query));
      })
      .sort((a, b) => {
        const aClosed = isTaskClosed(a.status) ? 1 : 0;
        const bClosed = isTaskClosed(b.status) ? 1 : 0;
        if (aClosed !== bClosed) return aClosed - bClosed;
        const aOverdue = isTaskOverdue(a, todayKey) ? 1 : 0;
        const bOverdue = isTaskOverdue(b, todayKey) ? 1 : 0;
        if (aOverdue !== bOverdue) return bOverdue - aOverdue;
        if (priorityWeight[a.priority] !== priorityWeight[b.priority]) return priorityWeight[b.priority] - priorityWeight[a.priority];
        return a.dueDate.localeCompare(b.dueDate);
      });
  }, [assigneeFilter, currentUser?.id, currentUser?.name, scope, search, state.stages, todayKey, visibleTasks]);

  const selected = visibleTasks.find((task) => task.id === selectedId) ?? null;
  const editingTask = state.tasks.find((task) => task.id === editingId);
  const hasLinkedPayments = (taskId: string) => role === 'management' && state.treasury?.enabled
    && state.treasury.entryPlans.some(plan => plan.tranches.some(tranche => tranche.dateRule?.taskId === taskId));
  const savePaymentPreview = showForm && editingTask && hasLinkedPayments(editingTask.id)
    ? previewTaskSave(state, { name: actor, role, id: session.id }, systemClock.now(), { taskId: editingTask.id, expected: openedTask, draft: form }) : null;
  const statusPaymentAction = selected?.status === 'done' ? 'in_progress'
    : selected?.status === 'review' || selected && ['todo', 'in_progress', 'waiting'].includes(selected.status) && !selected.reviewerId ? 'done' : null;
  const statusPaymentPreview = selected && statusPaymentAction && hasLinkedPayments(selected.id)
    ? previewTaskStatus(state, { name: actor, role, id: session.id }, systemClock.now(), {
      taskId: selected.id, expected: taskSnapshot(state, selected.id), status: statusPaymentAction,
      text: statusPaymentAction === 'done' ? 'Задача выполнена' : 'Задача открыта повторно',
      extra: { completionNote: statusPaymentAction === 'done' ? completionNote.trim() || undefined : undefined },
    }) : null;

  const openCreate = () => {
    if (role !== 'management') return;
    setEditingId(null);
    setOpenedTask(taskSnapshot(state));
    setFormError('');
    setForm(emptyForm(intakeId || currentUser?.id || internalUsers[0]?.id));
    setShowForm(true);
  };

  const createForStage=(stage:Coverage)=>{
    if(role!=='management') return;
    openCreate();
    setForm(current=>({...current,stageId:stage.id,title:('Вести этап: '+stage.name).slice(0,120),dueDate:stage.end}));
  };
  useQuickEntry(state.project.id,kind=>{if(kind==='task')openCreate()});
  const intentSeen = useRef('');
  const [move, setMove] = useState<{ id: string; status: TaskColumn; observed?: string } | null>(null);
  useEffect(() => {
    if (intentSeen.current === location.key || !location.state) return;
    intentSeen.current = location.key;
    if (location.state.createTask) {
      const stage=stageCoverage(state.stages,state.tasks).find(s=>s.id===location.state.stageId);
      if(stage) createForStage(stage); else openCreate();
      const draft=location.state.agencyDraft;
      if(role==='management' && session.isOwner && draft?.projectId===state.project.id &&
        typeof draft.title==='string' && typeof draft.description==='string'){
        setForm(current=>({...current,title:draft.title.slice(0,120),description:draft.description.slice(0,3000)}));
      }
    }
    if (focusId && taskColumns.includes(location.state.moveTask)) setMove({id:focusId,status:location.state.moveTask,observed:location.state.observed});
  }, [location.key, focusId]);
  const openEdit = (task: ProjectTask) => {
    if (role !== 'management') return;
    closeTask();
    setEditingId(task.id);
    setOpenedTask(taskSnapshot(state, task.id));
    setFormError('');
    setForm({
      title: task.title,
      description: task.description ?? '',
      priority: task.priority,
      assigneeId: task.assigneeId || '',
      reviewerId: task.reviewerId ?? '',
      dueDate: task.dueDate,
      plannedStart: task.plannedStart || '',
      baselineEnd: taskBaselineEnd(task) || '',
      baselineNote: task.baseline?.note || '',
      reason: '',
      stageId: task.stageId ?? '',
      counterpartyId: task.counterpartyId ?? '',
      procurementItemId: task.procurementItemId ?? '',
      checkpointId: task.checkpointId ?? '',
    });
    setShowForm(true);
  };

  const saveTask = (event: FormEvent) => {
    event.preventDefault();
    const result = taskCommands.save({ taskId: editingId ?? undefined, expected: openedTask, draft: form });
    if (!result.ok) { setFormError(result.error); return; }
    setShowForm(false);
    setEditingId(null);
  };

  const changeStatus = (task: ProjectTask, status: TaskStatus, text: string, extra: Partial<ProjectTask> = {}) => {
    const result = taskCommands.status({ taskId: task.id, expected: taskSnapshot(state, task.id), status, text, extra });
    if (!result.ok) { setTaskError(result.error); return; }
    setTaskError('');
    setComment('');
    setCompletionNote('');
  };

  const moving = move && visibleTasks.find(t => t.id === move.id);
  const allowedMove = moving && move && moving.updatedAt === move.observed && (
    move.status === 'in_progress' && (['todo','review'].includes(moving.status) || moving.status === 'done' && role === 'management') ||
    move.status === 'review' && Boolean(moving.reviewerId) && ['todo','waiting','in_progress'].includes(moving.status) ||
    move.status === 'done' && (moving.status === 'review' && role === 'management' || !moving.reviewerId && ['todo','waiting','in_progress'].includes(moving.status))
  );
  const addComment = (event: FormEvent) => {
    event.preventDefault();
    if (!selected || !comment.trim()) return;
    const result = taskCommands.comment({ taskId: selected.id, expected: taskSnapshot(state, selected.id), text: comment.trim() });
    if (!result.ok) { setTaskError(result.error); return; }
    setTaskError('');
    setComment('');
  };

  const relatedStage = selected ? state.stages.find((item) => item.id === selected.stageId) : undefined;
  const relatedCounterparty = selected ? state.counterparties.find((item) => item.id === selected.counterpartyId) : undefined;
  const relatedProcurement = selected ? state.procurement.find((item) => item.id === selected.procurementItemId) : undefined;
  const relatedCheckpoint = selected ? state.checkpoints.find((item) => item.id === selected.checkpointId) : undefined;

  const scopes: Array<{ id: TaskScope; label: string; count?: number }> = [
    { id: 'all', label: 'Все', count: visibleTasks.length },
    { id: 'mine', label: 'Мои' },
    { id: 'today', label: 'Сегодня', count: todayTasks.length },
    { id: 'overdue', label: 'Просроченные', count: overdueTasks.length },
    { id: 'review', label: 'На согласовании', count: reviewTasks.length },
    { id: 'done', label: 'Выполненные' },
    ...(role === 'management' ? [{ id: 'unassigned' as const, label: 'Без привязки к сотруднику', count: openTasks.filter(task => !task.assigneeId).length }, { id: 'undated' as const, label: 'Без срока', count: openTasks.filter(task => !task.dueDate).length }] : []),
  ];

  return (
    <div className="page-stack tasks-page">
      {role==='management' && <TaskCoverage label={displayCode(state.project)} projectId={state.project.id} stages={stageCoverage(state.stages,state.tasks)} create={createForStage}/>}
      <section className="page-title-row">
        <div>
          <h1>Задачи проекта</h1>
          <Link className="text-button" to="/brand-tasks">Общие задачи ИКИОМА <ArrowRight size={14} /></Link>
        </div>
        {role === 'management' && <button type="button" data-tour="task-add" className="button button--primary" onClick={openCreate}><Plus size={17} /> Новая задача</button>}
      </section>

      <details className="compact-group"><summary>Сводка по задачам</summary>
      <section className="metric-grid">
        <MetricCard label="Активные" value={String(openTasks.length)} detail={`${openTasks.filter(task => task.status === 'in_progress').length} сейчас в работе`} icon={ClipboardList} onClick={() => setScope('all')} />
        <MetricCard label="Просрочены" value={String(overdueTasks.length)} detail={overdueTasks.length ? 'Нужна новая дата или действие' : 'Сроки под контролем'} icon={AlertTriangle} tone={overdueTasks.length ? 'warning' : 'default'} onClick={() => setScope('overdue')} />
        <MetricCard label="Сегодня и просрочено" value={String(todayTasks.length)} detail={`${todayTasks.filter(task => task.status === 'review').length} ожидают согласования`} icon={CalendarClock} onClick={() => setScope('today')} />
        <MetricCard label="На согласовании" value={String(reviewTasks.length)} detail="Ожидают приёмки результата" icon={ShieldCheck} onClick={() => setScope('review')} />
      </section>
      </details>

      <section className="panel task-workspace" data-tour="task-workspace">
        <div className="task-workspace__head">
          <div className="task-view-switch work-modes">
            <button type="button" className={view === 'calendar' ? 'active' : ''} onClick={() => setView('calendar')}><CalendarClock size={17} /> Календарь</button>
            <button type="button" className={view === 'kanban' ? 'active' : ''} onClick={() => setView('kanban')}><Kanban size={17} /> Канбан</button>
            <button type="button" className={view === 'tasks' ? 'active' : ''} onClick={() => setView('tasks')}><ClipboardList size={17} /> Список</button>
            {role === 'management' && <button type="button" className={view === 'people' ? 'active' : ''} onClick={() => setView('people')}><UsersRound size={17} /> Ответственные</button>}
          </div>
          
        </div>

        {view === 'calendar' ? <WorkCalendar key={state.project.id} state={state} tasks={visibleTasks} today={todayKey} manager={role==='management'} openTask={id => { const task = visibleTasks.find(item => item.id === id); setSelectedId(id); setComment(''); setCompletionNote(task?.completionNote ?? ''); }} go={onNavigate}/> : view !== 'people' ? (
          <>
            <details className="a-filters"><summary>Поиск и фильтры{search||assigneeFilter||scope!==(role==='management'?'all':'mine')?' · применены':''} · {filteredTasks.length}</summary>
            <div className="task-search"><Search size={17}/><input value={search} onChange={event=>setSearch(event.target.value)} placeholder="Задача, этап или человек" /></div>
            <div className="task-filters">
              <div className="task-filter-chips">{scopes.filter((item) => role === 'management' || item.id !== 'all').map((item) => <button type="button" key={item.id} className={scope === item.id ? 'active' : ''} onClick={() => setScope(item.id)}>{item.label}{typeof item.count === 'number' && <span>{item.count}</span>}</button>)}</div>
              {role === 'management' && <select aria-label="Ответственный" value={assigneeFilter} onChange={(event) => setAssigneeFilter(event.target.value)}>
                <option value="">Все ответственные</option>
                {internalUsers.map((user) => <option value={user.id} key={user.id}>{user.name}</option>)}
              </select>}
            </div>

            </details>{view === 'kanban' ? <TaskKanban onMove={(id,status) => {const t = visibleTasks.find(row => row.id === id); if(t){setComment('');setMove({id,status,observed:t.updatedAt});}}} projectCode={displayCode(state.project)} tasks={filteredTasks} stages={state.stages} today={todayKey} onOpen={id => { const task = filteredTasks.find(item => item.id === id); setSelectedId(id); setComment(''); setCompletionNote(task?.completionNote ?? ''); }} /> : <div className="task-list">
              {filteredTasks.map((task) => {
                const stage = state.stages.find((item) => item.id === task.stageId);
                const correction = state.financeLedger?.receiptCorrections?.find(c=>c.taskId===task.id);
                const overdue = isTaskOverdue(task, todayKey);
                return (
                  <button type="button" key={task.id} className={`task-row ${overdue ? 'task-row--overdue' : ''}`} onClick={() => { setSelectedId(task.id); setComment(''); setCompletionNote(task.completionNote ?? ''); }}>
                    <span className={`task-row__state task-row__state--${task.status}`}>{task.status === 'done' ? <Check size={17} /> : task.status === 'waiting' ? <CirclePause size={17} /> : task.status === 'review' ? <ShieldCheck size={17} /> : task.status === 'in_progress' ? <Play size={16} /> : <ClipboardList size={16} />}</span>
                    <span className="task-row__main"><strong>{task.title}</strong>{correction && !isTaskClosed(task.status) && <small>Взнос учтён · проверьте остальные пункты</small>}<small>{stage ? stage.name : 'Без этапа'}{task.rescheduleCount ? ` · переносов: ${task.rescheduleCount}` : ''}</small></span>
                    <StatusBadge label={taskPriorityLabel[task.priority]} tone={priorityTone(task.priority)} />
                    <span className="task-row__person"><i>{initials(task.assigneeName)}</i><span><small>{task.assigneeId?'Ответственный':'Нужен внутренний ответственный'}</small><strong>{task.assigneeName || 'Не указан'}</strong></span></span>
                    <span className={overdue ? 'task-row__date task-row__date--danger' : 'task-row__date'}><small>{overdue ? `Просрочено на ${lateDays(task.dueDate)} дн.` : task.dueDate === todayKey ? 'Сегодня и просрочено' : 'Срок'}</small><strong>{(task.dueDate ? formatDate(task.dueDate, true) : 'Указать срок')}</strong></span>
                    <StatusBadge label={taskStatusLabel[task.status]} tone={statusTone(task.status)} />
                    <ChevronRight size={17} />
                  </button>
                );
              })}
              {!filteredTasks.length && <div className="task-empty"><CheckCircle2 size={28} /><strong>В этом фильтре задач нет</strong><p>Измените фильтр или создайте новую задачу.</p></div>}
            </div>}
          </>
        ) : (
          <div className="responsibility-grid">
            {internalUsers.map((user) => {
              const assigned = state.tasks.filter((task) => task.assigneeId === user.id);
              const active = assigned.filter((task) => activeStatuses.includes(task.status));
              const overdue = assigned.filter((task) => isTaskOverdue(task, todayKey));
              const done = assigned.filter((task) => task.status === 'done');
              const nextTask = [...active].sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
              return (
                <button type="button" key={user.id} className="responsibility-card" onClick={() => { setAssigneeFilter(user.id); setScope('all'); setView('tasks'); }}>
                  <span className="responsibility-card__avatar">{initials(user.name)}</span>
                  <span className="responsibility-card__identity"><strong>{user.name}</strong><small>{roleLabels[user.role]} · {user.status === 'active' ? 'активен' : 'доступ ещё не выдан'}</small></span>
                  <span className="responsibility-card__metrics"><span><small>Активные</small><strong>{active.length}</strong></span><span className={overdue.length ? 'danger-text' : ''}><small>Просрочены</small><strong>{overdue.length}</strong></span><span><small>Выполнено</small><strong>{done.length}</strong></span></span>
                  <span className="responsibility-card__next"><Clock3 size={15} /><span><small>Ближайшая задача</small><strong>{nextTask ? `${formatDate(nextTask.dueDate)} · ${nextTask.title}` : 'Нет активных задач'}</strong></span></span>
                  <ArrowRight size={18} />
                </button>
              );
            })}
          </div>
        )}
      </section>

      {showForm && (!editingId || editingTask) && (
        <Modal wide title={editingId ? 'Редактировать задачу' : 'Новая задача'} subtitle="Ответственный и срок обязательны. Остальные связи добавляйте только когда они действительно нужны." onClose={() => setShowForm(false)}>
          <form className="modal-form" onSubmit={saveTask}>
            <Field label="Задача" hint="Начните с действия. Например, «Принять фундамент по акту»."><input required value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="Что должно быть сделано и проверено" /></Field>
            {!editingId && normalized(form.title) && <EntryCheck identity={JSON.stringify([form.title,form.dueDate,form.assigneeId,form.stageId])}
              matches={visibleTasks.filter(x=>normalized(x.title)===normalized(form.title)).map(x=>[x.title,x.assigneeName,formatDate(x.dueDate),taskStatusLabel[x.status]].join(' · '))}/>}
            <Field label="Описание / ожидаемый результат"><textarea rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="Критерий готовности, документы или фото" /></Field>
            <div className="form-grid">
              <Field label="Ответственный"><select required value={form.assigneeId} onChange={(event) => setForm({ ...form, assigneeId: event.target.value })}><option value="">Выберите</option>{internalUsers.map((user) => <option value={user.id} key={user.id}>{user.name}</option>)}</select></Field>
              <Field label="Проверяет"><select value={form.reviewerId} onChange={(event) => setForm({ ...form, reviewerId: event.target.value })}><option value="">Без отдельной проверки</option>{internalUsers.map((user) => <option value={user.id} key={user.id}>{user.name}</option>)}</select></Field>
              <Field label="Плановое начало"><input type="date" max={form.dueDate} value={form.plannedStart} onChange={(event) => setForm({ ...form, plannedStart: event.target.value })} /></Field><Field label="Действующий срок"><input required type="date" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} /></Field>
              <Field label="Приоритет"><select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value as TaskPriority })}><option value="low">Низкий</option><option value="normal">Обычный</option><option value="high">Высокий</option><option value="critical">Критичный</option></select></Field>
            </div>
            <details className="task-form-links" open={Boolean(editingTask || form.stageId || form.counterpartyId || form.procurementItemId || form.checkpointId) || undefined}>
              <summary><strong><Link2 size={16} /> Связать с работой</strong></summary>
              <div className="form-grid">
                {editingTask && <><Field label="План 0 · исходный срок"><input disabled={Boolean(taskBaselineEnd(editingTask))} type="date" value={form.baselineEnd} onChange={(event) => setForm({ ...form, baselineEnd: event.target.value })} /></Field>{!taskBaselineEnd(editingTask) && form.baselineEnd && <Field label="Источник первоначального срока"><input required value={form.baselineNote} onChange={(event) => setForm({ ...form, baselineNote: event.target.value })} /></Field>}<Field label="Причина изменения действующего плана"><input required={editingTask.dueDate !== form.dueDate || (editingTask.plannedStart || '') !== form.plannedStart} value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} /></Field></>}
              <Field label="Этап"><select value={form.stageId} onChange={(event) => setForm({ ...form, stageId: event.target.value, procurementItemId: '', checkpointId: '' })}><option value="">Без этапа</option>{state.stages.map((stage) => <option value={stage.id} key={stage.id}>{stage.order}. {stage.name}</option>)}</select></Field>
                <Field label="Контрагент"><select value={form.counterpartyId} onChange={(event) => setForm({ ...form, counterpartyId: event.target.value })}><option value="">Без контрагента</option>{state.counterparties.filter((item) => item.type !== 'client').map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field>
                <Field label="Закупка"><select value={form.procurementItemId} onChange={(event) => setForm({ ...form, procurementItemId: event.target.value })}><option value="">Без закупки</option>{state.procurement.filter((item) => !form.stageId || item.stageId === form.stageId).map((item) => <option value={item.id} key={item.id}>{item.item}</option>)}</select></Field>
                <Field label="Проверка качества"><select value={form.checkpointId} onChange={(event) => setForm({ ...form, checkpointId: event.target.value })}><option value="">Без проверки</option>{state.checkpoints.filter((item) => !form.stageId || item.stageId === form.stageId).map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}</select></Field>
              </div>
            </details>
            {savePaymentPreview && <SchedulePaymentImpact before={state} preview={savePaymentPreview} role={role} today={todayKey} />}
            {formError && <p role="alert" className="danger-text">{formError}</p>}
            <div className="modal__actions"><button type="button" className="button button--ghost" onClick={() => setShowForm(false)}>Отмена</button><button type="submit" className="button button--primary">{editingId ? 'Сохранить изменения' : 'Создать задачу'}</button></div>
          </form>
        </Modal>
      )}

      {move && <Modal title={'Переместить в «' + taskStatusLabel[move.status] + '»'} onClose={() => setMove(null)}>
        <strong>{moving?.title}</strong>
        {!allowedMove ? <p>Переход недоступен для текущего состояния задачи. Откройте её карточку.</p> : <>
          <button type="button" className="button button--primary" onClick={() => {
            changeStatus(moving!,move.status,'Перемещение в канбане · ' + taskStatusLabel[move.status], {blockerReason:undefined});
            setSelectedId(move.id); setMove(null);
          }}>Переместить</button></>}
      </Modal>}
      {selected && !move && (
        <Modal wide title={selected.title} subtitle={`${displayCode(state.project)} · создана ${formatDateTime(selected.createdAt)}`} onClose={closeTask}>
          <div className="task-detail">
            {taskError && <p role="alert" className="danger-text">{taskError}</p>}
            {state.financeLedger?.receiptCorrections?.filter(c=>c.taskId===selected.id).map(c=><p key={c.duplicateId} className="ledger-note">Сверка поступления записана. {c.reason} Не дублируйте платёж. Перед закрытием проверьте остальные пункты задачи.</p>)}
            <div className="task-detail__summary">
              <div><small>Статус</small><StatusBadge label={taskStatusLabel[selected.status]} tone={statusTone(selected.status)} /></div>
              <div><small>Ответственный</small><strong>{selected.assigneeName || 'Не указан'}</strong>
                {role==='management' && !selected.assigneeId && !isTaskClosed(selected.status) &&
                  <><button type="button" className="text-button" onClick={()=>openEdit(selected)}>Привязать сотрудника</button>
                  <button type="button" className="text-button" onClick={()=>{
                    closeTask(); openCreate();
                    setForm({...emptyForm(intakeId), title:('Контроль · '+selected.title).slice(0,120), stageId:selected.stageId || '',
                      dueDate:selected.dueDate || todayKey, priority:selected.priority,
                      description:'Исполнитель: '+(selected.assigneeName || 'не указан')+'\nЗадача: '+selected.title+'\n'+selected.id});
                  }}>Создать задачу контроля</button></>}
              </div>
              <div><small>Срок</small><strong className={isTaskOverdue(selected, todayKey) ? 'danger-text' : ''}>{formatDate(selected.dueDate, true)}</strong></div>
              <div><small>План 0 · исходный срок</small><strong>{taskBaselineEnd(selected) ? formatDate(taskBaselineEnd(selected)!, true) : 'Не сохранён'}</strong><small>{selected.baseline?.note || (selected.originalDueDate ? 'Сохранённый исходный срок' : 'Можно восстановить по документу')}</small></div>
              <div><small>Перенос относительно Плана 0</small><strong>{planShiftLabel(planDays(selected.dueDate, taskBaselineEnd(selected)))}</strong></div>
              <div><small>{selected.status === 'done' ? 'Факт к Плану 0' : 'После исходного срока'}</small><strong>{selected.status === 'canceled' ? 'Задача отменена' : selected.status === 'done' && !selected.completedAt ? 'Дата факта не сохранена' : taskBaselineDelay(selected) !== null ? `${taskBaselineDelay(selected)} дн.` : 'Нет оценки'}</strong></div>
              <div><small>Плановое начало · План 0 / текущее</small><strong>{selected.baseline?.start ? formatDate(selected.baseline.start) : '—'} / {selected.plannedStart ? formatDate(selected.plannedStart) : '—'}</strong></div>
              <div><small>Переносы</small><strong>{selected.rescheduleCount}</strong></div>
            </div>

            {selected.description && <section className="task-detail__description"><small>Ожидаемый результат</small><p>{selected.description}</p></section>}

            {(relatedStage || relatedCounterparty || relatedProcurement || relatedCheckpoint) && <div className="task-related">
              {relatedStage && <button type="button" onClick={() => { setSelectedId(null); onNavigate('schedule', relatedStage.id); }}><CalendarClock size={16} /><span><small>Этап</small><strong>{relatedStage.name}</strong></span><ChevronRight size={16} /></button>}
              {relatedCounterparty && <button type="button" onClick={() => { setSelectedId(null); onNavigate('counterparties', relatedCounterparty.id); }}><UserRound size={16} /><span><small>Контрагент</small><strong>{relatedCounterparty.name}</strong></span><ChevronRight size={16} /></button>}
              {relatedProcurement && <button type="button" onClick={() => { setSelectedId(null); onNavigate('procurement', relatedProcurement.id); }}><Link2 size={16} /><span><small>Закупка</small><strong>{relatedProcurement.item}</strong></span><ChevronRight size={16} /></button>}
              {relatedCheckpoint && <button type="button" onClick={() => { setSelectedId(null); onNavigate('quality', relatedCheckpoint.id); }}><ShieldCheck size={16} /><span><small>Проверка</small><strong>{relatedCheckpoint.title}</strong></span><ChevronRight size={16} /></button>}
            </div>}

            {selected.blockerReason && <div className="task-blocker"><CirclePause size={18} /><span><strong>Задача в ожидании</strong><p>{selected.blockerReason}</p></span></div>}
            {selected.completionNote && <div className="task-result"><CheckCircle2 size={18} /><span><strong>Результат выполнения</strong><p>{selected.completionNote}</p></span></div>}

            {statusPaymentPreview && <section><p className="muted">{statusPaymentAction === 'done' ? 'Если закрыть задачу сегодня:' : 'Если открыть задачу повторно:'}</p><SchedulePaymentImpact before={state} preview={statusPaymentPreview} role={role} today={todayKey} /></section>}
            {!['done', 'canceled'].includes(selected.status) && <Field label="Комментарий к выполнению (необязательно)"><input maxLength={3000} value={completionNote} onChange={event => setCompletionNote(event.target.value)} /></Field>}
            <div className="task-detail__actions">
              {role === 'management' && <button type="button" className="button button--secondary" onClick={() => openEdit(selected)}><Pencil size={16} /> Редактировать</button>}
              {selected.status === 'todo' && <button type="button" className="button button--primary" onClick={() => changeStatus(selected, 'in_progress', 'Задача взята в работу')}><Play size={16} /> Начать</button>}
              {selected.status === 'in_progress' && <button type="button" className="button button--secondary" disabled={!comment.trim()} onClick={() => changeStatus(selected, 'waiting', `Задача поставлена в ожидание: ${comment.trim()}`, { blockerReason: comment.trim() })}><CirclePause size={16} /> В ожидание</button>}
              {['todo', 'in_progress', 'waiting'].includes(selected.status) && <button type="button" className="button button--primary" onClick={() => changeStatus(selected, selected.reviewerId ? 'review' : 'done', selected.reviewerId ? 'Результат отправлен на согласование' : 'Задача выполнена', { completionNote: completionNote.trim() || undefined, blockerReason: undefined })}><ShieldCheck size={16} /> {selected.reviewerId ? 'На согласование' : 'Готово'}</button>}
              {selected.status === 'waiting' && <button type="button" className="button button--primary" onClick={() => changeStatus(selected, 'in_progress', 'Работа по задаче возобновлена', { blockerReason: undefined })}><Play size={16} /> Возобновить</button>}
              {selected.status === 'review' && <button type="button" className="button button--secondary" onClick={() => changeStatus(selected, 'in_progress', 'Задача возвращена в работу')}><RotateCcw size={16} /> Вернуть в работу</button>}
              {selected.status === 'done' && role === 'management' && <button type="button" className="button button--secondary" onClick={() => changeStatus(selected, 'in_progress', 'Задача открыта повторно', { completionNote: undefined })}><RotateCcw size={16} /> Открыть снова</button>}
            </div>

            {selected.status === 'review' && (role === 'management' || !selected.reviewerId) && <button type="button" className="button button--primary" onClick={() => changeStatus(selected, 'done', 'Задача принята и выполнена', { completionNote: completionNote.trim() || selected.completionNote })}><Check size={16} /> Принять и закрыть</button>}

            {selected.planHistory?.length ? <div className="baseline-history"><strong>Переносы плана</strong>{selected.planHistory.slice(-5).reverse().map((h, i) => <p key={i}>{h.before || '—'} → {h.after || '—'} · {h.reason}<small>{h.actor} · {formatDate(h.at.slice(0, 10))}</small></p>)}</div> : null}
            <div className="task-history-layout">
              <section>
                <SectionHeader eyebrow="Аудит" title="История задачи" action={<History size={18} />} />
                <div className="task-history">
                  {selected.history.map((event) => <article key={event.id}><span className={`task-history__marker task-history__marker--${event.kind}`} /> <div><strong>{event.text}</strong><p>{event.actor} · {formatDateTime(event.timestamp)}</p></div></article>)}
                </div>
              </section>
              <section>
                <SectionHeader eyebrow="Команда" title="Комментарий" action={<MessageSquare size={18} />} />
                <form className="task-comment-form" onSubmit={addComment}><textarea rows={4} value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Факт, препятствие, договорённость или следующий шаг" /><button type="submit" className="button button--secondary" disabled={!comment.trim()}>Добавить в историю</button></form>
              </section>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
