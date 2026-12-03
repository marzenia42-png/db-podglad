/* straznik podgladu (generowany) */
(function(){
  var me=document.currentScript, BASE=new URL('./',me.src), LIVE='https://dbmeble.pl/', PAGES=["producenci/profim/soft-seating/siedziska-modulowe/wallin/","producenci/profim/soft-seating/sofy/lunea/","producenci/profim/soft-seating/systemy-modulowe/softbox/"], PDFS=["files/_mat_profim_store/wall-in-instrukcja-montazu.pdf","files/_mat_profim_store/wall-in-mediaport.pdf","files/_mat_profim_store/profim-wzornik-tkanin-2026.pdf","files/_mat_profim_store/profim-standard-colour-card-2026.pdf","files/profim-wall-in-deklaracja-elektryfikacji.pdf","files/profim-wall-in-mobelfakta.pdf","files/profim-wall-in-sprawozdanie-z-badan.pdf","files/profim-wall-in-instrukcja-uzytkowania.pdf","files/profim-katalog-ogolny.pdf","files/profim-wzornik-tkanin.pdf","files/profim-karta-kolorow.pdf"];
  var MSG='PODGL\u0104D: formularz nie wysy\u0142a wiadomo\u015bci. Na stronie dbmeble.pl wy\u015ble.';
  var of=window.fetch;
  window.fetch=function(u,o){ if(String(u&&u.url||u).indexOf('kontakt.php')>-1){ alert(MSG); return Promise.reject(new Error('podglad')); } return of.apply(this,arguments); };
  document.addEventListener('submit',function(e){ if(String(e.target.getAttribute('action')||'').indexOf('kontakt.php')>-1){ e.preventDefault(); e.stopImmediatePropagation(); alert(MSG); } },true);
  function inside(u){ return u.pathname.indexOf(BASE.pathname)===0 ? u.pathname.slice(BASE.pathname.length) : u.pathname.replace(/^\//,''); }
  document.addEventListener('click',function(e){
    var a=e.target.closest&&e.target.closest('a[href]'); if(!a) return;
    var raw=a.getAttribute('href'); if(raw.charAt(0)==='#') return;
    var u=new URL(a.href); if(u.origin!==location.origin) return;
    var r=inside(u).replace(/index\.html$/,'');
    if(PAGES.indexOf(r)>-1){ if(u.pathname.indexOf(BASE.pathname)!==0){ e.preventDefault(); location.href=BASE.href+r+u.search+u.hash; } return; }
    if(PDFS.indexOf(decodeURIComponent(r))>-1||/\.(webp|jpe?g|png|svg)$/i.test(r)) return;
    e.preventDefault(); e.stopImmediatePropagation(); location.href=LIVE+r+u.search+u.hash;
  },true);
  document.addEventListener('error',function(e){
    var t=e.target; if(!t||t.tagName!=='IMG') return;
    var u=new URL(t.currentSrc||t.src,location.href); if(u.origin!==location.origin) return;
    if(t.parentNode&&t.parentNode.tagName==='PICTURE') t.parentNode.querySelectorAll('source').forEach(function(s){s.remove();});
    t.removeAttribute('srcset');
    // 1127fix2: po udanym pobraniu z LIVE odsloń element — inline onerror (np. logo producenta: this.style.display='none') odpala sie PO tym handlerze; bez tego obraz z LIVE laduje sie, ale zostaje ukryty (falszywe „zepsute logo" w podgladzie).
    t.addEventListener('load',function(){ t.style.display=''; t.hidden=false; },{once:true});
    t.src=LIVE+inside(u);
  },true);
  function bar(){ var d=document.createElement('div'); d.textContent='PODGL\u0104D (to nie jest strona na \u017cywo)'; d.style.cssText='position:fixed;left:50%;top:0;transform:translateX(-50%);white-space:nowrap;z-index:99999;background:#C9A96E;color:#1a1a1a;font:600 10px sans-serif;padding:2px 8px;border-radius:0 0 6px 6px;pointer-events:none;opacity:.85'; document.body.appendChild(d); }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',bar); else bar();
})();
