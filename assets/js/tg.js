/* LinkPeople Lab — посилання на Telegram-канал (для статичних сторінок курсу).

   КОЛИ КАНАЛ СТВОРЕНО: встав посилання в LP_TG_URL нижче — один раз, тут.
   Воно саме підставиться в усі місця з Telegram (головна курсу, сторінка подяки).
   Поки рядок порожній — жоден блок із Telegram не показується (не буде порожніх кнопок).

   Лист після оплати бере посилання окремо, з env TELEGRAM_CHANNEL_URL на сервері. */
(function () {
  'use strict';
  var LP_TG_URL = ''; // напр. 'https://t.me/+xxxxxxxxxxxx'

  if (!LP_TG_URL) return; // немає посилання — нічого не показуємо

  var slots = document.querySelectorAll('[data-tg-slot]');
  for (var i = 0; i < slots.length; i++) {
    var a = slots[i].querySelector('a[data-tg-link]');
    if (a) { a.setAttribute('href', LP_TG_URL); }
    slots[i].hidden = false;
  }
})();
