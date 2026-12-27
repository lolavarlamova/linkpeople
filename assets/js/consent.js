/* LinkPeople Lab — згода на рекламні cookies.
   Meta Pixel завантажується ТІЛЬКИ після явного «Прийняти».
   Вибір зберігається в localStorage цього браузера.
   Підключається лише на сторінках Lab. */
(function () {
  'use strict';

  // Production dataset. Used ONLY on the live domain(s) listed below, so events
  // from preview deploys (*.vercel.app), localhost or file:// never reach the real
  // analytics. Non-prod → a separate TEST dataset if one is set, otherwise disabled.
  var PIXEL_ID = '2378903276241346';
  // Optional SEPARATE test dataset. Leave '' to fully DISABLE the pixel off-prod.
  // To route dev/preview events to a test dataset, create one in Meta Events
  // Manager and paste its pixel id here — prod traffic keeps using PIXEL_ID.
  var TEST_PIXEL_ID = '';
  // Hosts that count as production. Everything else is treated as non-prod.
  var PROD_HOSTS = ['www.linkpeople.agency', 'linkpeople.agency'];
  function activePixelId() {
    try {
      if (PROD_HOSTS.indexOf(location.hostname) !== -1) return PIXEL_ID;
    } catch (e) {}
    return TEST_PIXEL_ID || null; // non-prod: test dataset if set, else disabled
  }
  var ACTIVE_ID = activePixelId();
  var KEY = 'lp_ads_consent_v1';

  function get() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }
  function set(v) {
    try { localStorage.setItem(KEY, v); } catch (e) {}
  }

  /* --- Meta Pixel: вантажиться лише за згодою --- */
  var loaded = false;
  var pending = [];               // events queued before consent is decided

  // Events we ALSO mirror server-side (POST /api/track) with the SAME event_id, so
  // Meta de-duplicates browser↔server and Conversions-API coverage approaches ~100% of
  // consented traffic (fixes the "ViewContent covered by CAPI" warning). Purchase is
  // deliberately NOT here — it is sent only by the trusted mono webhook, never the browser.
  var MIRROR = { PageView: 1, ViewContent: 1, InitiateCheckout: 1 };

  function genId() {
    try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) {}
    return 'e' + Date.now() + '.' + Math.random().toString(16).slice(2);
  }

  function fire(ev, params, id) {
    if (!window.fbq) return;
    if (id) window.fbq('track', ev, params || {}, { eventID: id });
    else if (params) window.fbq('track', ev, params);
    else window.fbq('track', ev);
  }

  // Send the same event server-side with the same event_id. keepalive so it survives
  // the navigation right after InitiateCheckout (redirect to mono). The server reads
  // fbp/fbc/ip/ua from the request; we pass fbclid so it can build fbc if needed.
  function mirror(ev, id) {
    try {
      var fbclid = '';
      try { fbclid = new URLSearchParams(location.search).get('fbclid') || ''; } catch (e) {}
      fetch('/api/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({ en: ev, id: id, fbclid: fbclid, url: location.href })
      }).catch(function () {});
    } catch (e) {}
  }

  function emit(ev, params, id) {
    if (!ACTIVE_ID) return;         // off-prod: neither pixel nor server mirror
    fire(ev, params, id);
    if (MIRROR[ev]) mirror(ev, id);
  }

  function flushPending() {
    while (pending.length) { var q = pending.shift(); emit(q.e, q.p, q.id); }
  }
  function loadPixel() {
    if (!ACTIVE_ID) return; // off-prod with no test dataset → never load the pixel
    if (loaded || window.fbq) { flushPending(); return; }
    loaded = true;
    /* eslint-disable */
    !function (f, b, e, v, n, t, s) {
      if (f.fbq) return; n = f.fbq = function () {
        n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
      };
      if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0';
      n.queue = []; t = b.createElement(e); t.async = !0;
      t.src = v; s = b.getElementsByTagName(e)[0];
      s.parentNode.insertBefore(t, s);
    }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
    /* eslint-enable */
    window.fbq('init', ACTIVE_ID);
    emit('PageView', null, genId()); // PageView with a shared id, mirrored server-side
    flushPending();
  }

  /* --- Публічний трекер подій. Події йдуть ТІЛЬКИ після згоди.
     Приклади:
       lpTrack('ViewContent')                              // відкрито блок курсу на /lab
       lpTrack('InitiateCheckout')                         // натиснуто кнопку оплати
       lpTrack('Purchase', {value:575, currency:'UAH'}, {eventID: oid}) // сторінка подяки
     Кожна подія отримує event_id (свій або переданий через opts.eventID), що дублюється
     і в браузерний піксель, і в серверну подію — для дедуплікації в Meta.
     Без згоди — подія чекає в черзі; якщо відмовлено — не надсилається. */
  window.lpTrack = function (ev, params, opts) {
    var v = get();
    var id = (opts && opts.eventID) || genId();
    if (v === 'granted') { loadPixel(); emit(ev, params, id); }
    else if (v === 'denied') { /* без згоди не трекаємо */ }
    else { pending.push({ e: ev, p: params, id: id }); } // спливе після «Прийняти»
  };

  /* --- Стилі банера --- */
  function injectCSS() {
    if (document.getElementById('lp-consent-css')) return;
    var css = ''
      /* Full-width bar pinned to the bottom edge, one line of text, both choices
         as equally solid buttons. Sits below page content; the buy button is in the
         header and mid-page, so this never covers it. */
      + '.lp-consent{position:fixed;z-index:9999;left:0;right:0;bottom:0;'
      + 'background:#23362b;color:#f0ece2;border-top:1px solid rgba(244,238,226,.18);'
      + 'box-shadow:0 -12px 44px rgba(0,0,0,.4);'
      + 'transform:translateY(100%);transition:transform .28s ease}'
      + '.lp-consent.is-in{transform:translateY(0)}'
      + '.lp-consent-inner{max-width:1120px;margin:0 auto;padding:14px 22px;'
      + 'display:flex;align-items:center;justify-content:space-between;gap:14px 22px;flex-wrap:wrap}'
      + '.lp-consent p{margin:0;font-size:.9rem;line-height:1.5;flex:1 1 340px;min-width:0}'
      + '.lp-consent a{color:#cfe8a0;text-decoration:underline;text-underline-offset:3px}'
      + '.lp-consent-row{display:flex;gap:12px;flex:0 0 auto}'
      + '.lp-consent button{font:inherit;font-weight:600;cursor:pointer;border-radius:999px;padding:11px 26px;border:1px solid transparent;transition:opacity .2s ease}'
      + '.lp-consent button:hover{opacity:.88}'
      + '.lp-consent .lp-yes{background:#beff27;color:#22382b}'
      + '.lp-consent .lp-no{background:#f0ece2;color:#22382b}'
      + '@media (max-width:639px){.lp-consent-inner{padding:12px 16px;gap:10px}'
      + '.lp-consent p{flex-basis:100%;font-size:.82rem;line-height:1.45}'
      + '.lp-consent-row{width:100%;gap:10px}.lp-consent-row button{flex:1 1 0;padding:11px 14px}}'
      + '@media (prefers-reduced-motion:reduce){.lp-consent{transition:none}}';
    var s = document.createElement('style');
    s.id = 'lp-consent-css';
    s.textContent = css;
    document.head.appendChild(s);
  }

  /* --- Банер --- */
  function showBanner() {
    if (document.querySelector('.lp-consent')) return;
    injectCSS();
    var box = document.createElement('div');
    box.className = 'lp-consent';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-live', 'polite');
    box.setAttribute('aria-label', 'Згода на рекламні cookies');
    box.innerHTML = ''
      + '<div class="lp-consent-inner">'
      + '<p>Ми використовуємо Meta Pixel для оцінки реклами — тільки за вашою згодою. Деталі — у <a href="/lab/privacy">Політиці приватності</a>.</p>'
      + '<div class="lp-consent-row">'
      + '<button type="button" class="lp-yes">Прийняти</button>'
      + '<button type="button" class="lp-no">Відхилити</button>'
      + '</div>'
      + '</div>';
    document.body.appendChild(box);
    requestAnimationFrame(function () { box.classList.add('is-in'); });

    function close() {
      box.classList.remove('is-in');
      setTimeout(function () { if (box.parentNode) box.parentNode.removeChild(box); }, 260);
    }
    box.querySelector('.lp-yes').addEventListener('click', function () {
      set('granted'); loadPixel(); close();
    });
    box.querySelector('.lp-no').addEventListener('click', function () {
      set('denied'); close();
    });
  }

  /* --- Публічний спосіб змінити вибір --- */
  window.lpConsentReset = function () {
    try { localStorage.removeItem(KEY); } catch (e) {}
    showBanner();
    return false;
  };

  function wireResetLinks() {
    var links = document.querySelectorAll('[data-lp-consent-reset]');
    for (var i = 0; i < links.length; i++) {
      links[i].addEventListener('click', function (ev) {
        ev.preventDefault();
        window.lpConsentReset();
      });
    }
  }

  function start() {
    wireResetLinks();
    var v = get();
    if (v === 'granted') { loadPixel(); return; }
    if (v === 'denied') { return; }
    showBanner();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
