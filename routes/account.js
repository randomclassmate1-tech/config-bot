const db = require('../lib/db');
const store = require('../lib/store');
const { banner, esc, money, date, int, text, table, page, back, botLink } = require('../lib/views');

const STATUS = { pending: 'در انتظار', done: 'انجام شد', rejected: 'لغو/رد شده' };
const badge = (s) => `<span class="badge">${STATUS[s] || esc(s)}</span>`;

// ورود لازم است؛ کاربر مسدود‌شده در middleware مرکزی res.locals.user نیست
const account = (req, res, next) => (res.locals.user ? next() : back(req, res, '/login', 'اول وارد حساب کاربریت شو.'));

module.exports = (app) => {
  app.get('/wallet', account, (req, res) => {
    const me = db.get('SELECT id, balance, tg_id FROM users WHERE id = ?', res.locals.user.id);
    const card = db.setting('card_number');
    const holder = db.setting('card_holder');
    const bot = botLink(db.setting('shop_bot'));
    const ledger = db.all('SELECT amount, note, created_at FROM wallet_log WHERE user_id = ? AND hidden = 0 ORDER BY id DESC LIMIT 50', me.id)
      .map((r) => `<tr><td dir="ltr">${r.amount > 0 ? '+' : ''}${r.amount.toLocaleString('en-US')}</td><td>${esc(r.note)}</td><td>${date(r.created_at)}</td></tr>`);
    const deposits = db.all("SELECT * FROM orders WHERE user_id = ? AND kind = 'deposit' ORDER BY id DESC LIMIT 20", me.id)
      .map((o) => `<tr><td>${o.id}</td><td>${money(o.amount)}</td><td>${esc(o.tracking)}</td><td>${badge(o.status)}</td><td>${date(o.created_at)}</td></tr>`);

    const tgBlock = me.tg_id
      ? '<p class="box center">تلگرام به حسابت وصل است ✅</p>'
      : `<div class="box stack narrow"><p>برای خرید و دریافت کانفیگ از ربات، تلگرامت رو وصل کن.</p>
         <form method="post" action="/wallet/link"><button class="btn ghost">گرفتن کد اتصال</button></form>
         ${bot ? `<p class="hint">بعد از گرفتن کد، توی ربات <a href="${bot}" rel="noopener noreferrer">این‌جا</a> بفرست: /start کد</p>` : ''}</div>`;

    page(req, res, 'کیف پول', `${banner('wallet', 'کیف پول', `موجودی: ${money(me.balance)}`)}
      <div class="narrow stack">
        ${tgBlock}
        <div class="box stack">
          <h2 class="title">واریز به کیف پول</h2>
          ${card ? `<p>به شماره کارت <bdi dir="ltr">${esc(card)}</bdi>${holder ? ` به نام ${esc(holder)}` : ''} واریز کن و بعد درخواست رو ثبت کن.</p>` : '<p class="hint">شماره کارت هنوز تنظیم نشده.</p>'}
          <form class="stack" method="post" action="/wallet/deposit">
            <label>مبلغ (تومان)<input name="amount" inputmode="numeric" dir="ltr" required></label>
            <label>شماره پیگیری یا توضیح<input name="tracking" maxlength="100" dir="ltr"></label>
            <button class="btn">ثبت درخواست واریز</button>
          </form>
        </div>
        <h2 class="title">درخواست‌های واریز</h2>
        ${table(['#', 'مبلغ', 'پیگیری', 'وضعیت', 'تاریخ'], deposits)}
        <h2 class="title">تراکنش‌ها</h2>
        ${table(['مبلغ', 'شرح', 'تاریخ'], ledger)}
      </div>`);
  });

  app.post('/wallet/deposit', account, (req, res) => {
    const amount = int(req.body.amount);
    if (!Number.isFinite(amount)) return back(req, res, '/wallet', 'مبلغ رو درست وارد کن.');
    const r = store.requestDeposit(res.locals.user.id, amount, text(req.body.tracking, 100));
    if (r.error) return back(req, res, '/wallet', r.error);
    back(req, res, '/wallet', 'درخواست واریز ثبت شد. بعد از تأیید، مبلغ به کیف پولت اضافه میشه.');
  });

  app.post('/wallet/link', account, (req, res) => {
    const code = store.createLinkCode(res.locals.user.id);
    back(req, res, '/wallet', `کد اتصال: ${code} (۱۵ دقیقه معتبره). توی ربات بفرست: /start ${code}`);
  });

  app.post('/buy/:id', account, (req, res) => {
    const r = store.buyPlan(res.locals.user.id, int(req.params.id) || 0);
    if (r.error) return back(req, res, '/plans', r.error);
    back(req, res, '/configs', 'سفارش ثبت شد. بعد از آماده شدن کانفیگ، اینجا و در ربات نمایش داده میشه.');
  });

  app.get('/configs', account, (req, res) => {
    const orders = db.all("SELECT * FROM orders WHERE user_id = ? AND kind = 'purchase' ORDER BY id DESC LIMIT 50", res.locals.user.id);
    const items = orders.map((o) => `<article class="box stack">
        <div><b>${esc(o.plan_name)}</b> ${badge(o.status)}<small class="hint"> · ${date(o.created_at)}${o.expires_at ? ` · تا ${date(o.expires_at)}` : ''}</small></div>
        ${o.status === 'done' && o.config
          ? `<textarea readonly rows="3" dir="ltr">${esc(o.config)}</textarea><button type="button" class="btn ghost" data-copy="${esc(o.config)}">کپی کانفیگ</button>`
          : '<p class="hint">کانفیگ هنوز آماده نشده.</p>'}
      </article>`).join('');
    page(req, res, 'کانفیگ‌های من', `${banner('guide', 'کانفیگ‌های من', 'سفارش‌ها و کانفیگ‌های آماده')}
      <div class="narrow stack">${items || '<p class="center">هنوز سفارشی نداری. از <a href="/plans">صفحهٔ پنل‌ها</a> شروع کن.</p>'}</div>`);
  });
};
