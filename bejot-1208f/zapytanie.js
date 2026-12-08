/* zapytanie.js — WSPÓLNY formularz zapytania (karty + huby) + pomiar kliknięć. FABLE C 19.11.2026.
   Ładowany site-wide przez footer.js (jak db-agent-widget.js i offer.js). Idempotentny (window.DBZapytanie).
   CO ROBI:
     1) karta: przycisk „Wyślij zapytanie" (a.pe-wycena, dotąd mailto:) i „Zapytaj o wycenę" lockera (a.pe-lk-cta)
        otwierają formularz; hub: pasek „Potrzebna wycena?" pod listą; telefon (<=760 px): przyklejony przycisk.
     2) wysyłka = POST do istniejącego kontakt.php (pola: name, email, phone, message, rodo, kontakt_ref, source,
        produkt, wariant). Sukces = kontakt.php kończy na podziekowanie.html (jak offer.js); ?error=1 = błąd.
     3) pomiar: click_tel, click_mail, form_start (raz na odsłonę), generate_lead RAZ na wysyłkę — przez istniejący
        mechanizm cookie-consent.js (sessionStorage dbm_lead_pending -> zdarzenie na podziekowanie.html). Tu NIE ma
        własnego gtag('generate_lead') = brak dubla.
   CZEGO NIE ROBI: nie zmienia kart, silnika ani kontakt.php. Strona z własnym formularzem do kontakt.php = tylko pomiar.
   PUŁAPKI ZAPISANE W KODZIE:
     - cookie-consent.js liczy KLIK w a.pe-wycena jako generate_lead{koszyk} (document, capture). Tu klik jest
       przechwycony wcześniej (window, capture) i zatrzymany -> otwarcie formularza nie jest liczone jako lead.
     - honeypot kontakt_ref bywa autouzupełniany przez przeglądarkę (13-14.10: ciche „dziękujemy" bez wysyłki).
       Gdy pole-pułapka ma wartość, a w formularzu były prawdziwe zdarzenia klawiatury/dotyku -> czyścimy je.
     - w treści NIE wstawiamy „https://" (kontakt_spam_sig.php: link = [SPAM?] w temacie) — adres strony bez schematu.
   TEST: node tools/test_zapytanie.cjs  (PASS = kod 0). */
(function () {
  'use strict';
  if (window.DBZapytanie) return;

  var sc = document.currentScript;
  var root = sc && sc.getAttribute('data-root');
  if (root == null) root = window.DBM_OFFER_ROOT || '';
  // Endpoint serwera NIEZALEŻNY od footer.js: root z footer.js bywał pusty na głębokich kartach -> względny
  // 'kontakt.php' -> 404. siteRoot domyślnie absolutny '/'; override: data-site-root / window.DBM_SITE_ROOT.
  var siteRoot = (sc && sc.getAttribute('data-site-root')) || window.DBM_SITE_ROOT || '/';
  if (siteRoot.charAt(siteRoot.length - 1) !== '/') siteRoot += '/';

  // kontakt.php (stan 19.11) wymaga poprawnego e-maila. Po wdrożeniu łatki „telefon LUB e-mail" zmień na false.
  var REQUIRE_EMAIL = true;
  var SMOKE = /[?&]dbq_smoke=1(&|$)/.test(location.search);
  var S = window.SITE_DATA || {};
  var TEL = S.telefon || '+48506147435';
  var TEL_D = S.telefon_display || '506 147 435';

  var state = { built: false, open: false, busy: false, sent: false, started: false, human: false, fabric: '', opener: null, origin: '' };

  function q(sel, el) { return (el || document).querySelector(sel); }
  function qa(sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); }
  function txt(el) { return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : ''; }
  function cut(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function escH(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function track(name, params) { try { if (typeof window.gtag === 'function') window.gtag('event', name, params || {}); } catch (e) {} }

  // ——— typ strony + kontekst zapytania ———
  function isCard() { return !!(window.PRODUCT_DATA || q('#app .pe')); }
  function pageType() {
    if (isCard()) return 'karta';
    if (/\/(kategorie|producenci|przestrzenie)\//.test(location.pathname) || q('#katalog[data-index]')) return 'hub';   // adres albo lista produktów (product-list.js)
    return 'inna';
  }
  function hasOwnForm() { return !!q('form[action*="kontakt.php"]'); }
  function context() {
    var t = pageType(), o = { typ: t, produkt: '', wariant: '', tkanina: '', strona: location.pathname };
    if (t === 'karta') {
      var d = window.PRODUCT_DATA || {};
      var nazwa = d.kolekcja || txt(q('.pe-h1')) || txt(q('#app h1')) || String(document.title || '').split('|')[0].trim();
      var prod = d.producent || '';
      o.produkt = (prod && nazwa.toLowerCase().indexOf(String(prod).toLowerCase()) < 0 ? prod + ' ' : '') + nazwa;
      var lk = q('.pe-lk-pname');
      if (lk) { o.wariant = txt(lk); }
      else {
        var av = txt(q('.pe-var.active b'));
        var kod = (window.DB_WYBOR && window.DB_WYBOR.wariant) || '';
        o.wariant = av && kod && av.toLowerCase().indexOf(String(kod).toLowerCase()) < 0 ? av + ' (' + kod + ')' : (av || kod || txt(q('.pe-h1')));
      }
      o.tkanina = state.fabric;
    } else if (t === 'hub') {
      var h = txt(q('main h1')) || txt(q('h1')) || String(document.title || '').split('|')[0].trim();
      var rodzaj = /\/producenci\//.test(location.pathname) ? 'Producent' : (/\/przestrzenie\//.test(location.pathname) ? 'Przestrzeń' : 'Kategoria');
      o.produkt = rodzaj + ': ' + h;
    }
    o.produkt = cut(o.produkt, 200); o.wariant = cut(o.wariant, 100); o.tkanina = cut(o.tkanina, 80);
    return o;
  }

  // ——— CSS (samodzielny; kolory marki jak offer.js; jasny motyw przez html[data-theme="light"]) ———
  function injectCss() {
    if (q('style[data-dbq-css]')) return;
    var g = '#C8A96A', g2 = '#E0C58E', ink = '#131316', ink2 = '#1C1C21', cream = '#FAFAF8', line = 'rgba(200,169,106,.22)';
    var css = [
      '#dbqSticky{position:fixed;left:16px;bottom:16px;z-index:900;display:none;align-items:center;gap:8px;background:' + g + ';color:#1A1714;border:0;border-radius:40px;padding:14px 20px;font:600 15px "DM Sans",system-ui,sans-serif;cursor:pointer;box-shadow:0 10px 30px -8px rgba(0,0,0,.55)}',
      '#dbqSticky:hover{background:' + g2 + '}',
      '@media(max-width:760px){#dbqSticky.show{display:inline-flex}}',
      // akcje zaraz ZA tekstem (środek ekranu): lewy dół zajmuje baner cookies przy pierwszej wizycie, prawy — czat i WhatsApp
      '.dbq-band{max-width:1130px;margin:36px auto 8px;padding:24px clamp(20px,4vw,36px);border:1px solid ' + line + ';border-radius:6px;background:' + ink2 + ';color:' + cream + ';display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-start;gap:16px 56px;font-family:"DM Sans",system-ui,sans-serif;box-sizing:border-box}',
      '.dbq-band h2{margin:0 0 6px;font:500 26px/1.2 "Cormorant Garamond",Georgia,serif;color:' + cream + '}',
      '.dbq-band p{margin:0;font-size:15px;line-height:1.55;opacity:.8;max-width:60ch}',
      '.dbq-band .dbq-band-act{display:flex;flex-wrap:wrap;align-items:center;gap:12px 20px}',
      '.dbq-band a.dbq-tel{color:' + g + ';font-weight:600;font-size:17px;text-decoration:none;white-space:nowrap}',
      '.dbq-btn{appearance:none;border:0;cursor:pointer;background:' + g + ';color:#1A1714;border-radius:3px;padding:14px 26px;font:600 15px "DM Sans",system-ui,sans-serif;min-height:48px}',
      '.dbq-btn:hover{background:' + g2 + '}.dbq-btn[disabled]{opacity:.6;cursor:default}',
      '@media(max-width:760px){.dbq-band{margin:28px 16px 8px}}',
      // z-index NAD banerem cookies (2147483000): formularz otwiera sam użytkownik, baner wraca po zamknięciu
      '#dbqOverlay{position:fixed;inset:0;z-index:2147483600;background:rgba(8,8,10,.62);display:none;align-items:center;justify-content:center;padding:16px;box-sizing:border-box}',
      '#dbqOverlay.open{display:flex}',
      '#dbqDialog{width:min(520px,100%);max-height:calc(100vh - 32px);max-height:calc(100dvh - 32px);overflow:auto;background:' + ink + ';color:' + cream + ';border:1px solid ' + line + ';border-top:2px solid ' + g + ';border-radius:6px;padding:26px 26px 22px;box-sizing:border-box;font-family:"DM Sans",system-ui,sans-serif;position:relative;box-shadow:0 30px 80px -20px rgba(0,0,0,.8)}',
      '#dbqDialog:focus{outline:none}',
      '#dbqDialog h2{margin:0 34px 6px 0;font:500 28px/1.15 "Cormorant Garamond",Georgia,serif;color:' + cream + '}',
      '#dbqDialog .dbq-ctx{margin:0 0 16px;font-size:14px;line-height:1.5;color:' + g + '}',
      '#dbqDialog .dbq-x{position:absolute;top:10px;right:10px;width:44px;height:44px;border:0;background:transparent;color:' + cream + ';font-size:22px;cursor:pointer;opacity:.75}',
      '#dbqDialog .dbq-x:hover{opacity:1}',
      '#dbqForm label{display:block;font-size:13px;margin:12px 0 5px;opacity:.85}',
      '#dbqForm input[type=text],#dbqForm input[type=email],#dbqForm input[type=tel],#dbqForm textarea{width:100%;box-sizing:border-box;background:' + ink2 + ';color:' + cream + ';border:1px solid rgba(240,230,211,.22);border-radius:3px;padding:12px 13px;font:400 16px "DM Sans",system-ui,sans-serif}',
      '#dbqForm textarea{min-height:104px;resize:vertical}',
      '#dbqForm input:focus,#dbqForm textarea:focus{outline:2px solid ' + g + ';outline-offset:1px}',
      '#dbqForm [aria-invalid=true]{border-color:#E07A6A}',
      '#dbqForm .dbq-row{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}',
      '@media(max-width:520px){#dbqForm .dbq-row{grid-template-columns:1fr}#dbqDialog{padding:22px 18px 18px}#dbqOverlay{align-items:flex-end;padding:0}#dbqDialog{border-radius:10px 10px 0 0;max-height:92vh;max-height:92dvh;padding-bottom:calc(18px + env(safe-area-inset-bottom))}}',
      '#dbqForm .dbq-rodo{display:flex;gap:10px;align-items:flex-start;font-size:13px;line-height:1.5;margin:14px 0 4px;opacity:.9}',
      '#dbqForm .dbq-rodo input{margin:3px 0 0;width:18px;height:18px;flex:0 0 18px;accent-color:' + g + '}',
      '#dbqForm .dbq-rodo a,#dbqDialog .dbq-alt a{color:' + g + '}',
      '#dbqForm .dbq-hp{position:absolute!important;left:-9999px!important;width:1px;height:1px;overflow:hidden}',
      '#dbqForm .dbq-err{color:#F0A090;font-size:13px;margin:4px 0 0;min-height:0}',
      '#dbqForm .dbq-send{width:100%;margin-top:14px}',
      '#dbqDialog .dbq-status{margin:12px 0 0;font-size:14px;line-height:1.5}',
      '#dbqDialog .dbq-status.err{color:#F0A090}#dbqDialog .dbq-status.ok{color:' + g + '}',
      '#dbqDialog .dbq-alt{margin:14px 0 0;font-size:14px;opacity:.85;text-align:center}',
      '#dbqDialog .dbq-smoke{margin:0 0 10px;padding:6px 10px;border:1px dashed #E07A6A;color:#F0A090;font-size:12px;letter-spacing:.08em}',
      'html[data-theme="light"] #dbqDialog{background:#FFFFFF;color:#1A1714;border-color:rgba(26,23,20,.18);border-top-color:' + g + '}',
      'html[data-theme="light"] #dbqDialog h2,html[data-theme="light"] #dbqDialog .dbq-x{color:#1A1714}',
      'html[data-theme="light"] #dbqDialog .dbq-ctx,html[data-theme="light"] #dbqForm .dbq-rodo a,html[data-theme="light"] #dbqDialog .dbq-alt a{color:#7A6238}',
      'html[data-theme="light"] #dbqForm input[type=text],html[data-theme="light"] #dbqForm input[type=email],html[data-theme="light"] #dbqForm input[type=tel],html[data-theme="light"] #dbqForm textarea{background:#F7F7F8;color:#1A1714;border-color:rgba(26,23,20,.25)}',
      'html[data-theme="light"] #dbqForm .dbq-err,html[data-theme="light"] #dbqDialog .dbq-status.err{color:#B3402E}',
      'html[data-theme="light"] #dbqDialog .dbq-status.ok{color:#7A6238}',
      'html[data-theme="light"] .dbq-band{background:#F4F0E8;color:#1A1714;border-color:rgba(26,23,20,.14)}',
      'html[data-theme="light"] .dbq-band h2{color:#1A1714}html[data-theme="light"] .dbq-band a.dbq-tel{color:#7A6238}'
    ].join('');
    var st = document.createElement('style'); st.setAttribute('data-dbq-css', '1'); st.textContent = css;
    (document.head || document.documentElement).appendChild(st);
  }

  // ——— okno formularza (budowane przy pierwszym otwarciu) ———
  function build() {
    if (state.built) return;
    state.built = true;
    var ov = document.createElement('div');
    ov.id = 'dbqOverlay';
    var kontaktLbl = REQUIRE_EMAIL ? 'E-mail *' : 'E-mail';
    var telLbl = REQUIRE_EMAIL ? 'Telefon' : 'Telefon';
    ov.innerHTML = '<div id="dbqDialog" role="dialog" aria-modal="true" aria-labelledby="dbqTitle" tabindex="-1">'
      + '<button type="button" class="dbq-x" aria-label="Zamknij">✕</button>'
      + (SMOKE ? '<p class="dbq-smoke">TRYB TESTOWY (SMOKE) — wysyłka oznaczona jako test</p>' : '')
      + '<h2 id="dbqTitle">Zapytaj o cenę</h2>'
      + '<p class="dbq-ctx" id="dbqCtx"></p>'
      + '<form id="dbqForm" novalidate>'
      +   '<input type="hidden" name="source" value="">'
      +   '<input type="hidden" name="produkt" value="">'
      +   '<input type="hidden" name="wariant" value="">'
      +   '<input type="hidden" name="tkanina" value="">'
      +   '<input type="hidden" name="strona" value="">'
      +   '<div class="dbq-hp" aria-hidden="true"><label for="dbq-ref">Numer referencyjny</label><input id="dbq-ref" type="text" name="kontakt_ref" tabindex="-1" autocomplete="off" data-lpignore="true" data-1p-ignore="true"></div>'
      +   '<label for="dbq-name">Imię lub firma *</label><input id="dbq-name" type="text" name="name" autocomplete="name" maxlength="200"><p class="dbq-err" data-for="name"></p>'
      +   '<div class="dbq-row">'
      +     '<div><label for="dbq-email">' + kontaktLbl + '</label><input id="dbq-email" type="email" name="email" autocomplete="email" inputmode="email" maxlength="200"></div>'
      +     '<div><label for="dbq-phone">' + telLbl + '</label><input id="dbq-phone" type="tel" name="phone" autocomplete="tel" inputmode="tel" maxlength="50"></div>'
      +   '</div><p class="dbq-err" data-for="kontakt"></p>'
      +   '<label for="dbq-msg">Wiadomość *</label><textarea id="dbq-msg" name="message" maxlength="4000"></textarea><p class="dbq-err" data-for="message"></p>'
      +   '<label class="dbq-rodo"><input id="dbq-rodo" type="checkbox" name="rodo"> <span>Wyrażam zgodę na przetwarzanie moich danych w celu odpowiedzi na zapytanie, zgodnie z <a href="' + escH(siteRoot) + 'polityka-prywatnosci.html" target="_blank" rel="noopener">polityką prywatności</a>. *</span></label><p class="dbq-err" data-for="rodo"></p>'
      +   '<button type="submit" class="dbq-btn dbq-send">Wyślij zapytanie</button>'
      +   '<p class="dbq-status" id="dbqStatus" role="status" aria-live="polite"></p>'
      + '</form>'
      + '<p class="dbq-alt">Wolisz zadzwonić? <a href="tel:' + escH(TEL) + '">' + escH(TEL_D) + '</a></p>'
      + '</div>';
    document.body.appendChild(ov);
    var form = q('#dbqForm', ov);
    ov.addEventListener('mousedown', function (e) { if (e.target === ov) close(); });
    q('.dbq-x', ov).addEventListener('click', close);
    form.addEventListener('submit', onSubmit);
    // form_start: pierwsze prawdziwe wpisanie/zmiana w polu — raz na odsłonę strony
    function started(e) {
      if (e && e.isTrusted) state.human = true;
      if (state.started) return;
      var t = e && e.target; if (!t || t.name === 'kontakt_ref') return;
      state.started = true;
      track('form_start', { form_id: formId(), page_type: pageType() });
    }
    form.addEventListener('input', started);
    form.addEventListener('change', started);
    form.addEventListener('keydown', function (e) { if (e.isTrusted) state.human = true; });
    form.addEventListener('pointerdown', function (e) { if (e.isTrusted) state.human = true; });
    document.addEventListener('keydown', function (e) {
      if (!state.open) return;
      if (e.key === 'Escape') { close(); return; }
      if (e.key === 'Tab') {   // prosta pułapka fokusu w oknie
        var f = qa('button,[href],input:not([type=hidden]):not([tabindex="-1"]),textarea', q('#dbqDialog')).filter(function (x) { return !x.disabled && x.offsetParent !== null; });
        if (!f.length) return;
        var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
  }

  function formId() { var t = pageType(); return t === 'karta' ? 'karta' : (t === 'hub' ? 'hub' : 'strona'); }

  function fillContext() {
    var c = context(), f = q('#dbqForm');
    f.elements.source.value = formId() + (SMOKE ? '-smoke' : '');
    f.elements.produkt.value = c.produkt;
    f.elements.wariant.value = c.wariant;
    f.elements.tkanina.value = c.tkanina;
    f.elements.strona.value = c.strona;
    var parts = [c.produkt];
    if (c.wariant && c.wariant !== c.produkt) parts.push('wariant: ' + c.wariant);
    if (c.tkanina) parts.push('tkanina: ' + c.tkanina);
    q('#dbqCtx').textContent = parts.filter(Boolean).join(' · ');
    var m = f.elements.message;
    // podpowiedź treści tylko gdy użytkownik nic jeszcze nie napisał (albo zostawił poprzednią podpowiedź)
    if (!m.value || m.getAttribute('data-auto') === m.value) {
      var auto = c.typ === 'karta'
        ? 'Dzień dobry, proszę o wycenę: ' + c.produkt + (c.wariant && c.wariant !== c.produkt ? ', ' + c.wariant : '') + (c.tkanina ? ', tkanina ' + c.tkanina : '') + '. Ilość: … szt.'
        : (c.typ === 'hub' ? 'Dzień dobry, proszę o ofertę — ' + c.produkt.replace(/^[^:]+:\s*/, '').toLowerCase() + '. Liczba stanowisk: ' : '');
      m.value = auto; m.setAttribute('data-auto', auto);
    }
    return c;
  }

  function open(origin) {
    if (state.sent) return;
    build(); injectCss();
    state.opener = document.activeElement; state.origin = origin || 'cta';
    fillContext();
    q('#dbqOverlay').classList.add('open');
    state.open = true;
    try { document.documentElement.style.overflow = 'hidden'; } catch (e) {}
    var s = q('#dbqSticky'); if (s) s.classList.remove('show');
    track('form_open', { form_id: formId(), page_type: pageType(), origin: state.origin });
    // fokus OD RAZU (bez timera: opóźniony fokus potrafił zabrać kursor z pola, które użytkownik już wybrał).
    // Dotyk: fokus na oknie, nie na polu — klawiatura nie zasłania formularza, zanim klient go zobaczy.
    var coarse = false; try { coarse = window.matchMedia && window.matchMedia('(pointer:coarse)').matches; } catch (e) {}
    var tgt = coarse ? q('#dbqDialog') : q('#dbq-name');
    if (tgt) { try { tgt.focus({ preventScroll: true }); } catch (e) { try { tgt.focus(); } catch (e2) {} } }
  }
  function close() {
    var ov = q('#dbqOverlay'); if (ov) ov.classList.remove('open');
    state.open = false;
    try { document.documentElement.style.overflow = ''; } catch (e) {}
    placeSticky();
    if (state.opener && state.opener.focus) { try { state.opener.focus({ preventScroll: true }); } catch (e) {} }
  }

  // ——— walidacja (lustro kontakt.php: name>=2, e-mail poprawny, message>=10, zgoda) ———
  function setErr(key, msg, input) {
    var p = q('#dbqForm .dbq-err[data-for="' + key + '"]'); if (p) p.textContent = msg || '';
    if (input) { if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid'); }
  }
  function validate(f) {
    var ok = true, first = null;
    var name = f.elements.name.value.trim(), email = f.elements.email.value.trim(), phone = f.elements.phone.value.trim(), msg = f.elements.message.value.trim();
    var emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
    var phoneOk = phone.replace(/\D/g, '').length >= 9;
    if (name.length < 2) { setErr('name', 'Podaj imię lub nazwę firmy.', f.elements.name); ok = false; first = first || f.elements.name; } else setErr('name', '', f.elements.name);
    var kErr = '';
    if (REQUIRE_EMAIL) { if (!emailOk) kErr = 'Podaj poprawny adres e-mail — na niego wyślemy ofertę.'; }
    else if (!(emailOk || phoneOk) || (email && !emailOk)) kErr = 'Podaj telefon lub poprawny adres e-mail.';
    setErr('kontakt', kErr, f.elements.email);
    if (kErr) { ok = false; first = first || f.elements.email; }
    if (msg.length < 10) { setErr('message', 'Napisz kilka słów — czego szukasz i w jakiej ilości.', f.elements.message); ok = false; first = first || f.elements.message; } else setErr('message', '', f.elements.message);
    if (!f.elements.rodo.checked) { setErr('rodo', 'Zaznacz zgodę, żebyśmy mogli odpowiedzieć.', f.elements.rodo); ok = false; first = first || f.elements.rodo; } else setErr('rodo', '', f.elements.rodo);
    if (first) first.focus();
    return ok;
  }

  // ——— wysyłka → kontakt.php ———
  function onSubmit(e) {
    e.preventDefault();
    if (state.busy || state.sent) return;
    var f = e.target, st = q('#dbqStatus'), btn = q('.dbq-send', f);
    st.className = 'dbq-status'; st.textContent = '';
    var c = fillContext();
    if (!validate(f)) return;
    // honeypot autouzupełniony przez przeglądarkę u prawdziwego użytkownika -> nie gubimy leada
    var hp = f.elements.kontakt_ref;
    if (hp.value && state.human) { hp.value = ''; track('form_hp_autofill', { form_id: formId() }); }
    var tail = '\n\n— ze strony —\nStrona: ' + (location.hostname ? location.hostname : 'dbmeble.pl') + c.strona
      + (c.produkt ? '\nProdukt: ' + c.produkt : '')
      + (c.wariant ? '\nWariant: ' + c.wariant : '')
      + (c.tkanina ? '\nTkanina: ' + c.tkanina : '');
    var fd = new FormData();
    fd.append('source', f.elements.source.value);
    fd.append('name', f.elements.name.value.trim());
    fd.append('email', f.elements.email.value.trim());
    fd.append('phone', f.elements.phone.value.trim());
    fd.append('message', (f.elements.message.value.trim() + tail).slice(0, 4900));
    fd.append('produkt', c.produkt);
    fd.append('wariant', c.tkanina ? cut(c.wariant + ' · tkanina: ' + c.tkanina, 100) : c.wariant);
    fd.append('tkanina', c.tkanina);
    fd.append('strona', c.strona);
    fd.append('rodo', 'on');
    fd.append('kontakt_ref', hp.value || '');
    state.busy = true; btn.disabled = true; btn.textContent = 'Wysyłanie…';
    function fail() {
      state.busy = false; btn.disabled = false; btn.textContent = 'Wyślij zapytanie';
      st.className = 'dbq-status err';
      st.innerHTML = 'Nie udało się wysłać zapytania. Spróbuj ponownie albo zadzwoń: <a href="tel:' + escH(TEL) + '">' + escH(TEL_D) + '</a>.';
      track('form_error', { form_id: formId() });
    }
    fetch(siteRoot + 'kontakt.php', { method: 'POST', body: fd, redirect: 'follow' })
      .then(function (res) {
        var url = (res && res.url) || '';
        if (!(res && res.ok) || /error=1/i.test(url)) { fail(); return; }   // podziekowanie.html / 200 = ok; ?error=1 = błąd (jak offer.js)
        state.busy = false; state.sent = true;
        btn.textContent = 'Wysłano';
        st.className = 'dbq-status ok';
        st.textContent = 'Dziękujemy — zapytanie wysłane. Odezwiemy się w ciągu jednego dnia roboczego.';
        // generate_lead: JEDEN raz, przez cookie-consent.js na podziekowanie.html (bez własnego gtag = bez dubla). SMOKE nie liczy.
        if (!SMOKE) { try { sessionStorage.setItem('dbm_lead_pending', JSON.stringify({ id: formId(), t: Date.now() })); } catch (e2) {} }
        var ev; try { ev = new CustomEvent('dbq:sent', { cancelable: true, detail: { form_id: formId(), produkt: c.produkt, wariant: c.wariant, tkanina: c.tkanina } }); } catch (e3) { ev = null; }
        var go = ev ? document.dispatchEvent(ev) : true;
        if (go) setTimeout(function () { location.href = siteRoot + 'podziekowanie.html'; }, 600);
      })
      .catch(fail);
  }

  // ——— przyciski na stronie: karta (mailto -> formularz), hub (pasek), telefon (przyklejony) ———
  var seen = typeof WeakSet === 'function' ? new WeakSet() : null, io = null, ctaVisible = 0;
  function patchLinks() {
    qa('a.pe-wycena, a.pe-lk-cta').forEach(function (a) {
      var h = a.getAttribute('href') || '';
      if (h !== '#zapytanie') {
        if (/^mailto:/i.test(h)) a.setAttribute('data-dbq-mailto', h);
        a.setAttribute('href', '#zapytanie');
      }
      a.setAttribute('data-dbq', '1');
    });
    if (io && seen) qa('.pe-quote, .pe-lk-panel, .dbq-band').forEach(function (n) { if (!seen.has(n)) { seen.add(n); io.observe(n); } });
  }
  // baner cookies i pasek „Moja oferta" pojawiają się/znikają przez zmianę klasy -> przelicz pozycję od razu
  function watchBars() {
    if (typeof MutationObserver !== 'function') return;
    ['dbmCookieBanner', 'dbmOfferBar'].forEach(function (id) {
      var n = document.getElementById(id);
      if (n && !n.__dbqWatch) { n.__dbqWatch = 1; new MutationObserver(function () { setTimeout(placeSticky, 30); }).observe(n, { attributes: true, attributeFilter: ['class', 'style'] }); }
    });
  }
  function placeSticky() {
    var s = q('#dbqSticky'); if (!s) return;
    var off = 16, bar = document.getElementById('dbmOfferBar');   // pasek „Moja oferta" (offer.js) na dole telefonu -> przycisk nad nim
    if (bar && bar.offsetHeight && getComputedStyle(bar).display !== 'none') off += bar.offsetHeight;
    var ck = document.getElementById('dbmCookieBanner');   // baner cookies (pierwsza wizyta) leży nad wszystkim -> przycisk nad nim
    if (ck && ck.classList.contains('is-visible') && ck.offsetHeight) { var cr = ck.getBoundingClientRect(); if (cr.left < 200) off = Math.max(off, window.innerHeight - cr.top + 12); }
    s.style.bottom = off + 'px';
    s.classList.toggle('show', !state.open && !state.sent && ctaVisible <= 0);
  }
  function mountUi() {
    var t = pageType();
    if (t === 'inna' || hasOwnForm() || q('#dbqSticky')) return;
    injectCss();
    if (t === 'hub' && !q('.dbq-band')) {
      var band = document.createElement('section');
      band.className = 'dbq-band';
      band.innerHTML = '<div><h2>Potrzebna wycena?</h2><p>Napisz, czego szukasz i na ile stanowisk — odpowiemy w ciągu jednego dnia roboczego.</p></div>'
        + '<div class="dbq-band-act"><button type="button" class="dbq-btn" data-dbq-open="hub_pasek">Zapytaj o cenę</button>'
        + '<a class="dbq-tel" href="tel:' + escH(TEL) + '">' + escH(TEL_D) + '</a></div>';
      var kat = q('#katalog'), sec = kat && kat.closest ? (kat.closest('section') || kat) : null;
      var main = q('main'), foot = q('footer[data-dbfoot]');
      if (sec && sec.parentNode) sec.parentNode.insertBefore(band, sec.nextSibling);
      else if (main) main.appendChild(band);
      else if (foot && foot.parentNode) foot.parentNode.insertBefore(band, foot);
      else document.body.appendChild(band);
    }
    var s = document.createElement('button');
    s.type = 'button'; s.id = 'dbqSticky'; s.setAttribute('data-dbq-open', 'sticky');
    s.textContent = 'Zapytaj o cenę';
    document.body.appendChild(s);
    if (typeof IntersectionObserver === 'function') {
      var vis = typeof WeakMap === 'function' ? new WeakMap() : null;
      io = new IntersectionObserver(function (es) {
        es.forEach(function (en) {
          var was = vis && vis.get(en.target) ? 1 : 0, now = en.isIntersecting ? 1 : 0;
          if (vis) vis.set(en.target, now);
          ctaVisible += now - was;
        });
        // węzły usunięte przez ponowny render karty nie zgłoszą „wyjścia" -> przelicz od zera po żywych
        var live = 0; qa('.pe-quote, .pe-lk-panel, .dbq-band').forEach(function (n) { if (vis && vis.get(n)) live++; });
        ctaVisible = live;
        placeSticky();
      }, { threshold: 0.15 });
    }
    patchLinks();
    var app = q('#app') || document.body, pend = 0;
    if (typeof MutationObserver === 'function') {
      new MutationObserver(function () { if (pend) return; pend = setTimeout(function () { pend = 0; patchLinks(); placeSticky(); }, 60); })
        .observe(app, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
    }
    placeSticky();
    var tick = 0;
    window.addEventListener('scroll', function () { if (tick) return; tick = setTimeout(function () { tick = 0; placeSticky(); }, 200); }, { passive: true });
    window.addEventListener('resize', placeSticky);
    document.addEventListener('click', function () { setTimeout(placeSticky, 80); });   // np. po wyborze w banerze cookies
    watchBars();
    [600, 1800, 4000].forEach(function (ms) { setTimeout(function () { watchBars(); patchLinks(); placeSticky(); }, ms); });
  }

  // ——— kliknięcia: przechwycenie na window (capture) = PRZED licznikiem cookie-consent.js na document ———
  window.addEventListener('click', function (e) {
    var t = e.target; if (!t || !t.closest) return;
    var sw = t.closest('.pe-sw');
    if (sw && e.isTrusted) {   // próbka tkaniny kliknięta przez użytkownika = „wybrana tkanina" w zapytaniu
      var tk = [sw.getAttribute('data-tk') || '', sw.getAttribute('data-kod') || ''].join(' ').trim();
      if (tk) state.fabric = tk;
    }
    var op = t.closest('a.pe-wycena, a.pe-lk-cta, [data-dbq-open]');
    if (op && pageType() !== 'inna' && !hasOwnForm()) {
      e.preventDefault(); e.stopPropagation();
      open(op.getAttribute('data-dbq-open') || 'karta_przycisk');
      return;
    }
    var a = t.closest('a[href]'); if (!a) return;
    var href = String(a.getAttribute('href') || '').trim();
    if (/^tel:/i.test(href)) track('click_tel', { link_url: href, page_type: pageType() });
    else if (/^mailto:/i.test(href)) track('click_mail', { link_url: href.split('?')[0], page_type: pageType() });
  }, true);

  window.DBZapytanie = { open: open, close: close, context: context, version: '1.0.0' };

  function boot() {
    mountUi();
    if (location.hash === '#zapytanie' && pageType() !== 'inna' && !hasOwnForm()) open('hash');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
