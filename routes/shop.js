
const db = require('../lib/db');
const { banner, esc, text, icon, botLink, page, back } = require('../lib/views');

// کاربر واردشده که تلگرامش وصل نیست، کد اتصال می‌گیرد و در ربات می‌فرستد
const telegramBlock = (user) => {
  if (!user) return '';
  if (db.get('SELECT tg_id FROM users WHERE id = ?', user.id)?.tg_id) return '<p class="box center">حسابت به تلگرام وصله ✅</p>';
  return `<form class="box stack narrow center" method="post" action="/telegram-link"><p>برای خرید و دریافت کانفیگ، حسابت رو به ربات وصل کن.</p><button class="btn ghost">گرفتن کد اتصال</button></form>`;
};

const user = (req, res, next) => (res.locals.user ? next() : back(req, res, '/login', 'اول وارد حساب کاربریت شو.'));
// کارت‌های صفحهٔ پشتیبانی؛ هر کدام فقط وقتی آیدی‌اش ثبت شده باشد نمایش داده می‌شود
const contact = (key, title, ic, button, main = false) => {
  const link = botLink(db.setting(key));
  if (!link) return '';
  const handle = `@${esc(db.setting(key).replace(/^@/, ''))}`;
  return `<article class="contact${main ? ' main' : ''}"><span class="orb">${icon(ic)}</span>
    <div class="info"><h3>${title}</h3><p>${esc(db.setting(`${key}_desc`))}</p></div>
    <button type="button" class="handle" data-copy="${handle}" title="کپی آیدی"><bdi>${handle}</bdi>${icon('copy')}</button>
    <a class="btn" href="${link}" rel="noopener noreferrer">${icon('send')}${button}</a></article>`;
};
const contacts = () => {
  const main = contact('support_telegram', 'پشتیبانی', 'chat', 'پیام به پشتیبانی', true);
  const rest = contact('shop_bot', 'خرید پنل', 'cart', 'ورود به ربات') + contact('channel', 'کانال تلگرام', 'send', 'عضویت در کانال');
  return main || rest ? `<div class="contacts">${main}${rest}</div>` : '';
};

module.exports = (app) => {
  // خرید و سرویس‌ها به ربات منتقل شده؛ آدرس‌های قدیمی هدایت می‌شوند
  app.get(['/panel', '/orders', '/wallet', '/support/:id'], (req, res) => res.redirect('/support'));
  app.get('/buy/:id', (req, res) => res.redirect('/plans'));

  app.get('/reseller', (req, res) => {
    const link = botLink(db.setting('shop_bot'));
    page(req, res, 'خرید پنل', `${banner('plan', 'خرید پنل', 'ثبت خرید پنل از طریق ربات تلگرام انجام میشه')}<div class="box narrow center">
      ${link ? `<a class="btn" href="${link}" rel="noopener noreferrer">خرید پنل در ربات تلگرام</a>` : '<p>ربات خرید پنل به‌زودی فعال میشه.</p>'}</div>`);
  });

  app.get('/support', (req, res) => page(req, res, 'پشتیبانی', `<div class="support">${banner('chat', 'پشتیبانی', 'برای ارتباط با ما توی تلگرام پیام بده')}
    ${telegramBlock(res.locals.user)}${contacts() || '<p class="box center">آیدی‌های تلگرام به‌زودی اضافه میشن.</p>'}</div>`));

  app.get('/guide', (req, res) => {
    const guides = [
      ['اندروید', 'v2rayNG', ['برنامه رو از منبع رسمیش (GitHub یا Google Play) نصب کن.', 'کانفیگ رو از ربات کپی کن.', 'توی برنامه + رو بزن و «Import config from clipboard» رو انتخاب کن.', 'کانفیگ رو انتخاب کن و دکمهٔ اتصال رو بزن.']],
      ['آیفون', 'Streisand یا V2Box', ['برنامه رو از App Store نصب کن.', 'کانفیگ رو از ربات کپی کن.', 'توی برنامه + رو بزن و افزودن از کلیپ‌بورد رو انتخاب کن.', 'اتصال رو روشن کن و اجازهٔ VPN رو تأیید کن.']],
      ['ویندوز', 'v2rayN', ['برنامه رو از صفحهٔ GitHub خودش دانلود کن.', 'کانفیگ رو کپی کن.', 'توی برنامه Ctrl+V بزن تا اضافه بشه.', 'سرور رو انتخاب کن و پراکسی سیستم رو فعال کن.']],
    ].map(([os, app_, steps]) => `<details class="box guide" name="os"><summary><span class="medal small">${icon('guide')}</span><span><b>${os}</b><small>${app_}</small></span></summary><ol>${steps.map((s) => `<li>${s}</li>`).join('')}</ol></details>`).join('');
    page(req, res, 'راهنمای اتصال', `<div class="narrow">${banner('guide', 'راهنمای اتصال', 'دستگاهت رو انتخاب کن')}${guides}</div>`);
  });

  app.get('/faq', (req, res) => {
    const faq = db.setting('faq').split(/\n\s*\n/).map((b) => {
      const [q, ...a] = b.trim().split('\n');
      return q ? `<details class="box"><summary>${esc(q)}</summary><p>${esc(a.join(' '))}</p></details>` : '';
    }).join('');
    page(req, res, 'سؤالات متداول', `<div class="narrow">${banner('help', 'سؤالات متداول', 'جواب پرتکرارترین سؤال‌ها')}${faq}<h2 class="title">بازگشت وجه</h2><p class="box pre">${esc(db.setting('terms'))}</p></div>`);
  });
};
