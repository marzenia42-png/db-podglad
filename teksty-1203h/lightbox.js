/* DB Meble — globalny lightbox galerii (blogi + realizacje). Jeden komponent, bez CDN.
   Wpięcie: kontener galerii z atrybutem data-lightbox; zdjęcia <img> w środku.
   Klik zdjęcia → pełny ekran; strzałki ◂ ▸, swipe (dotyk), klawiatura ←/→/Esc,
   licznik „n/N", zamknięcie X i klik w tło. Lazy-load i alt miniatur zostają. */
(function () {
  'use strict';
  if (window.__dbLightbox) return;
  window.__dbLightbox = 1;

  var CSS =
    '.dblb{position:fixed;inset:0;z-index:2147483000;display:none;align-items:center;justify-content:center;' +
    'background:rgba(12,11,10,.94);opacity:0;transition:opacity .22s ease;touch-action:none}' +
    '.dblb.is-open{display:flex;opacity:1}' +
    '.dblb-fig{margin:0;max-width:94vw;max-height:88vh;display:flex;flex-direction:column;align-items:center;gap:10px}' +
    '.dblb-img{max-width:94vw;max-height:80vh;width:auto;height:auto;object-fit:contain;border-radius:8px;' +
    'box-shadow:0 18px 60px rgba(0,0,0,.5);user-select:none;-webkit-user-drag:none}' +
    '.dblb-cap{color:rgba(240,230,211,.82);font:400 13px/1.4 "DM Sans",system-ui,sans-serif;text-align:center;max-width:860px;padding:0 12px}' +
    '.dblb-btn{position:absolute;background:rgba(26,23,20,.55);border:1px solid rgba(200,169,106,.35);color:#F0E6D3;' +
    'cursor:pointer;display:flex;align-items:center;justify-content:center;border-radius:50%;transition:background .15s,transform .15s}' +
    '.dblb-btn:hover{background:rgba(200,169,106,.9);color:#1A1714}' +
    '.dblb-btn:focus-visible{outline:2px solid #C8A96A;outline-offset:2px}' +
    '.dblb-nav{width:52px;height:52px;top:50%;transform:translateY(-50%)}' +
    '.dblb-nav svg{width:24px;height:24px}' +
    '.dblb-prev{left:max(12px,env(safe-area-inset-left))}' +
    '.dblb-next{right:max(12px,env(safe-area-inset-right))}' +
    '.dblb-close{width:44px;height:44px;top:max(14px,env(safe-area-inset-top));right:max(14px,env(safe-area-inset-right))}' +
    '.dblb-close svg{width:20px;height:20px}' +
    '.dblb-count{position:absolute;top:max(18px,env(safe-area-inset-top));left:max(16px,env(safe-area-inset-left));' +
    'color:rgba(240,230,211,.9);font:500 14px/1 "DM Sans",system-ui,sans-serif;background:rgba(26,23,20,.5);' +
    'padding:7px 11px;border-radius:999px;border:1px solid rgba(200,169,106,.25)}' +
    '[data-lightbox] img{cursor:zoom-in}' +
    '@media(max-width:600px){.dblb-nav{width:44px;height:44px}.dblb-img{max-height:74vh}}' +
    '@media(prefers-reduced-motion:reduce){.dblb{transition:none}}';

  var items = [];      // zebrane <img> galerii (po kolejności w DOM)
  var idx = 0;
  var box, imgEl, capEl, countEl;

  function svg(d) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>';
  }

  function build() {
    var st = document.createElement('style');
    st.setAttribute('data-dblb-css', '1');
    st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);

    box = document.createElement('div');
    box.className = 'dblb';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', 'Powiększone zdjęcie z galerii');
    box.innerHTML =
      '<span class="dblb-count" aria-live="polite"></span>' +
      '<button class="dblb-btn dblb-close" type="button" aria-label="Zamknij (Esc)">' + svg('M6 6l12 12M18 6L6 18') + '</button>' +
      '<button class="dblb-btn dblb-nav dblb-prev" type="button" aria-label="Poprzednie (strzałka w lewo)">' + svg('M15 5l-7 7 7 7') + '</button>' +
      '<button class="dblb-btn dblb-nav dblb-next" type="button" aria-label="Następne (strzałka w prawo)">' + svg('M9 5l7 7-7 7') + '</button>' +
      '<figure class="dblb-fig"><img class="dblb-img" alt=""><figcaption class="dblb-cap"></figcaption></figure>';
    document.body.appendChild(box);

    imgEl = box.querySelector('.dblb-img');
    capEl = box.querySelector('.dblb-cap');
    countEl = box.querySelector('.dblb-count');

    box.querySelector('.dblb-close').addEventListener('click', close);
    box.querySelector('.dblb-prev').addEventListener('click', function (e) { e.stopPropagation(); go(-1); });
    box.querySelector('.dblb-next').addEventListener('click', function (e) { e.stopPropagation(); go(1); });
    // klik w tło (poza zdjęciem/figure) zamyka
    box.addEventListener('click', function (e) {
      if (e.target === box || e.target.classList.contains('dblb-fig')) close();
    });

    // swipe na dotyku
    var x0 = null, y0 = null;
    box.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) return;
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
    }, { passive: true });
    box.addEventListener('touchend', function (e) {
      if (x0 === null) return;
      var t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
      else if (dy > 70 && Math.abs(dy) > Math.abs(dx)) close();
      x0 = y0 = null;
    }, { passive: true });
  }

  function render() {
    var el = items[idx];
    var src = el.getAttribute('data-full') || el.currentSrc || el.getAttribute('src');
    imgEl.setAttribute('src', src);
    var alt = el.getAttribute('alt') || '';
    imgEl.setAttribute('alt', alt);
    capEl.textContent = alt;
    capEl.style.display = alt ? '' : 'none';
    countEl.textContent = (idx + 1) + '/' + items.length;
    var single = items.length < 2;
    box.querySelector('.dblb-prev').style.display = single ? 'none' : '';
    box.querySelector('.dblb-next').style.display = single ? 'none' : '';
    countEl.style.display = single ? 'none' : '';
  }

  function open(i) {
    if (!box) build();
    idx = i;
    render();
    box.classList.add('is-open');
    document.documentElement.style.overflow = 'hidden';
    box.querySelector('.dblb-close').focus();
    document.addEventListener('keydown', onKey);
  }
  function close() {
    box.classList.remove('is-open');
    document.documentElement.style.overflow = '';
    document.removeEventListener('keydown', onKey);
    imgEl.setAttribute('src', '');
    if (lastTrigger) { try { lastTrigger.focus(); } catch (e) {} }
  }
  function go(d) {
    idx = (idx + d + items.length) % items.length;
    render();
  }
  function onKey(e) {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') go(-1);
    else if (e.key === 'ArrowRight') go(1);
  }

  var lastTrigger = null;

  function collect() {
    items = [];
    var imgs = document.querySelectorAll('[data-lightbox] img');
    for (var i = 0; i < imgs.length; i++) {
      (function (im, pos) {
        items.push(im);
        im.addEventListener('click', function () {
          lastTrigger = im;
          // ustal indeks dynamicznie (galeria mogła się zmienić)
          var all = Array.prototype.slice.call(document.querySelectorAll('[data-lightbox] img'));
          items = all;
          open(all.indexOf(im));
        });
      })(imgs[i], i);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', collect);
  } else {
    collect();
  }
})();
