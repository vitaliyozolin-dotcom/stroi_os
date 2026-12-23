import { lifecycleItemBlockers } from './project-lifecycle.js';
import { unplannedWorks } from './project-controls.js';
import { planToday, validPlanDate } from './construction/plan-baseline.js';

export const constructionMilestoneDefinitions = [
  { code: '2.1', title: 'Подготовлен ППР и график платежей' },
  { code: '2.2', title: 'Выполнена обвязка фундамента' },
  { code: '2.3', title: 'Построена коробка здания' },
  { code: '2.4', title: 'Выполнен монтаж инженерных сетей' },
  { code: '2.5', title: 'Выполнены отделочные работы' },
  { code: '2.6', title: 'Получено подтверждение регистрации объекта' },
  { code: '2.7', title: 'Эскроу-счёт раскрыт' },
];

const template = {
  prebuild: ['other'], foundation: ['foundation'], floor: ['tie'],
  sip: ['walls'], roof: ['roof'], openings: ['shell'], facade: ['shell'],
  electric: ['electric'], engineering: ['water', 'drain', 'heat'],
  rough: ['rough'], finish: ['finish'], commissioning: ['testing'], handover: ['other'],
};
const normalize = value => String(value || '').toLocaleLowerCase('ru').replace(/ё/g, 'е').replace(/^[\d.\s]+/, '').trim();
const tagsFor = stage => {
  if (['summary', 'supply'].includes(stage.schedule?.kind)) return ['other'];
  const name = normalize(stage.name);
  // Delivery alone, deposits and administrative work are not installed construction.
  if (/^(доставка|поставка|закупка|заказ|изготовление|заключение|оформление|подготовка участка|вывоз|комплектация|итоговая проверка|сдача|передача|регистрация|эскроу)/u.test(name)
      && !/(сборка|монтаж|устройство|установка|выполнен[ао]?)/u.test(name)) return ['other'];
  if (stage.schedule?.kind === 'control' && !/пусконалад|испытани/u.test(name)) return ['other'];
  const tags = [];
  if (/обвязк/u.test(name) && !/стропил|верхн/u.test(name)) tags.push('tie');
  if (/фундамент|сва[йи]|свайн/u.test(name) && !tags.includes('tie')) tags.push('foundation');
  if (/коробк[аиу]|коробки здания|силовой контур.*кровл/u.test(name)) tags.push('box');
  if (/наружн.{0,12}стен|стен[ыа]|силов.{0,12}контур|(?:сип|sip)[- ]контур|кладк.{0,15}стен/u.test(name) && !/отделк|обшивк|покраск|штукатур/u.test(name)) tags.push('walls');
  if (/кровл|крыш|стропил/u.test(name) && !/отделк/u.test(name)) tags.push('roof');
  if (/перекрыти|(?:окна|окон|двери вход|входн.{0,12}двер)|фасад|утеплен.{0,15}перегород/u.test(name) && !/отделк|межкомнатн/u.test(name) && !tags.includes('tie')) tags.push('shell');
  if (/электрик|электромонтаж|электроснабж|электропровод/u.test(name)) tags.push('electric');
  if (/водоснабж|скважин|водопровод|\bвода\b|(?:^|[\s,])вода(?:$|[\s,])/u.test(name)) tags.push('water');
  if (/канализац|септик/u.test(name)) tags.push('drain');
  if (/отоплен|тепл.{0,10}пол|овик|вентиляц/u.test(name)) tags.push('heat');
  if (/инженерн.{0,12}(?:сет|систем|коммуникац)|^инженерия$/u.test(name) && !tags.some(tag => ['electric','water','drain','heat'].includes(tag))) tags.push('allEngineering');
  if (/пусконалад|испытани/u.test(name)) tags.push('testing');
  if (/чернов.{0,10}отделк/u.test(name)) tags.push('rough');
  if (/чистов.{0,10}отделк|^(?:выполнены? )?(?:внутренняя )?отделочн.{0,10}работ|^внутренняя отделка(?:$|[^а-я])/u.test(name) && !/межкомнатн.{0,10}двер/u.test(name)) tags.push('finish');
  if (/отделк|межкомнатн.{0,10}двер|штукатур|плитк|ламинат|покраск|потолк|имитац.{0,10}брус/u.test(name) && !tags.includes('finish') && !tags.includes('rough')) tags.push('finishPart');
  // Canonical template ids remain independent of free-text labels; never assign a
  // legacy/custom id merely because a milestone number occurs in its name.
  if (Object.hasOwn(template, stage.id)) return [...new Set([...template[stage.id], ...tags])].filter(tag => tag !== 'other' || template[stage.id][0] === 'other');
  return tags.length ? [...new Set(tags)] : ['unknown'];
};

const actualStatuses = new Set(['in_progress', 'awaiting_inspection', 'rework']);
const hasDocument = (state, id, today) => !!id && (state.documents ?? []).some(doc =>
  doc.id === id && !!doc.fileKey && ['current','signed'].includes(doc.status) &&
  (!doc.documentDate || validPlanDate(doc.documentDate) && doc.documentDate <= today));
const row = (code, status, reason, stageIds = []) => ({ ...constructionMilestoneDefinitions.find(d => d.code === code), status, reason, stageIds });

/** Read-only projection. A newer milestone never confirms an earlier one or writes back to the PPR. */
export function constructionMilestones(state, today = planToday()) {
  const life = state.project?.lifecycle;
  const items = life?.items ?? [];
  const item = key => items.find(i => i.key === key);
  const mapped = (state.stages ?? []).map(stage => ({ stage, tags: tagsFor(stage) }));
  const unclassified = mapped.filter(x => x.tags.includes('unknown') && x.stage.status !== 'accepted');
  const matches = tags => mapped.filter(x => x.tags.some(tag => tags.includes(tag)));
  const covers = (rows, tags) => tags.every(tag => rows.some(x => x.tags.includes(tag)));
  const admitted = item('ppr')?.status === 'done';
  const pprProblems = admitted ? lifecycleItemBlockers(state, 'ppr') : [];
  const uncovered = admitted && !pprProblems.length ? unplannedWorks(state).length : 0;
  const ppr = row('2.1', admitted && !pprProblems.length ? 'confirmed' : admitted ? 'review' : 'pending',
    admitted && !pprProblems.length ? '1.1 подтверждён; ППР и график платежей есть.' + (uncovered ? ' Не все открытые работы связаны с планом расходов: ' + uncovered + '.' : '') :
      admitted ? pprProblems.join(' ') : 'Не подтверждён подэтап 1.1 — согласование ППР и дат финансирования.');

  const work = (code, rows, completeCoverage, missing, options = {}) => {
    const ids = rows.map(x => x.stage.id);
    const open = rows.filter(x => x.stage.status !== 'accepted');
    const active = open.some(x => actualStatuses.has(x.stage.status));
    const counts = rows.length ? 'Принято ' + (rows.length-open.length) + ' из ' + rows.length + ' связанных работ ППР.' : '';
    if (options.na && !rows.length) return row(code, 'not_applicable', 'Работы не входят в выбранный объём договора.');
    if (open.length) return row(code, active ? 'in_progress' : 'pending', [counts, 'Не приняты: ' + open.map(x => x.stage.name).join(' · ') + '.'].join(' '), ids);
    if (!completeCoverage) return row(code, 'review', [counts, missing].filter(Boolean).join(' '), ids);
    if (options.checkUnknown && unclassified.length) return row(code, 'review', counts + ' Есть незаклассифицированные открытые работы ППР: ' + unclassified.map(x => x.stage.name).join(' · ') + '.', ids);
    return row(code, 'confirmed', counts, ids);
  };
  const tie = matches(['tie','foundation']);
  const shell = matches(['box','walls','roof','shell']);
  const engineering = matches(['allEngineering','electric','water','drain','heat','testing']);
  const finish = matches(['rough','finish','finishPart']);
  const registration = item('registration');
  const registered = registration?.status === 'done' && registration.documentIds?.some(id => hasDocument(state, id, today));
  const registrationRow = row('2.6', registered ? 'confirmed' : registration?.status === 'done' ? 'review' : 'pending',
    registered ? 'Подэтап регистрации подтверждён, документ приложен.' : registration?.status === 'done' ?
      'Подэтап 3.3 выполнен; необходимо привязать подтверждающий документ.' : 'Нет подтверждённой регистрации объекта в подэтапе 3.3.');

  const funding = state.project?.funding;
  const release = funding?.escrow?.released;
  const deposited = funding?.escrow?.deposited;
  const noEscrow = life?.usesEscrow === 'no' || life?.projectKind === 'investment' || funding?.route === 'direct';
  const usesEscrow = life?.usesEscrow === 'yes' || funding?.route === 'escrow' || !!release || !!deposited;
  const validEvent = e => !!e && Number.isSafeInteger(e.amountCents) && e.amountCents > 0 && validPlanDate(e.date) && e.date <= today && typeof e.source === 'string' && !!e.source.trim();
  const released = validEvent(release) && validEvent(deposited) && release.date >= deposited.date &&
    release.amountCents === deposited.amountCents && hasDocument(state, release.documentId, today);
  const escrowRow = noEscrow && usesEscrow
    ? row('2.7','review','Схема оплаты и записи эскроу противоречат друг другу; нужна сверка.')
    : noEscrow ? row('2.7','not_applicable','Проект без эскроу.')
    : released ? row('2.7','confirmed','Полное раскрытие эскроу подтверждено банковским документом.')
    : row('2.7', release || !usesEscrow ? 'review' : 'pending', release ?
      'Запись раскрытия есть, но отсутствует полное подтверждение суммы, даты или документа банка.' :
      usesEscrow ? 'Нет документа о полном раскрытии эскроу. Пополнение счёта не означает раскрытие.' : 'Схема расчётов пока не определена.');

  const rows = [
    ppr,
    work('2.2', tie, covers(tie,['tie']), 'Нет отдельной принятой работы по обвязке фундамента.'),
    work('2.3', shell, covers(shell,['box']) || covers(shell,['walls','roof']), 'Нужно подтверждение коробки целиком либо стен и кровельной конструкции.', {checkUnknown: true}),
    work('2.4', engineering, covers(engineering,['allEngineering']) || covers(engineering,['electric','water','drain','heat']), 'Нужны принятые инженерные сети целиком либо электрика, вода, канализация и отопление.', {checkUnknown: true,na: life?.scope==='warm_shell'}),
    work('2.5', finish, covers(finish,['finish']), 'Нет принятой работы по чистовой или комплексной внутренней отделке.', {checkUnknown: true,na: ['warm_shell','engineering'].includes(life?.scope)}),
    registrationRow, escrowRow,
  ];
  const current = rows.filter(r => r.status === 'confirmed').at(-1);
  const active = rows.find(r => r.status === 'in_progress');
  const next = active ?? rows.find(r => (!current || r.code > current.code) && !['confirmed','not_applicable'].includes(r.status));
  const earlierReview = current ? rows.filter(r => r.code < current.code && !['confirmed','not_applicable'].includes(r.status)) : [];
  return { rows, current, next, earlierReview, unclassified: unclassified.map(x => x.stage.name) };
}
