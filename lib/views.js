const SITE_NAME = process.env.SITE_NAME || 'نکس‌فیگ';
// آدرس عمومی سایت: اول SITE_URL، وگرنه دامنهٔ خود Railway
const SITE_URL = (process.env.SITE_URL || (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : '')).replace(/\/$/, '');

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => `${Number(n || 0).toLocaleString('fa-IR')} تومان`;
const date = (s) => s ? new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z').toLocaleDateString('fa-IR', { timeZone: 'Asia/Tehran' }) : '—';
// عددهای فارسی و عربی را به انگلیسی تبدیل می‌کند
const digits = (v) => String(v ?? '').replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 1776).replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 1632).replace(/[,٬\s]/g, '');
const int = (v) => (/^\d{1,12}$/.test(digits(v)) ? Number(digits(v)) : NaN);
const text = (v, max) => String(v ?? '').trim().slice(0, max);

const table = (head, rows) => `<div class="table"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
<tbody>${rows.join('') || `<tr><td colspan="${head.length}">چیزی ثبت نشده.</td></tr>`}</tbody></table></div>`;

const ICONS = {
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10M10 20v-6h4v6"/>',
  send: '<path d="M21 4L3 11l6 2.5L11 20l3.5-4.5L19 18z"/><path d="M9 13.5L21 4"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="3"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
  plan: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  cart: '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 11h18M7 15h4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-7 15-7 16 0"/>',
  shield: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  guide: '<path d="M4 5c3-2 6-1 8 1 2-2 5-3 8-1v14c-3-2-6-1-8 1-2-2-5-3-8-1z"/><path d="M12 6v14"/>',
  chat: '<path d="M4 5h16v11H10l-5 4v-4H4z"/><path d="M8 9h8M8 12h5"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.6c-.8.4-1 .9-1 1.9M12 17v.2"/>',
  wallet: '<path d="M4 7h14a2 2 0 0 1 2 2v10H4a1 1 0 0 1-1-1V6a2 2 0 0 1 2-2h12"/><circle cx="16" cy="14" r="1.4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>',
};
const icon = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
const banner = (name, title, sub = '') => `<div class="banner"><span class="medal">${icon(name)}</span><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>`;
const botLink = (v) => { const b = String(v).replace(/^@/, ''); return /^\w{4,32}$/.test(b) ? `https://t.me/${b}` : ''; };

function page(req, res, title, body, { auth = false, code = 200 } = {}) {
  const me = res.locals.user;
  const logout = '<form method="post" action="/logout"><button class="link">خروج</button></form>';
  const nav = req.session.admin ? `<a href="/admin">مدیریت</a>${logout}`
    : me ? `<a href="/wallet">کیف پول</a><a href="/configs">کانفیگ‌ها</a><a href="/support">پشتیبانی</a>${logout}`
      : '<a href="/login">ورود</a><a class="btn small" href="/register">ثبت‌نام</a>';
  const flash = req.session.msg ? `<p class="flash">${esc(req.session.msg)}</p>` : '';
  req.session.msg = undefined;
  const links = [['/plans', 'پنل‌ها', 'plan'], ['/guide', 'راهنمای اتصال', 'guide'], ['/faq', 'سؤالات متداول', 'help'], ['/support', 'پشتیبانی', 'chat'], ['/reseller', 'خرید پنل', 'cart']]
    .map(([h, l, i]) => `<a href="${h}"${req.path === h ? ' aria-current="page"' : ''}>${icon(i)}<span>${l}</span></a>`).join('');
  const footer = auth ? '' : `<footer><nav class="foot" aria-label="پیوندهای پایین سایت">${links}</nav><p>${esc(SITE_NAME)}</p></footer>`;
  const html = `<!doctype html>
<html lang="fa" dir="rtl"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | ${esc(SITE_NAME)}</title>
<meta name="theme-color" content="#020206">
<link rel="icon" href="/logo.svg">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;700;900&display=swap">
<link rel="stylesheet" href="/style.css">
<script src="/app.js" defer></script>
</head><body class="${auth ? 'auth' : ''}">
<div class="progress" aria-hidden="true"></div>
<div class="bg" aria-hidden="true"><i></i><i></i><i></i><canvas id="net"></canvas></div>
<header><a class="logo" href="/"><img src="/logo.svg" alt="" width="34" height="34"><span>${esc(SITE_NAME)}</span></a><nav>${req.path === '/' ? '' : `<a class="home" href="/">${icon('home')}صفحهٔ اصلی</a>`}${nav}</nav></header>
<main>${flash}${body}</main>${footer}
</body></html>`;
  // توکن ضد CSRF داخل همهٔ فرم‌ها
  res.status(code).set('Cache-Control', 'no-store').send(html.replace(/<form([^>]*method="post"[^>]*)>/g,
    `<form$1><input type="hidden" name="_csrf" value="${req.session.t}">`));
}

const back = (req, res, to, msg) => { req.session.msg = msg; res.redirect(to); };

module.exports = { botLink, icon, banner, SITE_NAME, SITE_URL, esc, money, date, int, digits, text, table, page, back };
