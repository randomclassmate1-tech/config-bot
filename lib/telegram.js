// کلاینت سادهٔ API تلگرام بدون وابستگی اضافه. توکن فقط از متغیر محیطی خوانده می‌شود.
const TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';

const enabled = () => Boolean(TOKEN);

async function call(method, body = {}, timeout = 15000) {
  if (!TOKEN) throw new Error('TELEGRAM_BOT_TOKEN is not set');
  const res = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  const data = await res.json().catch(() => ({ ok: false, description: 'bad json' }));
  if (!data.ok) throw new Error(`${method} failed: ${data.description}`);
  return data.result;
}

// ارسال پیام؛ خطا را فقط لاگ می‌کند تا جریان اصلی (خرید، تأیید و…) متوقف نشود
const send = (chatId, text, extra = {}) =>
  call('sendMessage', { chat_id: chatId, text, ...extra }).catch((e) => console.warn('telegram send:', e.message));

// اعلان به مشتری فقط وقتی حسابش به تلگرام وصل باشد
const notifyUser = (tgId, text) => (tgId && enabled() ? send(tgId, text) : null);

module.exports = { enabled, call, send, notifyUser };
