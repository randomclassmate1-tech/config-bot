// منطق مشترک کیف پول و سفارش‌ها؛ هم سایت، هم ربات و هم پنل مدیریت از این فایل استفاده می‌کنند.
// همه‌چیز با یک دیتابیس و در یک پروسه کار می‌کند، پس موجودی همیشه یکسان است.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('./db');
const notify = require('./notify');
const { notifyUser } = require('./telegram');

const MIN_DEPOSIT = 10000; // تومان
const MAX_AMOUNT = 1_000_000_000;
const LINK_TTL = 15 * 60 * 1000; // ms

const ledger = (userId, amount, note) =>
  db.run('INSERT INTO wallet_log (user_id, amount, note) VALUES (?, ?, ?)', userId, amount, note);

// خرید پنل با موجودی کیف پول. سفارش «در انتظار کانفیگ» ثبت می‌شود.
function buyPlan(userId, planId) {
  const result = db.tx(() => {
    const plan = db.get('SELECT * FROM plans WHERE id = ? AND active = 1', planId);
    if (!plan) return { error: 'پنل پیدا نشد یا فعال نیست.' };
    const user = db.get('SELECT id, username, balance FROM users WHERE id = ? AND blocked = 0', userId);
    if (!user) return { error: 'حساب کاربری پیدا نشد.' };
    if (user.balance < plan.price) return { error: 'موجودی کیف پول کافی نیست. اول واریز کن.' };
    db.run('UPDATE users SET balance = balance - ? WHERE id = ?', plan.price, userId);
    ledger(userId, -plan.price, `خرید ${plan.name}`);
    const id = Number(db.run(
      "INSERT INTO orders (user_id, kind, plan_name, days, amount, method, status) VALUES (?, 'purchase', ?, ?, ?, 'wallet', 'pending')",
      userId, plan.name, plan.days, plan.price,
    ).lastInsertRowid);
    return { id, plan: plan.name, username: user.username };
  });
  if (result.id) notify(`🛒 خرید جدید: ${result.plan} از ${result.username} (سفارش #${result.id})`);
  return result;
}

// ثبت درخواست واریز؛ بعد از بررسی ادمین به کیف پول اضافه می‌شود
function requestDeposit(userId, amount, ref) {
  if (!(amount >= MIN_DEPOSIT && amount <= MAX_AMOUNT)) {
    return { error: `مبلغ واریز باید بین ${MIN_DEPOSIT.toLocaleString('fa-IR')} و ${MAX_AMOUNT.toLocaleString('fa-IR')} تومان باشه.` };
  }
  const id = Number(db.run(
    "INSERT INTO orders (user_id, kind, amount, method, tracking, status) VALUES (?, 'deposit', ?, 'card', ?, 'pending')",
    userId, amount, ref || null,
  ).lastInsertRowid);
  notify(`💳 درخواست واریز ${amount.toLocaleString('en-US')} تومان (سفارش #${id})`);
  return { id };
}

// تأیید یا رد واریز توسط ادمین
function decideDeposit(orderId, approve) {
  const result = db.tx(() => {
    const o = db.get("SELECT * FROM orders WHERE id = ? AND kind = 'deposit' AND status = 'pending'", orderId);
    if (!o) return { error: 'درخواست پیدا نشد یا قبلاً بررسی شده.' };
    if (approve) {
      db.run("UPDATE orders SET status = 'done' WHERE id = ?", orderId);
      db.run('UPDATE users SET balance = balance + ? WHERE id = ?', o.amount, o.user_id);
      ledger(o.user_id, o.amount, `واریز تأیید شده (#${orderId})`);
    } else {
      db.run("UPDATE orders SET status = 'rejected' WHERE id = ?", orderId);
    }
    return { user_id: o.user_id, amount: o.amount };
  });
  if (result.error) return result;
  const tg = db.get('SELECT tg_id FROM users WHERE id = ?', result.user_id)?.tg_id;
  notifyUser(tg, approve
    ? `✅ واریز ${result.amount.toLocaleString('fa-IR')} تومان تأیید شد و به کیف پولت اضافه شد.`
    : '❌ درخواست واریزت تأیید نشد. برای پیگیری به پشتیبانی پیام بده.');
  return { ok: true };
}

// ثبت کانفیگ برای سفارش خرید؛ مدت اشتراک از همین لحظه شروع می‌شود
function deliverConfig(orderId, config) {
  const cfg = String(config || '').trim();
  if (!cfg) return { error: 'کانفیگ خالیه.' };
  const o = db.get("SELECT * FROM orders WHERE id = ? AND kind = 'purchase' AND status = 'pending'", orderId);
  if (!o) return { error: 'سفارش پیدا نشد یا قبلاً انجام شده.' };
  db.run(
    "UPDATE orders SET status = 'done', config = ?, expires_at = datetime('now', '+' || ? || ' days') WHERE id = ?",
    cfg, o.days || 30, orderId,
  );
  const tg = db.get('SELECT tg_id FROM users WHERE id = ?', o.user_id)?.tg_id;
  notifyUser(tg, `📦 کانفیگ «${o.plan_name}» آماده شد. از ربات بخش «کانفیگ‌های من» یا از سایت قابل مشاهده‌ست.`);
  return { ok: true };
}

// لغو سفارش خرید در انتظار و برگرداندن مبلغ به کیف پول
function refundPurchase(orderId) {
  const o = db.tx(() => {
    const row = db.get("SELECT * FROM orders WHERE id = ? AND kind = 'purchase' AND status = 'pending'", orderId);
    if (!row) return null;
    db.run("UPDATE orders SET status = 'rejected' WHERE id = ?", orderId);
    db.run('UPDATE users SET balance = balance + ? WHERE id = ?', row.amount, row.user_id);
    ledger(row.user_id, row.amount, `بازگشت وجه سفارش #${orderId}`);
    return row;
  });
  if (!o) return { error: 'سفارش پیدا نشد یا قبلاً انجام شده.' };
  const tg = db.get('SELECT tg_id FROM users WHERE id = ?', o.user_id)?.tg_id;
  notifyUser(tg, `↩️ سفارش «${o.plan_name}» لغو شد و ${o.amount.toLocaleString('fa-IR')} تومان به کیف پولت برگشت.`);
  return { ok: true };
}

// تغییر دستی موجودی توسط ادمین (مثبت یا منفی)
function adjustBalance(userId, amount, note) {
  if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > MAX_AMOUNT) return { error: 'مبلغ نامعتبره.' };
  return db.tx(() => {
    const u = db.get('SELECT balance FROM users WHERE id = ?', userId);
    if (!u) return { error: 'کاربر پیدا نشد.' };
    if (u.balance + amount < 0) return { error: 'موجودی کاربر منفی می‌شه.' };
    db.run('UPDATE users SET balance = balance + ? WHERE id = ?', amount, userId);
    ledger(userId, amount, note || 'تغییر دستی توسط مدیر');
    return { ok: true };
  });
}

// کد یک‌بارمصرف؛ purpose = 'link' برای اتصال تلگرام به حساب سایت، 'login' برای ورود به سایت
function createCode(userId, purpose) {
  db.run('DELETE FROM link_codes WHERE (user_id = ? AND purpose = ?) OR expires < ?', userId, purpose, Date.now());
  const code = crypto.randomBytes(4).toString('hex').toUpperCase();
  db.run('INSERT INTO link_codes (code, user_id, expires, purpose) VALUES (?, ?, ?, ?)', code, userId, Date.now() + LINK_TTL, purpose);
  return code;
}
const createLinkCode = (userId) => createCode(userId, 'link');
const createLoginCode = (userId) => createCode(userId, 'login');

// قوانین نام کاربری و رمز؛ همان قوانین ثبت‌نام سایت
const USERNAME_RE = /^[a-z0-9_]{3,30}$/;
function checkUsername(name) {
  if (!USERNAME_RE.test(name)) return 'نام کاربری: ۳ تا ۳۰ حرف انگلیسی، عدد یا _ (بدون فاصله).';
  if (name === 'admin') return 'این نام کاربری قابل استفاده نیست.';
  if (db.get('SELECT 1 FROM users WHERE username = ?', name)) return 'این نام کاربری قبلاً گرفته شده. یکی دیگه بنویس.';
  return null;
}
function checkPassword(password) {
  if (password.length < 8 || Buffer.byteLength(password) > 72) return 'رمز باید حداقل ۸ کاراکتر و خیلی طولانی نباشه.';
  return null;
}

// ساخت حساب از ربات با نام کاربری و رمزی که کاربر نوشته؛ رمز فقط هش‌شده ذخیره می‌شود
function createTelegramAccount(tgId, tgUsername, username, password) {
  const existing = db.get('SELECT username FROM users WHERE tg_id = ?', tgId);
  if (existing) return { error: 'این تلگرام قبلاً به یک حساب وصله.', username: existing.username };
  const name = String(username || '').trim().toLowerCase();
  const pass = String(password || '');
  const err = checkUsername(name) || checkPassword(pass);
  if (err) return { error: err };
  const hash = bcrypt.hashSync(pass, 12);
  try {
    db.run('INSERT INTO users (username, contact, password_hash, tg_id) VALUES (?, ?, ?, ?)',
      name, tgUsername ? `@${tgUsername}` : '', hash, tgId);
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return { error: 'این نام کاربری یا تلگرام قبلاً ثبت شده.' };
    throw e;
  }
  return { ok: true, username: name };
}

// ورود به سایت با نام کاربری + کد ربات
function consumeLoginCode(username, code) {
  const c = String(code || '').trim().toUpperCase();
  const name = String(username || '').trim().toLowerCase();
  return db.tx(() => {
    const user = db.get('SELECT id FROM users WHERE username = ? AND blocked = 0', name);
    const row = db.get("SELECT * FROM link_codes WHERE code = ? AND purpose = 'login'", c);
    if (row) db.run('DELETE FROM link_codes WHERE code = ?', c);
    if (!user || !row || row.user_id !== user.id || row.expires < Date.now()) {
      return { error: 'نام کاربری یا کد اشتباهه، یا کد منقضی شده.' };
    }
    return { ok: true, user_id: user.id };
  });
}

// وقتی کاربر در ربات `/start CODE` می‌فرستد، تلگرامش به حساب وصل می‌شود
function consumeLinkCode(code, tgId) {
  return db.tx(() => {
    const row = db.get("SELECT * FROM link_codes WHERE code = ? AND purpose = 'link'", String(code || '').toUpperCase());
    if (row) db.run('DELETE FROM link_codes WHERE code = ?', String(code || '').toUpperCase());
    if (!row || row.expires < Date.now()) return { error: 'کد نامعتبره یا منقضی شده. دوباره از سایت کد بگیر.' };
    db.run('UPDATE users SET tg_id = NULL WHERE tg_id = ? AND id != ?', tgId, row.user_id);
    db.run('UPDATE users SET tg_id = ? WHERE id = ?', tgId, row.user_id);
    return { ok: true, user_id: row.user_id };
  });
}

module.exports = {
  MIN_DEPOSIT, buyPlan, requestDeposit, decideDeposit, deliverConfig, refundPurchase,
  adjustBalance, createLinkCode, consumeLinkCode, createLoginCode, consumeLoginCode, createTelegramAccount, checkUsername, checkPassword,
};
