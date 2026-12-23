const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const dir = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, '..', 'data');
fs.mkdirSync(dir, { recursive: true });
const db = new DatabaseSync(path.join(dir, 'app.db'));

db.exec(`
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, contact TEXT,
  password_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS plans (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, traffic TEXT, days INTEGER NOT NULL,
  devices INTEGER NOT NULL, price INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS codes (code TEXT PRIMARY KEY, percent INTEGER NOT NULL, max_uses INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, kind TEXT NOT NULL,
  plan_name TEXT, days INTEGER, amount INTEGER NOT NULL, method TEXT NOT NULL, tracking TEXT, code TEXT, renew_of INTEGER,
  status TEXT NOT NULL DEFAULT 'pending', config TEXT, expires_at TEXT, note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS tickets (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, subject TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id INTEGER NOT NULL, from_admin INTEGER NOT NULL,
  body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS wallet_log (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, amount INTEGER NOT NULL,
  note TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS link_codes (code TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL);
`);

if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'balance')) {
  db.exec('ALTER TABLE users ADD COLUMN balance INTEGER NOT NULL DEFAULT 0');
}

if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'tg_id')) {
  db.exec('ALTER TABLE users ADD COLUMN tg_id INTEGER');
}
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_tg_id ON users(tg_id)');
// کد اتصال (link) و کد ورود به سایت (login) در یک جدول، با کاربرد مشخص
if (!db.prepare('PRAGMA table_info(link_codes)').all().some((c) => c.name === 'purpose')) {
  db.exec("ALTER TABLE link_codes ADD COLUMN purpose TEXT NOT NULL DEFAULT 'link'");
}

for (const [t, c] of [['users', 'blocked'], ['plans', 'popular']]) {
  if (!db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} INTEGER NOT NULL DEFAULT 0`);
}

// «حذف تاریخچه» فقط ردیف را از دید مدیر پنهان می‌کند؛ مشتری همچنان می‌بیندش
for (const t of ['orders', 'wallet_log']) {
  if (!db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === 'hidden')) db.exec(`ALTER TABLE ${t} ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0`);
}

const get = (sql, ...a) => db.prepare(sql).get(...a);
const all = (sql, ...a) => db.prepare(sql).all(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);
const tx = (fn) => {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
};

// پنل‌های نمونه غیرفعال‌اند تا مدیر قیمت واقعی بگذارد
if (!get("SELECT 1 FROM settings WHERE key = 'seeded'")) {
  tx(() => {
    const p = 'INSERT INTO plans (name, traffic, days, devices, price) VALUES (?,?,?,?,?)';
    run(p, 'پایه (نمونه)', '۳۰ گیگ', 30, 1, 100000);
    run(p, 'حرفه‌ای (نمونه)', '۶۰ گیگ', 30, 2, 180000);
    run(p, 'ویژه (نمونه)', '۱۵۰ گیگ', 90, 3, 450000);
    run("INSERT INTO settings VALUES ('seeded', '1')");
  });
}

// ربات خرید پنل با خرید پنل یکی شده؛ اگر فقط اولی ثبت شده بود، همان استفاده می‌شود
if (!get("SELECT 1 FROM settings WHERE key = 'shop_bot' AND value != ''")) {
  run("INSERT OR REPLACE INTO settings SELECT 'shop_bot', value FROM settings WHERE key = 'reseller_bot' AND value != ''");
}

// متن‌هایی که قبلاً ذخیره شده‌اند هم یک بار با نام‌های جدید هماهنگ می‌شوند
if (!get("SELECT 1 FROM settings WHERE key = 'renamed_panel'")) {
  tx(() => {
    for (const [from, to] of [['همون ربات فروش', 'همون ربات'], ['ربات فروش', 'خرید پنل'], ['«خرید از ربات»', '«خرید پنل»'], ['\u067e\u0644\u0646', 'پنل']]) {
      run("UPDATE settings SET value = replace(value, ?, ?) WHERE key IN ('faq', 'terms', 'shop_bot_desc')", from, to);
    }
    run("INSERT INTO settings VALUES ('renamed_panel', '1')");
  });
}

const defaults = {
  shop_bot: '', channel: '',
  support_telegram_desc: 'برای سؤال‌ها و مشکلات اتصال پیام بده.', shop_bot_desc: 'خرید سرویس و خرید پنل، هر دو از همین ربات.',
  channel_desc: 'اطلاعیه‌ها و خبرهای جدید.', support_telegram: '',
  faq: 'چطور بخرم؟\nاز صفحهٔ پنل‌ها دکمهٔ «خرید پنل» رو بزن.\n\nکانفیگ وصل نمیشه، چی کار کنم؟\nصفحهٔ راهنما رو ببین و اگه حل نشد توی تلگرام پیام بده.',
  terms: 'برای درخواست بازگشت وجه توی تلگرام به پشتیبانی پیام بدید.',
  card_number: '', card_holder: '',
};
const setting = (k) => get('SELECT value FROM settings WHERE key = ?', k)?.value ?? defaults[k] ?? '';
const setSetting = (k, v) => run('INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, v);

module.exports = { get, all, run, tx, setting, setSetting };
