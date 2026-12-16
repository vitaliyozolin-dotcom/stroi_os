import assert from 'node:assert/strict';
import test from 'node:test';
import { validateProjectFundingChanges } from '../src/domain/project-funding.js';
import { escrowFundingBlockers } from '../src/domain/sales-workflow.js';
import { seedState } from '../src/seed.ts';

const fact = (amountCents: number) => ({ amountCents, date: '2026-12-10', source: 'Выписка' });
const candidate = (escrow: Record<string, ReturnType<typeof fact>>) => {
  const next = structuredClone(seedState);
  next.project.funding = { route: 'escrow', bank: 'Банк', escrowAccountReference: 'test', changeReason: 'Сверка', escrow };
  return next;
};
const check = (escrow: Record<string, ReturnType<typeof fact>>) =>
  validateProjectFundingChanges(null, candidate(escrow), { role: 'management', name: 'Тест' }, '2026-12-16T10:00:00Z');

test('escrow evidence requires a complete, ordered chain, partial funding stays valid', () => {
  const deposited = fact(500000000), planned = fact(951714500);
  assert.equal(check({ planned, deposited }), '');
  assert.ok(escrowFundingBlockers(candidate({ planned, deposited })).length);
  assert.match(check({ deposited, received: planned }), /раскрытие/);
  assert.match(check({ released: deposited }), /поступление/);
  assert.ok(check({ deposited, released: deposited, received: planned }));
  assert.equal(check({ deposited, released: deposited, received: deposited }), '');
});
