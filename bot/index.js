// ربات فروش نکس‌فیگ: کیف پول، واریز، خرید پنل، کانفیگ‌ها، ساخت حساب و ورود به سایت.
// در همین پروسهٔ سایت اجرا می‌شود و از همان دیتابیس و lib/store استفاده می‌کند.
const tg = require('../lib/telegram');
const db = require('../lib/db');
const store = require('../lib/store');
const { SITE_NAME, SITE_URL, int, digits } = require('../lib/views');

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fa = (n) => Number(n || 0).toLocaleString('fa-IR');
const siteLine = () => (SITE_URL ? `آدرس سایت: ${SITE_URL}` : 'آدرس سایت هنوز تنظیم نشده.');

const MENU = {
  keyboard: [
    [{ text: '💰 کیف پول' }, { text: '💳 واریز' }],
    [{ text: '🛒 خرید پنل' }, { text: '📦 کانفیگ‌های من' }],
    [{ text: '🔑 ورود به سایت' }, { text: '💬 پشتیبانی' }],
    [{ text: '🌐 آدرس سایت' }],
  ],
  resize_keyboard: true,
};
const GUEST_MENU = {
  keyboard: [[{ text: '📝 ساخت حساب' }], [{ text: '🌐 آدرس سایت' }]],
  resize_keyboard: true,
};
const STATUS = { pending: '⏳ در انتظار', done: '✅ انجام شد', rejected: '❌ لغو/رد شده' };
const MENU_TEXTS = new Set(['💰 کیف پول', '💳 واریز', '🛒 خرید پنل', '📦 کانفیگ‌های من', '🔑 ورود به سایت', '💬 پشتیبانی', '🌐 آدرس سایت', '📝 ساخت حساب']);

// مرحلهٔ گفتگو برای هر چت:
//   واریز:   { kind: 'dep', step: 'amount' } یا { kind: 'dep', step: 'ref', amount }
//   ثبت‌نام: { kind: 'reg', step: 'user' } یا { kind: 'reg', step: 'pass', username }
const awaiting = new Map();

const linkedUser = (chatId) => db.get('SELECT * FROM users WHERE tg_id = ? AND blocked = 0', chatId);
const NOT_LINKED = 'این قابلیت برای حساب‌های ساخته‌شده است. اول «📝 ساخت حساب» رو بزن.\nاگه حساب سایت داری، از صفحهٔ پشتیبانی سایت کد اتصال بگیر و اینجا بفرست:\n/start کد';

async function showWallet(chatId, user) {
  const fresh = db.get('SELECT balance FROM users WHERE id = ?', user.id);
  await tg.send(chatId, `💰 موجودی کیف پول: ${fa(fresh.balance)} تومان\nبرای افزایش موجودی از «💳 واریز» استفاده کن.`, { reply_markup: MENU });
}

// شروع واریز: نمایش شماره کارت و گرفتن مبلغ
async function startDeposit(chatId) {
  awaiting.set(chatId, { kind: 'dep', step: 'amount' });
  const card = db.setting('card_number');
  const holder = db.setting('card_holder');
  const where = card ? `به شماره کارت ${card}${holder ? ` به نام ${holder}` : ''} واریز کن.\n` : '';
  await tg.send(chatId, `${where}مبلغ واریز رو به تومان بفرست (فقط عدد).\nبرای لغو: /cancel`, { reply_markup: MENU });
}

async function depositAmount(chatId, text) {
  const amount = int(text);
  if (!Number.isFinite(amount)) return tg.send(chatId, 'فقط عدد بفرست، مثلاً 500000. برای لغو: /cancel');
  awaiting.set(chatId, { kind: 'dep', step: 'ref', amount });
  await tg.send(chatId, 'شماره پیگیری یا توضیح واریز رو بفرست.\nاگه نداری «-» بفرست. برای لغو: /cancel');
}

async function depositRef(chatId, user, state, text) {
  awaiting.delete(chatId);
  const ref = text === '-' ? null : text.slice(0, 100);
  const r = store.requestDeposit(user.id, state.amount, ref);
  if (r.error) return tg.send(chatId, `⚠️ ${r.error}`, { reply_markup: MENU });
  await tg.send(chatId, `✅ درخواست واریز #${r.id} ثبت شد.\nبعد از تأیید ادمین، مبلغ به کیف پولت اضافه میشه و خبرت می‌کنم.`, { reply_markup: MENU });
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

// ثبت‌نام در ربات: اول نام کاربری، بعد رمز، و بعد ساخت حساب
async function startRegister(chatId) {
  awaiting.set(chatId, { kind: 'reg', step: 'user' });
  await tg.send(chatId, 'نام کاربری‌ای که می‌خوای رو بنویس.\n(۳ تا ۳۰ حرف انگلیسی، عدد یا _)\nبرای لغو: /cancel', { reply_markup: GUEST_MENU });
}

async function registerStep(chatId, msg, state, text) {
  if (state.step === 'user') {
    const name = text.trim().toLowerCase();
    const err = store.checkUsername(name);
    if (err) return tg.send(chatId, `⚠️ ${err}\nدوباره بنویس یا /cancel`, { reply_markup: GUEST_MENU });
    awaiting.set(chatId, { kind: 'reg', step: 'pass', username: name });
    return tg.send(chatId, `نام کاربری «${name}» آزاده ✅\nحالا رمز عبورت رو بنویس (حداقل ۸ کاراکتر).\nپیام رمز بعد از خوندن پاک میشه.`, { reply_markup: GUEST_MENU });
  }
  // مرحلهٔ رمز: پیام کاربر را بلافاصله پاک می‌کنیم تا رمز در چت نماند
  tg.call('deleteMessage', { chat_id: chatId, message_id: msg.message_id }).catch(() => {});
  const err = store.checkPassword(text);
  if (err) return tg.send(chatId, `⚠️ ${err}\nدوباره رمز بنویس یا /cancel`, { reply_markup: GUEST_MENU });
  const r = store.createTelegramAccount(chatId, msg.from?.username, state.username, text);
  awaiting.delete(chatId);
  if (r.error) return tg.send(chatId, `⚠️ ${r.error}\nدوباره از «📝 ساخت حساب» شروع کن.`, { reply_markup: GUEST_MENU });
  await tg.send(chatId,
    `✅ حسابت ساخته شد.\nنام کاربری: ${r.username}\n\nبا همین نام کاربری و رمزی که نوشتی، وارد سایت شو.\n${siteLine()}`,
    { reply_markup: MENU });
}

async function showLoginCode(chatId, user) {
  const code = store.createLoginCode(user.id);
  const link = SITE_URL ? `\nصفحهٔ ورود: ${SITE_URL}/login/code` : '';
  await tg.send(chatId,
    `🔑 کد ورود (۱۵ دقیقه معتبره، یک‌بار مصرف):\nنام کاربری: <code>${esc(user.username)}</code>\nکد: <code>${code}</code>${link}`,
    { parse_mode: 'HTML', reply_markup: MENU });
}

async function handleStart(chatId, payload) {
  awaiting.delete(chatId);
  if (payload) {
    const r = store.consumeLinkCode(payload, chatId);
    if (r.error) return tg.send(chatId, r.error, { reply_markup: linkedUser(chatId) ? MENU : GUEST_MENU });
    return tg.send(chatId, `✅ حساب سایت به ربات وصل شد. به ${SITE_NAME} خوش اومدی.`, { reply_markup: MENU });
  }
  const user = linkedUser(chatId);
  if (user) return tg.send(chatId, `سلام ${user.username} 👋\nاز منوی زیر استفاده کن.`, { reply_markup: MENU });
  await tg.send(chatId, `سلام 👋 به ${SITE_NAME} خوش اومدی.\nبرای شروع «📝 ساخت حساب» رو بزن.`, { reply_markup: GUEST_MENU });
}

async function onMessage(msg) {
  const chatId = msg.chat.id;
  const raw = msg.text || '';
  const text = raw.trim();
  if (text.startsWith('/start')) return handleStart(chatId, text.split(/\s+/)[1]);
  if (text === '/cancel') {
    awaiting.delete(chatId);
    return tg.send(chatId, 'لغو شد.', { reply_markup: linkedUser(chatId) ? MENU : GUEST_MENU });
  }
  if (text === '🌐 آدرس سایت') {
    awaiting.delete(chatId);
    return tg.send(chatId, siteLine(), { reply_markup: linkedUser(chatId) ? MENU : GUEST_MENU });
  }

  const user = linkedUser(chatId);

  // اگر وسط یک گفتگو هستیم و متن منو نیست، همان مرحله ادامه پیدا می‌کند
  const state = awaiting.get(chatId);
  if (state && !MENU_TEXTS.has(text)) {
    // رمز باید دقیقاً همان چیزی باشد که کاربر نوشته (بدون trim)، چون سایت هم همان را چک می‌کند
    if (state.kind === 'reg') return registerStep(chatId, msg, state, raw);
    if (state.kind === 'dep' && user) {
      if (state.step === 'amount') return depositAmount(chatId, digits(text));
      if (state.step === 'ref') return depositRef(chatId, user, state, text);
    }
  }
  if (state && MENU_TEXTS.has(text)) awaiting.delete(chatId);

  if (!user) {
    if (text === '📝 ساخت حساب') return startRegister(chatId);
    return tg.send(chatId, NOT_LINKED, { reply_markup: GUEST_MENU });
  }

  if (text === '💰 کیف پول') return showWallet(chatId, user);
  if (text === '💳 واریز') return startDeposit(chatId);
  if (text === '🛒 خرید پنل') return showPlans(chatId);
  if (text === '📦 کانفیگ‌های من') return showConfigs(chatId, user);
  if (text === '🔑 ورود به سایت') return showLoginCode(chatId, user);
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
  if (!user) return tg.send(chatId, NOT_LINKED, { reply_markup: GUEST_MENU });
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
  tg.call('setMyCommands', { commands: [{ command: 'start', description: 'شروع' }] }).catch(() => {});
  poll();
  console.log('Telegram bot started');
}

module.exports = { start, handle };
