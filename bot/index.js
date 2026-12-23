// ربات تلگرام: در همین پروسهٔ سایت اجرا می‌شود و از همان دیتابیس و منطق (lib/store) استفاده می‌کند.
const tg = require('../lib/telegram');
const db = require('../lib/db');
const store = require('../lib/store');
const { SITE_NAME } = require('../lib/views');

const SITE_URL = process.env.SITE_URL || '';
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fa = (n) => Number(n || 0).toLocaleString('fa-IR');
const MENU = {
  keyboard: [
    [{ text: '💰 کیف پول' }, { text: '🛒 خرید پنل' }],
    [{ text: '📦 کانفیگ‌های من' }, { text: '💬 پشتیبانی' }],
  ],
  resize_keyboard: true,
};
const STATUS = { pending: '⏳ در انتظار', done: '✅ انجام شد', rejected: '❌ لغو/رد شده' };

const linkedUser = (chatId) => db.get('SELECT * FROM users WHERE tg_id = ? AND blocked = 0', chatId);
const NOT_LINKED = 'حساب تلگرامت هنوز به سایت وصل نیست.\nوارد سایت شو، از صفحهٔ «کیف پول» کد اتصال بگیر و اینجا بفرست:\n/start کد';

async function showWallet(chatId, user) {
  const fresh = db.get('SELECT balance FROM users WHERE id = ?', user.id);
  const siteLine = SITE_URL ? `\nبرای واریز، از سایت وارد صفحهٔ کیف پول شو: ${SITE_URL}/wallet` : '';
  await tg.send(chatId, `💰 موجودی کیف پول: ${fa(fresh.balance)} تومان${siteLine}`, { reply_markup: MENU });
}

async function showPlans(chatId) {
  const plans = db.all('SELECT * FROM plans WHERE active = 1 ORDER BY price');
  if (!plans.length) return tg.send(chatId, 'فعلاً پنلی برای فروش فعال نیست.', { reply_markup: MENU });
  const keyboard = plans.map((p) => [{ text: `${p.name} · ${fa(p.price)} تومان`, callback_data: `buy:${p.id}` }]);
  await tg.send(chatId, 'پنل مورد نظرت رو انتخاب کن. خرید با موجودی کیف پول انجام میشه.', { reply_markup: { inline_keyboard: keyboard } });
}

async function showConfigs(chatId, user) {
  const orders = db.all("SELECT * FROM orders WHERE user_id = ? AND kind = 'purchase' ORDER BY id DESC LIMIT 10", user.id);
  if (!orders.length) return tg.send(chatId, 'هنوز سفارشی نداری.', { reply_markup: MENU });
  for (const o of orders) {
    const head = `#${o.id} · ${esc(o.plan_name)} · ${STATUS[o.status] || o.status}`;
    if (o.status === 'done' && o.config) {
      await tg.send(chatId, `${head}\n\n<code>${esc(o.config)}</code>`, { parse_mode: 'HTML' });
    } else {
      await tg.send(chatId, head);
    }
  }
}

async function handleStart(chatId, payload) {
  if (payload) {
    const r = store.consumeLinkCode(payload, chatId);
    if (r.error) return tg.send(chatId, r.error, { reply_markup: MENU });
    return tg.send(chatId, `✅ حساب سایت وصل شد. به ${SITE_NAME} خوش اومدی.`, { reply_markup: MENU });
  }
  const user = linkedUser(chatId);
  await tg.send(chatId, user
    ? `سلام ${user.username} 👋\nاز منوی زیر استفاده کن.`
    : `سلام 👋 به ${SITE_NAME} خوش اومدی.\n${NOT_LINKED}`, { reply_markup: MENU });
}

async function onMessage(msg) {
  const chatId = msg.chat.id;
  const text = (msg.text || '').trim();
  if (text.startsWith('/start')) return handleStart(chatId, text.split(/\s+/)[1]);

  const user = linkedUser(chatId);
  if (!user) return tg.send(chatId, NOT_LINKED);

  if (text === '💰 کیف پول') return showWallet(chatId, user);
  if (text === '🛒 خرید پنل') return showPlans(chatId);
  if (text === '📦 کانفیگ‌های من') return showConfigs(chatId, user);
  if (text === '💬 پشتیبانی') {
    const id = db.setting('support_telegram').replace(/^@/, '');
    return tg.send(chatId, id ? `برای پشتیبانی پیام بده: @${id}` : 'آیدی پشتیبانی هنوز ثبت نشده.', { reply_markup: MENU });
  }
  return tg.send(chatId, 'از منوی زیر یکی رو انتخاب کن.', { reply_markup: MENU });
}

async function onCallback(cb) {
  const chatId = cb.message?.chat?.id;
  const user = linkedUser(cb.from.id);
  const [action, id] = String(cb.data || '').split(':');
  await tg.call('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
  if (!chatId) return;
  if (!user) return tg.send(chatId, NOT_LINKED);
  if (action === 'buy') {
    const r = store.buyPlan(user.id, Number(id) || 0);
    if (r.error) return tg.send(chatId, `⚠️ ${r.error}`, { reply_markup: MENU });
    return tg.send(chatId, `🛒 سفارش #${r.id} ثبت شد. بعد از آماده شدن کانفیگ، همین‌جا خبرت می‌کنم.`, { reply_markup: MENU });
  }
}

async function handle(update) {
  if (update.message) return onMessage(update.message);
  if (update.callback_query) return onCallback(update.callback_query);
}

let running = false;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function poll() {
  let offset = 0;
  while (running) {
    try {
      const updates = await tg.call('getUpdates', {
        offset, timeout: 25, allowed_updates: ['message', 'callback_query'],
      }, 35000);
      for (const u of updates) {
        offset = u.update_id + 1;
        await handle(u).catch((e) => console.error('bot handler:', e.message));
      }
    } catch (e) {
      console.error('bot poll:', e.message);
      await sleep(5000);
    }
  }
}

// اگر توکن تنظیم نشده باشد ربات خاموش می‌ماند و سایت بدون مشکل کار می‌کند
function start() {
  if (!tg.enabled()) {
    console.log('Telegram bot disabled (TELEGRAM_BOT_TOKEN not set)');
    return;
  }
  running = true;
  tg.call('setMyCommands', { commands: [{ command: 'start', description: 'شروع / اتصال حساب' }] }).catch(() => {});
  poll();
  console.log('Telegram bot started');
}

module.exports = { start, handle };
