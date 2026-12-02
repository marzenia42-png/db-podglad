/**
 * DB Meble — Cookie Banner RODO
 * Consent Mode v2 + localStorage persistence.
 * Wczytywany przez <script src="/cookies.js"></script> w każdym pliku HTML.
 */
(function(){
  'use strict';

  var STORAGE_KEY = 'dbm_consent';
  var POLICY_URL  = '/polityka-prywatnosci.html';

  // Wykryj path-prefix dla polityki prywatności (banner może być na podstronie)
  var prefix = '';
  try {
    var depth = (location.pathname.split('/').filter(Boolean).length) - (location.pathname.endsWith('/') ? 0 : 1);
    if (depth > 0) prefix = '../'.repeat(depth);
  } catch(e){}
  var policyHref = prefix + 'polityka-prywatnosci.html';

  // Ustaw default consent (jeśli gtag jeszcze nie ustawiony — fallback gdy banner ładuje się sam)
  if (typeof gtag !== 'function'){
    window.dataLayer = window.dataLayer || [];
    window.gtag = function(){ dataLayer.push(arguments); };
  }

  // Sprawdź zapisany consent
  var saved = null;
  try { saved = localStorage.getItem(STORAGE_KEY); } catch(e){}

  // Apply saved consent do gtag
  function applyConsent(level){
    if (level === 'all'){
      gtag('consent','update',{
        ad_storage:'granted',
        ad_user_data:'granted',
        ad_personalization:'granted',
        analytics_storage:'granted'
      });
    } else {
      // 'essential' lub brak = tylko functionality + security (default denied dla reszty)
      gtag('consent','update',{
        ad_storage:'denied',
        ad_user_data:'denied',
        ad_personalization:'denied',
        analytics_storage:'denied'
      });
    }
  }

  if (saved){
    applyConsent(saved);
    return; // banner nie wyświetla się ponownie
  }

  // CSS injection (idempotent)
  if (!document.getElementById('dbm-cookie-styles')){
    var css = document.createElement('style');
    css.id = 'dbm-cookie-styles';
    css.textContent = [
      '.dbm-cookie-banner{position:fixed;z-index:9999;bottom:20px;left:20px;right:20px;max-width:720px;background:rgba(15,13,11,.96);backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);border:1px solid rgba(200,169,106,.30);border-radius:8px;padding:24px 28px;color:#FAFAF8;font-family:"DM Sans",system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;font-size:14px;line-height:1.55;box-shadow:0 24px 60px -20px rgba(0,0,0,.6);display:flex;flex-wrap:wrap;align-items:center;gap:24px;animation:dbmCookieIn .5s ease both .3s;opacity:0}',
      '@keyframes dbmCookieIn{from{opacity:0;transform:translateY(20px)}to{opacity:1;transform:translateY(0)}}',
      '.dbm-cookie-text{flex:1 1 280px;color:rgba(250,250,248,.85);font-size:13px;line-height:1.55;margin:0}',
      '.dbm-cookie-text strong{color:#FAFAF8;font-weight:500}',
      '.dbm-cookie-text a{color:#C8A96A;border-bottom:1px solid rgba(200,169,106,.4);transition:border-color .25s ease}',
      '.dbm-cookie-text a:hover{border-color:#C8A96A}',
      '.dbm-cookie-actions{display:flex;gap:10px;flex-wrap:wrap}',
      '.dbm-cookie-btn{appearance:none;cursor:pointer;font-family:inherit;font-size:11px;letter-spacing:.22em;text-transform:uppercase;padding:12px 22px;border-radius:2px;border:1px solid #C8A96A;color:#C8A96A;background:transparent;transition:background .25s ease,color .25s ease}',
      '.dbm-cookie-btn:hover{background:#C8A96A;color:#1A1714}',
      '.dbm-cookie-btn.is-primary{background:#C8A96A;color:#1A1714;font-weight:500}',
      '.dbm-cookie-btn.is-primary:hover{background:#E0C58E;border-color:#E0C58E}',
      '@media (min-width:780px){.dbm-cookie-banner{left:32px;right:auto;bottom:32px}}',
      '.dbm-cookie-banner.dbm-hide{animation:dbmCookieOut .35s ease both;pointer-events:none}',
      '@keyframes dbmCookieOut{to{opacity:0;transform:translateY(20px)}}'
    ].join('');
    document.head.appendChild(css);
  }

  // Inject banner do body (po DOMContentLoaded)
  function inject(){
    if (document.getElementById('dbm-cookie-banner')) return;
    var div = document.createElement('div');
    div.id = 'dbm-cookie-banner';
    div.className = 'dbm-cookie-banner';
    div.setAttribute('role','dialog');
    div.setAttribute('aria-label','Zgoda na cookies');
    div.innerHTML =
      '<p class="dbm-cookie-text">'
      + '<strong>Cookies i prywatność.</strong> '
      + 'Używamy plików cookies do analizy ruchu (Google Analytics) oraz personalizacji reklam. '
      + 'Pliki niezbędne dla działania strony są zawsze aktywne. '
      + '<a href="' + policyHref + '">Polityka prywatności</a>'
      + '</p>'
      + '<div class="dbm-cookie-actions">'
      + '<button type="button" class="dbm-cookie-btn" data-consent="essential">Tylko niezbędne</button>'
      + '<button type="button" class="dbm-cookie-btn is-primary" data-consent="all">Akceptuj wszystko</button>'
      + '</div>';
    document.body.appendChild(div);

    var buttons = div.querySelectorAll('button[data-consent]');
    for (var i = 0; i < buttons.length; i++){
      buttons[i].addEventListener('click', function(ev){
        var level = ev.currentTarget.getAttribute('data-consent');
        try { localStorage.setItem(STORAGE_KEY, level); } catch(e){}
        applyConsent(level);
        // GA event consent_choice
        try {
          gtag('event','consent_choice',{
            event_category:'consent',
            event_label: level,
            send_to: 'G-T68TM6H9F5'
          });
        } catch(e){}
        div.classList.add('dbm-hide');
        setTimeout(function(){ if (div.parentNode) div.parentNode.removeChild(div); }, 400);
      });
    }
  }

  if (document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', inject);
  } else {
    inject();
  }
})();
