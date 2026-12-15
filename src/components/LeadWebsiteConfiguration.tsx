import { CheckCircle2 } from 'lucide-react';
import { type VelaLeadConfiguration } from '../domain/vela-lead-configuration';
import { money } from '../presentation/formatting';

export function LeadWebsiteConfiguration({ configuration, notes }: { configuration: VelaLeadConfiguration | null; notes?: string }) {
  if (!configuration) return notes ? <section className="lead-request lead-request--comment" aria-label="Комментарий к заявке"><h3>Комментарий к заявке</h3><div className="lead-request__comment">{notes}</div></section> : null;
  const { kind, land, packageName, total, pendingCount, groups, verified, comment, mortgage, metadata } = configuration;
  return <section className="lead-request" aria-label="Комплектация с сайта">
    <header className="lead-request__header"><h3>Комплектация с сайта</h3><span>ВЕЛА · {kind}</span></header>
    <div className="lead-request__summary">
      <div><small>Выбранная комплектация</small><strong>{packageName}</strong></div>
      <div><small>Земельный участок</small><strong>{land}</strong></div>
      <div className="lead-request__total"><small>Ориентир по выбранным позициям</small><strong>от {money(total)}</strong><span>{pendingCount ? `Без цены: ${pendingCount} поз. · рассчитываются отдельно` : 'По ценам на момент заявки'}</span></div>
    </div>
    {!verified && <p className="lead-request__warning">Цены отдельных позиций требуют сверки с версией каталога. Общая сумма показана из заявки; названия расшифрованы по известному каталогу.</p>}
    <div className="lead-request__groups">{groups.map(group => <section key={group.title} className="lead-request__group"><h4>{group.title}</h4><ul>{group.items.map(item => <li key={item.id}><CheckCircle2 size={19} aria-hidden="true" /><strong>{item.title}</strong><span className={typeof item.price === 'number' ? 'lead-request__price' : 'lead-request__pending'}>{typeof item.price === 'number' ? money(item.price) : item.price === null ? 'По расчёту' : 'Цена не подтверждена'}</span>{item.description && <p className="lead-request__description">{item.description}</p>}</li>)}</ul></section>)}</div>
    {mortgage && <div className="lead-request__notes"><h4>Ипотечный сценарий</h4><div className="lead-request__comment">{mortgage}</div></div>}
    {comment && <div className="lead-request__notes"><h4>Пожелания клиента / комментарий</h4><div className="lead-request__comment">{comment}</div></div>}
    <details className="lead-request__technical"><summary>Исходные данные заявки</summary><dl>{metadata.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><div className="lead-request__raw">{notes}</div></details>
  </section>;
}
