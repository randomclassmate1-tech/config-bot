const express = require('express');
const session = require('cookie-session');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const crypto = require('crypto');
const path = require('path');
const db = require('./lib/db');
const store = require('./lib/store');
const { SITE_NAME, esc, money, page, text, icon, banner, botLink } = require('./lib/views');

const PROD = Boolean(process.env.RAILWAY_ENVIRONMENT || process.env.NODE_ENV === 'production');
if (PROD && !process.env.SESSION_SECRET) throw new Error('SESSION_SECRET is not set');
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const ADMIN = (process.env.ADMIN_USERNAME || 'admin').toLowerCase();
const sha = (s) => crypto.createHash('sha256').update(s).digest();
// با عوض شدن رمز مدیر، نشست‌های قبلی باطل می‌شوند
const adminStamp = () => crypto.createHmac('sha256', SECRET).update(process.env.ADMIN_PASSWORD || '').digest('hex');

const app = express();
app.set('trust proxy', 1);
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: false, limit: '20kb' }));
app.use(session({ name: 'sid', secret: SECRET, maxAge: 7 * 24 * 60 * 60 * 1000, httpOnly: true, sameSite: 'lax', secure: PROD }));

app.use((req, res, next) => {
  req.body ||= {};
  req.session.t ||= crypto.randomBytes(16).toString('hex');
  if (req.method === 'POST' && req.body._csrf !== req.session.t) return res.status(403).send('صفحه منقضی شده. برگرد و دوباره امتحان کن.');
  if (req.session.admin && (!process.env.ADMIN_PASSWORD || req.session.admin !== adminStamp())) req.session.admin = undefined;
  res.locals.user = req.session.uid ? db.get('SELECT id, username FROM users WHERE id = ? AND blocked = 0', req.session.uid) : undefined;
  next();
});

function authForm(req, res, type, error = '', username = '', code = 200) {
  const reg = type === 'register';
  const title = reg ? 'ثبت‌نام' : 'ورود';
  page(req, res, title, `<form class="card" method="post" action="/${type}">
  <div class="art"><picture><source media="(min-width: 860px)" srcset="/${type}.svg"><img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" alt=""></picture></div>
  <div class="side">
  <h1>${title}</h1>
  ${error ? `<p class="error">${esc(error)}</p>` : ''}
  <label>نام کاربری<input name="username" value="${esc(username)}" dir="ltr" required autocomplete="username"></label>
  ${reg ? '<label>آیدی تلگرام (اختیاری)<input name="contact" dir="ltr" maxlength="50"></label>' : ''}
  <label>رمز عبور<span class="pass"><input type="password" name="password" dir="ltr" required ${reg ? 'minlength="8" autocomplete="new-password"' : 'autocomplete="current-password"'}><button type="button" class="eye">نمایش</button></span></label>
  ${reg ? '<div class="meter" aria-hidden="true"><i></i></div>' : ''}
  <button class="btn">${title}</button>
  <p>${reg ? 'حساب داری؟ <a href="/login">ورود</a>' : 'حساب نداری؟ <a href="/register">ثبت‌نام</a> · <a href="/login/code">ورود با کد ربات</a>'}</p>
  ${botLink(db.setting('shop_bot')) ? `<p class="hint">یا <a href="${botLink(db.setting('shop_bot'))}" rel="noopener noreferrer">حساب رو توی ربات بساز</a>.</p>` : ''}
  </div>
</form>`, { auth: true, code });
}

const limit = () => rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, skipSuccessfulRequests: true, message: 'تلاش زیاد بود. بعداً دوباره امتحان کن.' });
const signIn = (req, data) => { req.session = { t: crypto.randomBytes(16).toString('hex'), ...data }; };

app.get('/register', (req, res) => authForm(req, res, 'register'));
app.get('/login', (req, res) => authForm(req, res, 'login'));

app.post('/register', rateLimit({ windowMs: 60 * 60 * 1000, limit: 15 }), async (req, res) => {
  const username = text(req.body.username, 40).toLowerCase();
  const password = String(req.body.password || '');
  const fail = (m) => authForm(req, res, 'register', m, username, 400);
  if (!/^[a-z0-9_]{3,30}$/.test(username)) return fail('نام کاربری: ۳ تا ۳۰ حرف انگلیسی، عدد یا _');
  if (username === ADMIN || username === 'admin') return fail('این نام کاربری قابل استفاده نیست.');
  if (password.length < 8 || Buffer.byteLength(password) > 72) return fail('رمز باید حداقل ۸ کاراکتر و خیلی طولانی نباشه.');
  const hash = await bcrypt.hash(password, 12);
  let id;
  try {
    id = db.run('INSERT INTO users (username, contact, password_hash) VALUES (?, ?, ?)', username, text(req.body.contact, 50), hash).lastInsertRowid;
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return fail('این نام کاربری قبلاً گرفته شده.');
    throw e;
  }
  signIn(req, { uid: Number(id) });
  res.redirect('/support');
});

app.post('/login', limit(), async (req, res) => {
  const username = text(req.body.username, 40).toLowerCase();
  const password = String(req.body.password || '');
  const fail = () => authForm(req, res, 'login', 'نام کاربری یا رمز اشتباهه.', username, 401);
  if (username === ADMIN) {
    const expected = process.env.ADMIN_PASSWORD;
    if (!expected || !crypto.timingSafeEqual(sha(password), sha(expected))) return fail();
    signIn(req, { admin: adminStamp() });
    return res.redirect('/admin');
  }
  const user = db.get('SELECT id, password_hash FROM users WHERE username = ? AND blocked = 0', username);
  if (!user || !(await bcrypt.compare(password, user.password_hash))) return fail();
  signIn(req, { uid: user.id });
  res.redirect('/support');
});

app.post('/logout', (req, res) => { req.session = null; res.redirect('/'); });

// ورود بدون رمز: کاربر کد یک‌بارمصرفی را از ربات می‌گیرد
const codeForm = (req, res, error = '', username = '', code = 200) => page(req, res, 'ورود با کد ربات', `<form class="card" method="post" action="/login/code">
  <div class="side">
  <h1>ورود با کد ربات</h1>
  ${error ? `<p class="error">${esc(error)}</p>` : ''}
  <p class="hint">توی ربات «🔑 ورود به سایت» رو بزن تا نام کاربری و کد بگیری.</p>
  <label>نام کاربری<input name="username" value="${esc(username)}" dir="ltr" required autocomplete="username"></label>
  <label>کد ربات<input name="code" dir="ltr" maxlength="20" required autocomplete="one-time-code"></label>
  <button class="btn">ورود</button>
  <p>حساب نداری؟ ${botLink(db.setting('shop_bot')) ? `<a href="${botLink(db.setting('shop_bot'))}" rel="noopener noreferrer">از ربات بساز</a>` : '<a href="/register">ثبت‌نام</a>'}</p>
  </div>
</form>`, { auth: true, code });
app.get('/login/code', (req, res) => codeForm(req, res));
app.post('/login/code', limit(), (req, res) => {
  const username = text(req.body.username, 40);
  const r = store.consumeLoginCode(username, text(req.body.code, 20));
  if (r.error) return codeForm(req, res, r.error, username, 401);
  signIn(req, { uid: r.user_id });
  res.redirect('/wallet');
});

const shopBot = () => botLink(db.setting('shop_bot'));
// کاربر واردشده: خرید مستقیم با کیف پول سایت. بازدیدکننده: ورود، یا لینک ربات.
const buyButton = (p, me) => {
  if (me) return `<form method="post" action="/buy/${p.id}"><button class="btn">خرید با کیف پول</button></form>`;
  const bot = shopBot() ? `<a class="btn ghost" href="${shopBot()}" rel="noopener noreferrer">خرید از ربات</a>` : '';
  return `<a class="btn" href="/login">ورود برای خرید</a>${bot}`;
};
const planCards = (list, me) => list.map((p) => `<article class="feature plan tilt reveal">
    <span class="medal">${icon('plan')}</span><h3>${esc(p.name)}</h3><p class="price">${money(p.price)}</p>
    <ul><li><span>حجم</span><b>${esc(p.traffic)}</b></li><li><span>مدت</span><b>${p.days.toLocaleString('fa-IR')} روز</b></li><li><span>تعداد کاربر</span><b>${p.devices.toLocaleString('fa-IR')}</b></li></ul>
    ${buyButton(p, me)}</article>`).join('');
app.get('/plans', (req, res) => {
  const all = planCards(db.all('SELECT * FROM plans WHERE active = 1 ORDER BY price'), res.locals.user);
  page(req, res, 'پنل‌ها', `${banner('plan', 'همهٔ پنل‌ها', 'پنل مناسب خودت رو انتخاب کن')}<section id="plans"><div class="features">${all || '<p class="center wide">پنل‌ها به‌زودی اضافه میشن.</p>'}</div></section>`);
});

app.get('/', (req, res) => {
  const me = res.locals.user;
  const cta = me || req.session.admin
    ? `<div class="actions"><a class="btn magnet" href="${me ? '/configs' : '/admin'}">${me ? 'کانفیگ‌های من' : 'پنل مدیریت'}</a><a class="btn ghost magnet" href="#plans">پنل‌ها</a></div>`
    : `<div class="actions"><a class="btn magnet" href="/register">شروع کن ←</a>${shopBot() ? `<a class="btn ghost magnet" href="${shopBot()}" rel="noopener noreferrer">ساخت حساب در ربات</a>` : ''}<a class="btn ghost magnet" href="#plans">دیدن پنل‌ها</a></div>`;
  const popular = db.all('SELECT * FROM plans WHERE active = 1 AND popular = 1 ORDER BY price');
  const plans = planCards(popular.length ? popular : db.all('SELECT * FROM plans WHERE active = 1 ORDER BY price LIMIT 3'), me);
  const cards = [
    ['⚡', 'سفارش آسان', 'پنل رو انتخاب کن و از ربات تلگرام بخر.'],
    ['🔐', 'حساب امن', 'رمز عبورت به‌شکل امن ذخیره میشه.'],
    ['💬', 'پشتیبانی', 'توی تلگرام پیام بده و جواب بگیر.'],
  ].map(([i, t, d]) => `<article class="feature tilt reveal"><span class="icon">${i}</span><h3>${t}</h3><p>${d}</p></article>`).join('');
  page(req, res, 'صفحه اصلی', `<section class="hero">
  <div class="intro">
    <span class="badge">✦ ${esc(SITE_NAME)}</span>
    <h1>خرید کانفیگ،<br><em>ساده و سریع</em></h1>
    <p class="typing" data-words="انتخاب پنل در چند ثانیه|خرید از ربات تلگرام|پشتیبانی در تلگرام">انتخاب پنل در چند ثانیه</p>
    ${cta}
  </div>
  <div class="stage" aria-hidden="true"><canvas id="globe"></canvas></div>
</section>
<div class="marquee" aria-hidden="true"><div>${`<span>✦ ${esc(SITE_NAME)}</span><span>✦ ساده</span><span>✦ سریع</span><span>✦ NexFig</span>`.repeat(4)}</div></div>
<section id="plans"><h2 class="title reveal">پنل‌های محبوب</h2><div class="features">${plans || '<p class="center wide">پنل‌ها به‌زودی اضافه میشن.</p>'}</div><p class="center"><a class="btn ghost" href="/plans">دیدن همهٔ پنل‌ها</a></p></section>
<section class="steps"><h2 class="reveal">چطور بخرم؟</h2><ol>
  <li class="reveal"><b>۱</b><div><h3>انتخاب پنل</h3><p>پنل دلخواهت رو از همین سایت انتخاب کن.</p></div></li>
  <li class="reveal"><b>۲</b><div><h3>ورود به ربات</h3><p>دکمهٔ «خرید پنل» رو بزن.</p></div></li>
  <li class="reveal"><b>۳</b><div><h3>خرید و دریافت</h3><p>ادامهٔ خرید توی ربات تلگرام انجام میشه.</p></div></li>
</ol></section>
<section class="features space">${cards}</section>`);
});

require('./routes/shop')(app);
require('./routes/account')(app);
require('./routes/admin')(app);

app.use((req, res) => page(req, res, 'پیدا نشد', '<h1 class="center">این صفحه پیدا نشد.</h1>', { code: 404 }));
app.use((err, req, res, next) => { console.error(err); res.status(500).send('خطای سرور. دوباره امتحان کن.'); });

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`Running on port ${port}`);
  // ربات در همین پروسه اجرا می‌شود تا به دیتابیس و موجودی سایت دسترسی مستقیم داشته باشد
  require('./bot').start();
});
