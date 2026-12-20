import { PersonField } from './ProjectAssignments';
import { useState } from 'react';
import type { Lead, LeadQualificationDetails, OrderObjectScope } from '../entities/index';
import type { LeadQualification } from '../domain/marketing';
import { Field } from './Ui';

export function LeadQualificationForm({ lead, onSave, objects, people }: { lead: Lead; objects?: OrderObjectScope[]; people: string[]; onSave: (patch: LeadQualification) => void }) {
  const [details, setDetails] = useState<LeadQualificationDetails>({ ...lead.qualification });
  const [budget, setBudget] = useState(String(lead.budget ?? ''));
  const [region, setRegion] = useState(lead.region ?? '');
  const [owner, setOwner] = useState(lead.owner);
  const [action, setAction] = useState(lead.nextAction || '');
  const [deadline, setDeadline] = useState<string | null>(null);
  const localTime = (value?: string) => {
    if (!value || !Number.isFinite(Date.parse(value))) return '';
    const date = new Date(value);
    return new Date(date.getTime() - date.getTimezoneOffset()*60000).toISOString().slice(0,16);
  };
  const [manager, setManager] = useState(lead.projectManager ?? '');
  const [area, setArea] = useState(String(lead.houseArea ?? ''));
  const set = (key: keyof LeadQualificationDetails, value: string | number | boolean | undefined) => setDetails(previous => ({ ...previous, [key]: value }));
  const input = (key: keyof LeadQualificationDetails, label: string, type: 'text'|'number'|'date' = 'text') => <Field key={key} label={label}><input type={type} min={type === 'number' ? 0 : undefined} value={String(details[key] ?? '')} onChange={event => set(key, type === 'number' ? event.target.value === '' ? undefined : Number(event.target.value) : event.target.value)} /></Field>;
  const select = (key: keyof LeadQualificationDetails, label: string, options: [string, string][]) => <Field key={key} label={label}><select aria-label={label} value={String(details[key] ?? 'unknown')} onChange={event => set(key, event.target.value)}>{options.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></Field>;
  return <form className="modal-form lead-qualification" onSubmit={event => { event.preventDefault(); onSave({ ...(action.trim() && action !== lead.nextAction ? {nextAction:action.trim()} : {}),
    ...(deadline === null ? {} : {nextActionAt: deadline ? new Date(deadline).toISOString() : undefined}), owner: owner.trim(), projectManager: manager.trim(), qualification: details, budget: budget === '' ? undefined : Number(budget), houseArea: area === '' ? undefined : Number(area), region }); }}>
    <div className="form-grid"><PersonField label="Чей лид" value={owner} people={people} onChange={setOwner} /><PersonField label="Менеджер проекта" value={manager} people={people} onChange={setManager} /></div>
    <div className="form-grid">
      <Field label="Следующее действие"><input value={action} maxLength={500} onChange={event=>setAction(event.target.value)} /></Field>
      <Field label="Срок следующего действия"><input type="datetime-local" value={deadline ?? localTime(lead.nextActionAt)} onChange={event=>setDeadline(event.target.value)} /></Field>
    </div>
    {!!objects?.length && <Field label="Известный объект заказа"><select value={details.sourceOrderObjectId ?? ''} onChange={e => set('sourceOrderObjectId', e.target.value)}><option value="">Не связан</option>{objects.map(object => <option key={object.id} value={object.id}>{object.title}</option>)}</select></Field>}
    <details open><summary><strong>Критерии квалификации</strong></summary><div className="form-grid form-grid--three"><Field label="Бюджет клиента, ₽"><input type="number" min="0" value={budget} onChange={event => setBudget(event.target.value)} /></Field><Field label="Площадь дома, м²"><input type="number" min="0" value={area} onChange={event => setArea(event.target.value)} /></Field><Field label="Район / местонахождение"><input value={region} onChange={event => setRegion(event.target.value)} /></Field>{input('technology', 'Технология строительства')}{select('projectType', 'Тип проекта', [['unknown','Уточнить'], ['standard','Типовой'], ['individual','Индивидуальный']])}
      {input('financingSource', 'Источник финансирования')}{lead.mortgageStatus !== 'not_needed' && <>{select('downPaymentMode', 'Первоначальный взнос', [['unknown','Уточнить'], ['with','С ПВ'], ['without','Без ПВ']])}
      <Field label="Вид ипотеки"><input list="loan-program-options" value={details.mortgageProgram ?? ''} onChange={event => set('mortgageProgram', event.target.value)} /><datalist id="loan-program-options"><option value="Семейная ипотека" /><option value="Обычная ипотека" /></datalist></Field></>}
      {select('electricity', '0.55 · Электроснабжение участка', [['unknown','Не уточнено'],['connected','Подключено'],['planned','Планируется подключение'],['absent','Отсутствует']])}{input('electricityPowerKw','Мощность, кВт','number')}
      {select('plotAction', 'Что сделать с участком', [['unknown','Уточнить'], ['select','Подобрать участок'], ['check','Проверить имеющийся участок']])}
      {select('plotResult', 'Результат по участку', [['unknown','В работе'], ['selected','Участок подобран'], ['verified','Участок проверен']])}
      {input('budgetScope', 'Что входит в бюджет')}{input('projectModel', 'Рассматриваемый проект')}{input('completionScope', 'Комплектация')}{input('desiredMoveInDate', 'Желаемый срок въезда', 'date')}{input('address', 'Адрес или ориентир участка')}{input('cadastralNumber', 'Кадастровый номер')}{input('landOwner', 'Собственник / основание пользования')}{input('accessRoad', 'Подъезд к участку')}</div></details>
    <details><summary><strong>Грунты и коммуникации</strong></summary><div className="form-grid form-grid--three">{input('groundInfo', 'Что известно о грунтах')}{select('groundSource', 'Источник сведений о грунтах', [['unknown','Не уточнён'],['client','Со слов клиента'],['report','Исследование / отчёт']])}{select('water','Вода',[['unknown','Не уточнено'],['well','Скважина'],['network','Сеть'],['planned','Нужно устроить'],['absent','Отсутствует']])}{select('sewage','Канализация',[['unknown','Не уточнено'],['existing','Есть'],['planned','Нужно устроить'],['absent','Отсутствует']])}</div></details>
    {lead.mortgageStatus !== 'not_needed' && <details open={lead.mortgageStatus === 'approved'}><summary><strong>Ипотека и первоначальный взнос</strong></summary><div className="form-grid form-grid--three">{input('bank','Банк')}{input('requestedLoan','Запрошенная сумма, ₽','number')}{input('approvedLoan','Одобренная сумма, ₽','number')}{input('approvalExpiresOn','Одобрение действует до','date')}{input('downPayment','Первоначальный взнос, ₽','number')}{input('downPaymentSource','Источники ПВ')}</div><label className="checkbox-label"><input type="checkbox" checked={details.downPaymentConfirmed === true} onChange={event => set('downPaymentConfirmed',event.target.checked)} /> Наличие средств на ПВ подтверждено источником ниже</label></details>}
    <div className="form-grid">{input('maternityCapital','Маткапитал в составе средств, ₽','number')}{input('additionalRequirements','Дополнительные пожелания')}{input('sourceNote','Источник сведений / ссылка на подтверждение')}</div>
    <button type="submit" className="button button--secondary">Сохранить сведения клиента</button>
  </form>;
}
