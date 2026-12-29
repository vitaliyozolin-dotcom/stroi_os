import { createHash } from 'node:crypto';
import { rememberDeviceField, rememberDeviceStyles } from './remember-device-field.js';

const escapeHtml = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;');

const passwordToggle = `
  const field = document.getElementById('password');
  const toggle = document.getElementById('show-password');
  function reveal(visible) {
    field.type = visible ? 'text' : 'password';
    toggle.setAttribute('aria-label', visible ? 'Скрыть пароль' : 'Показать пароль');
  }
  const destination = field.form.elements.namedItem('next');
  if (location.hash && !destination.value.includes('#')) destination.value += location.hash;
  toggle.hidden = false;
  toggle.addEventListener('click', () => reveal(field.type === 'password'));
  field.form.addEventListener('submit', () => reveal(false));
  window.addEventListener('pagehide', () => reveal(false));
`;
export const loginScriptHash = createHash('sha256').update(passwordToggle).digest('base64');

// Only return to local, read-only workspace destinations after sign-in.
export function loginDestination(value) {
  if (typeof value !== 'string' || value.length > 8192 || !/^\/(?![\/\\])/.test(value) || /[\u0000-\u001f\u007f]/.test(value)) return '/';
  try {
    const target = new URL(value, 'https://workspace.invalid');
    if (target.origin !== 'https://workspace.invalid') return '/';
    if (!/^\/(?:brand-tasks\/?|projects\/[^/]+\/[a-zA-Z0-9_-]+\/?|api\/documents\/file)?$/.test(target.pathname)) return '/';
    return target.pathname + target.search + target.hash;
  } catch { return '/'; }
}

export const loginPage = ({ next = '/', username = '', error = '', blocked = false, notice = '', rememberDevice = true } = {}) => `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="color-scheme" content="light">
  <meta name="theme-color" content="#F9F5F1">
  <meta name="application-name" content="ИКИОМА ОС" />
    <meta name="apple-mobile-web-app-title" content="ИКИОМА" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="default" />
    <link rel="icon" href="/favicon.ico?v=20261019" sizes="16x16 32x32 48x48" />
    <link rel="icon" type="image/png" sizes="32x32" href="/brand/icon-32-20261019.png" />
    <link rel="apple-touch-icon" sizes="180x180" href="/brand/icon-180-20261019.png" />
    <link rel="manifest" href="/manifest.webmanifest?v=20261019" />
  <title>Вход — ИКИОМА ОС</title>
  <link rel="stylesheet" href="/brand/ikioma-theme-20261207.css" />
  <style>
    *{box-sizing:border-box}
    body{margin:0;color:#172219;background:#f9f5f1;font:1rem/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif}
    header{padding:max(14px,env(safe-area-inset-top)) 20px 14px;display:flex;align-items:center;gap:10px;font-size:1.2rem;font-weight:700;background:var(--surface-card,#fffdfa);border-bottom:1px solid var(--border-subtle,#d8d9cf)}
    main{width:min(100% - 24px,440px);margin:clamp(16px,7vh,76px) auto max(20px,env(safe-area-inset-bottom))}
    .cover{display:flex;align-items:center;justify-content:space-between;min-height:144px;background:var(--surface-hero,#e5e8dc);border-radius:var(--radius-surface,14px);padding:12px 6px 12px 16px;margin-bottom:16px}
    h1{font-size:1.3rem;letter-spacing:-.03em;line-height:1.2;margin:0 0 10px}
    .cover p{font-size:.94rem;margin:0}
    .cover img{width:49%;height:auto;mix-blend-mode:multiply}
    form{padding:18px 16px;background:var(--surface-card,#fffdfa);border:1px solid var(--border-subtle,#d8d9cf);border-radius:var(--radius-surface,14px)}
    .field{margin-bottom:16px}
    .field label{display:block;font-weight:600;font-size:.9rem;margin-bottom:8px}
    .field input,button{font:inherit;color:inherit;border-radius:10px}
    .field input{width:100%;height:48px;padding:0 12px;background:var(--surface-card,#fffdfa);border:1px solid var(--border-control,#828c80)}
    input::placeholder,.help{color:var(--text-muted,#626b62);opacity:1}
    .password{position:relative}
    #password{padding-right:48px}
    button{cursor:pointer;border:none}
    #show-password{position:absolute;right:2px;top:2px;background:transparent;color:#515c53;padding:10px;width:44px;height:44px}
    #password[type=password]+button .slash{display:none}
    :focus-visible{outline:2px solid var(--focus-ring,#396744);outline-offset:2px}
    ${rememberDeviceStyles}
    .remember-device input{width:21px;height:21px;accent-color:var(--action-primary,#1c3821)}
    .submit{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:48px;font-weight:600;background:var(--action-primary,#1c3821);color:white}
    .submit svg{width:22px;height:22px}
    .access-screen button.submit:hover{background:#24492b}
    .access-screen button.submit:active{background:#142b19}
    .help{text-align:center;font-size:.875rem;margin:16px 0}
    .error,.notice{padding:12px 14px;margin-bottom:12px;border-radius:10px;font-size:.9rem;overflow-wrap:anywhere}
    .error{background:#f8e8e4;color:#963c32}
    .notice{background:#e7efe4;color:#315c39}
    @media(max-width:600px),(max-height:740px){main{margin-top:16px}}
    @media(max-width:375px),(max-height:620px){
      .cover{min-height:108px;margin-bottom:12px}
      .cover img{width:42%}
      h1{font-size:1.125rem}
      .cover p{font-size:.875rem}
      form{padding:14px 12px}
      .field{margin-bottom:10px}
    }
  </style>
</head>
<body class="access-screen">
  <header><img src="/brand/ikioma-mark-20261019.png" alt="" width="24" height="29">ИКИОМА</header>
  <main aria-labelledby="login-title">
    <div class="cover">
      <div><h1 id="login-title">Вход в систему</h1><p>Управление<br>строительством</p></div>
      <img src="/brand/login-house-20261220.jpg" width="480" height="320" alt="">
    </div>
    ${notice ? `<div class="notice" role="status">${escapeHtml(notice)}</div>` : ''}
      ${error ? `<div class="error" role="alert">${blocked ? 'Слишком много попыток. Повторите вход через 15 минут.' : 'Неверный логин или пароль.'}</div>` : ''}
      <form method="post" action="/api/auth/login">
        <input type="hidden" name="next" value="${escapeHtml(loginDestination(next))}">
        <div class="field"><label for="username">Телефон или почта</label><input id="username" name="username" type="text" value="${escapeHtml(username)}" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="+7 900 000-00-00 или email" required></div>
        <div class="field"><label for="password">Пароль</label><div class="password"><input id="password" name="password" type="password" autocomplete="current-password" required>
          <button type="button" id="show-password" aria-label="Показать пароль" aria-controls="password" hidden>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
              <path d="M2 12Q12 -2 22 12Q12 26 2 12Z"/><circle cx="12" cy="12" r="3"/>
              <path class="slash" d="M3 3l18 18"/>
            </svg>
          </button>
        </div></div>
        ${rememberDeviceField(rememberDevice)}
        <button class="submit" type="submit"><span>Войти</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h16m-6-6 6 6-6 6"/></svg></button>
      </form>
    <p class="help">Нет доступа?<br>Обратитесь к администратору проекта.</p>
  </main>
  <script>${passwordToggle}</script>
</body>
</html>`;
