/* search.js — wyszukiwarka client-side DB Meble. Zero zależności.
   Indeks: search-index.json [{n:nazwa,u:url,t:typ,p:producent,k:kategoria,x:dodatkowe-slowa}]. Szuka po n+p+k+x.
   Odporna na polskie znaki (krzeslo = krzesło) i odmianę (fotel = fotele, biurko = biurka).
   Ścieżka indeksu: window.__dbSearchIndex (ustawia header.js = root+'search-index.json') —
   root-względna, więc działa pod /new/ ORAZ po swapie na roocie; bez twardego /new/.
   FILTRY (13.09): typ / producent / kategoria(6 grup) — klikalne, łączące się, z licznikiem;
   odznaczenie wraca do pełnej listy. Filtry działają też bez frazy (tryb przeglądania). */
(function () {
  var input = document.getElementById("szukaj-input");
  var out = document.getElementById("szukaj-wyniki");
  if (!input || !out) return;
  var IDX = [], ready = false;
  var IDX_URL = (window.__dbSearchIndex || "search-index.json");
  fetch(IDX_URL).then(function (r) { return r.json(); }).then(function (d) { IDX = d; ready = true; run(); }).catch(function () { out.innerHTML = '<p class="sz-empty">Indeks niedostępny.</p>'; });

  var TLABEL = { produkt: "Produkt", kategoria: "Kategoria", producent: "Producent", przestrzen: "Przestrzeń", blog: "Poradnik" };
  var TYPY = ["produkt", "kategoria", "producent", "blog"]; // przestrzen chowamy z filtra typu (drobne)
  // 6 grup głównych kategorii — mapa słów kluczowych na pole k (może być wielokrotne, po przecinku)
  var KATGRUPY = [
    { id: "krzesla", label: "Krzesła i fotele", m: ["krzes", "fotel"] },
    { id: "biurka", label: "Biurka", m: ["biurk"] },
    { id: "stoly", label: "Stoły", m: ["stol", "stół", "stoł"] },
    { id: "soft", label: "Soft seating", m: ["soft seating"] },
    { id: "akustyka", label: "Akustyka", m: ["akust", "budk"] },
    { id: "przechowywanie", label: "Przechowywanie i recepcja", m: ["przechow", "locker", "szaf", "lady recep", "wiesza"] }
  ];
  var F = { t: null, p: null, k: null }; // aktywne filtry

  function norm(s) { return (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l"); }
  function stem(w) { if (w.length > 4) { var m = w.replace(/(ami|ach|owi|ego|ych|imi|ymi|iem|em|ie|ej|om|ow|a|e|i|o|u|y)$/, ""); if (m.length >= 4) return m; } return w; }
  function stemStr(s) { return norm(s).split(/\s+/).filter(Boolean).map(stem).join(" "); }
  function terms(q) { return norm(q).split(/\s+/).filter(Boolean).map(stem); }

  function prep(it) { if (it._h === undefined) { it._h = stemStr(it.n + " " + (it.p || "") + " " + (it.k || "")); it._n = stemStr(it.n); } if (it._g === undefined) { var kk = norm(it.k || ""); it._g = KATGRUPY.filter(function (g) { return g.m.some(function (w) { return kk.indexOf(norm(w)) >= 0; }); }).map(function (g) { return g.id; }); } }
  function score(it, ts) {
    prep(it);
    var s = 0;
    for (var i = 0; i < ts.length; i++) {
      var t = ts[i]; if (!t) continue;
      if (it._h.indexOf(t) < 0) return 0;
      s += it._n.indexOf(t) === 0 ? 3 : it._n.indexOf(t) >= 0 ? 2 : 1;
    }
    if (it.t === "kategoria" || it.t === "producent") s += 2;
    return s;
  }

  // zbiór bazowy: fraza -> dopasowania; brak frazy -> całość
  function baseSet() {
    var raw = input.value.trim();
    if (raw) {
      var ts = terms(raw); if (!ts.length) return IDX.slice();
      return IDX.map(function (it) { return { it: it, s: score(it, ts) }; }).filter(function (x) { return x.s > 0; }).sort(function (a, b) { return b.s - a.s; }).map(function (x) { x.it._s = x.s; return x.it; });
    }
    IDX.forEach(prep); return IDX.slice();
  }
  // czy pozycja przechodzi filtry (pomijając wskazaną oś — do liczników)
  function pass(it, skip) {
    if (skip !== "t" && F.t && it.t !== F.t) return false;
    if (skip !== "p" && F.p && (it.p || "") !== F.p) return false;
    if (skip !== "k" && F.k && it._g.indexOf(F.k) < 0) return false;
    return true;
  }
  function esc(s) { return (s || "").replace(/[<>&]/g, ""); }

  function chip(axis, val, label, cnt, active) {
    return '<button class="sz-chip' + (active ? " on" : "") + '" data-ax="' + axis + '" data-v="' + esc(val) + '"' + (cnt ? "" : " disabled") + '>' + esc(label) + '<span class="sz-cn">' + cnt + "</span></button>";
  }
  function filtersHTML(base) {
    var rowsHtml = "";
    // TYP
    var tc = {}; base.forEach(function (it) { if (pass(it, "t")) tc[it.t] = (tc[it.t] || 0) + 1; });
    var tChips = TYPY.filter(function (t) { return tc[t]; }).map(function (t) { return chip("t", t, TLABEL[t], tc[t], F.t === t); }).join("");
    if (tChips) rowsHtml += '<div class="sz-frow"><span class="sz-flab">Typ</span>' + tChips + "</div>";
    // PRODUCENT
    var pc = {}; base.forEach(function (it) { if (it.p && pass(it, "p")) pc[it.p] = (pc[it.p] || 0) + 1; });
    var pKeys = Object.keys(pc).sort();
    var pChips = pKeys.map(function (p) { return chip("p", p, p, pc[p], F.p === p); }).join("");
    if (pChips) rowsHtml += '<div class="sz-frow"><span class="sz-flab">Producent</span>' + pChips + "</div>";
    // KATEGORIA (6 grup)
    var kc = {}; base.forEach(function (it) { if (pass(it, "k")) it._g.forEach(function (g) { kc[g] = (kc[g] || 0) + 1; }); });
    var kChips = KATGRUPY.filter(function (g) { return kc[g.id]; }).map(function (g) { return chip("k", g.id, g.label, kc[g.id], F.k === g.id); }).join("");
    if (kChips) rowsHtml += '<div class="sz-frow"><span class="sz-flab">Kategoria</span>' + kChips + "</div>";
    var any = F.t || F.p || F.k;
    if (any) rowsHtml += '<div class="sz-frow"><button class="sz-clear" data-ax="clear" data-v="">✕ Wyczyść filtry</button></div>';
    return rowsHtml ? '<div class="sz-filters">' + rowsHtml + "</div>" : "";
  }

  function run() {
    if (!ready) { out.innerHTML = '<p class="sz-empty">Ładowanie…</p>'; return; }
    var raw = input.value.trim();
    var base = baseSet();
    var filtered = base.filter(function (it) { return pass(it, null); });
    var fhtml = filtersHTML(base);

    if (!raw && !(F.t || F.p || F.k)) { out.innerHTML = fhtml + '<p class="sz-empty">Wpisz nazwę lub kliknij filtr, żeby przeglądać.</p>'; return; }
    if (!filtered.length) { out.innerHTML = fhtml + '<p class="sz-empty">Brak wyników' + (raw ? ' dla „' + esc(raw) + '"' : "") + '. Zmień filtry lub <a href="/#kontakt">napisz do nas</a>.</p>'; return; }

    var shown = filtered.slice(0, 60);
    var html = fhtml + '<p class="sz-count">' + filtered.length + (filtered.length > 60 ? " (pokazano 60)" : "") + " wyników</p><ul class=\"sz-list\">";
    shown.forEach(function (it) {
      var meta = [it.p, it.k].filter(Boolean).join(" · ");
      html += '<li><a href="' + it.u + '"><span class="sz-t sz-t-' + it.t + '">' + (TLABEL[it.t] || "") + '</span><span class="sz-n">' + esc(it.n) + '</span>' + (meta ? '<span class="sz-m">' + esc(meta) + "</span>" : "") + "</a></li>";
    });
    out.innerHTML = html + "</ul>";
  }

  // klik w chip (delegacja)
  out.addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest(".sz-chip,.sz-clear") : null;
    if (!b) return;
    e.preventDefault();
    var ax = b.getAttribute("data-ax"), v = b.getAttribute("data-v");
    if (ax === "clear") { F.t = F.p = F.k = null; }
    else if (ax === "t" || ax === "p" || ax === "k") { F[ax] = (F[ax] === v) ? null : v; }
    run();
  });

  var tmr; input.addEventListener("input", function () { clearTimeout(tmr); tmr = setTimeout(run, 120); });
  input.addEventListener("keydown", function (e) { if (e.key === "Enter") { var a = out.querySelector(".sz-list a"); if (a) location.href = a.href; } });

  // CSS filtrów — wstrzyknięty raz (bez edycji header.js)
  if (!document.getElementById("sz-filter-css")) {
    var st = document.createElement("style"); st.id = "sz-filter-css";
    st.textContent = ".sz-filters{margin:0 0 14px;display:flex;flex-direction:column;gap:8px}"
      + ".sz-frow{display:flex;flex-wrap:wrap;align-items:center;gap:6px}"
      + ".sz-flab{font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:rgba(200,169,106,.85);min-width:74px;flex:0 0 74px}"
      + ".sz-chip{font:inherit;font-size:12px;line-height:1;cursor:pointer;padding:6px 10px;border-radius:999px;border:1px solid rgba(200,169,106,.28);background:transparent;color:rgba(250,250,248,.82);display:inline-flex;align-items:center;gap:6px;transition:border-color .2s,background .2s,color .2s}"
      + ".sz-chip:hover{border-color:rgba(200,169,106,.6);color:#fff}"
      + ".sz-chip.on{background:rgba(200,169,106,.9);border-color:rgba(200,169,106,.9);color:#1a1a1e;font-weight:600}"
      + ".sz-chip[disabled]{opacity:.32;cursor:default;pointer-events:none}"
      + ".sz-cn{font-size:10px;opacity:.7;font-variant-numeric:tabular-nums}"
      + ".sz-chip.on .sz-cn{opacity:.85}"
      + ".sz-clear{font:inherit;font-size:11px;cursor:pointer;background:none;border:none;color:rgba(250,250,248,.55);padding:2px 0;text-decoration:underline}"
      + ".sz-clear:hover{color:rgba(200,169,106,.95)}"
      + "html[data-theme=light] .sz-chip{color:rgba(26,23,20,.78);border-color:rgba(26,23,20,.18)}"
      + "html[data-theme=light] .sz-chip:hover{color:#000;border-color:rgba(200,169,106,.7)}"
      + "html[data-theme=light] .sz-chip.on{color:#1a1a1e}"
      + "html[data-theme=light] .sz-flab{color:#8a6d2f}"
      + "html[data-theme=light] .sz-clear{color:rgba(26,23,20,.5)}";
    document.head.appendChild(st);
  }
  input.focus();
})();
