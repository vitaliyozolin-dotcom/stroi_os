import { supportImage } from './SupportImage';
const supportUrl = '/api/developer-feedback?scope=support';
import { requestApi } from '../infrastructure/api-http';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  BookOpen, CalendarRange, Check, ChevronLeft, ChevronRight, CircleDollarSign, FolderPlus,
  HelpCircle, ListTodo, Megaphone, Pencil, PackageSearch, Send, Settings2,
  ShieldCheck, X,
} from 'lucide-react';
import { pageLabel, pageLabels, type PageId } from '../presentation/navigation';
import { Field, Modal } from './Ui';

type TourStep = { page?: PageId; selector: string; title: string; text: string; openProjects?: boolean };
type Topic = { id: string; title: string; text: string; icon: typeof HelpCircle; steps: TourStep[] };
type FeedbackItem = { hasImage?: boolean; id: string; createdAt: string; createdBy: string; page: string; category: string; title: string; details: string; status: string };

const COMPLETED_KEY = 'stroios.help.completed.v2';
const emptyFeedback = { category: 'Ошибка', title: '', details: '' };

const topics: Topic[] = [
  { id: 'project', title: 'Проекты и карточка дома', text: 'Создание объекта, документы, команда и исходные данные.', icon: FolderPlus, steps: [
    { selector: '[data-tour="project-list"]', title: '1. Реестр проектов', text: 'Здесь переключаются между домами. Сметы, оплаты и история каждого объекта хранятся отдельно.', openProjects: true },
    { selector: '[data-tour="new-project"]', title: '2. Создайте объект', text: 'Заполните клиента, адрес, площадь, стоимость, плановую себестоимость и сроки.', openProjects: true },
    { page: 'project', selector: '[data-tour="nav-project"]', title: '3. Карточка проекта', text: 'Здесь находятся параметры дома, участники, документы, решения и журнал объекта.' },
  ] },
  { id: 'leads', title: 'Заявки и воронка', text: 'От формы ИКИОМА до следующего действия менеджера.', icon: Megaphone, steps: [
    { page: 'marketing', selector: '[data-tour="nav-marketing"]', title: 'Маркетинг и заявки', text: 'Новые заявки с сайта появляются здесь. Назначьте ответственного, этап воронки и ближайшее действие.' },
  ] },
  { id: 'money', title: 'Смета, приёмка и оплата', text: 'План, обязательство, акт, платёж и прогноз маржи.', icon: CircleDollarSign, steps: [
    { page: 'finance', selector: '[data-tour="budget-plan"]', title: '1. План — утверждённая смета', text: 'План не меняется от оплаты; прогноз меняется по договорам, факту и рискам.' },
    { page: 'finance', selector: '[data-tour="finance-add"]', title: '2. Создайте обязательство', text: 'Укажите статью, этап, контрагента, сумму и основание. Это ещё не оплата.' },
    { page: 'finance', selector: '[data-tour="finance-flow"]', title: '3. Примите и оплатите', text: 'Владелец и сотрудники «Управления» утверждают расход в карточке. Затем выбирают принятую работу, поставку или этап, записывают принятую сумму и документ. После реальной выплаты отдельно записывают дату, сумму и документ платежа.' },
  ] },
  { id: 'tasks', title: 'Задачи и ответственность', text: 'Один ответственный, срок и подтверждённый результат.', icon: ListTodo, steps: [
    { page: 'tasks', selector: '[data-tour="task-add"]', title: '1. Создайте задачу', text: 'Укажите ответственного, срок, результат и связь с этапом, закупкой или проверкой.' },
    { page: 'tasks', selector: '[data-tour="task-workspace"]', title: '2. Контролируйте исполнение', text: 'Фильтры показывают мои, сегодняшние и просроченные задачи, а вкладка ответственности — загрузку команды.' },
  ] },
  { id: 'schedule', title: 'Этапы и график', text: 'Плановые даты, прогноз, блокировки и приёмка этапа.', icon: CalendarRange, steps: [
    { page: 'schedule', selector: '[data-tour="plan-zero"]', title: 'Исходный план', text: 'Исходные сроки ППР сохраняются отдельно. При переносе действующих дат укажите причину: отклонение останется видимым.' },
    { page: 'schedule', selector: '[data-tour="nav-schedule"]', title: 'Этапы и график', text: 'Обновляйте прогноз, фиксируйте блокировки и передавайте завершённый этап на проверку.' },
  ] },
  { id: 'supply', title: 'Снабжение и контрагенты', text: 'Потребность, поставщик, заказ, доставка и документы.', icon: PackageSearch, steps: [
    { page: 'counterparties', selector: '[data-tour="counterparties"]', title: '1. Единый справочник', text: 'Создайте карточку подрядчика или поставщика с контактами, специализацией и реквизитами.' },
    { page: 'procurement', selector: '[data-tour="procurement-add"]', title: '2. Создайте потребность', text: 'Свяжите поставщика, этап, бюджет, дату поставки и документы заказа.' },
  ] },
  { id: 'quality', title: 'Качество и скрытые работы', text: 'Фотофиксация, проверка, доработка и приёмка.', icon: ShieldCheck, steps: [
    { page: 'quality', selector: '[data-tour="nav-quality"]', title: 'Контроль качества', text: 'Создайте точку контроля до закрытия работ, приложите подтверждение и дождитесь приёмки.' },
  ] },
  { id: 'settings', title: 'Доступы и уведомления', text: 'Роли, Telegram, тест сообщений и настройки проекта.', icon: Settings2, steps: [
    { page: 'settings', selector: '[data-tour="nav-settings"]', title: 'Настройки', text: 'Здесь управляют участниками и ролями, подключают общий Telegram-чат и отправляют тестовое уведомление.' },
    { selector: '[data-tour="profile-menu"]', title: 'Профиль и выход', text: 'Нажмите на профиль справа сверху, чтобы открыть настройки или безопасно выйти из аккаунта.' },
  ] },
];

interface HelpCenterProps {
  open: boolean;
  setOpen: (open:boolean)=>void;
  currentPage: PageId;
  pages: PageId[];
  onNavigate: (page: PageId) => void;
  onOpenProjects: () => void;
  onCloseProjects: () => void;
  onOpenQuestions: () => void;
}

export function HelpCenter({ open, setOpen, currentPage, pages, onNavigate, onOpenProjects, onCloseProjects, onOpenQuestions }: HelpCenterProps) {
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [completed, setCompleted] = useState<string[]>(() => {
    try { return JSON.parse(window.localStorage.getItem(COMPLETED_KEY) || '[]') as string[]; } catch { return []; }
  });
  const [tour, setTour] = useState<Topic | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [feedback, setFeedback] = useState({ ...emptyFeedback, page: currentPage });
  const [sending, setSending] = useState(false);
  const [feedbackItems, setFeedbackItems] = useState<FeedbackItem[]>([]);
  const [feedbackStatus, setFeedbackStatus] = useState('');
  const step = tour?.steps[stepIndex];

  const activate = (topic: Topic, index = 0) => {
    const next = topic.steps[index];
    setOpen(false);
    setTour(topic);
    setStepIndex(index);
    if (next.openProjects) onOpenProjects();
    else onCloseProjects();
    if (next.page) onNavigate(next.page);
  };

  useEffect(() => {
    if (!step) return;
    const update = () => setRect(document.querySelector(step.selector)?.getBoundingClientRect() ?? null);
    const timer = window.setTimeout(update, 180);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => { window.clearTimeout(timer); window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true); };
  }, [step]);

  const [image,setImage]=useState<string>();
  const [processing,setProcessing]=useState(false);
  const [more,setMore]=useState(false);
  const [loading,setLoading]=useState(false);
  const [loadError,setLoadError]=useState(false);
  const attach=async(file:File)=>{
    if(sending || processing) return;
    setProcessing(true);
    setFeedbackStatus('');
    try { setImage(await supportImage(file)); }
    catch(error) { setFeedbackStatus((error as Error).message); }
    finally { setProcessing(false); }
  };
  const loadQueue=async(offset:number,signal?:AbortSignal)=>{
    setLoading(true);
    setLoadError(false);
    try {
      const response=await requestApi(supportUrl+'&offset='+offset,{signal,cache:'no-store'});
      if(!response.ok) throw Error();
      const body=await response.json();
      if(signal?.aborted) return;
      setFeedbackItems(old=>Array.from(new Map([...(offset?old:[]),...body.items].map((item:FeedbackItem)=>[item.id,item])).values()));
      setMore(body.hasMore);
    } catch { if(!signal?.aborted) setLoadError(true); }
    finally { if(!signal?.aborted) setLoading(false); }
  };
  useEffect(()=>{
    if(!feedbackOpen) return;
    const controller=new AbortController();
    setFeedbackItems([]);
    setMore(false);
    void loadQueue(0,controller.signal);
    return ()=>controller.abort();
  },[feedbackOpen]);

  const calloutStyle = useMemo(() => {
    if (!rect) return { left: 16, top: 120 };
    const width = Math.min(340, window.innerWidth - 32);
    const below = rect.bottom + 14;
    const top = below + 190 < window.innerHeight ? below : Math.max(16, rect.top - 190);
    return { width, left: Math.min(window.innerWidth - width - 16, Math.max(16, rect.left)), top };
  }, [rect]);

  const dismissTraining = () => { setOpen(false); setTour(null); };
  const next = () => {
    if (!tour) return;
    if (stepIndex >= tour.steps.length - 1) {
      const nextCompleted = Array.from(new Set([...completed, tour.id]));
      setCompleted(nextCompleted);
      window.localStorage.setItem(COMPLETED_KEY, JSON.stringify(nextCompleted));
      setTour(null);
      return;
    }
    activate(tour, stepIndex + 1);
  };

  const openFeedback = () => {
    setFeedbackStatus('');
    setFeedback((draft) => draft.title || draft.details ? draft : { ...draft, page: currentPage });
    setFeedbackOpen(true);
  };

  const submitFeedback = async (event: FormEvent) => {
    event.preventDefault();
    if (processing || loading || sending || !feedback.title.trim() || !feedback.details.trim()) return;
    setSending(true);
    setFeedbackStatus('');
    try {
      const response = await requestApi(supportUrl, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ ...feedback, image }),
      });
      const body = await response.json() as { item?: FeedbackItem; error?: string };
      if (!response.ok || !body.item) throw new Error(body.error ?? 'request_failed');
      setFeedbackItems((items) => [body.item!, ...items]);
      setFeedback({ ...emptyFeedback, page: currentPage });
      setImage(undefined);
      setFeedbackStatus('Обращение сохранено в общей очереди.');
    } catch {
      setFeedbackStatus('Не удалось сохранить. Проверьте соединение и повторите.');
    } finally {
      setSending(false);
    }
  };

  return <>
    <div className="help-fab-wrap">
      <button type="button" className="help-fab help-fab--feedback" aria-label="Поддержка" aria-haspopup="dialog" onClick={openFeedback}>
        <Pencil size={20} aria-hidden="true" /><span>Поддержка</span>
      </button>
    </div>
    {open && <Modal title="Обучение ИКИОМА ОС" subtitle={completed.length >= topics.length && topics.every(t=>completed.includes(t.id)) ? 'Все разделы пройдены. Любой из них можно повторить.' : `${topics.filter(t=>completed.includes(t.id)).length} из ${topics.length} разделов пройдено.`} onClose={() => setOpen(false)}><div className="help-topics"><button type="button" onClick={() => { setOpen(false); onOpenQuestions(); }}><span><HelpCircle size={21} /></span><div><strong>Вопросы и подсказки</strong><p>Ответы по расходам и реестр вопросов для будущих подсказок.</p></div><ChevronRight size={18} /></button>{topics.map((topic) => { const Icon = topic.icon; const done = completed.includes(topic.id); return <button type="button" key={topic.id} onClick={() => activate(topic)}><span>{done ? <Check size={21} /> : <Icon size={21} />}</span><div><strong>{topic.title}</strong><p>{topic.text}</p></div><ChevronRight size={18} /></button>; })}<article><span><BookOpen size={21} /></span><div><strong>Главное правило ИКИОМА ОС</strong><p>Каждая сумма и дата должны иметь основание: этап, заказ, приёмку и документ.</p></div></article><button type="button" className="help-dismiss-row" onClick={dismissTraining}><span><X size={20} /></span><div><strong>Закрыть обучение</strong></div><ChevronRight size={18} /></button></div></Modal>}
    {feedbackOpen && <Modal title="Поддержка" onClose={() => setFeedbackOpen(false)}>
      <form className="developer-feedback" onSubmit={submitFeedback} onPaste={event=>{
        const file=event.clipboardData.files[0];
        if(file?.type.startsWith('image/')) {event.preventDefault();void attach(file);}
      }}>
        <small>Общая очередь для всех проектов. Обращения и вложения видны сотрудникам с доступом к поддержке.</small>
        <div className="form-grid form-grid--2">
          <Field label="Тип">
            <select value={feedback.category} onChange={(event) => setFeedback({ ...feedback, category: event.target.value })}>
              <option>Ошибка</option><option>Улучшение</option><option>Вопрос</option>
            </select>
          </Field>
          <Field label="Раздел">
            <select value={feedback.page} onChange={(event) => setFeedback({ ...feedback, page: event.target.value as PageId })}>
              {pages.map((id) => <option key={id} value={id}>{pageLabels[id]}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Коротко">
          <input value={feedback.title} maxLength={160} required placeholder="Тема обращения" onChange={(event) => setFeedback({ ...feedback, title: event.target.value })} />
        </Field>
        <Field label="Подробности">
          <textarea value={feedback.details} maxLength={3000} required rows={5} placeholder="Что произошло, что ожидали и как воспроизвести" onChange={(event) => setFeedback({ ...feedback, details: event.target.value })} />
        </Field>
        <div className="support-attachment">
          <label className="button button--secondary">
            {processing?'Обработка…':image?'Заменить изображение':'Прикрепить скриншот или фото'}
            <input type="file" accept="image/jpeg,image/png,image/webp" disabled={processing||sending}
              onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file) void attach(file);}} />
          </label>
          <small>JPG, PNG или WebP до 20 МБ. Можно вставить из буфера обмена.</small>
          {image && <><img src={image} alt="Предпросмотр вложения" />
            <button type="button" className="text-button" disabled={sending||processing} onClick={()=>setImage(undefined)}>Убрать изображение</button></>}
        </div>
        <button type="submit" className="button button--primary" disabled={sending||processing||loading}>
          <Send size={16} /> {sending ? 'Отправляем…' : 'Отправить в поддержку'}
        </button>
        {feedbackStatus && <p role="status" className="developer-feedback__status">{feedbackStatus}</p>}
      </form>
      <div className="modal__actions">
        <button type="button" className="text-button" onClick={() => { setFeedbackOpen(false); onOpenQuestions(); }}>Вопросы и подсказки</button>
        <button type="button" className="text-button" onClick={() => { setFeedbackOpen(false); setOpen(true); }}>Обучение</button>
      </div>
      {feedbackItems.length > 0 && <section className="developer-feedback__history">
        <strong>Обращения в поддержку</strong>
        {feedbackItems.map((item) => <article key={item.id}>
          <span>{item.category} · {item.status === 'new' ? 'новое' : item.status}</span>
          <strong>{item.title}</strong>
          <p>{item.details}</p>
          {item.hasImage && <a className="support-attachment" href={supportUrl+'&image='+encodeURIComponent(item.id)} target="_blank" rel="noopener noreferrer">
            <img loading="lazy" src={supportUrl+'&image='+encodeURIComponent(item.id)} alt="Вложение к обращению" />Открыть изображение</a>}
          <small>{item.createdBy} · {pageLabel(item.page)} · {new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(item.createdAt))}</small>
        </article>)}
      </section>}
      {loading && <small>Загружаем обращения…</small>}
      {loadError && <p role="alert">Не удалось загрузить обращения.</p>}
      {(more || loadError) && <button className="text-button" disabled={loading||sending} onClick={()=>void loadQueue(feedbackItems.length)}>{loadError?'Повторить загрузку':'Ещё обращения'}</button>}
    </Modal>}
    {tour && step && <div className="tour-layer"><button type="button" className="tour-scrim" aria-label="Закрыть обучение" onClick={() => setTour(null)} />{rect && <div className="tour-highlight" style={{ left: rect.left - 5, top: rect.top - 5, width: rect.width + 10, height: rect.height + 10 }} />}<section className="tour-callout" style={calloutStyle}><div className="tour-callout__progress">Шаг {stepIndex + 1} из {tour.steps.length}<button type="button" onClick={() => setTour(null)}><X size={16} /></button></div><h3>{step.title}</h3><p>{step.text}</p><div><button type="button" className="button button--ghost button--compact" disabled={stepIndex === 0} onClick={() => activate(tour, stepIndex - 1)}><ChevronLeft size={15} /> Назад</button><button type="button" className="button button--primary button--compact" onClick={next}>{stepIndex === tour.steps.length - 1 ? 'Готово' : 'Дальше'} <ChevronRight size={15} /></button></div></section></div>}
  </>;
}
