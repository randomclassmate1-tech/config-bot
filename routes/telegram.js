// اتصال حساب سایت به تلگرام: کاربر واردشده کد می‌گیرد و در ربات `/start کد` می‌فرستد
const store = require('../lib/store');
const { back } = require('../lib/views');

module.exports = (app) => {
  app.post('/telegram-link', (req, res) => {
    if (!res.locals.user) return back(req, res, '/login', 'اول وارد حساب کاربریت شو.');
    const code = store.createLinkCode(res.locals.user.id);
    back(req, res, '/support', `کد اتصال: ${code} (۱۵ دقیقه معتبره). توی ربات بفرست: /start ${code}`);
  });
};
