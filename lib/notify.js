// خبر به تلگرام مدیر (اختیاری). اطلاعات مشتری ارسال نمی‌شود.
module.exports = (message) => {
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chat } = process.env;
  if (!token || !chat) return;
  fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text: message }), signal: AbortSignal.timeout(8000),
  }).catch(() => console.warn('telegram notify failed'));
};
