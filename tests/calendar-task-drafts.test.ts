import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

// Exercise the actual callback passed to WorkCalendar, not a copied implementation.
// This narrow source-level regression needs no DOM or additional dependencies.
const source = readFileSync(new URL('../src/pages/TasksPage.tsx', import.meta.url), 'utf8');
const expression = source.match(/<WorkCalendar\b[\s\S]*?\bopenTask=\{([\s\S]*?)\}\s+go=\{onNavigate\}/)?.[1];
assert.ok(expression, 'WorkCalendar must expose its openTask callback');

type Task = { id: string; completionNote?: string };
function calendar(visibleTasks: Task[]) {
  const draft = { selectedId: null as string | null, comment: '', completionNote: '' };
  const open = runInNewContext(`(${expression})`, {
    visibleTasks,
    setSelectedId: (id: string | null) => { draft.selectedId = id; },
    setComment: (text: string) => { draft.comment = text; },
    setCompletionNote: (text: string) => { draft.completionNote = text; },
  }) as (id: string) => void;
  return { draft, open, close: () => { draft.selectedId = null; } };
}

test('calendar: opening B clears A’s unsaved comment and waiting reason', () => {
  const { draft, open, close } = calendar([{ id: 'a' }, { id: 'b' }]);
  open('a');
  draft.comment = 'Препятствие только задачи A';
  close();
  open('b');
  assert.equal(draft.selectedId, 'b');
  assert.equal(draft.comment, '');
});

test('calendar: B without a saved result does not inherit A’s draft', () => {
  const { draft, open, close } = calendar([{ id: 'a' }, { id: 'b' }]);
  open('a');
  draft.completionNote = 'Результат только задачи A';
  close();
  open('b');
  assert.equal(draft.selectedId, 'b');
  assert.equal(draft.completionNote, '');
});

test('calendar: opening B restores B’s saved result, not A’s draft', () => {
  const { draft, open, close } = calendar([
    { id: 'a' }, { id: 'b', completionNote: 'Сохранённый результат B' },
  ]);
  open('a');
  draft.completionNote = 'Несохранённый результат A';
  close();
  open('b');
  assert.equal(draft.selectedId, 'b');
  assert.equal(draft.completionNote, 'Сохранённый результат B');
});

test('calendar: reopening the same task discards drafts and restores saved result', () => {
  const { draft, open, close } = calendar([{ id: 'a', completionNote: 'Сохранено A' }]);
  open('a');
  draft.comment = 'Несохранённый комментарий';
  draft.completionNote = 'Несохранённый результат';
  close();
  open('a');
  assert.deepEqual(draft, { selectedId: 'a', comment: '', completionNote: 'Сохранено A' });
});
