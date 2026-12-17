import assert from 'node:assert/strict';
import test from 'node:test';
import { readVelaLeadConfiguration } from '../src/domain/vela-lead-configuration.ts';
const example = 'Исходная метка: ikioma.ru\nВЕЛА: Расчёт для участка. Участок подбираю.\nОриентир по\u00a0выбранным позициям с\u00a0ценой: от 2\u00a0443\u00a0000 ₽. Каталог 2026-11-13.1.\nСогласие: pd-20261113-v2. Страница: /.\nРаботы: door, foundation, roof.\nСвой вариант · с дополнениями. Без цены: 1.';
test('current client selection is decoded into the website order and historical price', () => {
  const result = readVelaLeadConfiguration(example)!;
  assert.ok(result.verified);
  assert.equal(result.total, 2443000);
  assert.equal(result.land, 'Участок подбираю');
  assert.equal(result.pendingCount, 1);
  assert.deepEqual(result.groups.map(group => group.title), ['Домокомплект', 'Основание и сборка', 'Кровля, окна и фасад']);
  assert.deepEqual(result.groups.flatMap(group => group.items.map(item => [item.id, item.price])), [['kit', 1725000], ['foundation', 228000], ['roof', 490000], ['door', null]]);
});
test('comments are separated from mortgage and attribution, without dropping notes', () => {
  const extra = '\nИпотека: 5 000 000 ₽, взнос 20%, 30 лет, ставка 6%.\nutm_source=yandex · utm_campaign=summer\nНужна терраса.\nУточнить два санузла.';
  const result = readVelaLeadConfiguration(example + extra)!;
  assert.equal(result.comment, 'Нужна терраса.\nУточнить два санузла.');
  assert.equal(result.mortgage, '5 000 000 ₽, взнос 20%, 30 лет, ставка 6%.');
  assert.equal(result.metadata.find(x => x.label === 'Реклама')?.value, 'utm_source=yandex · utm_campaign=summer');
});
test('domokomplekt-only leads do not invent optional works', () => {
  const note = example.replace('2\u00a0443\u00a0000', '1\u00a0725\u00a0000').replace('Работы: door, foundation, roof.', 'Домокомплект.').replace('Свой вариант · с дополнениями. Без цены: 1.', 'Домокомплект. Без цены: 0.');
  const result = readVelaLeadConfiguration(note)!;
  assert.ok(result.verified);
  assert.deepEqual(result.groups.flatMap(group => group.items.map(item => item.id)), ['kit']);
});
test('unknown version, unknown item, or mismatching amount never silently reprice an old request', () => {
  for (const note of [example.replace('2026-11-13.1', '2026-12-15.2'), example.replace('2\u00a0443\u00a0000', '2\u00a0400\u00a0000'), example.replace('roof.', 'roof, new-service.')]) {
    const result = readVelaLeadConfiguration(note)!;
    assert.equal(result.verified, false);
    assert.ok(result.groups.flatMap(g => g.items).every(item => item.price === undefined));
  }
  assert.equal(readVelaLeadConfiguration(example.replace('roof.', 'roof, new-service.'))?.groups.at(-1)?.items[0].id, 'new-service');
});
test('partial data and manual notes remain unchanged rather than inferring a quote', () => {
  for (const note of [undefined, 'ВЕЛА: Хочу построить дом', example.slice(0, -12), 'Поговорили с клиентом, работы: roof.']) assert.equal(readVelaLeadConfiguration(note), null);
});

test('new version includes exact new prices and descriptions without modifying old applications', () => {
  const note = example.replace('2\u00a0443\u00a0000', '2\u00a0593\u00a0000').replace('2026-11-13.1', '2026-12-15.1').replace('door, foundation, roof.', 'delivery, door, foundation, roof.').replace('Свой вариант · с дополнениями. Без цены: 1.', 'Свой вариант. Без цены: 0.');
  const result = readVelaLeadConfiguration(note)!;
  assert.ok(result.verified);
  assert.equal(result.total, 2593000);
  assert.equal(result.pendingCount, 0);
  const items = result.groups.flatMap(group => group.items);
  assert.equal(items.find(item => item.id === 'door')?.price, 65000);
  assert.equal(items.find(item => item.id === 'delivery')?.price, 85000);
  assert.match(items.find(item => item.id === 'delivery')?.description ?? '', /До 50 км/);
  assert.equal(readVelaLeadConfiguration(example)?.groups.flatMap(g => g.items).find(item => item.id === 'door')?.price, null);
});

test('heating from the draft catalog includes all three floor zones and the exact price', () => {
  const note = example.replace('2\u00a0443\u00a0000', '2\u00a0015\u00a0000').replace('2026-11-13.1', '2026-12-15.1').replace('door, foundation, roof.', 'heating.').replace('Без цены: 1.', 'Без цены: 0.');
  const result = readVelaLeadConfiguration(note)!;
  assert.ok(result.verified);
  const heating = result.groups.flatMap(group => group.items).find(item => item.id === 'heating');
  assert.equal(heating?.price, 290000);
  assert.match(heating?.description ?? '', /в кухне-гостиной, прихожей и санузле/);
});
