import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { allowedPages, pageLabel } from '../src/presentation/navigation.ts';

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('management workspace has a real profile logout and no client-cabinet navigation', () => {
  const app = source('src/App.tsx');
  const overview = source('src/pages/OverviewPage.tsx');

  assert.match(app, /action="\/api\/auth\/logout" method="post"/);
  assert.match(app, /return fullNavigation\.filter\(\(item\) => item\.id !== 'settings' && item\.id !== 'client'\)/);
  assert.equal(allowedPages('management').includes('client'), false);
  assert.doesNotMatch(overview, /onNavigate\('client'\)/);
});

test('training is accessible from the employee profile without an overview banner', () => {
  const app = source('src/App.tsx');
  const help = source('src/components/HelpCenter.tsx');
  assert.doesNotMatch(help + app, /help-welcome|welcomeHost|Я помогу освоиться/);
  assert.match(app, /role="menuitem" onClick=\{showTraining\}[^<]*<BookOpen[^>]*\/> Обучение/);
  assert.match(app, /trainingInvite && role !== 'client'/);
  assert.match(app, /setTrainingInvite\(false\)\}>Пропустить/);
  assert.match(source('src/main.tsx'), /window\.history\.replaceState/);
  assert.match(source('server/index.js'), /session\.offerTraining \? '\/#welcome-training' : '\/'/);
  assert.match(help, /localStorage\.getItem\(COMPLETED_KEY\)/);
});

test('feedback is available independently of training and submits the chosen workspace section', () => {
  const help = source('src/components/HelpCenter.tsx');

  assert.match(help, /aria-label="Предложения разработчику"[^>]*onClick=\{openFeedback\}/);
  assert.match(help, /select value=\{feedback\.page\}/);
  assert.match(help, /JSON\.stringify\(\{ projectId, \.\.\.feedback \}\)/);
  assert.equal(pageLabel('overview'), 'Главная');
  assert.equal(pageLabel('finance'), 'Финансы');
  assert.equal(pageLabel('Старый раздел'), 'Старый раздел');
  assert.ok(help.includes("requestApi('/api/developer-feedback'"));
  assert.ok(source('src/infrastructure/api-http.ts').includes('fetch(input, init)'));
  assert.match(help, /completed\.length >= topics\.length/);
  assert.match(help, /else onCloseProjects\(\)/);
});

test('management feedback floats outside the header with mobile navigation clearance', () => {
  const app = source('src/App.tsx');
  const help = source('src/components/HelpCenter.tsx');
  const mobile = source('src/mobile-app.css');
  assert.match(app, /role === 'management' && <HelpCenter/);
  assert.doesNotMatch(app + help + source('src/variant-a.css'), /feedback-slot/);
  assert.match(help, /<div className="help-fab-wrap">[\s\S]*?<span>Предложения<\/span>/);
  const desktop = source('src/styles.css');
  assert.match(desktop, /\.help-fab-wrap\s*\{[^}]*position:\s*fixed/);
  assert.match(desktop, /:has\(> \.help-fab-wrap\) \.page-container\s*\{[^}]*padding-right:[^}]*var\(--feedback-width\)/);
  assert.match(mobile, /\.help-fab-wrap\s*\{[^}]*bottom:[^}]*env\(safe-area-inset-bottom\)/);
  assert.match(mobile, /:has\(> \.help-fab-wrap\) \.mobile-bottom-nav\s*\{[^}]*padding-right:[^}]*var\(--feedback-width\)/);
});

test('IKIOMA lead ingress is public only for the dedicated endpoint and protected origins', () => {
  const routes = source('server/public-routes.js');
  const leads = source('sites/leads/routes.js');

  assert.match(routes, /'\/api\/public\/leads'/);
  assert.match(leads, /https:\/\/ikioma\.ru/);
  assert.match(leads, /https:\/\/www\.ikioma\.ru/);
  assert.match(leads, /PUBLIC_LEAD_PROJECT_ID = 'ikioma-sales'/);
  assert.match(leads, /telegramNotified/);
  assert.match(leads, /duplicateAfter/);
  assert.match(leads, /timeoutMs: 3_000/);
  assert.match(leads, /claimPublicLeadRateLimit/);
  assert.match(leads, /rate_limit_exceeded/);
  assert.match(leads, /request\.headers\.get\('oai-client-ip'\)/);
  assert.match(leads, /request\.headers\.get\('cf-connecting-ip'\)/);
  assert.match(source('server/index.js'), /headers\.set\('oai-client-ip', clientKey\(incoming\)\)/);
});

test('the user-facing product is consistently branded as IKIOMA OS', () => {
  const userFacingFiles = [
    'index.html',
    'src/App.tsx',
    'src/components/CounterpartyModal.tsx',
    'src/components/HelpCenter.tsx',
    'src/pages/ClientPage.tsx',
    'src/pages/FinancePage.tsx',
    'src/pages/MarketingPage.tsx',
    'src/pages/ProjectPage.tsx',
    'src/pages/SettingsPage.tsx',
    'src/seed.ts',
    'sites/worker.js',
  ].map(source).join('\n');

  assert.doesNotMatch(userFacingFiles, /СтройОС|СТРОЙОС/);
  assert.match(source('src/App.tsx'), /ИКИОМА <span>ОС<\/span>/);
  assert.match(source('src/components/HelpCenter.tsx'), /Обучение ИКИОМА ОС/);
});

test('lead timing and conversational Telegram summaries are visible and supported', () => {
  const marketing = source('src/pages/MarketingPage.tsx');
  const settings = source('src/presentation/settings/IntegrationSettings.tsx') + source('src/presentation/settings/useIntegrationSettings.ts');
  const worker = source('sites/worker.js');
  const bootstrap = source('sites/integrations/telegram-bootstrap.js');

  assert.match(marketing, /Поступила: \{formatDateTime\(lead\.createdAt\)\}/);
  assert.match(settings, /Формы на ikioma\.ru/);
  assert.match(source('sites/telegram/update-handler.js'), /command\.name === 'stages'/);
  assert.match(source('sites/telegram/update-handler.js'), /command\.name === 'done'/);
  assert.match(source('sites/telegram/update-handler.js'), /command\.name === 'finance'/);
  assert.match(bootstrap, /command: 'finance'/);
  assert.match(source('sites/telegram/commands.js'), /naturalTelegramIntent/);
  assert.match(source('sites/telegram/update-handler.js'), /repliedToBot/);
});


test('Telegram common chat recheck is webhook-backed, observable and honestly labelled', () => {
  const settings = source('src/presentation/settings/IntegrationSettings.tsx') + source('src/presentation/settings/useIntegrationSettings.ts');
  const worker = source('sites/worker.js');
  const integrationRoutes = source('sites/integrations/routes.js');
  const webhook = source('sites/telegram/webhook.js');

  assert.match(source('sites/runtime/initialization.js'), /CREATE TABLE IF NOT EXISTS telegram_chat_candidates/);
  assert.match(webhook, /rememberTelegramChatCandidates\(env\.DB, update\)/);
  assert.match(worker, /readObservedTelegramChats/);
  assert.match(worker, /createIntegrationHandlers/);
  assert.match(integrationRoutes, /verifyAndStoreTelegramChat\(env, chat, bot\)/);
  assert.match(settings, /const recheckTelegram = async/);
  assert.match(settings, /integrationChecking \? 'Проверяем…'/);
  assert.match(settings, /telegramHeadquartersReady = Boolean\(integrationStatus\?\.telegramCommon && integrationStatus\?\.telegramInbound\)/);
  assert.match(settings, /aria-live="polite"/);
});


test('Telegram uses the VPS host network relay and reports real upstream failures', () => {
  const compose = source('compose.yaml');
  const relay = source('server/telegram-relay.js');
  const repair = source('server/repair-telegram.js');
  const transport = source('sites/telegram/transport.js');

  assert.match(compose, /telegram-relay:/);
  assert.match(compose, /network_mode: host/);
  assert.match(compose, /TELEGRAM_API_BASE: http:\/\/host\.docker\.internal:18787/);
  assert.match(compose, /TELEGRAM_RELAY_SECRET:/);
  assert.doesNotMatch(compose, /telegram_ipv6:/);
  assert.match(relay, /family: 6/);
  assert.match(relay, /isPrivateRelayClient/);
  assert.match(relay, /relay_secret_invalid/);
  assert.match(repair, /TELEGRAM_API_BASE/);
  assert.match(repair, /networkErrorDetails/);
  assert.match(repair, /сеть контейнера недоступна/);
  assert.match(transport, /telegramApiUrl/);
  assert.match(transport, /telegramTransportHeaders/);
});

test('Telegram webhook is restored safely when the app starts', () => {
  const server = source('server/index.js');
  const webhook = source('server/telegram-webhook.js');
  const repair = source('server/repair-telegram.js');

  assert.match(server, /ensureTelegramWebhook\(process\.env\)/);
  assert.match(webhook, /getWebhookInfo/);
  assert.match(webhook, /setWebhook/);
  assert.match(webhook, /drop_pending_updates: false/);
  assert.doesNotMatch(webhook, /deleteWebhook/);
  assert.match(repair, /TELEGRAM_REPAIR_DISCOVER/);
  assert.match(repair, /TELEGRAM_WEBHOOK_READY pending=preserved/);
});

test('Telegram explains exactly what is read, drafted, saved or ignored', () => {
  const worker = source('sites/telegram/update-handler.js');
  const rendering = source('sites/telegram/rendering.js');
  const bootstrap = source('sites/integrations/telegram-bootstrap.js');

  assert.match(source('sites/telegram/update-handler.js'), /command\.name === 'note'/);
  assert.match(worker, /action === 'nc'/);
  assert.match(source('src/application/project-records.js'), /fieldReports: \[report/);
  assert.match(worker, /Ничего не записано в ИКИОМА ОС/);
  assert.match(rendering, /Молчание никогда не означает сохранение/);
  assert.match(worker, /telegramCommandSuggestion/);
  assert.match(bootstrap, /command: 'note'/);
  assert.match(worker, /naturalTelegramCommand/);
  assert.match(worker, /addressedToBot/);
});

test('Telegram webhook retries failures and reclaims only stale processing updates', () => {
  const worker = source('sites/worker.js');
  const transport = source('sites/telegram/transport.js');
  const webhook = source('sites/telegram/webhook.js');

  const inbox = source('sites/telegram/inbox.js');
  assert.match(inbox, /TELEGRAM_UPDATE_LEASE_MS = 360_000/);
  assert.match(worker, /export const claimTelegramUpdate/);
  assert.match(inbox, /WHERE update_id = \? AND status = 'processing' AND received_at = \?/);
  assert.match(webhook, /return json\(\{ ok: false, error: 'telegram_update_failed' \}, 503\)/);
  assert.doesNotMatch(webhook, /context\.waitUntil\(work\)/);
  assert.match(transport, /signal: AbortSignal\.timeout\(timeoutMs\)/);
});
