/* oddzwon.js — szybki formularz „Zostaw numer albo e-mail — oddzwonimy w 1 dzień roboczy” (ZAD 1129a-callback, T2 29.11).
   1) Sekcja (band) na: głównej (przed #agent), karcie, hubie (kategorie/producenci/przestrzenie) i realizacjach — na dole, przed stopką.
   2) Przyklejony przycisk na telefonie (≤760 px) TYLKO tam, gdzie nie ma przycisku „Zapytaj o cenę” z zapytanie.js (główna, realizacje):
      pokazuje się dopiero po przewinięciu poza pierwszy ekran (nie zasłania H1 i CTA w hero), znika gdy widać formularz albo stopkę.
   3) Wysyłka = POST do istniejącego /kontakt.php (source „oddzwon-<miejsce>”): telefon LUB e-mail, opcjonalnie „czego dotyczy”, zgoda RODO,
      honeypot kontakt_ref. Temat maila „[ODDZWOŃ] …” buduje serwer. Turnstile: brak na serwisie (kontakt_antispam.php — nieaktywny) = jak obecnie.
   4) Pomiar: callback_submit (GA4) po potwierdzonej wysyłce; generate_lead liczy cookie-consent.js na podziekowanie.html (dbm_lead_pending).
   Test bez wysyłki: ?dbq_smoke=1 -> source „…-smoke” (serwer = status spam), bez pomiaru. Idempotentny (window.DBOddzwon). */
(function () {
  'use strict';
  if (window.DBOddzwon) return;
  window.DBOddzwon = { v: 1 };

  var sc = document.currentScript;
  var siteRoot = (sc && sc.getAttribute('data-site-root')) || window.DBM_SITE_ROOT || '/';
  if (siteRoot.charAt(siteRoot.length - 1) !== '/') siteRoot += '/';
  var SMOKE = /[?&]dbq_smoke=1(&|$)/.test(location.search);
  var TEMATY = [['biuro', 'Biuro'], ['gabinet', 'Gabinet medyczny'], ['sala', 'Sala konferencyjna'], ['pojedyncze', 'Pojedyncze meble'], ['inne', 'Inne']];
  var state = { busy: false, sent: false, human: false, bandVisible: false, footVisible: false };

  function q(s, el) { return (el || document).querySelector(s); }
  function track(name, params) { try { if (typeof window.gtag === 'function') window.gtag('event', name, params || {}); } catch (e) {} }

  // ——— gdzie jesteśmy ———
  function place() {
    var p = location.pathname;
    if (/\/(kontakt|podziekowanie|polityka|regulamin|cookies)/.test(p)) return '';
    if (window.PRODUCT_DATA || q('#app .pe') || q('#app[data-product]')) return 'karta';
    if (/\/(kategorie|producenci|przestrzenie)\//.test(p) || q('#katalog[data-index]')) return 'hub';
    if (/\/realizacje\//.test(p)) return 'realizacja';
    if (q('#contactForm') && q('section#agent')) return 'home';
    return '';
  }

  function injectCss() {
    if (q('style[data-dbo-css]')) return;
    var g = '#C8A96A', g2 = '#E0C58E', ink2 = '#1C1C21', cream = '#FAFAF8', line = 'rgba(200,169,106,.22)';
    var css = [
      '.dbo-band{max-width:1130px;margin:40px auto 24px;padding:26px clamp(18px,4vw,36px);border:1px solid ' + line + ';border-top:2px solid ' + g + ';border-radius:6px;background:' + ink2 + ';color:' + cream + ';font-family:"DM Sans",system-ui,sans-serif;box-sizing:border-box;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.25fr);gap:18px 44px;align-items:start;scroll-margin-top:90px;position:relative;z-index:1;isolation:isolate}',
      '.dbo-band h2{margin:0 0 8px;font:500 clamp(24px,3vw,30px)/1.18 "Cormorant Garamond",Georgia,serif;color:' + cream + '}',
      '.dbo-band .dbo-lead{margin:0 0 10px;font-size:15px;line-height:1.55;opacity:.85}',
      '.dbo-band .dbo-b2b{margin:0;font-size:14px;line-height:1.55;color:' + g + '}',
      '.dbo-form{display:grid;grid-template-columns:1fr 1fr;gap:0 14px;position:relative}',
      '.dbo-form .dbo-f{min-width:0}.dbo-form .dbo-full{grid-column:1/-1}',
      '.dbo-form label.dbo-l{display:block;font-size:13px;margin:0 0 5px;opacity:.9}',
      '.dbo-form input[type=tel],.dbo-form input[type=email],.dbo-form select{width:100%;box-sizing:border-box;min-height:48px;background:#131316;color:' + cream + ';border:1px solid rgba(240,230,211,.26);border-radius:3px;padding:11px 13px;font:400 16px "DM Sans",system-ui,sans-serif}',
      '.dbo-form select{appearance:auto}',
      '.dbo-form input:focus-visible,.dbo-form select:focus-visible,.dbo-form button:focus-visible,.dbo-form a:focus-visible,#dboSticky:focus-visible{outline:3px solid ' + g + ';outline-offset:2px}',
      '.dbo-form [aria-invalid=true]{border-color:#E07A6A}',
      '.dbo-form .dbo-hint{grid-column:1/-1;margin:6px 0 0;font-size:13px;opacity:.75}',
      '.dbo-form .dbo-err{grid-column:1/-1;color:#F0A090;font-size:13px;margin:4px 0 0}',
      '.dbo-form .dbo-err:empty{display:none}',
      '.dbo-form .dbo-sel{margin-top:12px}',
      '.dbo-form .dbo-rodo{grid-column:1/-1;display:flex;gap:12px;align-items:flex-start;min-height:44px;font-size:13px;line-height:1.5;margin:12px 0 0;cursor:pointer}',
      '.dbo-form .dbo-rodo input{margin:1px 0 0;width:22px;height:22px;flex:0 0 22px;accent-color:' + g + '}',
      '.dbo-form .dbo-rodo a{color:' + g + '}',
      '.dbo-form .dbo-hp{position:absolute!important;left:-9999px!important;width:1px;height:1px;overflow:hidden}',
      '.dbo-btn{grid-column:1/-1;appearance:none;border:0;cursor:pointer;background:' + g + ';color:#1A1714;border-radius:3px;padding:14px 26px;font:600 16px "DM Sans",system-ui,sans-serif;min-height:48px;margin-top:12px}',
      '.dbo-btn:hover{background:' + g2 + '}.dbo-btn[disabled]{opacity:.6;cursor:default}',
      '.dbo-form .dbo-status{grid-column:1/-1;margin:10px 0 0;font-size:14px;line-height:1.5}',
      '.dbo-form .dbo-status:empty{display:none}',
      '.dbo-form .dbo-status.err{color:#F0A090}.dbo-form .dbo-status.ok{color:' + g + '}',
      '.dbo-smoke{grid-column:1/-1;margin:0 0 10px;padding:6px 10px;border:1px dashed #E07A6A;color:#F0A090;font-size:12px}',
      '@media(max-width:860px){.dbo-band{grid-template-columns:1fr;margin:32px 16px 20px}}',
      '@media(max-width:480px){.dbo-form{grid-template-columns:1fr}.dbo-form .dbo-f+.dbo-f{margin-top:12px}}',
      '#dboSticky{position:fixed;left:16px;bottom:16px;z-index:900;display:none;align-items:center;gap:8px;min-height:48px;background:' + g + ';color:#1A1714;border:0;border-radius:40px;padding:12px 20px;font:600 15px "DM Sans",system-ui,sans-serif;cursor:pointer;box-shadow:0 10px 30px -8px rgba(0,0,0,.55)}',
      '@media(max-width:760px){#dboSticky.show{display:inline-flex}}',
      'html[data-theme="light"] .dbo-band{background:#F4F0E8;color:#1A1714;border-color:rgba(26,23,20,.14);border-top-color:' + g + '}',
      'html[data-theme="light"] .dbo-band h2{color:#1A1714}',
      'html[data-theme="light"] .dbo-band .dbo-b2b,html[data-theme="light"] .dbo-form .dbo-rodo a,html[data-theme="light"] .dbo-form .dbo-status.ok{color:#7A6238}',
      'html[data-theme="light"] .dbo-form input[type=tel],html[data-theme="light"] .dbo-form input[type=email],html[data-theme="light"] .dbo-form select{background:#FFFFFF;color:#1A1714;border-color:rgba(26,23,20,.3)}',
      'html[data-theme="light"] .dbo-form .dbo-err,html[data-theme="light"] .dbo-form .dbo-status.err{color:#B3402E}'
    ].join('');
    var st = document.createElement('style'); st.setAttribute('data-dbo-css', '1'); st.textContent = css;
    (document.head || document.documentElement).appendChild(st);
  }

  function bandHtml() {
    var opts = '<option value="">— wybierz (opcjonalnie) —</option>';
    TEMATY.forEach(function (t) { opts += '<option value="' + t[0] + '">' + t[1] + '</option>'; });
    return '<div class="dbo-copy">'
      + '<h2 id="dboTitle">Zostaw numer albo e-mail — oddzwonimy w 1 dzień roboczy</h2>'
      + '<p class="dbo-lead">Bez opisywania biura i bez długiego formularza. Oddzwonimy, dopytamy, czego potrzebujesz, i przygotujemy ofertę.</p>'
      + '<p class="dbo-b2b">Od jednego fotela po całe biuro. Sprzedaż dla firm — wystawiamy fakturę VAT.</p>'
      + '</div>'
      + '<form class="dbo-form" id="dboForm" novalidate aria-labelledby="dboTitle">'
      +   (SMOKE ? '<p class="dbo-smoke">TRYB TESTOWY (SMOKE) — wysyłka oznaczona jako test</p>' : '')
      +   '<div class="dbo-hp" aria-hidden="true"><label for="dbo-ref">Numer referencyjny</label><input id="dbo-ref" type="text" name="kontakt_ref" tabindex="-1" autocomplete="off" data-lpignore="true" data-1p-ignore="true"></div>'
      +   '<div class="dbo-f"><label class="dbo-l" for="dbo-phone">Telefon</label><input id="dbo-phone" type="tel" name="phone" autocomplete="tel" inputmode="tel" maxlength="30" aria-describedby="dbo-hint dbo-err-kontakt"></div>'
      +   '<div class="dbo-f"><label class="dbo-l" for="dbo-email">E-mail</label><input id="dbo-email" type="email" name="email" autocomplete="email" inputmode="email" maxlength="200" aria-describedby="dbo-hint dbo-err-kontakt"></div>'
      +   '<p class="dbo-hint" id="dbo-hint">Wystarczy jedno: telefon albo e-mail.</p>'
      +   '<p class="dbo-err" id="dbo-err-kontakt" role="alert"></p>'
      +   '<div class="dbo-f dbo-full dbo-sel"><label class="dbo-l" for="dbo-temat">Czego dotyczy (opcjonalnie)</label><select id="dbo-temat" name="temat">' + opts + '</select></div>'
      +   '<label class="dbo-rodo" for="dbo-rodo"><input id="dbo-rodo" type="checkbox" name="rodo" aria-describedby="dbo-err-rodo"> <span>Zgadzam się na przetwarzanie moich danych, żebyście mogli do mnie oddzwonić lub odpisać — zgodnie z <a href="' + siteRoot + 'polityka-prywatnosci.html" target="_blank" rel="noopener">polityką prywatności</a>.</span></label>'
      +   '<p class="dbo-err" id="dbo-err-rodo" role="alert"></p>'
      +   '<button type="submit" class="dbo-btn">Oddzwońcie do mnie</button>'
      +   '<p class="dbo-status" id="dboStatus" role="status" aria-live="polite"></p>'
      + '</form>';
  }

  function setErr(id, msg, inputs) {
    var el = document.getElementById(id); if (el) el.textContent = msg || '';
    (inputs || []).forEach(function (i) { if (msg) i.setAttribute('aria-invalid', 'true'); else i.removeAttribute('aria-invalid'); });
  }

  function validate(f) {
    var email = f.elements.email.value.trim(), phone = f.elements.phone.value.trim();
    var emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
    var dig = phone.replace(/\D/g, '').length, phoneOk = dig >= 9 && dig <= 15;
    var kErr = '', first = null;
    if (!phone && !email) kErr = 'Podaj telefon albo e-mail — wystarczy jedno.';
    else if (phone && !phoneOk && !(email && emailOk)) kErr = 'Sprawdź numer telefonu — powinien mieć co najmniej 9 cyfr.';
    else if (email && !emailOk) kErr = 'Sprawdź adres e-mail — wygląda na niepełny.';
    var bad = [];
    if (kErr) { if (!phone || (phone && !phoneOk)) bad.push(f.elements.phone); if (email && !emailOk) bad.push(f.elements.email); if (!phone && !email) bad.push(f.elements.email); }
    setErr('dbo-err-kontakt', kErr, [f.elements.phone, f.elements.email]);
    bad.forEach(function (i) { i.setAttribute('aria-invalid', 'true'); });
    if (kErr) first = bad[0] || f.elements.phone;
    var rErr = f.elements.rodo.checked ? '' : 'Zaznacz zgodę — bez niej nie możemy oddzwonić.';
    setErr('dbo-err-rodo', rErr, [f.elements.rodo]);
    if (rErr && !first) first = f.elements.rodo;
    if (first) first.focus();
    return !first;
  }

  function onSubmit(e) {
    e.preventDefault();
    if (state.busy || state.sent) return;
    var f = e.target, st = q('#dboStatus'), btn = q('.dbo-btn', f);
    st.className = 'dbo-status'; st.textContent = '';
    if (!validate(f)) return;
    var hp = f.elements.kontakt_ref;
    if (hp.value && state.human) { hp.value = ''; track('form_hp_autofill', { form_id: 'oddzwon' }); }   // autouzupełnienie u człowieka
    var where = f.getAttribute('data-place') || 'strona';
    var fd = new FormData();
    fd.append('source', 'oddzwon-' + where + (SMOKE ? '-smoke' : ''));
    fd.append('phone', f.elements.phone.value.trim());
    fd.append('email', f.elements.email.value.trim());
    fd.append('temat', f.elements.temat.value);
    fd.append('strona', location.pathname);
    fd.append('rodo', 'on');
    fd.append('kontakt_ref', hp.value || '');
    state.busy = true; btn.disabled = true; btn.textContent = 'Wysyłanie…';
    function fail() {
      state.busy = false; btn.disabled = false; btn.textContent = 'Oddzwońcie do mnie';
      st.className = 'dbo-status err';
      st.innerHTML = 'Nie udało się wysłać. Spróbuj ponownie albo zadzwoń: <a href="tel:+48506147435">506 147 435</a>.';
      track('form_error', { form_id: 'oddzwon' });
    }
    fetch(siteRoot + 'kontakt.php', { method: 'POST', body: fd, redirect: 'follow' })
      .then(function (res) {
        var url = (res && res.url) || '';
        if (!(res && res.ok) || /error=1/i.test(url)) { fail(); return; }
        state.busy = false; state.sent = true;
        btn.textContent = 'Wysłano';
        st.className = 'dbo-status ok';
        st.textContent = 'Dziękujemy — oddzwonimy w ciągu 1 dnia roboczego.';
        placeSticky();
        var gone = false;
        function go() { if (gone) return; gone = true; location.href = siteRoot + 'podziekowanie.html'; }
        if (SMOKE) { setTimeout(go, 600); return; }
        try { sessionStorage.setItem('dbm_lead_pending', JSON.stringify({ id: 'oddzwon', t: Date.now() })); } catch (e2) {}
        // callback_submit: własne zdarzenie (NIE generate_lead — ten liczy cookie-consent.js na podziękowaniu, bez dubla)
        var tm = f.elements.temat.value || 'brak';
        if (typeof window.gtag === 'function') {
          try { window.gtag('event', 'callback_submit', { form_id: 'oddzwon', placement: where, temat: tm, transport_type: 'beacon', event_callback: go }); } catch (e3) {}
        }
        setTimeout(go, 900);
      })
      .catch(fail);
  }

  var stickyOn = false;
  function placeSticky() {
    var s = q('#dboSticky'); if (!s) return;
    var off = 16, bar = document.getElementById('dbmOfferBar');
    if (bar && bar.offsetHeight && getComputedStyle(bar).display !== 'none') off += bar.offsetHeight;
    var ck = document.getElementById('dbmCookieBanner');
    if (ck && ck.classList.contains('is-visible') && ck.offsetHeight) { var cr = ck.getBoundingClientRect(); if (cr.left < 200) off = Math.max(off, window.innerHeight - cr.top + 12); }
    s.style.bottom = off + 'px';
    var pastHero = (window.scrollY || window.pageYOffset || 0) > window.innerHeight * 0.9;
    s.classList.toggle('show', stickyOn && pastHero && !state.sent && !state.bandVisible && !state.footVisible);
  }

  function mount() {
    var where = place();
    if (!where || q('.dbo-band')) return;
    injectCss();
    var band = document.createElement('section');
    band.className = 'dbo-band'; band.id = 'oddzwon';
    band.setAttribute('aria-labelledby', 'dboTitle');
    band.innerHTML = bandHtml();
    var foot = q('footer[data-dbfoot]');
    var anchor = where === 'home' ? q('section#agent') : null;
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(band, anchor);
    else if (foot && foot.parentNode) foot.parentNode.insertBefore(band, foot);
    else (q('main') || document.body).appendChild(band);
    var f = q('#dboForm', band);
    f.setAttribute('data-place', where);
    f.addEventListener('submit', onSubmit);
    f.addEventListener('keydown', function (e) { if (e.isTrusted) state.human = true; });
    f.addEventListener('pointerdown', function (e) { if (e.isTrusted) state.human = true; });
    f.addEventListener('input', function (e) {
      var t = e.target; if (t && t.getAttribute('aria-invalid')) { t.removeAttribute('aria-invalid'); }
    });
    var started = false;
    f.addEventListener('focusin', function () { if (!started) { started = true; track('form_start', { form_id: 'oddzwon', placement: where }); } });

    // przyklejony przycisk: tylko gdy na stronie nie ma innego przyklejonego CTA — „Zapytaj o cenę” (zapytanie.js: karta, hub)
    // ani paska #stickyCta (główna, telefon). Jeden przyklejony element na ekranie = nie zasłaniamy treści i nie dublujemy CTA.
    stickyOn = (where === 'realizacja' || where === 'home') && !q('#stickyCta') && !q('#dbqSticky');
    if (stickyOn && !q('#dboSticky')) {
      var s = document.createElement('button');
      s.type = 'button'; s.id = 'dboSticky'; s.textContent = 'Oddzwonimy — zostaw numer';
      s.setAttribute('aria-controls', 'oddzwon');
      s.addEventListener('click', function () {
        track('callback_open', { form_id: 'oddzwon', placement: 'sticky' });
        band.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setTimeout(function () { try { q('#dbo-phone').focus({ preventScroll: true }); } catch (e) { q('#dbo-phone').focus(); } }, 450);
      });
      document.body.appendChild(s);
    }
    if (typeof IntersectionObserver === 'function') {
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (en) {
          if (en.target === band) state.bandVisible = en.isIntersecting;
          else state.footVisible = en.isIntersecting;
        });
        placeSticky();
      }, { threshold: 0.05 });
      io.observe(band);
      var ft = q('footer[data-dbfoot]'); if (ft) io.observe(ft);
    }
    var tick = 0;
    window.addEventListener('scroll', function () { if (tick) return; tick = setTimeout(function () { tick = 0; placeSticky(); }, 150); }, { passive: true });
    window.addEventListener('resize', placeSticky);
    document.addEventListener('click', function () { setTimeout(placeSticky, 80); });
    [800, 2000].forEach(function (ms) { setTimeout(placeSticky, ms); });
    placeSticky();
  }

  // karta renderuje się asynchronicznie (#app) -> mount po załadowaniu + jedna ponowna próba
  function boot() { mount(); setTimeout(mount, 1500); }
  if (document.readyState === 'complete') boot(); else window.addEventListener('load', boot);
})();
