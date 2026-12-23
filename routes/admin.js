const bcrypt = require('bcryptjs');
const db = require('../lib/db');
const store = require('../lib/store');
const { banner, esc, money, date, int, digits, text, table, icon, page, back } = require('../lib/views');

const admin = (req, res, next) => (req.session.admin ? next() : back(req, res, '/login', 'برای مدیریت وارد شو.'));
const TABS = [['/users', 'کاربران', 'user'], ['/orders', 'سفارش‌ها', 'cart'], ['/plans', 'پنل‌ها', 'plan'], ['/settings', 'تنظیمات', 'shield']];
const STATUS = { pending: 'در انتظار', done: 'انجام شد', rejected: 'لغو/رد شده' };
const view = (req, res, title, body) => {
  const here = `/${req.path.split('/')[2] || ''}`.replace(/\/$/, '');
  const tab = TABS.find(([p]) => p === here) || TABS[0];
  const tabs = `<div class="tabs menu">${TABS.map(([p, l, i]) => `<a class="${p === here ? 'on' : ''}" href="/admin${p}">${icon(i)}${l}</a>`).join('')}</div>`;
  page(req, res, title, `${banner(tab[2], title, 'پنل مدیریت')}${tabs}${body}`);
};

module.exports = (app) => {
  app.use('/admin', admin);

  app.get('/admin', (req, res) => res.redirect('/admin/users'));

  // سفارش‌ها: واریزهای در انتظار تأیید و خریدهای در انتظار کانفیگ
  const badge = (st) => `<span class="badge">${STATUS[st] || esc(st)}</span>`;
  const orderCard = (o) => {
    const what = o.kind === 'deposit' ? 'واریز' : `خرید ${esc(o.plan_name)}`;
    let actions = '';
    if (o.status === 'pending' && o.kind === 'deposit') {
      actions = `<form class="row" method="post" action="/admin/orders/${o.id}">
        <button class="btn" name="action" value="approve" data-confirm="واریز تأیید بشه؟">تأیید واریز</button>
        <button class="btn ghost" name="action" value="reject" data-confirm="درخواست رد بشه؟">رد</button></form>`;
    } else if (o.status === 'pending') {
      actions = `<form class="stack" method="post" action="/admin/orders/${o.id}">
        <label>کانفیگ<textarea name="config" rows="3" dir="ltr" required></textarea></label>
        <button class="btn" name="action" value="deliver">ارسال کانفیگ به کاربر</button>
        <button class="btn ghost danger" name="action" value="refund" formnovalidate data-confirm="سفارش لغو و مبلغ به کیف پول برگردد؟">لغو و بازگشت وجه</button></form>`;
    } else if (o.config) {
      actions = `<small class="hint">کانفیگ ارسال شده</small>`;
    }
    return `<article class="box stack">
      <div><b>#${o.id}</b> · <span dir="ltr">${esc(o.username)}</span> · ${what} · ${money(o.amount)} · ${badge(o.status)}</div>
      <small>${date(o.created_at)}${o.tracking ? ` · پیگیری: <bdi dir="ltr">${esc(o.tracking)}</bdi>` : ''}</small>
      ${actions}</article>`;
  };
  app.get('/admin/orders', (req, res) => {
    const all = req.query.status === 'all';
    const rows = db.all(`SELECT o.*, u.username FROM orders o JOIN users u ON u.id = o.user_id ${all ? '' : "WHERE o.status = 'pending'"} ORDER BY o.id DESC LIMIT 200`);
    const filter = `<div class="tabs"><a class="${all ? '' : 'on'}" href="/admin/orders">در انتظار</a><a class="${all ? 'on' : ''}" href="/admin/orders?status=all">همه</a></div>`;
    view(req, res, `سفارش‌ها (${rows.length})`, `${filter}<div class="narrow stack">${rows.map(orderCard).join('') || '<p class="center">موردی نیست.</p>'}</div>`);
  });
  app.post('/admin/orders/:id', (req, res) => {
    const id = int(req.params.id) || 0;
    const { action } = req.body;
    if (!db.get('SELECT 1 FROM orders WHERE id = ?', id)) return back(req, res, '/admin/orders', 'سفارش پیدا نشد.');
    let r;
    if (action === 'approve' || action === 'reject') r = store.decideDeposit(id, action === 'approve');
    else if (action === 'deliver') r = store.deliverConfig(id, String(req.body.config || ''));
    else if (action === 'refund') r = store.refundPurchase(id);
    else r = { error: 'عملیات نامعتبره.' };
    back(req, res, '/admin/orders', r.error || 'انجام شد.');
  });

  const planForm = (p = {}) => `<form class="stack plan-edit" method="post" action="/admin/plans">
    <input type="hidden" name="id" value="${p.id || ''}">
    <label>نام<input name="name" value="${esc(p.name)}" maxlength="50" required></label>
    <label>حجم<input name="traffic" value="${esc(p.traffic)}" maxlength="30" required></label>
    <label>مدت (روز)<input name="days" value="${p.days || ''}" inputmode="numeric" required></label>
    <label>تعداد کاربر<input name="devices" value="${p.devices || ''}" inputmode="numeric" required></label>
    <label>قیمت (تومان)<input name="price" value="${p.price || ''}" inputmode="numeric" required></label>
    <label class="check"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> نمایش در سایت</label>
    <label class="check"><input type="checkbox" name="popular" ${p.popular ? 'checked' : ''}> محبوب (صفحهٔ اصلی)</label>
    <button class="btn">${p.id ? 'ذخیرهٔ تغییرات' : 'افزودن پنل'}</button>
    ${p.id ? '<button class="btn ghost" name="delete" value="1" data-confirm="پنل حذف بشه؟">حذف پنل</button>' : ''}</form>`;
  const planBox = (p) => `<details class="box"><summary><span class="medal small">${icon('plan')}</span><span>${p ? esc(p.name) : 'افزودن پنل جدید'}
    ${p ? `<small>${money(p.price)} · ${p.active ? 'فعال' : 'مخفی'}${p.popular ? ' · محبوب' : ''}</small>` : ''}</span></summary>${planForm(p || {})}</details>`;
  app.get('/admin/plans', (req, res) => view(req, res, 'پنل‌ها', `<div class="narrow">${planBox()}${db.all('SELECT * FROM plans ORDER BY price').map(planBox).join('')}</div>`));
  app.post('/admin/plans', (req, res) => {
    if (req.body.delete) {
      db.run('DELETE FROM plans WHERE id = ?', int(req.body.id) || 0);
      return back(req, res, '/admin/plans', 'پنل حذف شد.');
    }
    const name = text(req.body.name, 50);
    const traffic = text(req.body.traffic, 30);
    const [days, devices, price] = [req.body.days, req.body.devices, req.body.price].map(int);
    if (!name || !(days > 0 && days <= 3650) || !(devices > 0) || !(price >= 0)) return back(req, res, '/admin/plans', 'مقادیر رو درست وارد کن.');
    const vals = [name, traffic, days, devices, price, req.body.active ? 1 : 0, req.body.popular ? 1 : 0];
    if (int(req.body.id)) db.run('UPDATE plans SET name=?, traffic=?, days=?, devices=?, price=?, active=?, popular=? WHERE id=?', ...vals, int(req.body.id));
    else db.run('INSERT INTO plans (name, traffic, days, devices, price, active, popular) VALUES (?,?,?,?,?,?,?)', ...vals);
    back(req, res, '/admin/plans', 'ذخیره شد.');
  });

  const find = (q) => db.all('SELECT * FROM users WHERE instr(lower(username), lower(?)) OR instr(lower(COALESCE(contact, \'\')), lower(?)) OR ? = \'\' ORDER BY id DESC LIMIT 200', q, q, q);
  const search = (action, q) => `<form class="search narrow" method="get" action="${action}"><input name="q" value="${esc(q)}" placeholder="جستجوی نام کاربری یا تلگرام" aria-label="جستجوی کاربر"><button class="btn">جستجو</button></form>`;
  const delButton = (u, cls) => `<button class="${cls}" name="action" value="delete" data-confirm="کاربر ${esc(u.username)} با همهٔ اطلاعاتش برای همیشه حذف بشه؟">حذف کاربر</button>`;

  app.get('/admin/users', (req, res) => {
    const q = text(req.query.q, 50);
    const rows = find(q).map((u) => `<tr><td>${u.id}</td><td dir="ltr"><a href="/admin/users/${u.id}">${esc(u.username)}</a>${u.blocked ? ' ⛔' : ''}</td>
      <td dir="ltr">${esc(u.contact)}</td><td>${money(u.balance)}</td><td>${date(u.created_at)}</td>
      <td><form method="post" action="/admin/users/${u.id}">${delButton(u, 'link danger')}</form></td></tr>`);
    view(req, res, `کاربران (${rows.length})`, search('/admin/users', q) + table(['#', 'نام کاربری', 'تلگرام', 'موجودی', 'تاریخ', ''], rows));
  });

  app.get('/admin/users/:id', (req, res) => {
    const u = db.get('SELECT * FROM users WHERE id = ?', req.params.id);
    if (!u) return back(req, res, '/admin/users', 'کاربر پیدا نشد.');
    const form = (inner) => `<form class="box stack narrow" method="post" action="/admin/users/${u.id}">${inner}</form>`;
    view(req, res, `کاربر ${esc(u.username)}`, `<p class="center"><bdi>${esc(u.contact)}</bdi> · موجودی: ${money(u.balance)} · تلگرام: ${u.tg_id ? 'متصل' : 'وصل نیست'}</p>
      ${form('<label>رمز جدید<input name="password" dir="ltr" minlength="8" required></label><button class="btn" name="action" value="password">تغییر رمز</button>')}
      ${form('<label>تغییر موجودی (تومان، با منفی برای کسر)<input name="amount" dir="ltr" inputmode="numeric" required></label><label>شرح<input name="note" maxlength="100"></label><button class="btn" name="action" value="balance">ثبت تغییر</button>')}
      ${form(`<button class="btn ghost" name="action" value="block" data-confirm="مطمئنی؟">${u.blocked ? 'رفع مسدودی' : 'مسدود کردن کاربر'}</button>`)}
      ${form(delButton(u, 'btn ghost danger'))}`);
  });
  app.post('/admin/users/:id', async (req, res) => {
    const id = Number(req.params.id) || 0;
    const { action } = req.body;
    const password = String(req.body.password || '');
    const done = (m) => back(req, res, `/admin/users/${id}`, m);
    if (action === 'delete') {
      if (!db.get('SELECT 1 FROM users WHERE id = ?', id)) return back(req, res, '/admin/users', 'کاربر پیدا نشد.');
      db.tx(() => {
        db.run('DELETE FROM messages WHERE ticket_id IN (SELECT id FROM tickets WHERE user_id = ?)', id);
        db.run('DELETE FROM link_codes WHERE user_id = ?', id);
        for (const t of ['tickets', 'orders', 'wallet_log']) db.run(`DELETE FROM ${t} WHERE user_id = ?`, id);
        db.run('DELETE FROM users WHERE id = ?', id);
      });
      return back(req, res, '/admin/users', 'کاربر حذف شد.');
    }
    if (action === 'balance') {
      const raw = digits(req.body.amount);
      const amount = /^-?\d{1,12}$/.test(raw) ? Number(raw) : NaN;
      const r = store.adjustBalance(id, amount, text(req.body.note, 100));
      return done(r.error || 'موجودی تغییر کرد.');
    }
    if (action === 'block') db.run('UPDATE users SET blocked = 1 - blocked WHERE id = ?', id);
    else if (action === 'password' && password.length >= 8 && Buffer.byteLength(password) <= 72) db.run('UPDATE users SET password_hash = ? WHERE id = ?', await bcrypt.hash(password, 12), id);
    else return done('مقدار نامعتبره.');
    done('انجام شد.');
  });

  const fields = [['support_telegram', 'آیدی تلگرام پشتیبانی'], ['shop_bot', 'آیدی خرید پنل'], ['channel', 'آیدی کانال تلگرام']]
    .flatMap(([k, l]) => [[k, l, 33], [`${k}_desc`, `توضیحِ ${l.replace('آیدی ', '')}`, 200]]).concat([['card_number', 'شماره کارت برای واریز', 30], ['card_holder', 'نام صاحب کارت', 60]]);
  const areas = [['faq', 'سؤالات متداول (خط اول سؤال، بعد جواب، بین هر دو یک خط خالی)'], ['terms', 'شرایط بازگشت وجه']];
  app.get('/admin/settings', (req, res) => view(req, res, 'تنظیمات', `<form class="box stack narrow" method="post" action="/admin/settings">
    ${fields.map(([k, l, m]) => `<label>${l}<input name="${k}" value="${esc(db.setting(k))}" maxlength="${m}"></label>`).join('')}
    ${areas.map(([k, l]) => `<label>${l}<textarea name="${k}" rows="7" maxlength="5000">${esc(db.setting(k))}</textarea></label>`).join('')}
    <button class="btn">ذخیره</button></form>`));
  app.post('/admin/settings', (req, res) => {
    fields.forEach(([k, , m]) => db.setSetting(k, text(req.body[k], m)));
    areas.forEach(([k]) => db.setSetting(k, text(req.body[k], 5000).replace(/\r/g, '')));
    back(req, res, '/admin/settings', 'ذخیره شد.');
  });
};
