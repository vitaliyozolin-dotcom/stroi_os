// Historical snapshot of the published ikioma-site catalog 2026-11-13.1.
// Keep old versions immutable: an incoming estimate must never be repriced.
const catalogVersion = '2026-11-13.1';
const newCatalogVersion = '2026-12-15.1';
type CatalogItem = { id: string; title: string; price: number | null; description?: string };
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

const newCatalog: CatalogGroup[] = [
  {
    "title": "Домокомплект",
    "items": [
      {
        "id": "kit",
        "title": "Домокомплект ВЕЛА",
        "price": 1725000,
        "description": "СИП-панели, раскроенные по проекту ВЕЛА. Точные толщины, количество и состав поставки — в спецификации; монтаж и доставка отдельно."
      }
    ]
  },
  {
    "title": "Основание и сборка",
    "items": [
      {
        "id": "foundation",
        "title": "Фундамент",
        "price": 228000,
        "description": "Свайное основание по проекту ВЕЛА: сваи, оголовки и монтаж. Тип и длина свай — после проверки грунта."
      },
      {
        "id": "assembly",
        "title": "Монтаж домокомплекта",
        "price": 450000,
        "description": "Сборка стен, перекрытий и конструкций домокомплекта на готовом фундаменте; материалы для соединений — по спецификации."
      }
    ]
  },
  {
    "title": "Кровля, окна и фасад",
    "items": [
      {
        "id": "roof",
        "title": "Устройство кровли",
        "price": 490000,
        "description": "Кровельное покрытие, подкровельные материалы, стандартные доборные элементы и монтаж. Водостоки отдельно."
      },
      {
        "id": "windows",
        "title": "Окна с ламинацией",
        "price": 528000,
        "description": "Окна с ламинацией по проёмам ВЕЛА: стеклопакеты, фурнитура, крепёж и монтаж."
      },
      {
        "id": "facade",
        "title": "Фасад",
        "price": 538000,
        "description": "Облицовка наружных стен, подсистема, доборные элементы и монтаж. Цоколь и терраса отдельно."
      },
      {
        "id": "door",
        "title": "Входная дверь с терморазрывом",
        "price": 65000,
        "description": "Одна входная дверь с терморазрывом, фурнитура, доставка с комплектом и установка."
      }
    ]
  },
  {
    "title": "Наружные работы",
    "items": [
      {
        "id": "gutters",
        "title": "Водосточная система",
        "price": 42000,
        "description": "Желоба, воронки, трубы, крепления и монтаж по кровле ВЕЛА. Без подземного ливневого отвода."
      },
      {
        "id": "terrace",
        "title": "Отделка террасы",
        "price": 135000,
        "description": "Настил террасы 22,2 м², лаги по готовому основанию, крепёж, защитное покрытие и монтаж."
      },
      {
        "id": "steps",
        "title": "Ступени и крыльцо",
        "price": 75000,
        "description": "Входная группа: до трёх ступеней шириной до 1,2 м, каркас, настил и монтаж."
      },
      {
        "id": "plinth",
        "title": "Отделка цоколя",
        "price": 105000,
        "description": "Облицовка цоколя до 24 м², подсистема, доборные элементы и монтаж."
      },
      {
        "id": "delivery",
        "title": "Доставка и разгрузка",
        "price": 85000,
        "description": "До 50 км по дороге от производства в Стрельне: до двух рейсов, погрузка и стандартная разгрузка манипулятором при доступном подъезде. Дополнительные рейсы и расстояние — по согласованию."
      }
    ]
  },
  {
    "title": "Инженерия",
    "items": [
      {
        "id": "electric",
        "title": "Электрика",
        "price": 380000,
        "description": "До 45 внутренних точек: щит, защитная автоматика, кабельная разводка, розетки, выключатели и монтаж. Светильники и наружная трасса отдельно."
      },
      {
        "id": "heating",
        "title": "Отопление",
        "price": 290000,
        "description": "Электрический тёплый пол в кухне-гостиной, прихожей и санузле (три зоны с отдельными терморегуляторами); конвекторы в остальных отапливаемых помещениях по теплотехническому расчёту. Нагревательные элементы, датчики, монтаж и подключение включены."
      },
      {
        "id": "water",
        "title": "Водоснабжение",
        "price": 160000,
        "description": "Внутренняя разводка горячей и холодной воды до 6 точек, запорная арматура, водонагреватель 80 л и монтаж. Скважина и сантехника отдельно."
      },
      {
        "id": "sewer",
        "title": "Канализация",
        "price": 75000,
        "description": "Внутренняя разводка канализации до 5 точек, трубы, фасонные части и вывод из дома. Очистная станция отдельно."
      },
      {
        "id": "ventilation",
        "title": "Вентиляция",
        "price": 150000,
        "description": "Вытяжка в санузле и кухонной зоне, до 5 приточных клапанов, воздуховоды и монтаж. Без рекуператора."
      },
      {
        "id": "plumbing",
        "title": "Сантехника",
        "price": 215000,
        "description": "Комплект для одного санузла: унитаз, тумба с раковиной, смесители, душевой трап и перегородка; установка. Отделка помещения отдельно."
      },
      {
        "id": "external",
        "title": "Подключение внешних коммуникаций",
        "price": 85000,
        "description": "Кабельная трасса до 15 м от готовой точки электроподключения до дома, траншея и монтаж. Плата сетевой компании не включена."
      },
      {
        "id": "well",
        "title": "Скважина",
        "price": 350000,
        "description": "Бурение до 40 м, обсадка, насос, адаптер, автоматика, ввод воды до 10 м. Условия геологии уточняются; водоочистка отдельно."
      },
      {
        "id": "septic",
        "title": "Септик или локальная очистная система",
        "price": 235000,
        "description": "Локальная очистная станция на 4–5 человек, земляные работы в обычном грунте, труба до 5 м, монтаж и запуск."
      }
    ]
  },
  {
    "title": "Внутренняя отделка",
    "items": [
      {
        "id": "rough",
        "title": "Предчистовая отделка",
        "price": 450000,
        "description": "Подготовка внутренних поверхностей, обшивка предусмотренных проектом участков стен, подготовка пола и основания санузла под отделку."
      },
      {
        "id": "finish",
        "title": "Чистовая отделка",
        "price": 950000,
        "description": "По готовой предчистовой основе: отделка стен, ламинат, натяжные потолки, межкомнатные двери, плинтусы и отделка одного санузла. Без мебели и сантехнических приборов."
      }
    ]
  }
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
  const matchingCatalog = version === newCatalogVersion ? newCatalog : catalog;
  const known = matchingCatalog.flatMap(group => group.items).filter(item => selection.has(item.id));
  const unknown = [...selection].filter(id => !known.some(item => item.id === id));
  const verified = (version === catalogVersion || version === newCatalogVersion) && unknown.length === 0 && known.reduce((sum, item) => sum + (item.price ?? 0), 0) === total && known.filter(item => item.price === null).length === pendingCount;
  const groups = matchingCatalog.map(group => ({ title: group.title, items: group.items.filter(item => selection.has(item.id)).map(({ id, title, price, description }) => ({ id, title, price: verified ? price : undefined, ...(verified && description ? { description } : {}) })) })).filter(group => group.items.length > 0);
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
