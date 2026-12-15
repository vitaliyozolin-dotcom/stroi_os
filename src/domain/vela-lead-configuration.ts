// Historical snapshot of the published ikioma-site catalog 2026-11-13.1.
// Keep old versions immutable: an incoming estimate must never be repriced.
const catalogVersion = '2026-11-13.1';
type CatalogItem = { id: string; title: string; price: number | null };
type CatalogGroup = { title: string; items: CatalogItem[] };
const catalog: CatalogGroup[] = [
  { title: 'Домокомплект', items: [{ id: 'kit', title: 'Домокомплект ВЕЛА', price: 1725000 }] },
  { title: 'Основание и сборка', items: [
    { id: 'foundation', title: 'Фундамент', price: 228000 }, { id: 'assembly', title: 'Монтаж домокомплекта', price: 450000 },
  ] },
  { title: 'Кровля, окна и фасад', items: [
    { id: 'roof', title: 'Устройство кровли', price: 490000 }, { id: 'windows', title: 'Окна с ламинацией', price: 528000 }, { id: 'facade', title: 'Фасад', price: 538000 }, { id: 'door', title: 'Входная дверь с терморазрывом', price: null },
  ] },
  { title: 'Наружные работы', items: [
    { id: 'gutters', title: 'Водосточная система', price: null }, { id: 'terrace', title: 'Отделка террасы', price: null }, { id: 'steps', title: 'Ступени и крыльцо', price: null }, { id: 'plinth', title: 'Отделка цоколя', price: null }, { id: 'delivery', title: 'Доставка и разгрузка', price: null },
  ] },
  { title: 'Инженерия', items: [
    { id: 'electric', title: 'Электрика', price: null }, { id: 'heating', title: 'Отопление', price: null }, { id: 'water', title: 'Водоснабжение', price: null }, { id: 'sewer', title: 'Канализация', price: null }, { id: 'ventilation', title: 'Вентиляция', price: null }, { id: 'plumbing', title: 'Сантехника', price: null }, { id: 'external', title: 'Подключение внешних коммуникаций', price: null }, { id: 'well', title: 'Скважина', price: null }, { id: 'septic', title: 'Септик или локальная очистная система', price: null },
  ] },
  { title: 'Внутренняя отделка', items: [
    { id: 'rough', title: 'Предчистовая отделка', price: null }, { id: 'finish', title: 'Чистовая отделка', price: null }, { id: 'other', title: 'Дополнительные пожелания', price: null },
  ] },
];

type SelectedItem = Omit<CatalogItem, 'price'> & { price?: number | null };
export type VelaLeadConfiguration = {
  kind: string; land: string; packageName: string; total: number; pendingCount: number; version: string;
  groups: { title: string; items: SelectedItem[] }[];
  verified: boolean; comment: string; mortgage: string; metadata: { label: string; value: string }[];
};

// Parse only the complete fixed legacy website envelope, not arbitrary manager notes.
// The inbound IDs are sorted alphabetically; presentation uses the site's catalog order.
export function readVelaLeadConfiguration(notes?: string): VelaLeadConfiguration | null {
  if (!notes) return null;
  const envelope = /^(?:Исходная метка: ([^\r\n]+)\r?\n)?ВЕЛА:\s*(Расчёт для участка|Финансирование|Консультация по ВЕЛА)\.\s*(Есть участок|Участок подбираю|Пока не определился)\.\s*Ориентир по\s+выбранным позициям с\s+ценой:\s*от\s+([\d\s\u00a0\u202f]+)\s*₽\.\s*Каталог (\d{4}-\d{2}-\d{2}\.\d+)\.\s*Согласие:\s*([\w-]+)\.\s*Страница:\s*(\/[\w/-]*)\.\s*(?:Работы:\s*([a-z][a-z0-9-]*(?:,\s*[a-z][a-z0-9-]*)*)\.|Домокомплект\.)\s*([^\r\n]+?)\.\s*Без цены:\s*(\d+)\./u.exec(notes.trim());
  if (!envelope) return null;
  const [, source, kind, land, amount, version, consent, page, works, packageName, pending] = envelope;
  const total = Number(amount.replace(/\s/g, ''));
  const pendingCount = Number(pending);
  if (!Number.isSafeInteger(total) || total <= 0 || !Number.isSafeInteger(pendingCount)) return null;
  const selection = new Set(['kit', ...(works?.split(/,\s*/) ?? [])]);
  const known = catalog.flatMap(group => group.items).filter(item => selection.has(item.id));
  const unknown = [...selection].filter(id => !known.some(item => item.id === id));
  const verified = version === catalogVersion && unknown.length === 0 && known.reduce((sum, item) => sum + (item.price ?? 0), 0) === total && known.filter(item => item.price === null).length === pendingCount;
  const groups = catalog.map(group => ({ title: group.title, items: group.items.filter(item => selection.has(item.id)).map(({ id, title, price }) => ({ id, title, price: verified ? price : undefined })) })).filter(group => group.items.length > 0);
  if (unknown.length) groups.push({ title: 'Позиции для уточнения', items: unknown.map(id => ({ id, title: `Позиция ${id}`, price: undefined })) });
  const metadata = [{ label: 'Версия каталога', value: version }, { label: 'Согласие', value: consent }, { label: 'Страница', value: page }];
  if (source) metadata.unshift({ label: 'Источник', value: source });
  const tail = notes.trim().slice(envelope[0].length).trim();
  const lines = tail ? tail.split(/\r?\n/) : [];
  let mortgage = '';
  if (lines[0] && /^Ипотека: .+, взнос [\d.,]+%, \d+ лет, ставка [\d.,]+%\.$/u.test(lines[0])) mortgage = lines.shift()!.slice('Ипотека: '.length);
  if (lines[0] && /^(?:utm_(?:source|medium|campaign|content|term)|yclid)=/u.test(lines[0])) metadata.push({ label: 'Реклама', value: lines.shift()! });
  return { kind, land, packageName, total, pendingCount, version, groups, verified, comment: lines.join('\n'), mortgage, metadata };
}
