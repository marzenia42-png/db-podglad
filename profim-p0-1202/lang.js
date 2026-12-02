/**
 * DB Meble — Language switcher (PL · EN · DE · UK)
 * MVP: UI ready, full translation w osobnej iteracji.
 * localStorage 'dbm_lang' default 'pl'. Click → redirect na /{lang}/ (EN/DE/UK = placeholder MVP).
 */
(function(){
  'use strict';

  var LANG_KEY = 'dbm_lang';
  var LANGS = [
    {code:'pl', label:'PL', native:'Polski'},
    {code:'en', label:'EN', native:'English'},
    {code:'de', label:'DE', native:'Deutsch'},
    {code:'uk', label:'UK', native:'Українська'}
  ];

  // Site jest wdrożony pod /new/ (dbmeble.pl/new/). Bazę trzymamy w jednym miejscu.
  var BASE = '/new/';

  function detectCurrentLang(){
    var p = location.pathname;
    if (/\/(en)(\/|$)/.test(p)) return 'en';
    if (/\/(de)(\/|$)/.test(p)) return 'de';
    if (/\/(uk)(\/|$)/.test(p)) return 'uk';
    return 'pl';
  }

  function urlForLang(lang){
    // Redirect na root języka pod katalogiem wdrożenia (MVP: /new/{lang}/, PL: /new/)
    if (lang === 'pl') return BASE;
    return BASE + lang + '/';
  }

  // CSS injection (idempotent)
  if (!document.getElementById('dbm-lang-styles')){
    var css = document.createElement('style');
    css.id = 'dbm-lang-styles';
    css.textContent = [
      '.lang-switch{position:relative;display:inline-flex;align-items:center;font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:rgba(250,250,248,.7);flex-shrink:0}',
      '.lang-switch-current{cursor:pointer;padding:8px 14px;border:1px solid rgba(200,169,106,.25);border-radius:18px;display:inline-flex;align-items:center;gap:6px;background:transparent;color:inherit;font-family:inherit;font-size:inherit;letter-spacing:inherit;text-transform:inherit;transition:border-color .25s ease,color .25s ease}',
      '.lang-switch-current:hover{border-color:#C8A96A;color:#C8A96A}',
      '.lang-switch-current::after{content:"";width:5px;height:5px;border-right:1px solid currentColor;border-bottom:1px solid currentColor;transform:rotate(45deg);margin-left:2px;margin-top:-2px}',
      '.lang-switch-menu{position:absolute;top:calc(100% + 6px);right:0;min-width:140px;background:rgba(10,8,7,.96);backdrop-filter:blur(14px);border:1px solid rgba(200,169,106,.20);border-radius:6px;padding:6px;display:none;flex-direction:column;gap:2px;z-index:80;box-shadow:0 12px 32px -12px rgba(0,0,0,.6)}',
      '.lang-switch.is-open .lang-switch-menu{display:flex}',
      '.lang-switch-menu button{appearance:none;cursor:pointer;font-family:inherit;background:transparent;border:0;color:rgba(250,250,248,.85);padding:8px 12px;border-radius:4px;font-size:12px;letter-spacing:.12em;text-transform:none;text-align:left;display:flex;justify-content:space-between;align-items:center;gap:14px;transition:background .2s ease,color .2s ease}',
      '.lang-switch-menu button:hover{background:rgba(200,169,106,.10);color:#C8A96A}',
      '.lang-switch-menu button.is-active{color:#C8A96A;font-weight:500}',
      '.lang-switch-menu button .lang-code{font-size:10px;letter-spacing:.22em;text-transform:uppercase;color:rgba(250,250,248,.45);font-weight:400}',
      '.lang-switch-menu button.is-active .lang-code{color:#C8A96A}',
      'html[data-theme="light"] .lang-switch{color:rgba(26,23,20,.7)}',
      'html[data-theme="light"] .lang-switch-current{border-color:rgba(26,23,20,.20)}',
      'html[data-theme="light"] .lang-switch-current:hover{border-color:#C8A96A;color:#7A6238}',
      'html[data-theme="light"] .lang-switch-menu{background:#FFFFFF;border-color:rgba(26,23,20,.10);box-shadow:0 12px 32px -12px rgba(0,0,0,.15)}',
      'html[data-theme="light"] .lang-switch-menu button{color:rgba(26,23,20,.85)}',
      'html[data-theme="light"] .lang-switch-menu button:hover{background:rgba(200,169,106,.10);color:#7A6238}',
      'html[data-theme="light"] .lang-switch-menu button.is-active{color:#7A6238}'
    ].join('');
    document.head.appendChild(css);
  }

  function inject(){
    return; // i18n MVP wstrzymane do swapu - en/de/uk to stuby; przelacznik ukryty (claude-code 2026-06-16)
    if (document.querySelector('.lang-switch')) return;
    var nav = document.querySelector('nav.nav');
    if (!nav) return;

    var current = detectCurrentLang();
    try {
      var saved = localStorage.getItem(LANG_KEY);
      if (saved && saved !== current && current === 'pl'){
        // user kiedyś wybrał EN/DE/UK ale wszedł na PL — NIE przekierowuj automatycznie (zostaw decision user'owi)
      }
    } catch(e){}

    var wrap = document.createElement('div');
    wrap.className = 'lang-switch';
    var currentLabel = LANGS.find(function(l){return l.code===current;}).label;
    wrap.innerHTML =
      '<button class="lang-switch-current" type="button" aria-label="Zmień język" aria-expanded="false">' + currentLabel + '</button>'
      + '<div class="lang-switch-menu" role="menu">'
      + LANGS.map(function(l){
          return '<button type="button" data-lang="' + l.code + '" class="' + (l.code===current?'is-active':'') + '">'
            + '<span>' + l.native + '</span><span class="lang-code">' + l.label + '</span>'
            + '</button>';
        }).join('')
      + '</div>';

    var navCta = nav.querySelector('.nav-cta');
    if (navCta){ nav.insertBefore(wrap, navCta); } else { nav.appendChild(wrap); }

    var btn = wrap.querySelector('.lang-switch-current');
    btn.addEventListener('click', function(ev){
      ev.stopPropagation();
      wrap.classList.toggle('is-open');
      btn.setAttribute('aria-expanded', wrap.classList.contains('is-open'));
    });
    document.addEventListener('click', function(){ wrap.classList.remove('is-open'); btn.setAttribute('aria-expanded','false'); });

    wrap.querySelectorAll('button[data-lang]').forEach(function(b){
      b.addEventListener('click', function(ev){
        ev.stopPropagation();
        var lang = b.getAttribute('data-lang');
        try { localStorage.setItem(LANG_KEY, lang); } catch(e){}
        try {
          if (typeof gtag === 'function'){
            gtag('event','language_change',{event_category:'ui', event_label: lang, send_to:'G-T68TM6H9F5'});
          }
        } catch(e){}
        location.href = urlForLang(lang);
      });
    });
  }

  if (document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', inject);
  } else {
    inject();
  }
})();
