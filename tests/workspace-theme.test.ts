import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const legacy = new Set([
  'components/finance-automation.css',
  'components/finance-budget-panel.css',
  'components/finance-ledger.css',
  'components/finance-payment-calendar.css',
  'components/finance-portfolio.css',
  'components/order-object-costs.css',
  'components/preparation-wizard.css',
  'components/project-lifecycle-dashboard.css',
  'components/schedule-payment-impact.css',
  'components/schedule-timeline.css',
  'components/schedule-work-views.css',
  'components/shared-payment.css',
  'components/simple-cash.css',
  'components/task-kanban.css',
  'components/treasury-panel.css',
  'components/treasury-planning.css',
  'dashboard-refinement.css',
  'design-system.css',
  'mobile-app.css',
  'overview-focus.css',
  'pages/customer-orders.css',
  'pages/finance-page.css',
  'pages/marketing-funnel.css',
  'pages/operations-pages.css',
  'pages/overview-dashboard.css',
  'pages/schedule-page.css',
  'project-sections.css',
  'styles.css',
]);

function sheets(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sheets(path);
    return path.endsWith('.css') ? [path] : [];
  });
}

test('new workspace styles use shared colors and radii', () => {
  for (const path of sheets('src').filter(path => !legacy.has(path.slice(4)))) {
    const css = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(css, /#[\da-f]{3,8}\b|\b(?:rgba?|hsla?)\(/i, path);
    assert.doesNotMatch(css, /border(?:-[a-z]+)*-radius\s*:[^;}]*?\d+(?:px|rem|em|%)/i, path);
  }
});

test('workspace and access screens reference the same public theme', () => {
  const match = readFileSync('index.html', 'utf8').match(/\/brand\/ikioma-theme-[0-9]+\.css/);
  assert.ok(match);
  for (const path of ['server/login-page.js', 'server/access-page.js']) {
    assert.ok(readFileSync(path, 'utf8').includes(match[0]), path);
  }
  assert.match(readFileSync('public' + match[0], 'utf8'), /--radius-surface:\s*14px/);
});
