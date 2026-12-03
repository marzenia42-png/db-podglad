/* ===== DB NEW · product-engine.js v2.0 =====
   Generyczny renderer produktów. DANE+SILNIK. Działa w 2 trybach:
   - PRE-RENDER (Node/SSG): ProductEngine.renderBody(data,cfg,site) + headTags(...) = czysty HTML string,
     treść (opis, specy, JSON-LD) trafia do statycznego HTML BEZ JS (pod GEO/AI crawlery).
   - PRZEGLĄDARKA: ProductEngine.mount(root,data,cfg,site) = renderuje + „ożywia" (galeria, taby, lightbox).
   Galeria: jeśli data.warianty[].zdjecia.lista[] jest podana (build ją wypełnia ze skanu folderu) — render
   z listy (działa w SSG); jeśli nie — przeglądarka dorabia przez auto-discovery.
   Defensywnie: błąd w sekcji = placeholder, reszta strony żyje (nie biały ekran).
*/
(function (global) {
  "use strict";

  const SVG_SKETCH = `<svg viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><g><g transform="translate(120,140)"><path d="M0 70 q0 -50 45 -50 q45 0 45 50"/><path d="M-6 70 h102 v10 h-102 z"/><path d="M20 80 v55 M70 80 v55"/><path d="M45 135 v40"/><path d="M20 178 h50"/><circle cx="20" cy="183" r="5"/><circle cx="70" cy="183" r="5"/></g><g transform="translate(880,120)"><rect x="0" y="0" width="200" height="14" rx="3"/><path d="M14 14 v110 M186 14 v110"/><path d="M14 80 h172"/></g></g></svg>`;

  const SITE_DEFAULT = {
    nazwa: "DB Meble", domena: "dbmeble.pl", domena_url: "https://dbmeble.pl",
    domena2: "", domena2_url: "",
    logo_white: "logo-db-white.png", logo_black: "logo-db-black.png", logo_ver: "0a124bbb",
    telefon: "+48506147435", telefon_display: "506 147 435", email: "dbmeble@dbmeble.pl",
    cta: "Umów konsultację", rok: "2026", autor: "Dariusz Barut",
    wykonawca: "DB Meble"
  };

  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const mergeSite = (data, site) => Object.assign({}, SITE_DEFAULT, (data && data.site) || {}, site || {});
  // i18n UI-strings (T2 27.10, F2-F4): slownik `_ui/<lang>.json` (loadUI) przekazany przez `cfg.ui` z build/mount.
  // PE_UI modulowe, ustawiane na poczatku renderBody/mount — render per jezyk jest SEKWENCYJNY (pipeline buduje en/de/uk
  // po kolei; przegladarka = jedna strona = jeden jezyk), wiec wspoldzielona zmienna jest bezpieczna.
  // uiT(key, fallbackPL): string jezyka ze slownika; brak klucza -> fallback PL (0 regresji: PL ma cfg.ui=pl.json lub {}).
  var PE_UI = {};
  function uiSet(cfg) { PE_UI = (cfg && cfg.ui && typeof cfg.ui === "object") ? cfg.ui : {}; }
  function uiT(key, fb) { var v = PE_UI[key]; return (v != null && String(v).trim() !== "") ? v : (fb != null ? fb : key); }
  var SEG_LABEL = { managerski: "Managerski", pracowniczy: "Pracowniczy", konferencyjny: "Konferencyjny", gabinetowy: "Gabinetowy", audytoryjny: "Audytoryjny", barowy: "Barowy", hoker: "Hoker" };
  var ARCH_LABEL = { "krzeslo-obrotowe": "Krzesło obrotowe", "krzeslo-konferencyjne-stale": "Krzesło konferencyjne", "krzeslo-konferencyjne": "Krzesło konferencyjne", "soft-seating-stacjonarny": "Soft seating", "soft-seating-modulowy": "Soft seating modułowy", "stol-biurko": "Stół", "stolik-kawowy": "Stolik kawowy", "pufa": "Pufa", "hoker": "Hoker", "budka-akustyczna": "Budka akustyczna", "panel": "Panel akustyczny", "regal": "Regał" };
  var PODKAT_SEG = { menadzerskie: "managerski", pracownicze: "pracowniczy", gabinetowe: "gabinetowy", audytoryjne: "audytoryjny", barowe: "barowy", hokery: "hoker" };
  function varSeg(v) { return (v && v.atrybuty_porownania && v.atrybuty_porownania.segment && v.atrybuty_porownania.segment.wartosc) || null; }
  function archLabel(data) { return ARCH_LABEL[data.archetyp] || (data.kategoria && data.kategoria.nazwa_kategorii) || ""; }
  function varSubtitle(data, v) { var s = varSeg(v); return (s && SEG_LABEL[s]) ? SEG_LABEL[s] : archLabel(data); }
  // MDD (szafy/kontenery): podpis przycisku = pełny wymiar wariantu (decyzja Dario, wariant A). Fallback do segmentu/archetypu gdy brak wymiaru (krzesła: wymiary_mm.wartosc=null → stary podpis).
  function varSubtitle2(data, v) { var d = v && v.specyfikacja && v.specyfikacja.wymiary_mm && v.specyfikacja.wymiary_mm.wartosc; return (d && d !== "na_zapytanie") ? d : varSubtitle(data, v); }
  function segBadge(v) { var s = varSeg(v); return (s && SEG_LABEL[s]) ? ' <span class="pe-seg-badge" style="display:inline-block;padding:2px 11px;margin-left:8px;border-radius:999px;background:#C9A24B;color:#1A1714;font-size:.7em;font-weight:700;letter-spacing:.03em;vertical-align:middle;text-transform:uppercase">' + SEG_LABEL[s] + "</span>" : ""; }
  // default wariant = zgodny z segmentem wejscia (podkategoria_slug); fallback domyslny/0 (issue#1 Dario)
  function defVarIdx(data) {
    // Guard (T1 24.09): karta DRAFT bez `warianty` (np. profim-noor-barowe) wywalala CALY render
    // (data.warianty.findIndex -> TypeError). Brak wariantow = 0 (activeVariant zwroci {} -> render lagodny, bramka flaguje brak danych).
    var W = Array.isArray(data.warianty) ? data.warianty : [];
    var ps = data.kategoria && data.kategoria.podkategoria_slug, seg = ps && PODKAT_SEG[ps];
    if (seg) { var j = W.findIndex(function (x) { return varSeg(x) === seg; }); if (j >= 0) return j; }
    var i = W.findIndex(function (x) { return x && x.domyslny; }); return i < 0 ? 0 : i;
  }
  function activeVariant(data, idx) { var W = Array.isArray(data.warianty) ? data.warianty : []; return W[idx] || W[0] || {}; }
  // Gwarancja — WYŁĄCZNIE z pola karty data.gwarancja (string, pełna formuła). Brak/puste = sekcja się nie renderuje.
  // Zero domyślnych lat / domyślnego tekstu w silniku (decyzja Dario 21.09 — tabela blankietowa PRECZ, wartość w danych karty).
  function warrantyText(data) {
    const g = data && typeof data.gwarancja === "string" ? data.gwarancja.trim() : "";
    return g || null;
  }
  // Termin realizacji (ZASADA 29 BETI 26.10 + ZASADA 4 BETI 21.10). Kolejność: verified:true → z karty (MDD, Aloox itd.);
  // Malow + rodzina DOKŁADNIE {sum,sul,sus,sbm,szk} → (a) „RAL 7035 z magazynu…"; inne Malow → (b) „ok. 20 dni…"; reszta → (c) „15–20 dni…".
  // Rodzina Malow z tokenów id (pole `rodzina` niespójne/puste): token (a) NIE poprzedzony „sms" (sms-sum/sms-sus ≠ sum/sus; „msus" to jeden token, nie „sus").
  function malowRodzinaA(id) {
    var toks = String(id || "").toLowerCase().split("-"), A = { sum: 1, sul: 1, sus: 1, sbm: 1, szk: 1 };
    for (var i = 0; i < toks.length; i++) { if (A[toks[i]] && toks[i - 1] !== "sms") return true; }
    return false;
  }
  function terminText(data) {
    var tr = data && data.termin_realizacji;
    var raw = (tr && tr.verified === true && typeof tr.wartosc === "string") ? tr.wartosc.trim() : "";
    if (raw && !/^standard$/i.test(raw) && !/przy wycenie|na zapytanie|z ofert/i.test(raw)) return raw;   // verified → z karty
    if (data && data.producent === "Malow") {
      return malowRodzinaA(data.id)
        ? "W kolorze RAL 7035 dostępne z magazynu. Inne kolory i wersje — ok. 20 dni roboczych. Dokładny termin podajemy w dniu złożenia zapytania lub zamówienia."
        : "Ok. 20 dni roboczych. Dokładny termin podajemy w dniu złożenia zapytania lub zamówienia.";
    }
    return "Standardowo 15–20 dni roboczych. Dokładny termin podajemy w dniu złożenia zapytania lub zamówienia.";
  }
  // defensywny render sekcji (P3): błąd → placeholder, nie wywala całości
  function safe(label, fn) { try { return fn(); } catch (e) { return `<div class="pe-placeholder">Sekcja „${esc(label)}" — chwilowo niedostępna.</div>`; } }
  // resolwer listy zdjęć: build wypełnia v.zdjecia.lista[]; bez niej przeglądarka dorabia (probe)
  function resolveImages(v, cfg) { const z = v.zdjecia || {}; return (Array.isArray(z.lista) && z.lista.length) ? z.lista.map(n => cfg.imageBase + n) : []; }
  // galeria z tagiem wariantu: data.galeria=[{plik,wariant}] (segregacja Violle) lub per-wariant lista (AccisPro)
  // MERGE: obrazy KAŻDEGO wariantu (jego lista) tagowane jego kodem + generyczna galeria kolekcji (tylko obrazy, bez PDF/wzorników).
  // Dzieki temu klik wariantu przelacza zdjecia (fix 4.1 — Chic i inne z niepelnym tagowaniem galerii). Dedup po src.
  function getGalleryImgs(data, v, cfg) {
    const out = [], seen = new Set();
    // Dedup PER (src+wariant), NIE globalny po src (BETI 11.10, fix T4 @e98bf3ec): zdjęcie wspólne dla GRUPY wariantów
    // (Echo: g1/g3/g4 w zdjecia.lista KAŻDEGO ETF) musi być tagowane KAŻDYM wariantem grupy — globalny seen gubił je z wariantów 2+.
    const push = (src, war, rola) => { const w = String(war || "").toUpperCase(), key = src + "|" + w; if (src && !seen.has(key)) { seen.add(key); out.push({ src: src, wariant: w, rola: String(rola || "").toLowerCase() }); } };
    (data.warianty || []).forEach(w => resolveImages(w, cfg).forEach(s => push(s, w.kod, "")));
    if (Array.isArray(data.galeria)) data.galeria.forEach(g => { if (/\.(webp|jpe?g|png)$/i.test(g.plik || "")) push(cfg.imageBase + g.plik, g.kazdy ? "" : g.wariant, g.rola); });   // 1126c2: g.kazdy = zdjecie kolekcji w galerii KAZDEGO wariantu (opt-in; w danych wariant=wspoln)
    return out;
  }

  /* Wariant A (16.08): nazwa do tytulu = kolekcja, gdy WSZYSTKIE warianty dziela JEDEN zestaw zdjec
     (zdjecie kolekcyjne => tytul kolekcyjny; symbol wariantu zostaje w pickerze). Zdjecia per wariant => nazwa wariantu. */
  function titleName(data, v) {
    const w = data.warianty || [];
    if (w.length > 1) {
      const sets = new Set(w.map(x => ((x.zdjecia && x.zdjecia.lista) || []).join("|")).filter(Boolean));
      if (sets.size <= 1) return data.kolekcja;
    }
    return v.nazwa;
  }

  /* ---------------- HEAD (AI-native, wspólne dla SSG i przeglądarki) ---------------- */
  // S1 (Bing/SEO, Dario 24.09): title „{Nazwa} {Producent} — {kategoria} | {marka}" cel 50–60 zn.; za długie -> skróć kategorię/markę, NIGDY nazwy produktu.
  function seoTitle(data, v, site) {
    // (viii) SUFIKS (BETI 30.09): ZAWSZE dokleja " | DB Meble"; strip istniejacego/podwojnego/"| DB Concept Space"/"· DB Meble". Nigdy nie gubi sufiksu przy skracaniu.
    const marka = site.nazwa || "DB Meble";
    const SUF = " | " + marka;
    // (01.10 T2 hardening): coerce obiektu i18n (koniec [object Object]); strip sufiksu GLOBALNIE (wiodacy/srodkowy/koncowy/podwojny, "|" i "·", "DB Meble" i "DB Concept Space"); re-doklej dokladnie 1x.
    const _coerce = s => (s && typeof s === "object") ? (s.pl || Object.values(s).find(x => typeof x === "string") || "") : String(s == null ? "" : s);
    const stripSuf = s => _coerce(s).replace(/\s*[|·—–-]\s*DB\s+Concept\s+Space/gi, " ").replace(/\s*[|·—–-]\s*DB\s+Meble/gi, " ").replace(/\s{2,}/g, " ").trim();
    if (data.seo && data.seo.title) return stripSuf(data.seo.title) + SUF;
    const name = titleName(data, v), prod = data.producent || "", kat = (data.kategoria && data.kategoria.nazwa_kategorii) || "";
    let core = `${name} ${prod} — ${kat}`;
    if ((core + SUF).length > 65) core = `${name} ${prod}`;       // 1. drop kategoria (sufiks ZOSTAJE)
    if ((core + SUF).length > 65) core = `${name} — ${kat}`;      // 2. drop producent, zostaw kategorie
    if ((core + SUF).length > 65) core = `${name}`;               // 3. sam produkt
    return core.replace(/\s{2,}/g, " ").trim() + SUF;
  }
  // meta description (BETI 29.09): ZAWSZE kończy się PEŁNYM ZDANIEM (nigdy w pół słowa). Cap 165 (bramka), cel 140–160.
  // Cięcie: bierz najdłuższy prefiks kończący się . ! ? mieszczący się w max; jak żaden nie mieści -> tnij na granicy słowa + kropka.
  function _cutAtSentence(txt, max) {
    txt = String(txt || "").replace(/\s{2,}/g, " ").trim();
    if (txt.length <= max) return txt;
    const head = txt.slice(0, max);
    const m = head.match(/^[\s\S]*[.!?](?=\s|$)/);           // pełne zdanie/-a mieszczące się w max
    if (m && m[0].trim().length >= 60) return m[0].trim();   // wystarczająco długie -> koniec zdania
    let cut = head.replace(/\s+\S*$/, "").replace(/[\s,;:.—–-]+$/, "");   // granica słowa
    return cut + ".";
  }
  // S1: meta = seo.meta (autorska) albo opis_krotki + „Wycena, dostawa…". Cap 165.
  function seoDesc(data, v) {
    const MAX = 165;
    // S1 (Dario 24.09): końcówka per producent. Malow = szafy spawane bez montażu (KANON §7) -> bez „montaż".
    const suffix = (data.producent === "Malow") ? " Wycena i dostawa w całej Polsce." : " Wycena, dostawa i montaż w całej Polsce.";
    // 1) seo.meta autorska -> użyj; za długa -> utnij na końcu zdania (BETI 29.09)
    if (data.seo && data.seo.meta) {
      const m = String(data.seo.meta).replace(/\s{2,}/g, " ").trim();
      return (m.length <= MAX) ? m : _cutAtSentence(m, MAX);
    }
    // 2) fallback: opis_krotki -> pełne zdanie; sufiks TYLKO jeśli się mieści w MAX
    let lead = ((data.opis_krotki || data.opis_nadrzedny || v.opis_nadrzedny || v.opis_db) || "").split(/\n\n+/)[0].replace(/\[[^\]]*\]/g, "").replace(/\*\*/g, "").replace(/\s{2,}/g, " ").trim();
    if (!lead) lead = (data.kolekcja + " " + (data.producent || "")).trim();
    lead = _cutAtSentence(lead, MAX - suffix.length >= 60 ? MAX - suffix.length : MAX);
    if (!/[.!?]$/.test(lead)) lead += ".";
    return ((lead + suffix).length <= MAX ? (lead + suffix) : lead).replace(/\s{2,}/g, " ").trim();
  }
  function computeHead(data, v, site) {
    // OVERRIDE opt-in: karta z polem `seo.title`/`seo.meta` nadpisuje szablon S1. Brak pola = szablon S1 (cel długości pod Bing).
    const title = seoTitle(data, v, site);
    const desc = seoDesc(data, v);
    const slug = data.kategoria.sciezka.join("/") + "/" + data.kategoria.podkategoria_slug + "/" + data.id.replace(data.producent.toLowerCase() + "-", "");  // FIX canonical (T2 27.09): ZGODNE z canonUrl (_build_products_index.cjs:31) — strip PREFIKSU PRODUCENTA, nie /^[^-]+-/. "Nowy Styl" (spacja) nie trafia w myslnikowy id -> slug pelny = zywy URL 200 (wczesniej /^[^-]+-/ -> "styl-..." -> canonical 404).
    const canon = site.domena_url + "/" + slug + "/";
    const spec = v.specyfikacja || {};
    // #5 (Dario 14.09): Product image + sku w danych strukturalnych. Hero = zdjecie_glowne (=galeria[0] wg kanonu); fallback: lista wariantu (wzorzec AccisPro) / galeria[0]. URL absolutny.
    const _heroPlik = data.zdjecie_glowne || (v.zdjecia && Array.isArray(v.zdjecia.lista) && v.zdjecia.lista[0]) || (Array.isArray(data.galeria) && data.galeria[0] && data.galeria[0].plik) || "";
    const ld = {
      "@context": "https://schema.org", "@type": "Product", "name": titleName(data, v),
      "sku": v.kod || data.id,
      "image": _heroPlik ? [site.domena_url + "/images/" + _heroPlik] : undefined,
      "brand": { "@type": "Brand", "name": data.producent }, "category": data.kategoria.nazwa_kategorii,
      "description": desc, "material": (spec.oparcie && spec.oparcie.wartosc) || undefined,
      "additionalProperty": Object.keys(spec).filter(k => spec[k] && spec[k].wartosc && spec[k].verified)
        .map(k => ({ "@type": "PropertyValue", "name": k, "value": Array.isArray(spec[k].wartosc) ? spec[k].wartosc.join(", ") : spec[k].wartosc }))
    };
    // Offer/AggregateOffer (ZAD 1128ceny-profim): price = netto z cennika, tylko karty cena_format:"od". Bez kwot w złotych w opisie (bramka cena_clean).
    if (isCenaOd(data)) {
      const _of = (data.warianty || []).map(x => ({ x: x, p: lkPrice(data, x) })).filter(o => o.p);
      if (_of.length) {
        const _d = "Kwota netto, bez VAT 23%; " + (isCenaOdNetto(data) ? "najniższa cena wariantu, " + CENA_TK_NOTA + " i wersji" : CENA_OD_NOTA) + ".";
        const _n = _of.map(o => o.p.net);
        ld.offers = { "@type": "AggregateOffer", "priceCurrency": "PLN", "lowPrice": Math.min.apply(null, _n), "highPrice": Math.max.apply(null, _n), "offerCount": _of.length, "description": _d,
          "offers": _of.map(o => ({ "@type": "Offer", "sku": o.x.kod, "name": o.x.nazwa, "price": o.p.net, "priceCurrency": "PLN", "description": _d, "url": canon,
            "priceSpecification": { "@type": "UnitPriceSpecification", "price": o.p.net, "priceCurrency": "PLN", "valueAddedTaxIncluded": false } })) };
      }
    }
    // Gwarancja do danych strukturalnych — WYŁĄCZNIE z pola karty (Dario 21.09). Brak pola = brak additionalProperty.
    { const _gwar = warrantyText(data); if (_gwar) ld.additionalProperty.push({ "@type": "PropertyValue", "name": "Gwarancja", "value": _gwar }); }
    // BreadcrumbList (#2/#5)
    const segNames = ["Producenci", data.producent, data.kategoria.nazwa_kategorii];
    const crumbs = [{ name: site.nazwa, url: site.domena_url + "/" }]; let acc = site.domena_url;
    data.kategoria.sciezka.forEach((seg, i) => { acc += "/" + seg; crumbs.push({ name: segNames[i] || seg, url: acc + "/" }); });
    acc += "/" + data.kategoria.podkategoria_slug; crumbs.push({ name: data.kategoria.podkategoria_nazwa, url: acc + "/" });
    crumbs.push({ name: data.kolekcja, url: canon });
    // A.5.3 lustro: dedup JSON-LD jak wizualny bcPath (l.1152) — drop pustych nazw + kolejne duplikaty nazw (case-insensitive).
    // LEAF-PRESERVING: przy duplikacie zastepujemy poprzednika biezacym (keep-last), by terminal BreadcrumbList zawsze
    // wskazywal strone biezaca (canon/lisc), nie URL przodka. Daje: (1) data-fix podkat=kategoria NIE tworzy EXACT DUBLA
    // (ZAD2/ZAD3), (2) karty gdzie podkategoria_nazwa==kolekcja (np. "Szafy ubraniowe SUM" x2) zwijaja sie do 1 z URL canon.
    // (ZAD4a 01.11).
    const crumbsLD = crumbs.filter(function (c) { return c && c.name && String(c.name).trim(); })
      .reduce(function (acc, c) {
        if (acc.length && acc[acc.length - 1].name.toLowerCase() === c.name.toLowerCase()) { acc[acc.length - 1] = c; return acc; }
        acc.push(c); return acc;
      }, []);
    const ldBreadcrumb = { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": crumbsLD.map((c, i) => ({ "@type": "ListItem", "position": i + 1, "name": c.name, "item": c.url })) };
    // Organization — dane firmy (#9)
    const ldOrg = { "@context": "https://schema.org", "@type": "Organization", "name": site.marka_pelna || site.nazwa, "url": site.domena_url, "telephone": site.telefon, "email": site.email };
    if (site.regon) ldOrg.identifier = "REGON " + site.regon;
    if (site.adres) ldOrg.address = { "@type": "PostalAddress", "streetAddress": site.adres, "postalCode": site.kod, "addressLocality": site.miasto, "addressCountry": "PL" };
    // FAQ produktowe -> FAQPage TYLKO dla faqpage:true. FAQ kategorii (faqpage:false) renderuje sie na stronie kategorii BEZ schematu (guard duplicate-content).
    const _faqLd = (Array.isArray(data.faq) ? data.faq : []).filter(f => f && f.faqpage && f.pytanie && f.odpowiedz);
    const ldFaq = _faqLd.length ? { "@context": "https://schema.org", "@type": "FAQPage", "mainEntity": _faqLd.map(f => ({ "@type": "Question", "name": f.pytanie, "acceptedAnswer": { "@type": "Answer", "text": f.odpowiedz } })) } : null;
    return { title, desc, canon, ld, ldBreadcrumb, ldOrg, ldFaq };
  }
  function headTags(data, cfg, site) {
    site = mergeSite(data, site); const v = activeVariant(data, defVarIdx(data));
    const h = computeHead(data, v, site);
    return `<title>${esc(h.title)}</title>
<meta name="description" content="${esc(h.desc)}">
<link rel="canonical" href="${esc(h.canon)}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(h.title)}">
<meta property="og:description" content="${esc(h.desc)}">
<meta name="author" content="${esc(site.wykonawca)}">
<script type="application/ld+json" id="pe-jsonld">${JSON.stringify(h.ld)}</script>
<script type="application/ld+json" id="pe-ld-bc">${JSON.stringify(h.ldBreadcrumb)}</script>
<script type="application/ld+json" id="pe-ld-org">${JSON.stringify(h.ldOrg)}</script>${h.ldFaq ? `\n<script type="application/ld+json" id="pe-ld-faq">${JSON.stringify(h.ldFaq)}</script>` : ""}`;
  }
  function injectHead(data, v, site) {
    const h = computeHead(data, v, site);
    document.title = h.title;
    setMeta("name", "description", h.desc);
    setLink("canonical", h.canon);
    setLd("pe-jsonld", h.ld); setLd("pe-ld-bc", h.ldBreadcrumb); setLd("pe-ld-org", h.ldOrg);
    if (h.ldFaq) setLd("pe-ld-faq", h.ldFaq);
  }
  function setLd(id, obj) { let s = document.getElementById(id); if (!s) { s = document.createElement("script"); s.type = "application/ld+json"; s.id = id; document.head.appendChild(s); } s.textContent = JSON.stringify(obj); }
  function setMeta(a, k, val) { let m = document.head.querySelector(`meta[${a}="${k}"]`); if (!m) { m = document.createElement("meta"); m.setAttribute(a, k); document.head.appendChild(m); } m.setAttribute("content", val); }
  function setLink(rel, href) { let l = document.head.querySelector(`link[rel="${rel}"]`); if (!l) { l = document.createElement("link"); l.rel = rel; document.head.appendChild(l); } l.href = href; }

  /* ---------------- PURE BUILDERY (string, działają w Node) ---------------- */
  // CTA per kategoria (r3 20.08 Dario): tekst wyceny DATA-DRIVEN. Twarde meble (biurka/stoły/lady/przechowywanie/recepcja) = rozmiar/wykończenie; tapicerowane (fotele/krzesła/siedziska/akustyka) = tkanina; reszta = fallback. Zero "tkaniny" na biurkach.
  // czy karta MA realnie oś tkanin/tapicerki (wzornik) — decyduje o wzmiance „tkanina" w wycenie (Dario 24.09).
  function hasFabricAxis(data) {
    var wz = data.warstwa2_wzornik || data._warstwa2_wzornik || {};
    var osie = wz.osie || [];
    if (osie.some(function (o) { return /tkanin|tapicer|obici/i.test((o.os || "") + " " + (o.nazwa_osi || o.nazwa || "")); })) return true;
    // fallback: grupy tkanin w wzorniku / pole tkanina w wariancie
    if (Array.isArray(wz.grupy) && wz.grupy.some(function (g) { return /tkanin|tapicer/i.test((g.nazwa || g.typ || "")); })) return true;
    return (data.warianty || []).some(function (v) { var s = v.specyfikacja || {}; return s.tkanina || s.tapicerka || /tkanin|tapicer/i.test(JSON.stringify(v.osie || {})); });
  }
  function ctaWycenaText(data) {
    if (data.tekst_wyceny) return String(data.tekst_wyceny);                    // jawne nadpisanie z danych karty (najwyzszy priorytet)
    const k = data.kategoria || {};
    const cats = [].concat(k.sciezka || [], [k.podkategoria_slug || "", k.nazwa_kategorii || "", data.archetyp || ""], data.kategorie || []).join(" ").toLowerCase();
    const HARD = /biurk|st[oó][lł]|lad[ay]|recepcj|przechow|locker|szaf|kontener|regal|wieszak/;
    // „tkanina" TYLKO gdy karta faktycznie ma oś tkanin (nie po samej kategorii — krzeslo bez tapicerki jej nie ma).
    if (hasFabricAxis(data)) return uiT("cta.wycena_tkanina", "Wycena zależy od tkaniny i konfiguracji — przygotujemy ofertę indywidualną.");
    if (HARD.test(cats)) return uiT("cta.wycena_wymiar", "Wycena zależy od rozmiaru, wykończenia i konfiguracji — przygotujemy ofertę indywidualną.");
    return uiT("cta.wycena_ogolna", "Wycena zależy od konfiguracji i wykończeń — przygotujemy ofertę indywidualną.");
  }
  function specRows(spec, producent, bezKolek) {
    // #4 (01.07 korekta Dario): pełna specyfikacja profim.pl w kolejności karty producenta. Renderuje TYLKO pola z danymi (verified+zrodlo); puste = pomijane (brak=placeholder). Multi-line (\n) -> <br>.
    const map = { mechanizm: "Mechanizm", stelaz: "Baza / stelaż", blat: "Blat", siedzisko: "Siedzisko", gestosc_pianki: "Gęstość pianki", oparcie: "Oparcie", lordoza: "Podparcie lędźwiowe", podlokietniki: "Podłokietniki", amortyzator: "Amortyzator", zaglowek: "Zagłówek", stopki: "Stopki / kółka", sztaplowanie: "Sztaplowanie", wersje_kolorystyczne: "Wersje kolorystyczne", waga_netto: "Waga netto", waga_brutto: "Waga brutto", waga_kg: "Waga", slad_co2: "Ślad węglowy CO₂", dodatkowe: "Informacje dodatkowe" };
    // ZAD16 Z4 (BETI 26.10): producent==MDD → etykieta wagi „Waga z opakowaniem" (MDD podaje wagę z opakowaniem); reszta producentów bez zmian.
    const isMdd = String(producent || "").toUpperCase() === "MDD";
    const lab = key => (key === "waga_kg" && isMdd) ? "Waga z opakowaniem" : map[key];
    // Vancouver 1203 (BETI A2 pkt 5): karta z flagą stopki_bez_kolek (sofy/fotele bez kółek w polu stopki) -> etykieta „Stopki”.
    const ukey = key => (key === "stopki" && bezKolek) ? "spec.stopki_bez_kolek" : "spec." + key;
    const lab2 = key => (key === "stopki" && bezKolek) ? "Stopki" : lab(key);
    const val = w => Array.isArray(w) ? w.join(", ") : String(w);
    let html = "";
    // BETI 27.09: silnik NIGDY nie renderuje markera "[do weryfikacji]"/"[do potwierdzenia]" klientowi. Wartosc renderuje sie bez markera.
    for (const key in map) { const f = spec[key]; if (!f || f.wartosc == null || f.wartosc === "") continue; html += `<div class="r"><div class="sk">${esc(uiT(ukey(key), lab2(key)))}</div><div class="sv">${esc(val(f.wartosc)).replace(/\n+/g, "<br>")}</div></div>`; }
    const c = spec.certyfikaty;
    if (c && c.wartosc && c.wartosc.length) { html += `<div class="r"><div class="sk">${esc(uiT("spec.certyfikaty", "Certyfikaty"))}</div><div class="sv">${esc(c.wartosc.join(", "))}</div></div>`; }
    { const _pr = spec.projektant, _prv = (_pr && typeof _pr === "object") ? _pr.wartosc : _pr; if (_prv != null && _prv !== "") html += `<div class="r"><div class="sk">${esc(uiT("spec.projektant", "Projektant"))}</div><div class="sv">${esc(String(_prv)).replace(/\n+/g, "<br>")}</div></div>`; }
    return html;
  }
  // ZAKLADKA „Dane techniczne" (kanon Dario 24.09): czyta card.dane_techniczne.pozycje[] ({etykieta,wartosc}) — OSOBNO od Wymiary/spec.
  // Zwraca "" gdy brak danych -> zakladka odfiltrowana (buildTabs/locker filtruja puste). Ten sam markup .pe-spec/.r/.sk/.sv co specRows.
  function daneTechniczneHtml(data, skipWaga) {
    const dt = data && data.dane_techniczne;
    let poz = (dt && Array.isArray(dt.pozycje) ? dt.pozycje : []).filter(p => p && p.etykieta && p.wartosc != null && String(p.wartosc).trim() !== "");
    // Flaga BETI 24.10 (T2, pkt 3): gdy specyfikacja.waga_kg renderuje wiersz „Waga” w tej samej zakładce (po reorderze 12.10 spec jest w „Dane techniczne”), pomiń duplikat „Waga” z pozycji DT. Dane karty bez zmian — filtr w silniku.
    if (skipWaga) poz = poz.filter(p => !/^\s*waga\s*$/i.test(String(p.etykieta)));
    if (!poz.length) return "";
    const rows = poz.map(p => `<div class="r"><div class="sk">${esc(p.etykieta)}</div><div class="sv">${esc(String(p.wartosc)).replace(/\n+/g, "<br>")}</div></div>`).join("");
    return `<div class="pe-spec pe-dtech">${rows}</div>`;
  }
  function wymiaryCards(data, base, only) {
    const dimLab = { wysokosc_calkowita: "Wys. całk.", wysokosc_siedziska: "Wys. siedz.", glebokosc_siedziska: "Głęb. siedz.", szerokosc_siedziska: "Szer. siedz.", szerokosc_calkowita: "Szer. całk.", glebokosc_calkowita: "Głęb. całk.", wysokosc_oparcia: "Wys. oparcia", baza: "Baza" };
    const list = only ? [only] : data.warianty;
    // c (r2 20.08 Dario): kafle jak w selektorze — miniatura rysunku + KOD + pełny wymiar (klient wie na co patrzy). Klik miniatury -> lightbox nawigowalny (bind w bindTabs).
    // ZAD4 (decyzja BETI 26.10): DEDUP kafli po src rysunku — 1 kafel na unikalny plik, podpisy wariantow scalone (kart z unikalnymi rysunkami NIE zmienia; merge tylko przy dublach, np. rodziny Malow msus/wzd).
    const order = [], grp = {};
    list.forEach(vr => {
      const vi = data.warianty.findIndex(x => x.kod === vr.kod);
      const th = vr.rysunek_wymiarowy || "";   // BETI 29.09: TYLKO rola rysunek. Brak rysunku -> sama tabela wymiarów, bez packshotu z podpisem „rysunek wymiarowy" (koniec mislabelu miniatura->rysunek).
      const w = vr.specyfikacja && vr.specyfikacja.wymiary_mm;
      const wStr = w && typeof w.wartosc === "string" && w.wartosc !== "na_zapytanie" ? w.wartosc : null;
      const dims = [];
      if (wStr) dims.push(wStr);
      if (w && w.wysokosc_calkowita) for (const k in dimLab) if (w[k]) dims.push(dimLab[k] + " " + w[k] + " mm");
      const thSrc = (th && !/^(https?:)?\/\//.test(th)) ? base + th : "";   // FIX (T2 15.09 handoff §1): absolutny URL producenta = zewn. ref (zakaz) + sklejka images/https:// -> pusto
      // Dario 21.09: wariant bez rysunku I bez wymiarow -> kafel sie NIE renderuje (zero „rysunek/wymiary na zapytanie").
      if (!thSrc && !dims.length) return;
      const key = thSrc || ("__nothsrc_" + vi);   // dedup TYLKO po realnym src rysunku; brak rysunku = osobny kafel
      if (!grp[key]) { grp[key] = { thSrc, vi, caps: [] }; order.push(key); }
      grp[key].caps.push({ kod: (vr.kod || vr.nazwa || ""), dims });
    });
    const tiles = order.map(key => {
      const e = grp[key];
      const cov = e.thSrc ? `<div class="pe-wymtile-cov"><img class="pe-wymtile-thumb" src="${e.thSrc}" data-vi="${e.vi}" alt="${esc(e.caps[0].kod + " — " + uiT("wym.rysunek", "rysunek wymiarowy"))}" loading="lazy"></div>` : "";
      let body;
      if (e.caps.length === 1) { const c = e.caps[0]; body = `<b>${esc(c.kod)}</b>${c.dims.map(d => `<small class="pe-wymtile-dim">${esc(d)}</small>`).join("")}`; }
      else { body = e.caps.map(c => `<small class="pe-wymtile-dim">${esc(c.kod)}${c.dims.length ? " — " + esc(c.dims.join(" · ")) : ""}</small>`).join(""); }
      return `<div class="pe-wymtile">${cov}<div class="pe-wymtile-b">${body}</div></div>`;
    }).join("");
    if (!tiles) return "";   // zaden wariant nie ma rysunku ani wymiarow -> sekcja Wymiary nie renderuje sie (bez dziury)
    // ZAD16e (Dario 29.10): bez scrolla wewnętrznego — siatka rośnie naturalnie, zero afordancji „przewiń" (hint/fade usunięte z CSS).
    return `<div class="pe-wymwrap"><div class="pe-wymtiles">${tiles}</div></div>`;
  }
  // P7 (Dario 24.09): modele 3D (DWG 3D/SKP/3DS/OBJ/IFC/STP/FBX…) NIE renderują się w Materiałach NIGDZIE (też live).
  // Rysunek 2D DWG (typ rysunek2d) ZOSTAJE. Filtr w silniku — dane w kartach mogą zostać (bez ruszania 290 kart).
  function is3DModel(m) {
    const ext = ((m && m.plik ? String(m.plik) : "").split(".").pop() || "").toLowerCase();
    const typ = (m && m.typ ? String(m.typ) : "").toLowerCase();
    const nazwa = (m && m.nazwa ? String(m.nazwa) : "").toLowerCase();
    if (typ === "model3d") return true;
    if (/^(skp|3ds|obj|ifc|stp|step|fbx|dae|3dm|sldprt|iges|igs|max|blend)$/.test(ext)) return true;
    if ((ext === "dwg" || ext === "dxf") && typ !== "rysunek2d" && /3d|model 3d|model3d/.test(typ + " " + nazwa)) return true;
    if (ext === "zip" && /3d|model 3d/.test(typ + " " + nazwa)) return true;
    return false;
  }
  // BETI 29.09: karta katalogowa / „Karta produktu" NIGDY do pobrania (KANON §4). Filtr jak model3d (l.256).
  function isKartaKatalogowa(m) {
    const typ = (m && m.typ ? String(m.typ) : "").toLowerCase();
    const nazwa = (m && m.nazwa ? String(m.nazwa) : "").toLowerCase();
    if (typ === "karta" || typ === "karta_produktu" || typ === "karta_katalogowa") return true;
    if (/karta katalogowa|karta produktu/.test(nazwa)) return true;
    return false;
  }
  function matHtml(mats, fbase, ibase) {
    mats = (Array.isArray(mats) ? mats : []).filter(m => m && m.plik && String(m.plik).trim() && !is3DModel(m) && !isKartaKatalogowa(m));   // P7: modele 3D; BETI 29.09: karty katalogowe; ZASADA 108 (ZAD4c): materiał bez `plik` = UKRYTY (był kafel-zaślepka „Na życzenie")
    if (!mats.length) return "";   // brak materiałów po filtrze -> zakładka odpada (tabs.filter usuwa puste)
    // A.19 (T4 24.09): typ „rysunek2d" (DWG 2D) — podpis „Rysunek 2D · dla architektów" (był mylnie podpisywany „Model 3D"). i18n EN/DE/UK w warstwie C.
    // P4 (KANON §4, Dario 24.09): dodane „Paleta kolorów" + „Karta bezpieczeństwa"; normalizacja typu (małe litery, spacje→_, diakrytyki
    // zfoldowane) — dane niosą „karta bezpieczenstwa" (spacja) / „Zasady użytkowania" itp., które wcześniej spadały na „Dokument".
    // PIKSEL BETI 25.09: „wzornik" NIE domyślnie „tkanin". Etykieta wg pola typu: wzornik_kolorow→„Wzornik kolorów", wzornik_tkanin→„Wzornik tkanin"; gołe „wzornik" = inferencja z nazwy pliku/materiału (kolor→kolorów, tkanin→tkanin), inaczej neutralny „Wzornik".
    const T = { wzornik: "Wzornik", wzornik_kolorow: "Wzornik kolorów", wzornik_kolorów: "Wzornik kolorów", wzornik_tkanin: "Wzornik tkanin", katalog: "Katalog", certyfikat: "Certyfikat", karta: "Karta produktu", karta_produktu: "Karta produktu", pdf: "PDF", instrukcja: "Instrukcja", instrukcja_montazu: "Instrukcja montażu", rysunek2d: "Rysunek 2D · dla architektów", model3d: "Model 3D · dla architektów", cad: "Plik CAD · dla architektów", paleta: "Paleta kolorów", paleta_kolorow: "Paleta kolorów", karta_bezpieczenstwa: "Karta bezpieczeństwa", msds: "Karta bezpieczeństwa", karta_techniczna: "Karta techniczna", lookbook: "Lookbook", zasady: "Zasady użytkowania", zasady_uzytkowania: "Zasady użytkowania", galeria: "Galeria" };
    const foldTyp = s => String(s || "").toLowerCase().trim().replace(/\s+/g, "_").replace(/ą/g, "a").replace(/ć/g, "c").replace(/ę/g, "e").replace(/ł/g, "l").replace(/ń/g, "n").replace(/ó/g, "o").replace(/ś/g, "s").replace(/[żź]/g, "z");
    const wzornikLabel = m => { const hay = (String(m.nazwa || "") + " " + String(m.plik || "")).toLowerCase(); if (/kolor/.test(hay)) return "Wzornik kolorów"; if (/tkanin|tapicer|obici/.test(hay)) return "Wzornik tkanin"; return "Wzornik"; };
    return `<div class="pe-mats">` + mats.map(m => {
      const ft = foldTyp(m.typ);
      const typ = uiT("mat.typ." + ft, (ft === "wzornik") ? wzornikLabel(m) : (T[ft] || "Dokument"));
      // Fix (09.07): okładka = miniatura 1. strony PDF (jeśli jest); brak = ładny badge typu pliku (nie pusty prostokąt)
      const ext = ((m.plik || "").split(".").pop() || "").toLowerCase();
      const badge = ext === "zip" ? "3D · CAD" : ext === "pdf" ? "PDF" : (ext.toUpperCase() || "PLIK");
      const cover = m.okladka ? `<img src="${ibase + m.okladka}" alt="" loading="lazy">` : `<span class="pe-mat-doc pe-mat-${ext || "doc"}">${badge}</span>`;
      // ZASADA 108 (ZAD4c): po filtrze `m.plik` zawsze istnieje → kafel zawsze linkiem do pobrania; branch „soon/Na życzenie" usunięty (0 zaślepek).
      return `<a class="pe-mat" href="${fbase + m.plik}" target="_blank" rel="noopener"><div class="pe-mat-cov">${cover}<span class="pe-mat-hover">${esc(uiT("mat.otworz", "Otwórz / Pobierz"))}</span></div><div class="pe-mat-t"><b>${esc(m.nazwa)}</b><small>${typ}</small></div></a>`;
    }).join("") + `</div>`;
  }
  // wzornik 3-poziomowy — pure części (renderowane od razu w SSG, GEO widzi nazwy tkanin)
  function wzNorm(t) { return typeof t === "string" ? { nazwa: t } : t; }
  // i18n (T2 30.10): etykieta grupy cenowej = DANE PL ("grupa 1"/"grupa 0 — podstawowa"). mergeI18n tłumaczy tylko `osie`,
  // nie `grupy_cenowe` → wiodące słowo "grupa" podmieniamy na uiT("wz.grupa") TYLKO gdy język ≠ PL (gdy uiT==="grupa" → 0 zmian w PL).
  // Człony opisowe ("— podstawowa"/"— skóra") zostają danymi do nakładki (LUKA T4). Fallback bez etykiety = uiT("wz.grupa")+numer.
  function wzGrpLabel(g) {
    const gw = uiT("wz.grupa", "grupa");
    let e = (g && g.etykieta != null && String(g.etykieta).trim() !== "") ? String(g.etykieta) : (g && g.grupa != null ? gw + " " + g.grupa : gw);
    return (gw !== "grupa") ? e.replace(/^grupa\b/i, gw) : e;
  }
  function wzGroupsHTML(grupy) { return `<div class="pe-wz-h">${uiT("wz.grupa_tkanin", "Grupa tkanin")} <span class="pe-tip" data-tip="${uiT("wz.grupa_tip", "Wyższa grupa = bogatszy materiał (skład grupy widoczny po najechaniu). Dokładną wycenę podajemy w ofercie.")}">i</span></div>` + grupy.map((g, i) => { const sk = (g.sklad && g.sklad.length) ? esc(g.sklad.join(", ")) : ""; return `<button class="pe-wz-grp ${i === 0 ? "active" : ""}" data-i="${i}"${sk ? ` title="${uiT("wz.tkaniny_w_grupie", "Tkaniny w grupie: ")}${sk}"` : ""}>${esc(wzGrpLabel(g))}</button>`; }).join(""); }
  function wzFabsHTML(group) { return `<div class="pe-wz-h">${uiT("wz.tkanina", "Tkanina")}</div>` + ((group && group.tkaniny) || []).map((t, i) => { const f = wzNorm(t); return `<button class="pe-wz-fab ${i === 0 ? "active" : ""}" data-i="${i}">${esc(f.nazwa)}${f.extended ? ' <span class="ext">' + uiT("wz.ext_short", "Ext") + '</span>' : ""}</button>`; }).join(""); }
  function wzPanelHTML(fab, base, grpLabel, brand) {
    if (!fab) return `<div class="pe-placeholder">${uiT("wz.brak_tkanin", "Brak tkanin w grupie.")}</div>`;
    const f = wzNorm(fab); base = base || "";
    // KLIK-TEST #2: JEDNO duże okno podglądu + pasek próbek; klik próbki -> duże okno (inline, bez lightboxa). #4: duże okno z lupką (pe-zoomable).
    const swArr = (f.swatche || []).filter(s => s.plik || s.img);
    const first = swArr[0] ? base + (swArr[0].plik || swArr[0].img) : (f.duza ? base + f.duza : "");
    // TEKSTURY HI-RES: gdy próbka ma pole `hi` (diffuse z wzornika producenta) -> lupka pokazuje hi-res; brak = lupka na zwykłym zdjęciu.
    const firstHi = (swArr[0] && swArr[0].hi) ? base + swArr[0].hi : first;
    const firstKod = swArr[0] ? (swArr[0].kod || "") : "";
    const sw = swArr.length
      ? swArr.map((s, i) => { const src = base + (s.plik || s.img || ""); const hi = s.hi ? ` data-hi="${esc(base + s.hi)}"` : ""; return `<button class="pe-sw ${i === 0 ? "active" : ""}" data-img="${esc(src)}"${hi} data-tk="${esc(f.nazwa)}" data-kod="${esc(s.kod || "")}"><img src="${esc(src)}" alt="${esc(f.nazwa + " " + (s.kod || ""))}" loading="lazy"><span class="code">${esc(s.kod || "")}</span></button>`; }).join("")
      : "";
    // KLIK-TEST #3: grupa cenowa jako SŁOWO (dane-backed z pozycji tkaniny w wzorniku, bez rabatów/kwot); reszta specyfikacji (skład/gramatura/Martindale/trudnopalność) = uczciwy brak póki nie z wzornika.
    const grpRow = grpLabel ? `<div class="dl"><div class="dk">${uiT("wz.grupa_tkanin", "Grupa tkanin")}</div><div>${esc(grpLabel)}</div></div>` : "";
    const opis = f.opis
      ? Object.keys(f.opis).map(k => `<div class="dl"><div class="dk">${esc(k)}</div><div>${esc(f.opis[k])}</div></div>`).join("")
      : "";  // #6: brak danych tkaniny = brak sekcji (ukrywamy notę roboczą publicznie)
    const duza = first
      ? `<div class="pe-wz-duza pe-zoomable"><img class="pe-wz-bigimg" src="${esc(first)}" data-hi="${esc(firstHi)}" loading="lazy" alt="${esc(f.nazwa)} — próbka tkaniny${brand ? " " + esc(brand) : ""}"><span class="pe-wz-duza-lbl">${esc(f.nazwa)}${firstKod ? " · " + esc(firstKod) : ""}</span><span class="pe-zoom-hint">${esc(uiT("wz.powieksz", "🔍 powiększ"))}</span></div>`
      : `<div class="pe-wz-duza soon">${uiT("wz.duza_probka_a", "Duża próbka „")}${esc(f.nazwa)}${uiT("wz.duza_probka_b", "\" — na życzenie.")}</div>`;
    return `<div class="pe-wz-desc"><h4>${esc(f.nazwa)}${f.extended ? ' <span class="ext">' + uiT("wz.extended", "Extended +2 tyg.") + '</span>' : ""}</h4>${duza}<div class="pe-wz-swatches">${sw}</div>${grpRow}${opis}</div>`;
  }
  // Z2 (02.07): WSZYSTKIE grupy×tkaniny×swatche STATYCZNIE (GEO — bot bez JS widzi pełny wzornik); JS tylko przełącza [hidden].
  function wzFabsAllHTML(grupy) { return `<div class="pe-wz-h">${uiT("wz.tkanina", "Tkanina")}</div>` + grupy.map((g, gi) => `<div class="pe-wz-fabset" data-g="${gi}"${gi === 0 ? "" : " hidden"}>` + ((g.tkaniny || []).map((t, i) => { const f = wzNorm(t); return `<button class="pe-wz-fab ${gi === 0 && i === 0 ? "active" : ""}" data-g="${gi}" data-i="${i}">${esc(f.nazwa)}${f.extended ? ' <span class="ext">' + uiT("wz.ext_short", "Ext") + '</span>' : ""}</button>`; }).join("")) + `</div>`).join(""); }
  function wzPanelsAllHTML(grupy, base, brand) { return grupy.map((g, gi) => { const gl = ((g.etykieta != null && String(g.etykieta).trim() !== "") || g.grupa != null) ? wzGrpLabel(g) : ""; return (g.tkaniny || []).map((t, fi) => `<div class="pe-wz-swset" data-g="${gi}" data-f="${fi}"${gi === 0 && fi === 0 ? "" : " hidden"}>${wzPanelHTML(t, base, gl, brand)}</div>`).join(""); }).join(""); }
  // WIELOOSIOWY WZORNIK (09.07): oś tkanin (grupy_cenowe) + osie wykończeń (stelaż/tworzywo/siatka/blat/metal) jako sekcje.
  // Struktura configurator-ready: osie=[{typ,nazwa,probki:[{kod,nazwa,hex|plik,hi,verified,zrodlo}]}].
  // WZORNIK JEDEN KOMPONENT (10.07 v2): KAŻDA oś = układ 2-kol jak Tkaniny — LEWA lista wyboru + PRAWA galeria (duży podgląd + pasek próbek + zoom).
  // Oś = items[] (siatka: sploty Runner/String; stelaż/tworzywo: wersje). Każdy item ma probki[] (kolory). Obsługa obraz (plik/img→lupka) ORAZ hex.
  function wzAxisItems(ax) {
    if (ax.items && ax.items.length) return ax.items;
    const pr = ax.probki || []; if (!pr.length) return [];
    return [{ nazwa: ax.nazwa, probki: pr }]; // backward-compat: płaskie próbki → jeden item
  }
  function wzItemPanelHTML(it, base, fabric, lblMode) {
    let pr = it.probki || [];
    const isImg = p => !!(p.plik || p.img);
    // ZAD16 Z6 (zasada 13.10): oś TKANIN → próbka WYŁĄCZNIE <img> z pliku producenta (ZERO kafla CSS/tekstowego).
    // Oś mieszana (≥1 plik): próbki bez pliku = KAFEL UKRYTY (odfiltrowane; luka → LISTA_LUK_WZORNIK_MDD.md, skan build-time). Oś czysto nazwowa (0 plików) nietknięta (nie wywracamy kart spoza zakresu).
    if (fabric) { const imgs = pr.filter(isImg); if (imgs.length) pr = imgs; }
    if (!pr.length) return `<div class="pe-placeholder">Brak próbek.</div>`;
    const p0 = pr[0], img0 = isImg(p0) ? base + (p0.plik || p0.img) : "";
    const hi0 = (p0.hi ? base + p0.hi : img0);
    const joinLbl = p => [...new Set([p.nazwa, p.kod].filter(Boolean))].join(" · ");  // KROK3 (30.07): dedup — identyczne nazwa/kod NIE dają "X · X"
    // ZAD2b (Dario 03.11): opt-in rozdzielenie podpisu — kafel = kod z cennika (+ krótkie wyjaśnienie `opis`), podgląd = pełna nazwa / NCS.
    // Brak lblMode (default) = oba helpery = joinLbl → render IDENTYCZNY (regresja 0).
    const kafelLbl = lblMode === "kod_kafel" ? (p => [...new Set([p.kod, p.opis].filter(Boolean))].join(" · ") || joinLbl(p)) : joinLbl;
    const podgladLbl = lblMode === "kod_kafel" ? (p => [...new Set([p.nazwa, p.ncs].filter(Boolean))].join(" · ") || joinLbl(p)) : joinLbl;
    const lbl0 = podgladLbl(p0);
    const duza = isImg(p0)
      ? `<div class="pe-wz-duza pe-zoomable pe-os-duza"><img class="pe-wz-bigimg" src="${esc(img0)}" data-hi="${esc(hi0)}" loading="lazy" alt="${esc(it.nazwa)}"><span class="pe-wz-duza-lbl">${esc(lbl0)}</span><span class="pe-zoom-hint">${esc(uiT("wz.powieksz", "🔍 powiększ"))}</span></div>`
      : p0.hex
      ? `<div class="pe-wz-duza pe-os-duza pe-os-duza-c"><span class="pe-os-bigc" style="background:${esc(p0.hex)}"></span><span class="pe-wz-duza-lbl">${esc(lbl0)}</span></div>`
      : `<div class="pe-wz-duza pe-os-duza pe-os-duza-name"><span class="pe-wz-duza-lbl">${esc(lbl0)}</span></div>`;  // KROK3: brak koloru = sama nazwa (ZERO szarych placeholderów)
    const sw = pr.map((p, i) => {
      const im = isImg(p), src = im ? base + (p.plik || p.img) : "";
      const hi = p.hi ? ` data-hi="${esc(base + p.hi)}"` : "";
      const lblP = podgladLbl(p), lblK = kafelLbl(p);   // ZAD2b: podgląd (duży + alt + data-lbl) = nazwa/NCS; kafel (.code) = kod
      const nameOnly = !im && !p.hex;   // KROK3: brak koloru = chip z sama nazwa, bez kwadratu
      const inner = im ? `<img src="${esc(src)}" alt="${esc(lblP)}" loading="lazy">` : (p.hex ? `<span class="pe-sw-c" style="background:${esc(p.hex)}"></span>` : "");
      const data = im ? ` data-img="${esc(src)}"${hi}` : (p.hex ? ` data-hex="${esc(p.hex)}"` : "");
      return `<button class="pe-sw pe-os-sw${nameOnly ? " pe-os-nameonly" : ""} ${i === 0 ? "active" : ""}"${data} data-lbl="${esc(lblP)}">${inner}<span class="code">${esc(lblK)}</span></button>`;  /* ZAD10 v2/ZAD2b: kafel=kod, duży podgląd=nazwa */
    }).join("");
    const isRal = pr.some(p => p.ral || /^RAL\s*\d{3,4}/i.test(String(p.nazwa || "")));  // ZAD10 v2: siatka kolorow RAL = 4 kolumny (pe-wz-ral)
    return `${duza}<div class="pe-wz-swatches${isRal ? " pe-wz-ral" : ""}">${sw}</div>`;
  }
  function wzOsiePickerHTML(ax, base, fabric, lblMode) {
    const items = wzAxisItems(ax);
    if (!items.length || !items.some(it => (it.probki || []).length))
      return "";  // #6: brak próbek = brak sekcji (nie nota robocza publicznie)
    const list = items.map((it, i) => `<button class="pe-wz-fab pe-os-item ${i === 0 ? "active" : ""}" data-i="${i}">${esc(it.nazwa)}</button>`).join("");
    const panels = items.map((it, i) => `<div class="pe-os-swset" data-i="${i}"${i === 0 ? "" : " hidden"}>${wzItemPanelHTML(it, base, fabric, lblMode)}</div>`).join("");
    return `<div class="pe-wz pe-wz-os${items.length <= 1 ? " pe-wz-os-1" : ""}"><div class="pe-wz-col pe-wz-tkaniny"><div class="pe-wz-h">${uiT("wz.wybierz", "Wybierz")}</div>${list}</div><div class="pe-wz-col pe-wz-panel"><div class="pe-wz-h">${uiT("wz.podglad_probki", "Podgląd i próbki")}</div><div class="pe-wz-body">${panels}</div></div></div>`;
  }
  function wzAxisHasData(ax) {
    // oś ma realne dane = przynajmniej jedna próbka z kodem/kolorem/plikiem
    return wzAxisItems(ax).some(it => (it.probki || []).some(p => p.kod || p.hex || p.plik || p.img || p.nazwa));  // KROK3: nazwa = realne dane (opcja name-only renderuje sie)
  }
  // BETI 27.09: os ma ZRODLO gdy ax.zrodlo lub ktoras probka ma zrodlo (cytat cennik/wzornik).
  function wzAxisHasSource(ax) { if (ax && ax.zrodlo) return true; return wzAxisItems(ax).some(it => it.zrodlo || (it.probki || []).some(p => p && p.zrodlo)); }
  function wzAxisHasHex(ax) { return wzAxisItems(ax).some(it => (it.probki || []).some(p => p && p.hex)); }
  function wzOsieHTML(osie, base, lblMode, producent) {
    // ZASADA C (per model, nie hurtem): renderuj TYLKO osie z realnymi danymi modelu.
    // Oś-widmo (odziedziczona z szablonu rodziny, bez próbek) = pomijana, nie placeholder.
    osie = (osie || []).filter(wzAxisHasData);
    // DECYZJA DARIO 19.08 (twarda, dot. kart MDD): wzornik = TYLKO Kolor blatu + Kolor stelaża.
    // Osie poboczne (obrzeże blatu / podstawa / kolumna stelaża / stopa) ZNIKAJĄ Z RENDERU — dane zostają w karcie.
    // ZAWĘŻENIE do producenta MDD (BETI 04.11f): filtr tyczył kart MDD (stoły — części blatu/stelaża),
    // ale działał GLOBALNIE i ukrywał legalną oś „Podstawa / stelaż" u innych (Bejot, Nowy Styl). Teraz tylko MDD.
    if (/^mdd$/i.test(String(producent || "").trim())) {
      osie = osie.filter(ax => !/obrze|podstaw|kolumn|stop/i.test(ax.nazwa || ""));
    }
    // ZAD16 Z6 (zasada 13.10): oś TKANIN → próbka WYŁĄCZNIE <img> z pliku producenta. Odfiltruj próbki bez pliku;
    // oś tkanin bez ANI JEDNEJ próbki-pliku = UKRYTA (ZERO kafli tekstowych/CSS dla tkanin). Brak plików = luka → LISTA_LUK_WZORNIK_MDD.md (skan build-time).
    // Osie nie-tkaninowe (kolor/stelaż/RAL) nietknięte. Osie z plikami renderują img jak dotąd.
    osie = osie.map(ax => {
      if (!/tkanin|tapicer|obici/i.test(ax.nazwa || "")) return ax;
      const items = wzAxisItems(ax).map(it => Object.assign({}, it, { probki: (it.probki || []).filter(p => p.plik || p.img) })).filter(it => it.probki.length);
      return Object.assign({}, ax, { items: items, probki: null });
    }).filter(ax => wzAxisItems(ax).some(it => (it.probki || []).length));
    // FIX 02.10 (T1/BETI): NIE bramkujemy renderu na `zrodlo` — firewall (firewall.cjs l.43) wycina `zrodlo` z publicznego web/data (prowenancja = wewnetrzna, zero-external-refs), wiec runtime NIGDY nie widzial zrodla -> zakladka Wzornik znikala u uzytkownika JS na kartach osiowych (MDD/Mebelux/maro/clg). Render bramkujemy na DANYCH (wzAxisHasData powyzej); provenance egzekwuje bramka build-time (osie-dane bez zrodla w ZRODLE = HARD), nie ukrywanie u klienta. wzAxisHasSource zostaje (uzywana przez bramke build-time).
    if (!osie.length) return "";
    return osie.map(ax => {
      const note = ax.uwaga ? `<p class="pe-os-note">${esc(ax.uwaga)}</p>` : "";
      // BETI 27.09: silnik NIGDY nie renderuje markera "[do potwierdzenia]". verified:false + hex probki -> mala notka "odcien orientacyjny".
      const orient = (ax.verified === false && wzAxisHasHex(ax)) ? `<p class="pe-os-note pe-os-orient">${esc(uiT("wz.orient", "Odcień orientacyjny — próbki poglądowe."))}</p>` : "";
      const _fabric = /tkanin|tapicer|obici/i.test(ax.nazwa || "");   // ZAD16 Z6: oś tkanin = próbka img-only
      return `<section class="pe-os"><h3 class="pe-os-h">${esc(ax.nazwa)}</h3>${wzOsiePickerHTML(ax, base, _fabric, lblMode)}${orient}${note}</section>`;
    }).join("");
  }
  function wzOpcjeHTML(wz) {
    const op = wz.opcje_konfiguracji || [], og = wz.ograniczenia_uzytkowe || [];
    let out = "";
    if (op.length) out += `<section class="pe-os"><h3 class="pe-os-h">${esc(uiT("wz.opcje", "Opcje konfiguracji"))}</h3><ul class="pe-opcje">` + op.map(o => `<li><b>${esc(o.nazwa)}</b>${o.opis ? " — " + esc(o.opis) : ""}</li>`).join("") + `</ul></section>`;
    if (og.length) out += `<section class="pe-os"><h3 class="pe-os-h">${esc(uiT("wz.ograniczenia", "Ograniczenia użytkowe"))}</h3><ul class="pe-opcje pe-ogran">` + og.map(o => `<li>${esc(typeof o === "string" ? o : o.tekst)}</li>`).join("") + `</ul></section>`;
    return out;
  }
  // KROK3 v2 (30.07): wykonczenia NIE-tkaninowe = sekcja STATYCZNA (lista nazw + obraz plansza wzornika + obowiazkowy podpis). NIE klikalne osie.
  function wzWykonczeniaHTML(wyk, base) {
    wyk = (wyk || []).filter(w => w && (w.opcje || []).some(o => o && o.nazwa));
    if (!wyk.length) return "";
    const CAP = uiT("wz.wyk_cap_profim", "Plansza z oficjalnego wzornika Profim 2026 — obejmuje szerszy zakres modeli. Wykończenia dostępne dla tego modelu wymieniono powyżej.");
    return wyk.map(w => {
      const opcje = (w.opcje || []).filter(o => o && o.nazwa);
      const lista = `<ul class="pe-wyk-lista">${opcje.map(o => `<li>${esc(o.nazwa)}</li>`).join("")}</ul>`;
      const obrazy = (w.obrazy || []).filter(im => im && im.plik).map(im =>
        `<figure class="pe-wyk-fig"><img class="pe-wyk-img" src="${esc(base + im.plik)}" alt="${esc(im.alt || w.nazwa)}" loading="lazy"><figcaption class="pe-wyk-cap">${esc(CAP)}</figcaption></figure>`).join("");
      return `<section class="pe-os pe-wyk"><h3 class="pe-os-h">${esc(w.nazwa)}</h3>${lista}${obrazy}</section>`;
    }).join("");
  }
  function wzornikHtml(data, base) {
    const wz = data.warstwa2_wzornik || {};
    const g = wz.grupy_cenowe || [];
    const osie = wz.osie || [];
    const wyk = wz.wykonczenia || [];
    if (!g.length && !osie.length && !wyk.length) return `<div class="pe-placeholder">${uiT("wz.brak_danych", "Wzornik — brak danych.")}</div>`;
    const tkaniny = g.length ? `<section class="pe-os"><h3 class="pe-os-h">${uiT("wz.tkaniny_tapicerka", "Tkaniny / tapicerka")}</h3>
      <p style="opacity:.75;margin:0 0 14px;max-width:72ch">${uiT("wz.pogrupowane", "Pogrupowane wg grup tkanin. Wybierz grupę → tkaninę → próbkę koloru. Najedź na duży podgląd, by powiększyć.")}</p>
      <div class="pe-wz">
        <div class="pe-wz-col pe-wz-grupy">${wzGroupsHTML(g)}</div>
        <div class="pe-wz-col pe-wz-tkaniny">${wzFabsAllHTML(g)}</div>
        <div class="pe-wz-col pe-wz-panel"><div class="pe-wz-h">${uiT("wz.probki_opis", "Próbki i opis")}</div><div class="pe-wz-body">${wzPanelsAllHTML(g, base, data.producent)}</div></div>
      </div></section>` : "";
    // ZAD2 (Dario 03.11): krzesła ze skorupą z TWORZYWA/SKLEJKI + nakładki tapicerowane (Volo, Zoo…) —
    // wzornik.kolejnosc = "osie_najpierw" renderuje osie (tworzywo/sklejka/stelaż) + wykończenia PRZED tkaninami.
    // Brak flagi (default) = układ bez zmian (tkaniny → wykończenia → osie → opcje). Flaga tnie tylko karty opt-in → regresja 0.
    const kol = wz.kolejnosc || "";
    const lblMode = kol === "osie_najpierw" ? "kod_kafel" : (wz.podpis || "");   // ZAD2b: podpis osi — kafel=kod, podgląd=nazwa (tylko gdy opt-in)
    const tkaninyHtml = tkaniny, wykHtml = wzWykonczeniaHTML(wyk, base), osieHtml = wzOsieHTML(osie, base, lblMode, data.producent), opcjeHtml = wzOpcjeHTML(wz);
    if (kol === "osie_najpierw") return osieHtml + wykHtml + tkaninyHtml + opcjeHtml;
    return tkaninyHtml + wykHtml + osieHtml + opcjeHtml;
  }
  // Cechy kolekcji — gdy brak ręcznie napisanych, derywuj z VERIFIED specyfikacji wariantu (zero wymyślania).
  function cechyFrom(data, v) {
    const s = (v && v.specyfikacja) || {};
    const card = (key, tytul, fmt) => {
      const x = s[key];
      if (!x || x.verified !== true) return null;
      const w = x.wartosc;
      if (w == null || (Array.isArray(w) && !w.length) || w === "") return null;
      let _t = fmt(w);
      // T2 03.10: strip wiodacego label z wartosci, gdy DANE powtarzaja etykiete (np. „Siedzisko – konstrukcja…”, „Oparcie tapicerowane”) — etykieta zyje w `tytul`. Chroni przed dublem niezaleznie od zrodla.
      const _lw = String(tytul).split(/\s+/)[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const _stripped = String(_t).replace(new RegExp("^\\s*" + _lw + "\\s*[–—:-]?\\s*", "i"), "");
      if (_stripped) _t = _stripped;   // nie zeruj gdy label == cala wartosc
      return { tytul, tekst: _t };
    };
    // T2 03.10 (BETI zad.1): etykieta zyje w `tytul`, NIE doklejana do tresci (fix dubla „Oparcie Oparcie"/„Siedzisko Siedzisko"); dot() strippuje trailing kropki -> fix „tkaniny..".
    const dot = s => String(s).trim().replace(/[.\s]+$/, "") + ".";
    const out = [
      card("oparcie", "Oparcie", w => dot(w)),
      card("mechanizm", "Mechanizm regulacji", w => dot(w)),
      card("stelaz", "Stelaż", w => String(w)),
      card("siedzisko", "Siedzisko", w => dot(w)),
      card("udzwig", "Maks. obciążenie", w => "Wytrzymałość do " + w + " kg."),
      card("nosnosc", "Maks. obciążenie", w => "Wytrzymałość do " + w + " kg."),
      card("lordoza", "Podparcie lędźwiowe", w => String(w)),
      card("podlokietniki", "Podłokietniki", w => ({ stale: "stałe", nie: "brak" }[w] || String(w))),   // BETI 30.09: 'stale'->"stałe" (PL); legacy 'nie'->"brak". EN/DE/UK = i18n T3
      card("stopki", data.stopki_bez_kolek === true ? "Stopki" : "Stopki / kółka", w => String(w)),   // Vancouver 1203: flaga karty -> „Stopki”
      card("zaglowek", "Zagłówek", w => String(w)),
      card("waga_kg", String(data.producent || "").toUpperCase() === "MDD" ? "Waga z opakowaniem" : "Waga", w => { const s = String(w).trim(); return /kg/i.test(s) ? s : s + " kg"; }),   // ZAD16 Z4: MDD = „Waga z opakowaniem"
      // type-aware (stoły/szafy/panele/meble z feedu) — renderują się tylko gdy pole obecne+verified (Profim ich nie ma)
      card("blat", "Blat", w => String(w)),
      card("material", "Materiał", w => String(w)),
      card("regulacja", "Regulacja", w => String(w)),
      card("zamek", "Zamek", w => String(w)),
      card("polki", "Półki", w => String(w)),
      card("fronty", "Fronty", w => String(w)),
      card("akustyka", "Akustyka", w => String(w)),
      card("wykonczenie", "Wykończenie", w => String(w)),
      card("certyfikaty", "Certyfikaty i atesty", w => dot(Array.isArray(w) ? w.join(", ") : String(w)))
    ].filter(Boolean);
    // dedup po tytule (udzwig/nosnosc dają ten sam tytuł)
    const seen = {}; return out.filter(c => seen[c.tytul] ? false : (seen[c.tytul] = 1));
  }
  // Warstwa wizualna (03.07): grafiki benefit per kolekcja (wzór Bejot Belt). Dane: data.grafiki_cech = ["plik.webp"] lub [{plik,tytul,opis}].
  // Auto-resolve wzorca <prod>-<slug>-cecha-N.webp robi build/deploy → wstawia do data.grafiki_cech. Pusty = nic (sekcja opcjonalna).
  function grafikiCechHTML(data, base) {
    const g = data.grafiki_cech || [];
    if (!g.length) return "";
    const cards = g.map(x => {
      const o = typeof x === "string" ? { plik: x } : (x || {});
      if (!o.plik) return "";
      const cap = (o.tytul || o.opis) ? `<figcaption class="pe-benefit-cap">${o.tytul ? `<b>${esc(o.tytul)}</b>` : ""}${o.opis ? `<span>${esc(o.opis)}</span>` : ""}</figcaption>` : "";
      return `<figure class="pe-benefit"><img src="${esc(base + o.plik)}" loading="lazy" decoding="async" alt="${esc(o.tytul || (data.kolekcja + " — cecha"))}">${cap}</figure>`;
    }).join("");
    return cards ? `<div class="pe-benefits">${cards}</div>` : "";
  }
  // Cechy wizualne (SPEC_CECHY_WIZUALNE_v1 §4): poziomy przewijany pasek — obraz (contain) u góry, tytuł, tekst.
  // Renderuje TYLKO gdy >=3 pozycje z niepustym tekstem I obrazem; mniej = brak sekcji (nigdy pusta ramka).
  function cechyWizualneHTML(data, base) {
    const items = (data.cechy_wizualne || []).filter(c => c && c.obraz && String(c.tekst || "").trim());
    if (items.length < 3) return "";
    const tiles = items.map(c => `<figure class="pe-cw-tile"><span class="pe-cw-img"><img src="${esc(base + c.obraz)}" loading="lazy" decoding="async" alt="${esc(c.tytul || "")}"></span><figcaption class="pe-cw-cap"><b>${esc(c.tytul || "")}</b><span>${esc(String(c.tekst)).replace(/\n/g, "<br>")}</span></figcaption></figure>`).join("");
    return `<div class="pe-cw"><div class="pe-cw-strip">${tiles}</div></div>`;
  }
  // Certyfikaty jako badge (TÜV GS, Möbelfakta, EPD, Greenguard…). Źródło: specyfikacja.certyfikaty.wartosc (array). Logo cert-<slug>.svg jeśli jest, inaczej tekst.
  function certBadgesHTML(v, base) {
    const c = v.specyfikacja && v.specyfikacja.certyfikaty;
    const list = (c && Array.isArray(c.wartosc)) ? c.wartosc : [];
    if (!list.length) return "";
    const chips = list.map(name => `<span class="pe-cert" title="${esc(name)}"><span class="pe-cert-tick" aria-hidden="true">✓</span>${esc(name)}</span>`).join("");
    return `<div class="pe-certbadges"><span class="pe-certbadges-h">${esc(uiT("spec.certyfikaty_atesty", "Certyfikaty i atesty"))}</span><div class="pe-certbadges-row">${chips}</div></div>`;
  }
  // Wideo — LAZY (preload=none = brak pobrania do kliknięcia play; bez autoplay; poster jeśli podany). Dane: string URL lub {plik/url,poster,tytul}.
  function wideoHTML(list, base) {
    if (!list || !list.length) return "";
    return `<div class="pe-videos">` + list.map(x => {
      const o = typeof x === "string" ? (/^[\w-]{11}$/.test(x) ? { yt: x } : { url: x }) : (x || {});
      const title = o.tytul ? `<div class="pe-video-t">${esc(o.tytul)}</div>` : "";
      if (o.yt) {
        // ZADANIE 2: YouTube FACADE lazy-load. Iframe (nocookie, bez autoplay) DOPIERO po kliknięciu.
        // ZAD4c: miniatura = hqdefault.jpg (uniwersalna, zawsze 200) — maxresdefault.jpg bywa brak (404 = broken img w self-teście „0 broken img"). Jeden `alt` (był podwójny = bug HTML), i18n przez uiT.
        const id = esc(o.yt);
        const thumb = `<img class="pe-yt-thumb" src="https://img.youtube.com/vi/${id}/hqdefault.jpg" alt="${o.tytul ? esc(o.tytul) : esc(uiT("vid.film", "Film produktowy"))}" loading="lazy">`;
        return `<div class="pe-video"><button type="button" class="pe-yt" data-yt="${id}" aria-label="Odtwórz film produktowy${o.tytul ? " — " + esc(o.tytul) : ""}">${thumb}<span class="pe-yt-play" aria-hidden="true"></span><span class="pe-yt-cap">${o.tytul ? esc(o.tytul) : esc(uiT("vid.film", "Film produktowy"))}</span><span class="pe-yt-brand" aria-hidden="true">▶ ${esc(uiT("vid.brand_word", "film"))} Profim</span></button></div>`;
      }
      const src = o.url || o.plik; if (!src) return "";
      const poster = o.poster ? ` poster="${esc(/^https?:|^\//.test(o.poster) ? o.poster : base + o.poster)}"` : "";
      return `<div class="pe-video">${title}<video controls preload="none" playsinline${poster} src="${esc(src)}"></video></div>`;
    }).join("") + `</div>`;
  }
  // 4.4 — materiały stołu (stelaż/blat/wykończenia) z cennika, gdy produkt nie ma grup tkanin
  function materialyStolHtml(m) {
    const sec = (label, items) => (items && items.length) ? `<div class="pe-mat-grp"><h4>${esc(label)}</h4><ul class="pe-mat-list">${items.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>` : "";
    const body = sec(uiT("matstol.blat", "Blat"), m.blat) + sec(uiT("matstol.stelaz", "Stelaż"), m.stelaz) + sec(uiT("matstol.wykonczenie", "Wykończenie"), m.wykonczenie);
    // Dario 21.09: brak danych materiałowych -> sekcja się nie renderuje (był „Materiały — do uzupełnienia").
    return body ? `<p style="opacity:.75;margin-bottom:16px;max-width:72ch">${esc(uiT("matstol.intro", "Warianty materiałowe wg cennika producenta (stelaż, blat, wykończenia)."))}</p>${body}` : "";
  }
  // FAQ produktowe — widoczna zakladka + tresc w statycznym HTML (GEO widzi pytania/odpowiedzi). Native <details> = dziala bez JS. Schema FAQPage emitowana OSOBNO w headTags (tylko faqpage:true). Guarded: zakladka tylko gdy data.faq ma wpisy.
  function faqHtml(list) {
    const items = (Array.isArray(list) ? list : []).filter(f => f && f.pytanie && f.odpowiedz);
    if (!items.length) return `<div class="pe-placeholder">${esc(uiT("faq.brak", "Brak pytań."))}</div>`;
    return `<div class="pe-faq" style="max-width:82ch">` + items.map((f, i) => `<details class="pe-faq-item"${i === 0 ? " open" : ""} style="border-bottom:1px solid var(--line);padding:2px 0"><summary style="cursor:pointer;padding:14px 2px;font-weight:600;font-size:1.05em;color:var(--tx);list-style:none;display:flex;justify-content:space-between;gap:14px;align-items:baseline">${esc(f.pytanie)}<span aria-hidden="true" style="color:var(--gold);font-weight:400;flex:0 0 auto">+</span></summary><div style="padding:0 2px 16px;opacity:.82;line-height:1.62;max-width:74ch">${esc(f.odpowiedz).replace(/\n+/g, "<br>")}</div></details>`).join("") + `</div>`;
  }
  function buildTabs(data, v, cfg) {
    const base = cfg.imageBase, fbase = cfg.fileBase; const tabs = [];
    const cechy = (data.cechy_kolekcji && data.cechy_kolekcji.length) ? data.cechy_kolekcji : cechyFrom(data, v);
    // #3 (01.07 korekta Dario): "Cechy kolekcji" (1. tab) = opis DB-voice (charakter) + karty cech; "Opis techniczny" = SAMA specyfikacja + wymiary (bez prozy). Oba w statycznym HTML (SSG), JSON-LD w headTags nietknięty.
    const opisProse = /^\s*\[/.test(v.opis_db || "") ? "" : (v.opis_db || "").split(/\n\n+/).map(p => p.trim()).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join("");
    tabs.push({ id: "cechy", label: uiT("tab.cechy", "Cechy kolekcji"), html: safe("Cechy", () => {
      // D2 (BETI 30.09): opis_nadrzedny (kolekcja) trafia do DOM na sciezce bazowej. Gdy brak opis_db (opisProse) -> renderuj opis_nadrzedny (bylo: puste). Zero regresji gdy opis_db jest.
      const _on = (data.opis_nadrzedny || "").trim();
      const opisNadHtml = _on ? `<div class="pe-lead-desc">${_on.split(/\n\n+/).map(p => `<p>${esc(p.trim()).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")}</p>`).join("")}</div>` : "";
      const lead = opisProse ? `<div class="pe-lead-desc">${opisProse}</div>` : opisNadHtml;
      // Notka wariantów (na poziomie kolekcji): "który wariant do czego" — pod opisem rodziny.
      const notaWar = data.opis_wariantow ? `<div class="pe-warianty-nota"><h3>${esc(uiT("wariant.ktory_do_czego", "Który wariant do czego"))}</h3>${data.opis_wariantow.split(/\n\n+/).map(p => `<p>${esc(p)}</p>`).join("")}</div>` : "";
      // D1 (BETI 30.09): cechy_kolekcji moze byc string[] LUB {tytul,tekst}[]. String -> karta z samym tekstem (bez pustego h3). Obiekt -> h3+tekst (guard null). Puste pomijamy (zero pustych ramek).
      const featCards = cechy.map(c => {
        if (typeof c === "string") { const t = c.trim(); return t ? `<div class="card"><p>${esc(t).replace(/\n/g, "<br>")}</p></div>` : ""; }
        const tit = (c && c.tytul || "").trim(); let txt = (c && c.tekst || "").trim();
        // T2 03.10 (BETI zad.1b): strip POWTORZONEGO wiodacego tytulu z tekstu — dane _panel/cechy_kolekcji potrafia miec „Siedzisko Siedzisko – …" (tytul doklejony do tekstu, czasem 2x). Etykieta zyje w <h3>.
        if (tit && txt) { const _lw = tit.split(/\s+/)[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); const _s = txt.replace(new RegExp("^(?:\\s*" + _lw + "\\s*[–—:-]?\\s*)+", "i"), ""); if (_s) txt = _s; }
        return (tit || txt) ? `<div class="card">${tit ? `<h3>${esc(tit)}</h3>` : ""}${txt ? `<p>${esc(txt).replace(/\n/g, "<br>")}</p>` : ""}</div>` : "";
      }).filter(Boolean).join("");
      const feat = featCards ? `<div class="pe-feat">${featCards}</div>` : "";
      const cechyWiz = cechyWizualneHTML(data, base);  // pasek cech wizualnych — po opisie, przed kaflami cechy_kolekcji
      const graf = grafikiCechHTML(data, base);      // benefit-grafiki (wzór Bejot Belt) — opcjonalne
      // BETI 29.09: certyfikaty renderowane RAZ. Badge „Certyfikaty i atesty" USUNIĘTY z Cechy — certy zostają w tabeli spec (Wymiary/Dane techniczne, KANON §3). Koniec dubla.
      return (lead + notaWar + cechyWiz + feat + graf);   // Dario 21.09: brak treści -> pusto (zakładka odfiltrowana), zero „Szczegóły — na zapytanie"
    }) });
    // KANON zakladek (Dario 12.10): Cechy kolekcji · Dane techniczne · Wymiary · Wzornik · Akcesoria · Materiały do pobrania · FAQ · Wideo. Reorder 12.10: Dane techniczne PRZED Wymiary.
    // Dane techniczne (Dario 12.10): tabela spec (specRows: waga/materialy/kolory/certyfikaty/projektant) + card.dane_techniczne. Pusta (oba) -> odfiltrowana.
    tabs.push({ id: "dane", label: uiT("tab.dane", "Dane techniczne"), html: safe("Dane techniczne", () => { const _sp = specRows(v.specyfikacja, data.producent, data.stopki_bez_kolek === true); const _wk = v.specyfikacja && v.specyfikacja.waga_kg; const _hasWaga = !!(_wk && _wk.wartosc != null && String(_wk.wartosc).trim() !== ""); const _dt = daneTechniczneHtml(data, _hasWaga); return `${_sp ? `<div class="pe-spec">${_sp}</div>` : ""}${_dt || ""}${opcjePlatneHtml(data, v)}`; }) });
    // Wymiary (Dario 12.10 + z32 BETI): TYLKO rysunki z wymiarami (wymiaryCards). Brak rysunkow -> zakladka UKRYTA (ZERO zaslepki publicznej „na zapytanie"; zero wyjatkow w gate_final). Slug karty z luka -> LISTA_LUK_WYMIARY.md (raport builda). Spec w Dane techniczne.
    tabs.push({ id: "opis", label: uiT("tab.wymiary", "Wymiary"), html: safe("Wymiary", () => wymiaryCards(data, base, null) || "") });
    const _fab = ((data.warstwa2_wzornik && data.warstwa2_wzornik.grupy_cenowe) || []).length;
    // FIX 28.07: bramka zakładki uwzględnia też OSIE z realnymi danymi (stelaż/tworzywo/drewno/blat) —
    // karta bez tapicerki (np. stolik decenta-stol) traciła całą zakładkę wykończeń mimo danych w osiach.
    const _osie = ((data.warstwa2_wzornik && data.warstwa2_wzornik.osie) || []).filter(wzAxisHasData).length;
    if (_fab || _osie) tabs.push({ id: "wzornik", label: uiT("tab.wzornik", "Wzornik"), html: safe("Wzornik", () => wzornikHtml(data, base)) });
    else if (data.materialy_stol) tabs.push({ id: "wzornik", label: uiT("tab.wzornik", "Wzornik"), html: safe("Materiały", () => materialyStolHtml(data.materialy_stol)) });
    if (data.materialy && data.materialy.length) tabs.push({ id: "materialy", label: uiT("tab.materialy", "Materiały do pobrania"), html: safe("Materiały", () => matHtml(data.materialy, fbase, base)) });
    const _faqVis = (Array.isArray(data.faq) ? data.faq : []).filter(f => f && f.pytanie && f.odpowiedz);
    if (_faqVis.length) tabs.push({ id: "faq", label: uiT("tab.faq", "FAQ"), html: safe("FAQ", () => faqHtml(data.faq)) });
    if ((data.wideo || []).length) tabs.push({ id: "wideo", label: uiT("tab.wideo", "Wideo"), html: safe("Wideo", () => wideoHTML(data.wideo, base)) });
    // Dario 21.09: zakładka bez treści (pusty string) NIE wchodzi — układ domyka się bez pustego panelu.
    return tabs.filter(t => t.html && String(t.html).trim());
  }
  function tabsMarkup(tabs, cfg) {
    if (cfg.tabs === "accordion") {
      return { nav: "", panels: tabs.map((t, i) => `<div class="pe-panel ${i === 0 ? "open" : ""}" data-tab="${t.id}"><div class="pe-acc-head">${esc(t.label)}</div><div class="pe-acc-body">${t.html}</div></div>`).join("") };
    }
    return {
      nav: tabs.map((t, i) => `<button class="pe-tabbtn ${i === 0 ? "active" : ""}" data-tab="${t.id}">${esc(t.label)}</button>`).join(""),
      panels: tabs.map((t, i) => `<div class="pe-panel ${i === 0 ? "active" : ""}" data-tab="${t.id}">${t.html}</div>`).join("")
    };
  }
  // GALERIA PER WARIANT (T3 01.08): karta pokazuje zdjęcia AKTYWNEGO wariantu + generyczne kolekcji (wariant==="").
  // Fallback: wariant bez własnych zdjęć → generyczne; brak i tych → cała galeria (dawne zachowanie, karty bez tagowania).
  // ZASADY_INDEX pkt 17c (Dario/BETI 22.10; fix T2 23.10 — case „_rolaSort vs pkt 17c", ZASADA 24c): kolejność galerii =
  // [hero = packshot 3/4] -> aranże -> pozostałe packshoty -> warianty/nietagowane -> detale. Sort STABILNY (zachowuje kolejność w grupie).
  // Hero (packshot 3/4) jest i tak przenoszony na pozycję 0 PRZEZ galeriaWariantu (l.650, [hit].concat(reszta)); _rolaSort porządkuje RESZTĘ,
  // dlatego aranż=0 daje „aranże zaraz po hero", a pozostałe packshoty (nie-hero) idą po aranżach. (Było: packshot:0,"":1,detal:2,aranz:3 = aranż OSTATNI — sprzeczne z pkt 17c.)
  function _rolaSort(list) {
    const pri = { aranz: 0, "aranż": 0, aranzacja: 0, "aranżacja": 0, packshot: 1, "": 2, detal: 3, detale: 3 };
    return list.map((x, i) => [x, i]).sort((a, b) => {
      const pa = pri[a[0].rola] != null ? pri[a[0].rola] : 2, pb = pri[b[0].rola] != null ? pri[b[0].rola] : 2;
      return pa !== pb ? pa - pb : a[1] - b[1];
    }).map(p => p[0]);
  }
  // „wspólne" = zdjęcia kolekcji NIE-przypisane do konkretnego wariantu: generyczne ("") + tag współdzielony (packshot/wspoln/all — tolerowany też przez WIDOK-galeria) + rola aranż.
  function _imgWspolne(x) {
    var w = String((x && x.wariant) || "").toUpperCase(), r = String((x && x.rola) || "").toLowerCase();
    return w === "" || w === "WSPOLN" || w === "WSPÓLN" || w === "ALL" || w === "PACKSHOT" || /^(aranz|aranż|aranzacja|aranżacja)$/.test(r);
  }
  function pickVarImgs(gimgs, kod) {
    const k = String(kod || "").toUpperCase();
    const act = gimgs.filter(x => x.wariant === k), gen = gimgs.filter(x => x.wariant === "");
    if (act.length) return _rolaSort(act.concat(gen));
    if (gen.length) return _rolaSort(gen);
    return [];   // BETI 11.10: KONIEC fallback-ALL (było rolaSort(gimgs.slice()) = zdjęcia WSZYSTKICH wariantów → bug „12 naraz" classic-sun H-2P). Wariant bez własnych zdjęć → galeriaWariantu doda hero karty + zdjęcia wspólne, NIGDY innego wariantu.
  }
  // Dario 03.11d — „BRAK ZDJĘCIA": wariant BEZ własnego zdjęcia = brak packshotu tagowanego jego kodem w gimgs (lista[0] trafia do gimgs przez getGalleryImgs/resolveImages).
  // Taki wariant NIGDY nie pokazuje hero/zdjecie_glowne/zdjęcia innego wariantu — ani jako główny kadr, ani jako kafel selektora. Główny kadr = placeholder, galeria = tylko WSPÓLNE.
  function _varHasOwnImg(v, gimgs) {
    var k = String((v && v.kod) || "").toUpperCase();
    return !!(gimgs && gimgs.some(function (g) { return g.wariant === k; }));
  }
  // Dario 1127fix2 — WYJĄTEK od 03.11d TYLKO gdy jawnie wpisane: `zdjecie_zastepcze` na wariancie (bare nazwa pliku).
  // Wariant bez własnego packshotu, ale z wpisanym zdjęciem zastępczym (najbliższe wizualnie u producenta) → pokazujemy je zamiast placeholderu „wkrótce", z podpisem „Zdjęcie poglądowe" (nie wprowadza w błąd). Brak pola = zachowanie 03.11d bez zmian.
  function _varSub(v) { return (v && typeof v.zdjecie_zastepcze === "string" && v.zdjecie_zastepcze.trim()) ? v.zdjecie_zastepcze.trim() : null; }
  // Czy KARTA ma zdjęcia per-wariant (lista[0] lub galeria tagowana realnym kodem). Reguła „BRAK ZDJĘCIA" działa TYLKO tu (Case X: część wariantów ma zdjęcia, część nie → brakujący = placeholder).
  // Karta ze wspólną galerią dla WSZYSTKICH wariantów (Case Y: mdd-ogi-bench/maro-*; ZASADA 60) = wariant bez własnego i tak dzieli wspólne → BEZ placeholderu (bez zmian).
  function _cardHasPerVariantImgs(data) {
    var W = (data && data.warianty) || []; if (!W.length) return false;
    if (W.some(function (w) { return w && w.zdjecia && Array.isArray(w.zdjecia.lista) && w.zdjecia.lista.length; })) return true;
    var ks = {}; W.forEach(function (w) { ks[String((w && w.kod) || "").toUpperCase()] = 1; });
    return ((data && data.galeria) || []).some(function (g) { return (g.plik || g.src) && ks[String(g.wariant || "").toUpperCase()]; });
  }
  // Placeholder „Zdjęcie wariantu wkrótce" (główny kadr wariantu NIE-domyślnego bez własnego zdjęcia; wstrzykiwany po stronie klienta w mount). i18n-ready: PL cfg.ui={} → uiT zwraca fallback = literał (ZASADA 101).
  function galleryPhInner() {
    return '<svg class="pe-main-ph-ico" viewBox="0 0 48 48" width="52" height="52" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="9" width="36" height="30" rx="3"/><circle cx="17" cy="20" r="4"/><path d="M8 34l11-10 7 6 6-5 8 7"/></svg><p>' + esc(uiT("gallery.wkrotce", "Zdjęcie wariantu wkrótce")) + '</p>';
  }
  // HERO (decyzja BETI 11.10 ~14:00): zdjecie_glowne -> wariant.zdjecia.lista[0] -> packshot galerii -> nie-aranz/detal.
  // NIGDY aranz/detal. Reguła 1:1 z tools/gates/_hero_rule.cjs (obie bramki) — test _hero_rule.test.cjs = ten sam wynik.
  var HERO_BAD = /^(aranz|aranż|aranzacja|aranżacja|detal|detale)$/;
  var HERO_BADNAME = /(^|[-_])(aranz|aranż|aranzacja|aranżacja|arr|inspiration|detal|detale|moodboard)([-_.]|$)/i;   // aranz/detal wg NAZWY (role w danych czesto nieoznaczone)
  function heroBn(s) { return String(s || "").split("/").pop(); }
  function heroRoleOf(data, file) { var f = heroBn(file); var g = (data.galeria || []).filter(function (x) { return heroBn(x.plik || x.src) === f; })[0]; return g ? String(g.rola || "").toLowerCase() : null; }
  function heroBad(file, rola) { return HERO_BAD.test(String(rola || "").toLowerCase()) || HERO_BADNAME.test(heroBn(file)); }
  // Dario 03.12 (GALERIA: aranżacje na start, model po kliku — wszystkie karty): opt-in `galeria_start:"aranz"` w danych karty = ten sam widok co system modułowy
  // (start = zdjecie_glowne-aranż + galeria wspólna, licznik 1/N; klik modelu = zdjęcia TEGO modelu → rysunek → wspólne). Kafel bez zmian (rysunek tylko dla system_modulowy).
  function galOdAranz(data) { return !!data && (data.typ === "system_modulowy" || data.galeria_start === "aranz"); }
  function heroSrc(data, v, cfg, isDef) {
    if (isDef && data.archetyp === "przechowywanie" && (v && (v.render || v.miniatura))) return cfg.imageBase + (v.render || v.miniatura);
    // Dario 1127fix2 — SYSTEM MODUŁOWY (rodzina wieloelementowa, reguła 22.08/25.09): widok DOMYŚLNY = najładniejsza ARANŻ całej rodziny (zdjecie_glowne), nie packshot wariantu. Wyjątek od reguły „hero NIGDY aranż" (Dario 10.10/_hero_rule) — zawężony do typ==system_modulowy, zero wpływu na pozostałe karty.
    if (galOdAranz(data) && isDef && data.zdjecie_glowne) return cfg.imageBase + data.zdjecie_glowne;
    if (isDef && data.zdjecie_glowne && !heroBad(data.zdjecie_glowne, heroRoleOf(data, data.zdjecie_glowne))) return cfg.imageBase + data.zdjecie_glowne;
    var l0 = v && v.zdjecia && Array.isArray(v.zdjecia.lista) && v.zdjecia.lista[0];
    if (l0 && !heroBad(l0, heroRoleOf(data, l0))) return cfg.imageBase + l0;
    // hero PER WARIANT (BETI 11.10): dla wariantu NIE-domyślnego filtruj packshot/nie-aranż po jego kodzie (lub zdjęcia wspólne),
    // by hero nie wyciekł z innego wariantu (classic-sun V brał packshot H). Domyślny/synthetic (k="") = BEZ filtra (A13/WIDOK-galeria liczą kartę) — spójność z heroPick.
    var _k = String((v && v.kod) || "").toUpperCase(), _restrict = !isDef && !!_k;
    var _vm = function (gw) { var w = String(gw || "").toUpperCase(); return w === _k || w === "" || w === "WSPOLN" || w === "WSPÓLN" || w === "ALL" || w === "PACKSHOT"; };
    var _pack = function (g) { return (g.plik || g.src) && /packshot/.test(String(g.rola || "").toLowerCase()) && !HERO_BADNAME.test(heroBn(g.plik || g.src)); };
    var _good = function (g) { return (g.plik || g.src) && !heroBad(g.plik || g.src, g.rola); };
    // hero PER WARIANT (BETI 11.10): NAJPIERW packshot/nie-aranż WŁASNY wariantu (restrict dla nie-domyślnego), a gdy brak — packshot/nie-aranż KARTY (globalny, „hero karty"). NIGDY aranż zamiast packshotu.
    if (_restrict) {
      var pkv = (data.galeria || []).filter(function (g) { return _pack(g) && _vm(g.wariant); })[0];
      if (pkv) return cfg.imageBase + (pkv.plik || pkv.src);
      var okv = (data.galeria || []).filter(function (g) { return _good(g) && _vm(g.wariant); })[0];
      if (okv) return cfg.imageBase + (okv.plik || okv.src);
    }
    var pk = (data.galeria || []).filter(_pack)[0];
    if (pk) return cfg.imageBase + (pk.plik || pk.src);
    var ok = (data.galeria || []).filter(_good)[0];
    if (ok) return cfg.imageBase + (ok.plik || ok.src);
    var any = (data.galeria || []).filter(function (g) { return g.plik || g.src; })[0];   // OSTATECZNY: render nie pusty (A13 oflaguje aranz jako brak packshotu)
    if (any) return cfg.imageBase + (any.plik || any.src);
    return "";
  }
  // GALERIA AKTYWNEGO WARIANTU (BETI 11.10 — zastępuje fallback-ALL): zdjęcia TEGO wariantu (packshot→…→aranż) + zdjęcia WSPÓLNE kolekcji;
  // wariant BEZ własnych zdjęć → hero KARTY (wariant domyślny) + zdjęcia wspólne; NIGDY zdjęcia innego wariantu. Hero per wariant (heroSrc; isDef gatuje filtr wariantu i zdjecie_glowne).
  function galeriaWariantu(data, v, gimgs, cfg, isDef) {
    data = data || {}; cfg = cfg || { imageBase: "" };
    // Dario 1127fix2 — SYSTEM MODUŁOWY: galeria kolekcji nie jest wiązana z packshotem wariantu domyślnego.
    //   DOMYŚLNY widok = zdjecie_glowne (aranż) + wszystkie zdjęcia WSPÓLNE (aranż→packshot→detal), licznik 1/N.
    //   KLIK wariantu = packshot wariantu (klatka 1) → rysunek wymiarowy wariantu (klatka 2) → cała galeria wspólna.
    if (galOdAranz(data)) {
      var _k2 = String((v && v.kod) || "").toUpperCase();
      var _wsp0 = _rolaSort((gimgs || []).filter(_imgWspolne)), _sw = {}, _wd = [];
      _wsp0.forEach(function (x) { if (x && x.src && !_sw[x.src]) { _sw[x.src] = 1; _wd.push(x); } });
      if (isDef) {
        var _hero = heroSrc(data, v, cfg, true);
        if (_hero) { _wd = _wd.filter(function (x) { return x.src !== _hero; }); _wd.unshift({ src: _hero, wariant: "", rola: "aranzacja" }); }
        return _wd;
      }
      var _fr = [], _pk = varPackshot(data, v);
      if (_pk) {
        _fr.push({ src: cfg.imageBase + _pk, wariant: _k2, rola: "packshot" });
        // 03.12: pozostałe zdjęcia TEGO modelu zaraz po packshocie (tylko galeria_start:"aranz"; system modułowy bez zmian)
        if (data.typ !== "system_modulowy") (gimgs || []).forEach(function (x) { if (x && x.src && x.wariant === _k2 && !_fr.some(function (f) { return f.src === x.src; })) _fr.push(x); });
      }
      else if (_varSub(v)) { var _sm = cfg.imageBase + _varSub(v); _wd = _wd.filter(function (x) { return x.src !== _sm; }); _fr.push({ src: _sm, wariant: _k2, rola: "zastepcze", zastepcze: true }); }   // 1129g: brak wlasnego zdjecia -> zdjecie pogladowe z grupy + podpis
      var _ry = v && v.rysunek_wymiarowy;
      if (_ry && !/^(https?:)?\/\//.test(_ry)) _fr.push({ src: cfg.imageBase + _ry, wariant: _k2, rola: "rysunek" });
      var _have = {}; _fr.forEach(function (f) { _have[f.src] = 1; });
      _wd.forEach(function (x) { if (!_have[x.src]) _fr.push(x); });
      return _fr.length ? _fr : _wd;
    }
    // Dario 03.11d: wariant NIE-DOMYŚLNY bez własnego zdjęcia NA KARCIE Z per-wariant zdjęciami (Case X) → TYLKO zdjęcia WSPÓLNE kolekcji, BEZ prepend hero/zdjecie_glowne/cudzego wariantu.
    // Główny kadr = placeholder (klient); tu zwracamy same wspólne (deduped). Widok DOMYŚLNY = bez zmian; karta ze wspólną galerią (Case Y) = bez zmian (wariant dzieli wspólne).
    if (!isDef && !_varHasOwnImg(v, gimgs) && _cardHasPerVariantImgs(data)) {
      var _w = _rolaSort((gimgs || []).filter(_imgWspolne));
      var _ws = {}, _wo = [];
      _w.forEach(function (x) { if (x && x.src && !_ws[x.src]) { _ws[x.src] = 1; _wo.push(x); } });
      // Dario 1127fix2: jawne zdjęcie zastępcze wariantu = pierwszy kadr (zamiast placeholderu), oznaczone `zastepcze` (podpis „Zdjęcie poglądowe").
      // Gdy ten plik jest już w galerii wspólnej (uklad/aranz) — wyjmij go i wstaw na początek z flagą, by był głównym kadrem z podpisem (bez duplikatu).
      var _sub = _varSub(v);
      if (_sub) { var _ss = cfg.imageBase + _sub; _wo = _wo.filter(function (x) { return x.src !== _ss; }); _wo.unshift({ src: _ss, wariant: String((v && v.kod) || "").toUpperCase(), rola: "zastepcze", zastepcze: true }); }
      return _wo;
    }
    var base = pickVarImgs(gimgs, v && v.kod), heroV = v, heroDef = isDef;
    if (!base.length) {
      // wariant bez własnych zdjęć: tylko zdjęcia wspólne (bez zdjęć innego wariantu) + hero KARTY (wariant domyślny)
      base = _rolaSort((gimgs || []).filter(_imgWspolne));
      heroV = activeVariant(data, defVarIdx(data)); heroDef = true;
    }
    // Dedup PER aktywny wariant po src (BETI 11.10 §3.6): getGalleryImgs tagiuje wspólne zdjęcie KAŻDYM wariantem grupy (per src+wariant),
    // więc ten sam src może wpaść z listy i z galerii — tu zwijamy do jednej pozycji (zachowana kolejność/rola pierwszego trafienia).
    var _seen = {}, _d = [];
    base.forEach(function (x) { if (x && x.src && !_seen[x.src]) { _seen[x.src] = 1; _d.push(x); } });
    base = _d;
    var hs = heroSrc(data, heroV, cfg, heroDef);
    if (!hs) return base;
    var hit = base.filter(function (x) { return x.src === hs; })[0];
    if (!hit) hit = { src: hs, wariant: String((heroV && heroV.kod) || "").toUpperCase(), rola: "packshot" };
    return [hit].concat(base.filter(function (x) { return x.src !== hs; }));
  }
  function heroOrder(data, v, gimgs, cfg, isDef) { return galeriaWariantu(data, v, gimgs, cfg, isDef); }   // alias wsteczny (eksport + dawni konsumenci)
  // packshot WŁASNY wariantu do KAFLA (standard 1, Dario 10.10): lista[0] → galeria[wariant===kod,(packshot)] → null. NIGDY rysunek_wymiarowy. Zwraca BARE nazwę pliku.
  function varPackshot(data, x) {
    var l0 = x && x.zdjecia && Array.isArray(x.zdjecia.lista) && x.zdjecia.lista[0];
    if (l0) return heroBn(l0);
    var k = String((x && x.kod) || "").toUpperCase();
    var g = (data.galeria || []).filter(function (gg) { return (gg.plik || gg.src) && String(gg.wariant || "").toUpperCase() === k && /\.(webp|jpe?g|png)$/i.test(gg.plik || gg.src); });
    var pk = g.filter(function (gg) { return /packshot/.test(String(gg.rola || "").toLowerCase()); })[0] || g[0];
    return pk ? heroBn(pk.plik || pk.src) : null;
  }
  /* ---------------- KAFEL WARIANTU = ZDJĘCIE + NAZWA (Dario 30.11, ZAD 1130c) ----------------
     Obraz kafla: WŁASNY packshot wariantu → WŁASNY rysunek wymiarowy → nic. NIGDY zdjęcie innego wariantu:
     `zdjecie_zastepcze` pomijane, plik użyty przez ≥2 warianty nie liczy się jako własne zdjęcie. */
  var TILE_DRAW = /(wymiar|rysun|dimension|(^|[-_\/])rys([-_.]|$))|\.svg$/i;
  function tileLocal(f) { return !!f && !/^(https?:)?\/\/|^data:/i.test(f); }
  function tileCandidates(data, v) {
    var out = [], add = function (f) { if (tileLocal(f) && !TILE_DRAW.test(f) && !heroBad(f, heroRoleOf(data, f)) && out.indexOf(heroBn(f)) < 0) out.push(heroBn(f)); };
    add(varPackshot(data, v)); add(v && v.miniatura);
    return out;
  }
  function tilePlan(data) {
    var W = (data && data.warianty) || [], cand = W.map(function (v) { return tileCandidates(data, v); }), use = {};
    cand.forEach(function (c) { c.forEach(function (f) { use[f] = (use[f] || 0) + 1; }); });
    return W.map(function (v, i) {
      var own = cand[i].filter(function (f) { return use[f] === 1; })[0];
      if (own) return { file: own, kind: "foto" };
      var d = [v.rysunek_wymiarowy, v.rysunek_katalogowy, TILE_DRAW.test(String(v.miniatura || "")) ? v.miniatura : null].filter(tileLocal)[0];
      return d ? { file: d, kind: "rysunek", wspolne: cand[i].length > 0 } : { file: null, kind: null, wspolne: cand[i].length > 0 };
    });
  }
  // plik miniatury kafla (~300 px webp, generator: tools/kafle/kafle.cjs); SVG = wektor, bez miniatury
  function tileThumbName(f) { return /\.svg$/i.test(f) ? f : "_kafle/" + String(f).replace(/\//g, "__").replace(/\.[a-z0-9]+$/i, "") + ".webp"; }
  // Nazwa ludzka WYŁĄCZNIE z pól karty: część nazwy po „—" → wyroznik → kafel_opis. Sam symbol / same liczby = brak nazwy (nie zgadujemy).
  function tileName(v) {
    var nazwa = String((v && v.nazwa) || "").trim(), parts = nazwa.split(/\s[—–]\s/);
    var cand = [parts.length > 1 ? parts.slice(1).join(" — ") : "", String((v && v.wyroznik) || "").trim() !== nazwa ? v && v.wyroznik : "", v && v.kafel_opis];
    for (var i = 0; i < cand.length; i++) {
      var t = String(cand[i] || "").trim();
      if (t && t.length <= 110 && !/\d\s*mm\b/.test(t) && /(^|[^A-Za-zÀ-ž])[a-ząćęłńóśźż]{4,}/.test(t)) return t.charAt(0).toUpperCase() + t.slice(1);
    }
    return "";
  }
  // UX 1202 D: nagłówek kafla bez zdjęcia własnego (ścieżka zapasowa) = nazwa ludzka, kod mniejszy pod spodem; brak nazwy = sam kod.
  function varKafelHead(x) { var nm = tileName(x); return nm ? "<b>" + esc(nm) + "</b><small class=\"pe-var-kod\">" + esc(x.kod) + "</small>" : "<b>" + esc(x.kod) + "</b>"; }
  function tileHTML(data, v, i, t, cfg, vIdx) {
    var name = tileName(v), src = cfg.imageBase + tileThumbName(t.file), full = cfg.imageBase + t.file;
    var img = '<span class="pe-var-ph"><img class="pe-var-thumb' + (t.kind === "rysunek" ? " pe-var-draw" : "") + '" src="' + esc(src) + '" data-full="' + esc(full) + '" onerror="this.onerror=null;this.src=this.dataset.full" alt="' + esc((name ? name + ", " : "") + v.kod) + (t.kind === "rysunek" ? " (rysunek wymiarowy)" : "") + '" loading="lazy" decoding="async" width="300" height="300"></span>';
    var sub = varSubtitle2(data, v), extra = String(v.kafel_opis || "").trim();
    return '<button class="pe-var ' + (i === vIdx ? "active" : "") + '" data-i="' + i + '">' + img + (name ? '<span class="pe-var-name">' + esc(name) + "</span>" : "") + "<b>" + esc(v.kod) + "</b>"
      + (extra && extra.toLowerCase() !== name.toLowerCase() ? '<small class="pe-var-opis">' + esc(extra) + "</small>" : "")
      + (sub && String(sub).toLowerCase() !== name.toLowerCase() ? "<small>" + esc(sub) + "</small>" : "")
      + ((isCenaOd(data) && lkPrice(data, v)) ? odKafel(data, lkPrice(data, v)) : "") + "</button>";
  }
  // KAFEL wariantu (BARE nazwa): packshot wariantu → hero wspólny/karty (bez rysunku). NIGDY rysunek_wymiarowy (ten wyłącznie w zakładce Wymiary — Dario 10.10 ~12:20 wymaganie 1).
  function varThumbFile(data, x, isDef) {
    var p = varPackshot(data, x);
    if (p) return p;
    // Dario 03.11d: brak własnego packshotu → kafel selektora NEUTRALNY (NIGDY hero/zdjecie_glowne/cudzy wariant) — TYLKO na karcie z per-wariant zdjęciami (Case X).
    if (_cardHasPerVariantImgs(data)) return null;
    var hs = heroSrc(data, x, { imageBase: "" }, !!isDef);   // Case Y (wspólna galeria) = jak było (wspólny obraz, nie cudzy)
    hs = hs ? (/:\/\//.test(String(hs)) ? heroBn(hs) : String(hs).replace(/^\/+/, "")) : hs;   // dlug 1202: zachowaj podfolder (_zdjecia_ogi/...) - sam basename dawal 404 miniatur (Viga/Color MDD)
    return hs || null;
  }
  function galleryMarkup(gimgs, v, data, cfg) {
    // galleryMarkup renderuje WYŁĄCZNIE widok DOMYŚLNY (isDef=true) → bez zmian (landing zawsze z hero). Placeholder „wkrótce" wchodzi tylko po stronie klienta przy przełączeniu na wariant NIE-domyślny bez zdjęcia.
    const ordered = heroOrder(data || {}, v, gimgs, cfg || { imageBase: "" }, true), first = ordered[0];
    const main = first ? `<img src="${esc(first.src)}" alt="${esc(v.nazwa)}">` : `<img alt="${esc(v.nazwa)}">`;
    const thumbs = ordered.map((x, k) => `<div class="pe-thumb ${k === 0 ? "active" : ""}" data-src="${esc(x.src)}" data-var="${esc(x.wariant)}"><img src="${esc(x.src)}" loading="lazy" alt=""></div>`).join("");
    const n = ordered.length;
    return `<div class="pe-main"><span class="pe-main-link">${main}</span><button class="pe-arrow prev" aria-label="Poprzednie">‹</button><button class="pe-arrow next" aria-label="Następne">›</button><span class="pe-count">${n ? "1 / " + n : "1 / 1"}</span></div><div class="pe-thumbs">${thumbs}</div>`;
  }

  /* ---------------- BODY (string, single source of truth dla SSG i przeglądarki) ---------------- */

  function h1Name(data, v) {
    if (data.h1 && String(data.h1).trim()) return String(data.h1).trim();
    return String(titleName(data, v) || "").replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s{2,}/g, " ").trim();
  }

/* ================= LOCKER (Malow szafy: SUS/SUM i kolejne rodziny „przechowywanie") =================
     Sylwetka kol×skrytki, wzornik korpus/drzwi (RAL) + front laminowany (lx), panel ceny z `_ceny`
     (flaga ceny_live/podglad), tiles z renderem, galeria z podpisami, Wymiary = rysunek + overlay.
     Aktywne TYLKO gdy dane mają kształt Malow — inne karty renderują się jak dotąd (zero regresji). */
  var RAL_HEX = { "7035":"#C7C9C7","1015":"#E1CFB5","1023":"#F0CA00","2004":"#E25303","3020":"#C1121C","5010":"#0E294B","5012":"#3B83BD","6018":"#57A639","6029":"#20603D","7016":"#383E42","7040":"#9DA3A6","9005":"#0A0A0A","9010":"#F7F2E9","5017":"#063971","8017":"#45322E","6011":"#587246","9016":"#F1F0EA","7037":"#7D7F7D","5002":"#20214F","7032":"#A4B1AA","8016":"#432B2B","3005":"#6B1538","6033":"#008562","5018":"#01977C" };  /* ZAD16 Z1: SYNC z dane/_gates/ral-classic.json (RAL Classic, kalibrowane z palety Malow). Zrodlo HEX dla probki wzornika (lkSwatchesHTML) i sylwetki (lkSilhouetteSVG). Pokrywa 16 kodow lockerow. */
  var DEKOR_HEX = { "DW371":"#4E3D30","BW004":"#765B41","NW100":"#80634F" };
  function isLocker(data) {
    return !!(data && (data.archetyp === "przechowywanie") && data.wzornik && Array.isArray(data.wzornik.osie)
      && data.wzornik.osie.some(function (o) { return o.os === "kolor_korpusu"; })
      && (data.warianty || []).some(function (v) { return v.kolumny != null; }));
  }
  function lkImg(base, p) { return p ? (/^(https?:)?\/\/|^data:/i.test(p) ? p : base + p) : ""; }
  function lkAxis(data, os) { return (data.wzornik.osie || []).filter(function (o) { return o.os === os; })[0] || null; }
  function lkRalName(c) { return "RAL " + c; }
  function lkPl(n) { return Number(n).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, " "); }
  // BLOKADA „odblokuj po sprawdzeniu" (Dario 30.11, ZAD 1130d): karta pokazuje ceny TYLKO gdy KAŻDA pozycja ma datę sprawdzenia BETI i cena_od_netto = netto. Parytet z _lib/ceny.cjs.
  // Krzyżowa kontrola (ZAD 1130d2): nigdy dwie kolejne pozycje bez ceny z drugiego źródła; rozbieżność = cena ukryta.
  function cenaUkryta(d) { return !!d && d.zgodne === "NIE"; }
  function cenaPorownana(d) { return !!d && typeof d.cena === "number" && /^(pCon \(dane z \d{4}-\d{2}-\d{2}\)|portal)$/.test(String(d.zrodlo || "")); }
  function cenySkontrolowane(C) {
    if (C.k2 === true || cenyWyjatek(C)) return true;
    var a = Object.keys(C.per_wariant || {}).map(function (k) { return (C.per_wariant[k] || {}).druga; });
    (C.opcje || []).forEach(function (o) { (o.dotyczy || []).forEach(function (k) { a.push((o.druga || {})[k]); }); });
    return a.some(cenaPorownana) && a.every(function (d, i) { return cenaPorownana(d) || i === 0 || cenaPorownana(a[i - 1]); });
  }
  // Wyjątek Dario 03.12 (Wall In, „daj z cennika”) — 1:1 z _lib/ceny.cjs `wyjatek`: ceny z cennika bez drugiego źródła i daty BETI.
  function cenyWyjatek(C) { var w = C && C.wyjatek_zrodla; return !!w && w.kto === "Dario" && /^\d{4}-\d{2}-\d{2}$/.test(String(w.data || "")); }
  function cenyOdblokowane(C) {
    var pw = C && C.per_wariant; if (!pw) return false;
    var k = Object.keys(pw).filter(function (x) { return !cenaUkryta((pw[x] || {}).druga); });
    return k.length > 0 && cenySkontrolowane(C) && k.every(function (x) { var p = pw[x] || {};
      return (/^\d{4}-\d{2}-\d{2}$/.test(String(p.sprawdzone_przez_BETI || p.spr || "")) || cenyWyjatek(C)) && (p.cena_od_netto == null || p.netto == null || p.cena_od_netto === p.netto); });
  }
  // per-wariant cena z `_ceny` (preview) lub `ceny` (fallback). Zwraca null gdy brak danych → panel bez liczb.
  function lkPrice(data, v, nogi, front, wersja) {
    var C = data._ceny || data.ceny; if (!C || !C.per_wariant) return null;
    var p = C.per_wariant[v.kod]; if (!p || cenaUkryta(p.druga) || !cenyOdblokowane(C)) return null;
    var h = nogi ? "1940" : "1800";
    // Dario 22.09 (#2): karty bez wariantu wysokości (SUS skrytkowe) mają płaskie `netto` — fallback gdy brak netto_<h>.
    var netSteel = p["netto_" + h]; if (netSteel == null) netSteel = (p.netto != null ? p.netto : p.cena_od_netto);
    var netLx = p["netto_lx_" + h]; if (netLx == null) netLx = p.netto_lx;
    // A.10 (Dario 24.09): netto_lx = OSOBNA WERSJA (grubość blachy ST/LX), sterowana `wersja` — NIE frontem laminowanym (rozłączone).
    var net = (wersja === "lx" && netLx != null) ? netLx : netSteel;
    if (net == null) return null;
    var rab = (C.rabat_procent || 0) / 100;
    return { net: net, tkanina: p.tap === true || p.netto_tkanina != null, brutto: net * 1.23, netRab: net * (1 - rab), bruttoRab: net * (1 - rab) * 1.23,
      rabat: C.rabat_procent || 0, netSteel: netSteel, netLx: netLx, doplLx: (netLx != null && netSteel != null) ? (netLx - netSteel) : null,
      live: C.ceny_live === true, waluta: C.waluta || "PLN" };
  }
  // WSPOLNY PANEL CENY (Dario 21.09 — kazdy archetyp, nie tylko locker). Render: pokaz_cene===true + _ceny.per_wariant[kod]. Brak -> "" (panel sie nie renderuje, bez dziury). Dwa wiersze: cennikowa netto + brutto 23%; ZERO rabatu/przekreslen/wyroznien (obnizka=obowiazek najnizszej ceny 30 dni).
  function priceRowsHTML(price) {
    return '<div class="r"><span>Cennikowa netto</span><span class="val">' + lkPl(price.net) + ' zł</span></div>'
      + '<div class="r"><span>Brutto (23%)</span><span class="val">' + lkPl(price.brutto) + ' zł</span></div>';
  }
  // CENY „OD" (Dario 28.11, ZAD 1128ceny-profim) — opt-in `cena_format:"od"` (Profim): netto z cennika (tkanina gr. 0) + brutto 23% do grosza. Bez pola = panel jak dotąd (Malow bez zmian).
  var CENA_OD_NOTA = "cena katalogowa, tkanina gr. 0; ostateczna zależy od tkaniny i opcji";
  function isCenaOd(data) { return !!data && data.pokaz_cene === true && (data.cena_format === "od" || data.cena_format === "od_netto") && cenyOdblokowane(data._ceny || data.ceny); }
  // „od_netto" (Dario 30.11, ZAD 1130b3, Volo): tylko netto = najniższa cena wariantu; dopisek o tkaninie tylko gdy wariant ma wersje z tapicerką (`netto_tkanina`).
  var CENA_TK_NOTA = "cena zależy od konfiguracji i tkaniny";
  function isCenaOdNetto(data) { return isCenaOd(data) && data.cena_format === "od_netto"; }
  function odNettoLinia(net) { return '<span class="l">' + uiT("ceny.od", "od") + ' ' + odKwota(net) + ' ' + uiT("ceny.zl_netto", "zł netto") + ' /</span> <span class="l">' + odBrutto(net) + ' ' + uiT("ceny.zl_brutto", "zł brutto") + '</span>'; }  // Dario 03.12 wieczór: zawsze netto + brutto (ZASTĘPUJE „bez brutto” 1130b3)
  function tkNota() { return uiT("ceny.zalezy", CENA_TK_NOTA); }
  // Nagłówek karty = najtańszy wariant; dopisek, gdy którykolwiek wariant jest tapicerowany.
  function odNettoNaglowek(data) {
    var p = (data.warianty || []).map(function (x) { return lkPrice(data, x); }).filter(Boolean); if (!p.length) return "";
    var tk = p.some(function (x) { return x.tkanina; });
    return '<div class="pe-lk-price pe-lk-price--od"><div class="big">' + odNettoLinia(Math.min.apply(null, p.map(function (x) { return x.net; }))) + '</div>' + (tk ? '<small>' + tkNota() + '</small>' : '') + '</div>';
  }
  function odKafel(data, p) { return isCenaOdNetto(data) ? '<span class="pe-od">' + odNettoLinia(p.net) + (p.tkanina ? ' <span class="l">' + tkNota() + '</span>' : '') + '</span>' : odSpan(p.net); }
  // Opcje płatne aktywnego wariantu (z `ceny.opcje` / `_ceny.opcje`) w zakładce „Dane techniczne".
  function opcjePlatneHtml(data, v) {
    var C = isCenaOdNetto(data) && (data._ceny || data.ceny); if (!C || !C.opcje || !v) return "";
    var r = C.opcje.filter(function (o) { return (o.dotyczy || []).indexOf(v.kod) >= 0 && !cenaUkryta((o.druga || {})[v.kod]); });
    if (!r.length || !lkPrice(data, v)) return "";
    return '<div class="pe-vlabel pe-opcje-tyt">Opcje płatne (dopłata netto)</div><div class="pe-spec pe-opcje">' + r.map(function (o) {
      return '<div class="r"><div class="sk">' + esc(o.nazwa + (o.kod ? " (" + o.kod + ")" : "")) + '</div><div class="sv"><span class="pe-od"><span class="l">+' + odKwota(o.netto) + ' zł netto /</span> <span class="l">+' + odBrutto(o.netto) + ' zł brutto</span></span></div></div>';
    }).join("") + '</div>';
  }
  function odKwota(n) { return lkPl(n).replace(/,00$/, "").replace(/ /g, "\u00a0"); }
  function odBrutto(n) { return lkPl(Math.round(n * 123) / 100).replace(/ /g, "\u00a0"); }
  function odLinie(net) { return '<span class="l">od\u00a0' + odKwota(net) + '\u00a0zł\u00a0netto /</span> <span class="l">' + odBrutto(net) + '\u00a0zł\u00a0brutto</span>'; }
  function odSpan(net) { return '<span class="pe-od">' + odLinie(net) + '</span>'; }
  // Kafle grup „od": grupa = warianty[].klasa; cena = minimum netto w grupie (z danych, nie z tekstu); klik = najtańszy wariant grupy.
  function grupyOdHTML(data, cfg) {
    if (!isCenaOd(data) || (isCenaOdNetto(data) && !data.grupy_zdjecia)) return "";   // od_netto bez grupy_zdjecia (Volo): klasa wariantu to nie grupa modeli
    var g = [], by = {};
    (data.warianty || []).forEach(function (x, i) {
      var p = x.klasa && lkPrice(data, x); if (!p) return;
      var it = by[x.klasa]; if (!it) { it = by[x.klasa] = { nazwa: x.klasa, net: p.net, i: i }; g.push(it); }
      else if (p.net < it.net) { it.net = p.net; it.i = i; }
    });
    if (g.length < 2) return "";   // 1 grupa (np. Vancouver: wszystkie warianty tej samej klasy) = brak sensu, bez sekcji ze slugiem
    return '<section class="pe-grupy-od"><div class="pe-vlabel">Ceny grup elementów</div><div class="pe-grupy">' + g.map(function (it) {
      var img = data.grupy_zdjecia && data.grupy_zdjecia[it.nazwa];
      return '<button type="button" class="pe-grupa" data-i="' + it.i + '">' + (img ? '<img src="' + esc(cfg.imageBase + img) + '" alt="' + esc(data.kolekcja + " — " + it.nazwa) + '" loading="lazy" decoding="async">' : "") + '<b>' + esc(it.nazwa) + '</b>' + (isCenaOdNetto(data) ? '<span class="pe-od">' + odNettoLinia(it.net) + '</span>' : odSpan(it.net)) + '</button>';
    }).join("") + '</div><p class="pe-od-nota">' + (isCenaOdNetto(data) ? tkNota() : CENA_OD_NOTA) + '</p></section>';
  }
  function pricePanelHTML(data, v, opts) {
    if (!data || data.pokaz_cene !== true || !v) return "";
    var price = lkPrice(data, v, opts && opts.nogi, opts && opts.front, opts && opts.wersja);
    if (!price) return "";
    if (isCenaOdNetto(data)) return odNettoNaglowek(data) + negHTML(data, v, price.net);
    if (isCenaOd(data)) return '<div class="pe-lk-price pe-lk-price--od"><div class="big">' + odLinie(price.net) + '</div><small>' + CENA_OD_NOTA + '</small></div>' + negHTML(data, v, price.net);
    return '<div class="pe-lk-price pe-lk-price--flat">' + priceRowsHTML(price) + '</div>';
  }
  // „NEGOCJUJ CENĘ” układ A (Dario 03.12 wieczór): klik pod ceną rozwija 4 kafle — Zadzwoń (Dariusz, potem Beata) · WhatsApp · Messenger · E-mail.
  // Gotowy tekst (model, wariant, tkanina, cena) składany w chwili kliku (tkanina tylko gdy klient wybrał ją we wzorniku). Tylko karty z odblokowaną ceną „od”.
  var NEG_TEL = [["Dariusz", "506 147 435"], ["Beata", "504 120 777"]], NEG_WA = "48506147435", NEG_MSG = "https://m.me/dbconceptspace", NEG_MAIL = "dbmeble@dbmeble.pl";
  function negHTML(data, v, net) {
    if (net == null || !v) return "";
    var tn = tileName(v), war = (tn ? tn + " " : "") + (v.kod || v.nazwa || "");   // jak na kaflu: nazwa ludzka + kod
    var k = function (cls, href, t, s, ext) { return '<a class="pe-neg-k ' + cls + '" href="' + esc(href) + '"' + (ext ? ' target="_blank" rel="noopener"' : '') + '><b>' + t + '</b><span>' + s + '</span></a>'; };
    return '<div class="pe-neg" data-model="' + esc(data.kolekcja || "") + '" data-war="' + esc(war) + '">'
      + '<button type="button" class="pe-btn ghost pe-neg-btn" aria-expanded="false">' + esc(uiT("neg.btn", "Negocjuj cenę")) + '</button>'
      + '<div class="pe-neg-panel" hidden><p class="pe-neg-tyt">' + esc(uiT("neg.tyt", "Wybierz, jak wolisz się skontaktować — przygotujemy indywidualną ofertę.")) + '</p><div class="pe-neg-kafle">'
      + '<div class="pe-neg-k pe-neg-tel"><b>' + esc(uiT("neg.zadzwon", "Zadzwoń")) + '</b>' + NEG_TEL.map(function (t) { return '<a href="tel:+48' + t[1].replace(/ /g, "") + '">' + t[0] + ' ' + t[1].replace(/ /g, " ") + '</a>'; }).join("") + '</div>'
      + k("pe-neg-wa", "https://wa.me/" + NEG_WA, "WhatsApp", esc(uiT("neg.wa", "napisz wiadomość")), true)
      + k("pe-neg-msg", NEG_MSG, "Messenger", esc(uiT("neg.msg", "napisz na Facebooku")), true)
      + k("pe-neg-mail", "mailto:" + NEG_MAIL, esc(uiT("neg.mail", "E-mail")), NEG_MAIL, false)
      + '</div></div></div>';
  }
  // cena do wiadomosci = tekst widocznego panelu ceny (kwoty w HTML tylko w panelu - bramka 4b anty-wyciek)
  function negCena(box) { var p = box.previousElementSibling, b = p && p.querySelector(".big"); return b ? b.textContent.replace(/\s+/g, " ").trim() : ""; }
  function negTekst(box) {
    var tk = "";
    if (window.__peWzWybor) {
      var g = document.querySelector(".pe-wz-grp.active"), f = document.querySelector(".pe-wz-fab.active"), sw = [].filter.call(document.querySelectorAll(".pe-sw.active"), function (x) { return x.offsetParent !== null; })[0];
      tk = ((f ? f.textContent.trim() : "") + (sw ? " " + sw.textContent.trim() : "")).trim() + (g ? " (" + g.textContent.trim() + ")" : "");
    }
    return "Dzień dobry,\nproszę o indywidualną ofertę cenową:\n• Model: " + box.getAttribute("data-model") + " — " + box.getAttribute("data-war")
      + "\n• Tkanina: " + (tk || "do ustalenia") + "\n• Cena z karty: " + negCena(box) + "\n• Strona: " + location.host + location.pathname + "\n\nPozdrawiam";
  }
  if (typeof document !== "undefined" && !window.__peNegOn) {
    window.__peNegOn = 1;
    document.addEventListener("click", function (e) {
      var t = e.target && e.target.closest ? e.target : null; if (!t) return;
      if (t.closest(".pe-wz-grp, .pe-wz-fab, .pe-sw")) window.__peWzWybor = 1;
      var b = t.closest(".pe-neg-btn");
      if (b) { var p = b.nextElementSibling, open = p.hidden; p.hidden = !open; b.setAttribute("aria-expanded", open ? "true" : "false"); return; }
      var a = t.closest(".pe-neg-wa, .pe-neg-msg, .pe-neg-mail"); if (!a) return;
      var box = a.closest(".pe-neg"), txt = negTekst(box), m = box.getAttribute("data-model");
      if (a.classList.contains("pe-neg-wa")) a.href = "https://wa.me/" + NEG_WA + "?text=" + encodeURIComponent(txt);
      else if (a.classList.contains("pe-neg-msg")) a.href = NEG_MSG + "?text=" + encodeURIComponent(txt);
      else a.href = "mailto:" + NEG_MAIL + "?subject=" + encodeURIComponent("Negocjacja ceny — " + m + " " + box.getAttribute("data-war")) + "&body=" + encodeURIComponent(txt);
    });
  }
  function lkWys(v, nogi) { var w = v.wysokosc || {}; return (nogi && w["1940"]) ? w["1940"] : (w["1800"] || w[Object.keys(w).filter(function (k) { return k !== "domyslna"; })[0]] || {}); }
  // sylwetka SVG: kol kolumn × per skrytek; body=korpus, door=drzwi. SUM (skrytki brak) → 1 drzwi/kolumnę (pełna wysokość).
  function lkSilhouetteSVG(v, korpusHex, doorHex, nogi) {
    var kol = v.kolumny || 1, per = v.skrytki ? Math.max(1, Math.round(v.skrytki / kol)) : 1;
    var m = 8, cw = 44, cg = 8, H = 300, W = m * 2 + kol * cw + (kol - 1) * cg, top = 14, bh = H - 2 * top, idoor = 4, dh = (bh - (per - 1) * idoor) / per;
    var legH = nogi ? 22 : 0, totalH = H + legH;
    var s = '<svg class="pe-lk-svg" viewBox="0 0 ' + W + ' ' + totalH + '" width="' + Math.min(210, W) + '" height="' + Math.round(270 * totalH / H) + '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Schemat: ' + kol + ' kol. × ' + per + ' skrytek' + (nogi ? ' na nóżkach' : '') + '">';
    s += '<rect class="pe-lk-body" x="' + (m - 4) + '" y="6" width="' + (W - 2 * (m - 4)) + '" height="' + (H - 12) + '" rx="5" fill="' + korpusHex + '"/>';
    for (var c = 0; c < kol; c++) { var dx = m + c * (cw + cg) + 4; for (var dd = 0; dd < per; dd++) { var dy = top + dd * (dh + idoor);
      s += '<rect class="pe-lk-door" x="' + dx + '" y="' + dy + '" width="' + (cw - 8) + '" height="' + dh.toFixed(1) + '" rx="2" fill="' + doorHex + '" stroke="#00000055" stroke-width="1"/>';
      s += '<rect x="' + (dx + cw - 16) + '" y="' + (dy + dh / 2 - 1.5).toFixed(1) + '" width="6" height="3" rx="1.5" fill="#00000055"/>';
      s += '<rect x="' + (dx + 4) + '" y="' + (dy + 4) + '" width="' + (cw - 24) + '" height="2" rx="1" fill="#00000022"/>'; } }
    if (nogi) { var ly = H - 6, lw = 6; // wersja na nóżkach 1940 — sylwetka osobna od 1800
      s += '<rect x="' + (m - 4 + 8) + '" y="' + ly + '" width="' + lw + '" height="' + legH + '" rx="2" fill="' + korpusHex + '" stroke="#00000044"/>';
      s += '<rect x="' + (W - (m - 4) - 8 - lw) + '" y="' + ly + '" width="' + lw + '" height="' + legH + '" rx="2" fill="' + korpusHex + '" stroke="#00000044"/>'; }
    return s + '</svg>';
  }
  // galeria locker: render aktywnego wariantu pierwszy → pozostałe rendery → packshoty/aranżacje (data.galeria), każde z podpisem.
  function lkGallery(data, base, selIdx) {
    var out = [], seen = {};
    var vs = data.warianty || [];
    var order = []; if (vs[selIdx]) order.push(selIdx); vs.forEach(function (_, i) { if (i !== selIdx) order.push(i); });
    order.forEach(function (i) { var v = vs[i]; if (!v || !v.render) return; var src = lkImg(base, v.render); if (seen[src]) return; seen[src] = 1;
      out.push({ src: src, podpis: (v.kod_katalogowy || v.nazwa || "").replace(/\s*W$/, "") + " · render producenta" }); });
    (data.galeria || []).forEach(function (g) { if (!g.plik) return; var src = lkImg(base, g.plik); if (seen[src]) return; seen[src] = 1;
      out.push({ src: src, podpis: g.podpis || "" }); });
    return out;
  }
  // GALERIA (poprawka Dario 14.09): układ jak Aske — DUŻY hero + kolumna miniatur z przewijaniem obok
  // (pion na desktopie, pasek poziomy na mobile). Aktywny wariant pierwszy. Podpis pod hero + tooltip na miniaturze.
  // To NIE druga siatka 28 kafli — siatką są tylko kafle wariantów.
  function lkGalleryHTML(data, base, selIdx) {
    var g = lkGallery(data, base, selIdx), first = g[0] || { src: "", podpis: "" };
    var thumbs = g.map(function (it, k) { return '<button class="pe-lk-thumb' + (k === 0 ? " on" : "") + '" data-src="' + esc(it.src) + '" data-cap="' + esc(it.podpis) + '" title="' + esc(it.podpis) + '"><img src="' + esc(it.src) + '" loading="lazy" alt="' + esc(it.podpis) + '"></button>'; }).join("");
    return '<div class="pe-lk-gwrap"><div class="pe-lk-thumbs">' + thumbs + '</div>'
      + '<div class="pe-lk-hero"><img class="pe-lk-heroimg" src="' + esc(first.src) + '" alt="' + esc(first.podpis) + '"><span class="pe-lk-herocap">' + esc(first.podpis) + '</span></div></div>';
  }
  function lkTilesHTML(data, base, selIdx) {
    return (data.warianty || []).map(function (v, i) {
      var th = lkImg(base, v.render || v.miniatura); var lbl = (v.kod_katalogowy || v.nazwa || "").replace(/^SUS\s+/, "").replace(/^SUM\s+/, "").replace(/\s*W$/, "");
      return '<button class="pe-lk-tile' + (i === selIdx ? " sel" : "") + '" data-i="' + i + '"><span class="pe-lk-tile-th">' + (th ? '<img src="' + esc(th) + '" loading="lazy" alt="' + esc(v.kod_katalogowy || "") + '">' : "") + '</span><b>' + esc(lbl) + "</b></button>";
    }).join("");
  }
  function lkVarRender(v, nogi) { var w = v.wysokosc || {}; return (nogi && w["1940"] && w["1940"].render) ? w["1940"].render : (v.render || v.miniatura); }
  // placeholder-guard (kanon KROK 7 / Dario 15.09): pole „na_zapytanie"/puste = wartość, której NIE ma → wiersz ukryty.
  function lkVal(x) { if (x == null) return ""; var s = String(x).trim(); return /^(na[_ ]?zapytanie|do[_ ]?uzupelnienia|brak|[-–—])$/i.test(s) ? "" : s; }
  function lkPanelHTML(data, base, selIdx, nogi, front, wersja) {
    var v = data.warianty[selIdx], w = lkWys(v, nogi);
    var wym = lkVal(w.wymiary || (v.specyfikacja && v.specyfikacja.wymiary_mm && v.specyfikacja.wymiary_mm.wartosc)).replace(/\s*mm$/, "").replace(/x/gi, " × ").replace(/×/g, " × ").replace(/\s{2,}/g, " ").trim();
    var waga = lkVal(w.waga || (v.specyfikacja && v.specyfikacja.waga_kg && v.specyfikacja.waga_kg.wartosc)).replace(/\s*kg$/i, "");
    var has1940 = !!(v.wysokosc && v.wysokosc["1940"]);
    var price = lkPrice(data, v, nogi, front, wersja);
    // A.10 (Dario 24.09): toggle Wysokość TYLKO gdy istnieje wariant 1940 (nóżki jako opcja tej samej karty).
    // Gdy nóżki są OSOBNYMI MODELAMI (brak wysokosc.1940) — brak toggle (zero wyszarzonego „1940"), jak A.9.
    var toggles = has1940 ? ('<div class="pe-lk-opt">Wysokość</div><div class="pe-lk-seg">'
      + '<button data-h="1800" class="' + (!nogi ? "sel" : "") + '">1800 mm</button>'
      + '<button data-h="1940" class="' + (nogi ? "sel" : "") + '">1940 — na nóżkach</button></div>') : "";
    // A.10: WERSJA ST/LX (grubość blachy) — osobny przełącznik z ceną per wersja. TYLKO gdy karta ma cenę LX.
    // Etykiety z kontraktu danych `_ceny.wersje = {st, lx}` (np. „ST · 0,8 mm" / „LX · 1,0 mm"); fallback generyczny.
    if (price && price.netLx != null) {
      var _W = (data._ceny && data._ceny.wersje) || {};
      var _st = _W.st, _lx = _W.lx;
      var _labSt = (_st && _st.label) || (typeof _st === "string" ? _st : "") || "Standard";
      var _labLx = (_lx && _lx.label) || (typeof _lx === "string" ? _lx : "") || "Wzmocniona (LX)";
      var _opisSt = _st && _st.opis, _opisLx = _lx && _lx.opis;
      // P6 (Dario 24.09): przełącznik wersji renderuje się TYLKO gdy OBIE wersje mają opis (z danych karty, T6 dostarcza).
      // Brak opisu = brak przełącznika (gate_widok: oś wersji bez opisu = HARD). Pod przełącznikiem — opis WYBRANEJ wersji.
      if (_opisSt && String(_opisSt).trim() && _opisLx && String(_opisLx).trim()) {
        var _opisSel = wersja === "lx" ? _opisLx : _opisSt;
        toggles += '<div class="pe-lk-opt">Wersja</div><div class="pe-lk-seg pe-lk-werseg">'
          + '<button data-wer="st" class="' + (wersja === "lx" ? "" : "sel") + '">' + esc(_labSt) + '</button>'
          + '<button data-wer="lx" class="' + (wersja === "lx" ? "sel" : "") + '">' + esc(_labLx) + '</button></div>'
          + '<p class="pe-lk-wer-opis" style="margin:6px 0 0;opacity:.8;font-size:.9em">' + esc(_opisSel) + '</p>';
      }
    }
    // CENY (Dario 21.09): wspolny panel (pricePanelHTML) — locker i nie-locker identycznie; bez rabatu. Wersja ST/LX wyzej w toggles.
    var priceBox = pricePanelHTML(data, v, { nogi: nogi, front: front, wersja: wersja });
    return '<div class="pe-lk-pth"><img src="' + esc(lkImg(base, lkVarRender(v, nogi))) + '" alt=""></div>'
      + '<h3 class="pe-lk-pname">' + esc((v.kod_katalogowy || v.nazwa || "").replace(/\s*W$/, "")) + (nogi ? " · na nóżkach" : "") + "</h3>"
      + '<div class="pe-lk-specs">'
      + (wym ? '<div class="s"><span>Wymiary (wys×szer×gł)</span><b>' + esc(wym) + " mm</b></div>" : "")
      + (waga ? '<div class="s"><span>Waga</span><b>' + esc(waga) + " kg</b></div>" : "")
      + (v.skrytki ? '<div class="s"><span>Skrytki</span><b>' + v.skrytki + "</b></div>" : "")
      + "</div>" + toggles + priceBox
      + (function () { var _tt = terminText(data), _g = warrantyText(data); var _tR = _tt ? '<div class="row"><span class="k">Termin</span><span>' + esc(_tt) + "</span></div>" : ""; var _gR = _g ? '<div class="row"><span class="k">Gwarancja</span><span>' + esc(_g) + "</span></div>" : ""; return (_tR || _gR) ? '<div class="pe-meta">' + _tR + _gR + "</div>" : ""; })()   // ZAD4: termin/gwarancja w panelu lockera (LUKA — locker był bez terminu)
      + '<a class="pe-btn primary pe-lk-cta" href="#kontakt">Zapytaj o wycenę</a>';   // JEDEN przycisk (poprawka Dario 15.09)
  }
  // Wymiary (poprawka Dario 15.09): rysunek z KARTY KATALOGOWEJ producenta 1:1 (zamknięta+otwarta, `rysunek_katalogowy` od T6)
  // + tabela 4-wiersz (Oznaczenie · Kod · Wymiary · Wyposażenie) z danych wariantu. Sylwetka SVG i overlay PRECZ (sylwetka tylko we wzorniku).
  // P6 (SUM-piksel 22.09): Wymiary = TABELA WSZYSTKICH wariantow rodziny + rysunek katalogowy per wiersz (uklad jak karty MDD/wymiaryCards). Wybrany wyzej wariant = wiersz podswietlony. Bylo: tylko wariant wybrany.
  function lkWymiaryHTML(data, base, selIdx, nogi, st) {
    // P2 (Dario 24.09): Wymiary = GALERIA KART z przewijakiem (wzor MDD/wymiaryCards), nie tabela.
    // ZAD16d (Dario 28.10, ODWOŁUJE korektę BETI „1 kafel = 1 UNIKALNY rysunek" z ZAD16c v3): 1 KAFEL = 1 WARIANT.
    // Każdy wariant karty = osobny kafel (także gdy kilka wariantów dzieli ten sam rysunek katalogowy — wtedy ten sam obraz, osobny kafel, własny podpis).
    // Podpis kafla = 1 linia: oznaczenie · kod · wymiary (wys×szer×gł) — 1:1 z tabeli karty. Wymiary bazowe (nogi=false) = podpis stabilny.
    // Obraz kafla = render/rysunek BEZ wtopionego tekstu (zasada 36); etykiety (legenda) przez i18n, wartości z karty. `pe-lk-wymrys` zostaje (lightbox bindWymRys).
    var vs = data.warianty || [], order = [], grp = {};
    vs.forEach(function (v, i) {
      var w = lkWys(v, false);
      var wym = lkVal(w.wymiary || (v.specyfikacja && v.specyfikacja.wymiary_mm && v.specyfikacja.wymiary_mm.wartosc)).replace(/\s*mm$/, "").replace(/x/gi, " × ").replace(/×/g, " × ").replace(/\s{2,}/g, " ").trim();
      var ozn = (v.kod_katalogowy || v.nazwa || v.kod || "");
      var kod = lkVal(v.kod);
      var kat = lkImg(base, v.rysunek_katalogowy || v.rysunek_wymiarowy);
      if (!wym && !kat) return;   // wariant bez wymiaru i rysunku -> pomijamy (zero „na zapytanie")
      var key = "__v" + i;   // 1 kafel = 1 wariant (dedup po src rysunku ODWOŁANY — Dario 28.10). caps = dokładnie 1 wpis/kafel.
      grp[key] = { kat: kat, vi: i, sel: (i === selIdx), caps: [{ ozn: ozn, kod: kod, wym: wym }] }; order.push(key);
    });
    function capText(e) { return e.caps.map(function (c) { return [c.ozn, c.kod, c.wym ? c.wym + " mm" : ""].filter(Boolean).join(" · "); }).join("   /   "); }
    var tiles = order.map(function (key) {
      var e = grp[key];
      var cov = e.kat ? '<div class="pe-wymtile-cov"><img class="pe-wymtile-thumb pe-lk-wymrys pe-zoomable" src="' + e.kat + '" data-vi="' + e.vi + '" data-cap="' + esc(capText(e)) + '" alt="Rysunek wymiarowy ' + esc(e.caps[0].ozn) + '" loading="lazy"></div>' : "";
      var lines = e.caps.map(function (c) { return '<small class="pe-wymtile-dim"><b>' + esc(c.ozn) + '</b>' + (c.kod ? ' · <span class="pe-wymtile-kod">' + esc(c.kod) + '</span>' : '') + (c.wym ? ' · ' + esc(c.wym) + ' mm' : '') + '</small>'; }).join("");
      return '<div class="pe-wymtile' + (e.sel ? " sel" : "") + '">' + cov + '<div class="pe-wymtile-b">' + lines + '</div></div>';
    }).join("");
    if (!tiles) return "";
    // ZAD16e (Dario 29.10): bez scrolla wewnętrznego — siatka rośnie naturalnie, zero afordancji „przewiń" (hint/fade usunięte z CSS).
    var legend = '<div class="pe-wymlegend"><span data-i18n="wym.col.ozn">Oznaczenie</span> · <span data-i18n="wym.col.kod">Kod</span> · <span data-i18n="wym.col.wym">Wymiary</span> <small>(wys × szer × gł)</small></div>';
    return '<div class="pe-wymwrap">' + legend + '<div class="pe-wymtiles">' + tiles + "</div></div>";
  }
  // próbki (poprawka Dario 15.09): grafika próbki + KOD RAL pod spodem. Bez zdania „RAL · nazwa" nad rzędem.
  // Dario 22.09 (korekta #2): próbka = grafika PNG z wzornika (RAL_<kod>.png), nie kwadrat CSS. Fallback hex gdy brak pliku.
  // ZAD16 Z1 (BETI 26.10, piksel Dario): próbka RAL = KAFEL CSS z HEX (RAL_HEX ⟵ dane/_gates/ral-classic.json), ZERO <img>.
  // RAL = norma → wyjątek od zakazu kafla CSS z 13.10 (wyjątek dotyczy WYŁĄCZNIE palety RAL korpus/drzwi lockera). Pole img/plik w danych IGNOROWANE.
  function lkSwatchesHTML(probki, cur, base) {
    return (probki || []).map(function (p) {
      var hex = p.hex || RAL_HEX[p.ral] || "#999";
      return '<button class="pe-lk-sw' + (p.ral === cur ? " sel" : "") + '" data-ral="' + esc(p.ral) + '" title="' + esc(lkRalName(p.ral) + (p.nazwa ? " · " + p.nazwa : "")) + '"><span class="pe-lk-sw-c" style="background:' + esc(hex) + '"></span><span class="pe-lk-sw-code">RAL ' + esc(p.ral) + (p.nazwa ? " · " + esc(p.nazwa) : "") + '</span></button>';
    }).join("");  /* ZAD10 v2: pelny podpis „RAL 9010 · biały" (nazwa 1:1 z palety) */
  }
  function lkDekorHTML(dekory, cur, base) {
    return (dekory || []).map(function (d) { var hex = d.hex || DEKOR_HEX[d.code] || "#8a5a2b"; var di = d.img; if (di && base && !/^(https?:|data:|\/|\.\.?\/)/.test(di)) di = base + di; var bg = di ? "background-image:url(" + di + ");background-size:cover" : "background:" + hex; return '<button class="pe-lk-sw pe-lk-dekor' + (d.code === cur ? " sel" : "") + '" data-code="' + esc(d.code) + '" title="' + esc((d.nazwa || "") + " (" + d.code + ")") + '"><span class="pe-lk-sw-c" style="' + bg + '"></span><span class="pe-lk-sw-code">' + esc(d.code) + '</span></button>'; }).join("");
  }
  function lkDoorHex(data, st) {
    st = st || {}; var lamAx = lkAxis(data, "front_laminowany");
    var dekor = lamAx && ((lamAx.dekory || []).filter(function (d) { return d.code === st.drzwiLam; })[0] || (lamAx.dekory || [])[0]);
    return (st.front === "lam" && dekor) ? (dekor.hex || DEKOR_HEX[dekor.code] || "#8a5a2b") : (RAL_HEX[st.drzwi] || "#C7C9C7");
  }
  function lkColorFig(data, st) { var v = data.warianty[st.sel]; return lkSilhouetteSVG(v, RAL_HEX[st.korpus] || "#C7C9C7", lkDoorHex(data, st), st.nogi); }
  function lkKorpusRowHTML(data, base, st) { var ax = lkAxis(data, "kolor_korpusu"); return '<div class="pe-lk-wz-row"><div class="pe-lk-wz-h">Kolor korpusu</div><div class="pe-lk-swrow" data-os="korpus">' + lkSwatchesHTML(ax && ax.probki, st.korpus, base) + "</div></div>"; }
  function lkDrzwiRowHTML(data, base, st) { var dax = lkAxis(data, "kolor_drzwi"), lamAx = lkAxis(data, "front_laminowany"); if (!dax && !lamAx) return "";   /* ZAD4 (zgłoszenie T4): brak osi drzwi (mkb/msus/wzd) → bez pustego nagłówka „Kolor drzwi" (jak lkFrontRowHTML l.862) */ var picker = (st.front === "lam" && lamAx) ? lkDekorHTML(lamAx.dekory, st.drzwiLam, base) : lkSwatchesHTML(dax && dax.probki, st.drzwi, base); return '<div class="pe-lk-wz-row"><div class="pe-lk-wz-h">Kolor drzwi</div><div class="pe-lk-swrow" data-os="drzwi">' + picker + "</div></div>"; }
  // FRONT = pole wyboru widoczne w konfiguratorze (poprawka Dario 15.09): stalowy (RAL) / laminat.
  // A.9 (Dario 24.09): wiersz „Front drzwi: stalowy/laminat" TYLKO gdy karta ma os front_laminowany. Nasze karty jej nie maja -> wiersz sie nie renderuje (zero wyszarzonego „laminat"). Bez osi front zawsze stalowy (RAL).
  function lkFrontRowHTML(data, st) { var lamAx = lkAxis(data, "front_laminowany"); if (!lamAx) return ""; return '<div class="pe-lk-wz-row"><div class="pe-lk-wz-h">Front drzwi</div><div class="pe-lk-seg pe-lk-frontseg">' + '<button data-f="stal" class="' + (st.front === "stal" ? "sel" : "") + '">stalowy (RAL)</button>' + '<button data-f="lam" class="' + (st.front === "lam" ? "sel" : "") + '">laminat</button></div></div>'; }
  // KONFIGURATOR (górny, pod hero, PRZED opisem): warianty + front + kolory + sylwetka. Jedno źródło stanu ze wzornikiem w zakładce.
  function lkConfigHTML(data, base, st) {
    return '<section class="pe-lk-config" id="konfigurator"><div class="pe-vlabel">Wybierz kolory</div>'
      + '<div class="pe-lk-wz pe-lk-wz--cfg"><div class="pe-lk-wz-fig"><div class="pe-lk-box">' + lkColorFig(data, st) + "</div></div>"
      + '<div class="pe-lk-wz-ctrl">' + lkFrontRowHTML(data, st) + lkKorpusRowHTML(data, base, st) + lkDrzwiRowHTML(data, base, st) + "</div></div></section>";
  }
  // Wzornik w zakładce = ten sam mechanizm (kolory + sylwetka), bez tiles/front (są w konfiguratorze). Bez not mechaniki.
  function lkWzornikHTML(data, base, st) {
    return '<div class="pe-lk-wz"><div class="pe-lk-wz-fig"><div class="pe-lk-box">' + lkColorFig(data, st) + "</div></div>"
      + '<div class="pe-lk-wz-ctrl">' + lkKorpusRowHTML(data, base, st) + lkDrzwiRowHTML(data, base, st) + "</div></div>";
  }
  // A.12 (Dario 24.09): szafa Malow — akcesoria z PACKSHOTEM + KODEM per pozycja (nie sama lista nazw).
  // Gdy dane maja {nazwa,kod,packshot|img} -> siatka kafli z obrazem i kodem; inaczej fallback lista nazw (gate_widok flaguje dla szafa Malow).
  // KAFEL AKCESORIUM (T2 25.09, dane T6): nazwa + kod + wymiary(z jednostka) + „Pasuje do:" (dedykowane_do)
  // + cena netto/brutto TYM SAMYM komponentem co wariant (priceRowsHTML) — TYLKO producent=Malow i cena w danych (R2 pilnuje reszty).
  // Brak pola = pod-element sie NIE renderuje (bez zaslepki). Brak obrazu = kafel bez pustej ramki (klasa --noimg).
  function accNetto(x) { var n = (x.cena_netto != null) ? x.cena_netto : (x.netto != null ? x.netto : (x.ceny && x.ceny.netto != null ? x.ceny.netto : null)); return (typeof n === "number" && isFinite(n)) ? n : null; }
  function accWym(x) { var w = (x.wymiary != null && x.wymiary !== "") ? x.wymiary : (x.wymiary_mm != null ? x.wymiary_mm : null); if (w == null || String(w).trim() === "") return ""; var t = String(w).trim(); if (/^[\d\s x×.,\-]+$/.test(t) && !/(mm|cm|\bm\b)/i.test(t)) t += " mm"; return '<small class="pe-lk-akc-wym">' + esc(t) + "</small>"; }
  function accDed(x) { var d = x.dedykowane_do; if (d == null) return ""; var s = (Array.isArray(d) ? d.filter(Boolean).join(", ") : String(d)).trim(); return s ? '<small class="pe-lk-akc-ded">' + esc(uiT("lk.pasuje_do", "Pasuje do: ")) + esc(s) + "</small>" : ""; }
  function lkAkcesoriaHTML(data, base) {
    var a = data.akcesoria_dodatkowe || [];
    if (!a.length) return "";
    var isMalow = String(data.producent || "").trim().toLowerCase() === "malow";
    var accPrice = function (x) { return ""; };   // KANON par.4 + BETI 28.09: akcesoria BEZ ceny (kafel = produkt+kod+wymiary+"Dedykowane do"). accNetto/isMalow zachowane niżej na wypadek decyzji Dario o przywróceniu cen akcesoriów.
    var rich = a.some(function (x) { return x && typeof x === "object" && x.kod; });
    if (rich) {
      var kafle = a.map(function (x) {
        if (typeof x === "string") return '<li class="pe-lk-akc-item pe-lk-akc-item--txt">' + esc(x) + "</li>";
        var img = x.packshot || x.img; if (img && base && !/^(https?:|data:|\/|\.\.?\/)/.test(img)) img = base + img;
        var pic = img ? '<span class="pe-lk-akc-pic"><img src="' + esc(img) + '" alt="' + esc(x.nazwa || "") + '" loading="lazy"></span>' : "";
        var kod = x.kod ? '<small class="pe-lk-akc-kod">' + esc(x.kod) + "</small>" : "";
        var meta = accWym(x) + accDed(x);
        return '<li class="pe-lk-akc-item' + (img ? "" : " pe-lk-akc-item--noimg") + '">' + pic + '<span class="pe-lk-akc-t"><b>' + esc(x.nazwa || "") + "</b>" + kod + meta + accPrice(x) + "</span></li>";
      }).join("");
      return '<div class="pe-lk-akc"><div class="pe-lk-akc-grp"><h4>' + esc(uiT("lk.akc_dodatkowe", "Akcesoria dodatkowe")) + '</h4><ul class="pe-lk-akc-grid">' + kafle + "</ul></div></div>";
    }
    return '<div class="pe-lk-akc"><div class="pe-lk-akc-grp"><h4>' + esc(uiT("lk.akc_dodatkowe", "Akcesoria dodatkowe")) + '</h4><ul>' + a.map(function (x) { return "<li>" + esc(typeof x === "string" ? x : (x.nazwa || "")) + "</li>"; }).join("") + "</ul></div></div>";
  }

  function lkDefaultState(data) {
    var korpusAx = lkAxis(data, "kolor_korpusu"), drzwiAx = lkAxis(data, "kolor_drzwi"), lamAx = lkAxis(data, "front_laminowany");
    return { sel: defVarIdx(data), nogi: false, front: "stal", wersja: "st",
      korpus: (korpusAx && korpusAx.domyslny) || "7035", drzwi: (drzwiAx && drzwiAx.domyslny) || "7035",
      drzwiLam: (lamAx && (lamAx.dekory || [])[0] && lamAx.dekory[0].code) || "" };
  }
  function lkCechyHTML(data) {
    var c = data.cechy_kolekcji || [];
    var items = c.map(function (x) {
      if (typeof x === "string") return "<li>" + esc(x) + "</li>";
      if (x && (x.tytul || x.tekst)) { var wide = (x.tekst || "").length > 80 ? " pe-lk-cecha-wide" : ""; return '<li class="' + wide.trim() + '"><b>' + esc(x.tytul || "") + "</b>" + (x.tekst ? " — " + esc(x.tekst) : "") + "</li>"; }   // P5 (SUM-piksel 22.09): dluga cecha = pelna szerokosc (grid-column 1/-1), nie waski slupek
      return "";
    }).join("");
    // Zastrzeżenie producenta (poprawka Dario 15.09) — jedno zdanie małym drukiem w Cechach (nie przy wzorniku).
    var zastrz = data.zastrzezenie || (data.producent === "Malow" ? "Wymiary z tolerancją ±5 mm. Tabela kolorów poglądowa — rzeczywiste odcienie mogą się nieznacznie różnić; próbki na życzenie." : "");
    var zHtml = zastrz ? '<p class="pe-lk-zastrz">' + esc(zastrz) + "</p>" : "";
    return (items ? '<ul class="pe-lk-cechy">' + items + "</ul>" : "") + zHtml;   // Dario 21.09: brak cech -> pusto (był „Szczegóły — na zapytanie")
  }
  function lkFaqHTML(data) {
    var list = (data.faq || []).map(function (f) { return Array.isArray(f) ? { pytanie: f[0], odpowiedz: f[1] } : f; });
    return faqHtml(list);
  }
  function renderLockerBody(data, cfg, site) {
    cfg = Object.assign({ gallery: "A", tabs: "tabs", bg: "depth", imageBase: "../images/", fileBase: "../files/" }, cfg || {});
    site = mergeSite(data, site);
    var base = cfg.imageBase, st = lkDefaultState(data), v = data.warianty[st.sel];
    var oneVar = (data.warianty || []).length <= 1;   // kanon 24.09: 1 wariant = info, NIE selektor modeli
    var _cap = function (s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; };
    var _pkSlugL = (data.kategoria && data.kategoria.podkategoria_slug) || "";
    var _nkSlugL = (data.kategoria && data.kategoria.kategoria_slug) || ((data.kategoria && data.kategoria.nazwa_kategorii === data.kategoria.podkategoria_nazwa) ? _pkSlugL : "");
    var _catTL = function (slug, fb) { return slug ? uiT("cat." + slug, fb != null ? fb : "") : fb; };
    var bcPath = [uiT("bc.producenci", "Producenci"), _cap(data.producent), _catTL(_nkSlugL, data.kategoria.nazwa_kategorii), _catTL(_pkSlugL, data.kategoria.podkategoria_nazwa || data.kolekcja)]
      .filter(Boolean).map(function (s) { return String(s).trim(); }).filter(Boolean)
      .reduce(function (acc, x) { return (acc.length && acc[acc.length - 1].toLowerCase() === x.toLowerCase()) ? acc : (acc.push(x), acc); }, []);   // A.5.3: drop puste + kolejne duplikaty
    var opis = (data.opis_nadrzedny || (data._panel && data._panel.opis_nadrzedny) || "").trim();
    var opisHtml = opis ? opis.split(/\n\n+/).map(function (p) { return "<p>" + esc(p).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>") + "</p>"; }).join("") : "";
    var banner = data.podglad ? '<div class="pe-lk-banner">PODGLĄD LOKALNY — <b>' + esc((data.badge || data.producent) + " " + (data.h1 || "")) + '</b> · treść BETI 1:1 · <b>ceny lokalnie, na żywo po akceptacji karty.</b></div>' : "";
    var tabs = [
      { id: "cechy", label: uiT("tab.cechy", "Cechy kolekcji"), html: lkCechyHTML(data) },
      { id: "dane", label: uiT("tab.dane", "Dane techniczne"), html: safe("Dane techniczne", function () { return daneTechniczneHtml(data); }) },
      { id: "wymiary", label: uiT("tab.wymiary", "Wymiary"), html: lkWymiaryHTML(data, base, st.sel, st.nogi, st) },
      { id: "wzornik", label: uiT("tab.wzornik", "Wzornik"), html: lkWzornikHTML(data, base, st) }
    ];
    var akc = lkAkcesoriaHTML(data, base); if (akc) tabs.push({ id: "akcesoria", label: uiT("tab.akcesoria", "Akcesoria"), html: akc });
    if (data.materialy && data.materialy.length) tabs.push({ id: "materialy", label: uiT("tab.materialy", "Materiały do pobrania"), html: safe("Materiały", function () { return matHtml(data.materialy, cfg.fileBase, base); }) });   // FIX T2 21.09: locker mial brak zakladki materialow (wzornik PDF/DTR nie mialy gdzie wejsc) — jak archetyp podstawowy l.430
    if ((data.faq || []).length) tabs.push({ id: "faq", label: uiT("tab.faq", "FAQ"), html: lkFaqHTML(data) });
    tabs = tabs.filter(function (t) { return t.html && String(t.html).trim(); });   // Dario 21.09: pusta zakładka (cechy/wymiary bez danych) nie wchodzi
    var nav = tabs.map(function (t, i) { return '<button class="pe-tabbtn ' + (i === 0 ? "active" : "") + '" data-tab="' + t.id + '">' + esc(t.label) + "</button>"; }).join("");
    var panels = tabs.map(function (t, i) { return '<div class="pe-panel ' + (i === 0 ? "active" : "") + '" data-tab="' + t.id + '">' + t.html + "</div>"; }).join("");
    return '<div class="pe pe-locker" data-bg="' + esc(cfg.bg) + '">'
      + '<div class="pe-bg" aria-hidden="true"></div>'
      + '<div class="pe-wrap">' + banner
      + '<div class="pe-bc pe-lk-bc">' + bcPath.map(function (x, i) { return i === bcPath.length - 1 ? '<span class="cur">' + esc(x) + "</span>" : "<span>" + esc(x) + "</span><span>›</span>"; }).join("") + "</div>"
      + '<section class="pe-top pe-lk-top">'
      + '<div class="pe-lk-main">'
      + '<div class="pe-lk-gallery">' + lkGalleryHTML(data, base, st.sel) + "</div>"
      + '<div class="pe-info pe-lk-info">'
      + '<span class="pe-lk-badge">' + esc(data.badge || data.producent) + "</span>"
      + '<h1 class="pe-h1">' + esc(h1Name(data, v)) + "</h1>"
      + ((v.lead || data.lead) ? '<p class="pe-lk-lead">' + esc(v.lead || data.lead) + "</p>" : "")   // A.11: lead wariantu, fallback lead karty (spójne z redrawInfo l.764)
      + (oneVar ? "" : '<div class="pe-lk-selbar"><div class="pe-vlabel">Wybierz model (' + (data.warianty || []).length + ')</div><div class="pe-lk-tiles pe-lk-tiles--top">' + lkTilesHTML(data, base, st.sel) + "</div></div>")
      + "</div>"
      + "</div>"
      + '<aside class="pe-panel-side pe-lk-panel" id="kontakt">' + lkPanelHTML(data, base, st.sel, st.nogi, st.front, st.wersja) + "</aside>"
      + "</section>"
      /* ZAD10 v2 (BETI 26.10): usunieto blok „Wybierz kolory" (lkConfigHTML) nad zakladkami — JEDEN wzornik = zakladka Wzornik (lkWzornikHTML ma podglad korpus/drzwi + kolory; bindWz niezalezny od bindConfig). */
      + (opisHtml ? '<section class="pe-lead-band"><div class="pe-lead-band-inner">' + opisHtml + "</div></section>" : "")
      + '<section class="pe-tabs" id="sec-szczegoly"><div class="pe-tabs-inner"><div class="pe-tabnav">' + nav + '</div><div class="pe-panels">' + panels + "</div></div></section>"
      + '</div>'
      + '<div class="pe-lb"><button class="x">✕</button><button class="a prev">‹</button><img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="><button class="a next">›</button><span class="c"></span></div>'
      + "</div>";
  }

/* ---------------- MOUNT LOCKER (przeglądarka) ---------------- */
  function mountLocker(root, data, cfg, site) {
    cfg = Object.assign({ gallery: "A", tabs: "tabs", bg: "depth", imageBase: "../images/", fileBase: "../files/" }, cfg || {});
    uiSet(cfg);   // i18n F4: UI-stringi jezyka (locker mount-only path)
    site = mergeSite(data, site);
    try { root.innerHTML = renderLockerBody(data, cfg, site); } catch (e) { root.innerHTML = '<div class="pe-placeholder" style="margin:80px auto;max-width:600px">Nie udało się wyświetlić produktu.</div>'; return; }
    var pe = root.querySelector(".pe"), base = cfg.imageBase, st = lkDefaultState(data);
    injectHead(data, data.warianty[st.sel], site);
    var lb = pe.querySelector(".pe-lb"), lbImg = lb.querySelector("img"), lbC = lb.querySelector(".c");
    var lbList = [], lbIdx = 0;
    // ZAD16 Z2: licznik „n / N" + podpis (wspólny lightbox galeria/rysunki Wymiary).
    function lbShow() { var it = lbList[lbIdx] || {}; if (it.src) lbImg.src = it.src; var n = lbList.length; lbC.textContent = (n > 1 ? (lbIdx + 1) + " / " + n : "") + (it.cap ? ((n > 1 ? " · " : "") + it.cap) : ""); }
    function lbStep(d) { if (lbList.length > 1) { lbIdx = (lbIdx + d + lbList.length) % lbList.length; lbShow(); } }
    function openLb(list, idx) { lbList = list || []; lbIdx = idx || 0; lb.classList.toggle("lb-single", lbList.length <= 1); lbShow(); lb.classList.add("open"); }
    lb.querySelector(".x").onclick = function () { lb.classList.remove("open"); };
    lb.onclick = function (e) { if (e.target === lb) lb.classList.remove("open"); };
    lb.querySelector(".a.prev").onclick = function (e) { e.stopPropagation(); lbStep(-1); };
    lb.querySelector(".a.next").onclick = function (e) { e.stopPropagation(); lbStep(1); };
    document.addEventListener("keydown", function (e) { if (!lb.classList.contains("open")) return; if (e.key === "Escape") lb.classList.remove("open"); else if (e.key === "ArrowLeft") lbStep(-1); else if (e.key === "ArrowRight") lbStep(1); });   // ZAD16 Z2: klawisze ←/→/Esc
    // ZAD16 Z2: swipe mobile (próg 40 px)
    var _tsx = null;
    lb.addEventListener("touchstart", function (e) { _tsx = e.changedTouches[0].clientX; }, { passive: true });
    lb.addEventListener("touchend", function (e) { if (_tsx == null) return; var dx = e.changedTouches[0].clientX - _tsx; if (Math.abs(dx) > 40) lbStep(dx < 0 ? 1 : -1); _tsx = null; }, { passive: true });

    function galObjs() { return lkGallery(data, base, st.sel); }
    function redrawGallery() { pe.querySelector(".pe-lk-gallery").innerHTML = lkGalleryHTML(data, base, st.sel); bindGallery(); }
    function redrawPanel() { pe.querySelector(".pe-lk-panel").innerHTML = lkPanelHTML(data, base, st.sel, st.nogi, st.front, st.wersja); bindPanel(); }
    function redrawConfig() { var c = pe.querySelector("#konfigurator"); if (c) c.outerHTML = lkConfigHTML(data, base, st); bindConfig(); }
    function redrawTab(id, html) { var p = pe.querySelector('.pe-panel[data-tab="' + id + '"]'); if (p) p.innerHTML = html; }
    function redrawWymiary() { redrawTab("wymiary", lkWymiaryHTML(data, base, st.sel, st.nogi, st)); bindWymRys(); }
    function redrawWzornik() { redrawTab("wzornik", lkWzornikHTML(data, base, st)); bindWz(); }
    // P4 (SUM-piksel 22.09): przelaczenie modelu odswieza tez H1 + lead (bylo: staly tytul mimo wyboru innego wariantu)
    function redrawInfo() { var vv = data.warianty[st.sel]; var h = pe.querySelector(".pe-h1"); if (h) h.textContent = h1Name(data, vv); var ld = pe.querySelector(".pe-lk-lead"); if (ld) { var lt = (vv.lead || data.lead || "").trim(); if (lt) ld.textContent = lt; } }
    // jedno źródło stanu: zmiana koloru/frontu → sylwetka + próbki + Wymiary spójne w konfiguratorze i w zakładce Wzornik
    function syncColors() { redrawConfig(); redrawWzornik(); redrawWymiary(); }

    function bindGallery() {
      var g = galObjs();
      pe.querySelectorAll(".pe-lk-thumb").forEach(function (c, i) {
        c.onclick = function () { var hero = pe.querySelector(".pe-lk-heroimg"), cap = pe.querySelector(".pe-lk-herocap");
          hero.src = c.dataset.src; cap.textContent = c.dataset.cap;
          pe.querySelectorAll(".pe-lk-thumb").forEach(function (e) { e.classList.remove("on"); }); c.classList.add("on"); };
      });
      var hero = pe.querySelector(".pe-lk-hero"); if (hero) hero.onclick = function () { var idx = 0, cur = pe.querySelector(".pe-lk-heroimg").src; g.forEach(function (it, i) { if (it.src === cur) idx = i; }); openLb(g.map(function (it) { return { src: it.src, cap: it.podpis }; }), idx); };
    }
    function bindBox(box) { if (box) box.onclick = function () { if (box.querySelector("svg")) openLb([{ src: "data:image/svg+xml;utf8," + encodeURIComponent(box.innerHTML), cap: "Schemat wariantu" }], 0); }; }
    function bindSwrows(scope) {
      if (!scope) return;
      scope.querySelectorAll('.pe-lk-swrow[data-os="korpus"] .pe-lk-sw').forEach(function (s) { s.onclick = function () { st.korpus = s.dataset.ral; syncColors(); }; });
      scope.querySelectorAll('.pe-lk-swrow[data-os="drzwi"] .pe-lk-sw').forEach(function (s) { s.onclick = function () { if (s.dataset.code) st.drzwiLam = s.dataset.code; else st.drzwi = s.dataset.ral; syncColors(); }; });
    }
    // P3+P4: kafle modeli na GORZE (pe-lk-selbar). Klik = zmiana wariantu z PELNYM odswiezeniem (H1/lead/galeria/cena/config/wymiary/wzornik). Bind osobny — kafle nie sa re-renderowane przy zmianie koloru.
    function bindTiles() {
      pe.querySelectorAll(".pe-lk-selbar .pe-lk-tile").forEach(function (t) { t.onclick = function () { st.sel = +t.dataset.i;
        pe.querySelectorAll(".pe-lk-selbar .pe-lk-tile").forEach(function (x) { x.classList.toggle("sel", x === t); });
        injectHead(data, data.warianty[st.sel], site);
        redrawInfo(); redrawGallery(); redrawPanel(); redrawConfig(); redrawWymiary(); redrawWzornik(); }; });
    }
    function bindConfig() {
      var cfgEl = pe.querySelector(".pe-lk-config");
      pe.querySelectorAll(".pe-lk-config .pe-lk-frontseg [data-f]").forEach(function (b) { b.onclick = function () { if (b.disabled) return; st.front = b.dataset.f; redrawPanel(); redrawConfig(); redrawWzornik(); redrawWymiary(); }; });
      bindSwrows(cfgEl);
      bindBox(cfgEl && cfgEl.querySelector(".pe-lk-box"));
    }
    function bindPanel() {
      pe.querySelectorAll(".pe-lk-panel .pe-lk-seg [data-h]").forEach(function (b) { b.onclick = function () { if (b.disabled) return; st.nogi = b.dataset.h === "1940"; redrawPanel(); redrawConfig(); redrawWymiary(); redrawWzornik(); }; });
      // A.10: przełącznik wersji ST/LX — zmienia tylko cenę (dims/waga zależą od wysokości, nie wersji).
      pe.querySelectorAll(".pe-lk-panel .pe-lk-werseg [data-wer]").forEach(function (b) { b.onclick = function () { st.wersja = b.dataset.wer; redrawPanel(); }; });
    }
    function bindWz() {
      var wz = pe.querySelector('.pe-panel[data-tab="wzornik"]');
      bindSwrows(wz);
      bindBox(wz && wz.querySelector(".pe-lk-box"));
    }
    // P6: rysunek katalogowy w tabeli Wymiary -> klik = lightbox (powiekszenie).
    // ZAD16 Z2: klik rysunku w Wymiary → lightbox z LISTĄ wszystkich rysunków (strzałki ←→, licznik n/N), nie pojedynczy obraz.
    function bindWymRys() { var wt = pe.querySelector('.pe-panel[data-tab="wymiary"]'); if (!wt) return; var ims = Array.prototype.slice.call(wt.querySelectorAll(".pe-lk-wymrys")); var list = ims.map(function (im) { return { src: im.src, cap: im.dataset.cap || im.alt || "Rysunek wymiarowy" }; }); ims.forEach(function (im, i) { im.style.cursor = "zoom-in"; im.onclick = function () { openLb(list, i); }; }); }   // ZAD16c v3: podpis lightboxa = podpis kafla (data-cap); Z2 obraz=pełna szer. (CSS width:100%/height:auto)
    function bindTabs2() {
      var nav = pe.querySelector(".pe-tabnav"), panels = pe.querySelector(".pe-panels");
      nav.querySelectorAll(".pe-tabbtn").forEach(function (b) { b.onclick = function () {
        nav.querySelectorAll(".pe-tabbtn").forEach(function (x) { x.classList.remove("active"); });
        panels.querySelectorAll(".pe-panel").forEach(function (x) { x.classList.remove("active"); });
        b.classList.add("active"); var p = panels.querySelector('.pe-panel[data-tab="' + b.dataset.tab + '"]'); if (p) p.classList.add("active");
      }; });
    }
    bindTiles(); bindGallery(); bindConfig(); bindPanel(); bindWz(); bindWymRys(); bindTabs2();
    try { window.PRODUCT_DATA = data; } catch (e) {}                  // T2 24.09: wystaw ZAMONTOWANE dane (z fetcha lub inline) — gate_render/gate_widok czyta window.PRODUCT_DATA (inaczej data-checki puste na renderze z fetcha)
    try { root.setAttribute("data-pe-mounted", "1"); } catch (e) {}   // T2 23.09: sygnal konca mount — gate_render czeka na niego (deterministyczny odczyt PO nadpisaniu SSR przez silnik, koniec race baked-vs-remount)
    return {};
  }

  function renderBody(data, cfg, site) {
    uiSet(cfg);   // i18n F4: slownik UI-stringow jezyka z cfg.ui (build/mount przekazuja loadUI(lang))
    if (isLocker(data)) return safe("Karta", function () { return renderLockerBody(data, cfg, site); });
    cfg = Object.assign({ gallery: "A", tabs: "tabs", bg: "depth", imageBase: "../images/", fileBase: "../files/" }, cfg || {});
    site = mergeSite(data, site);
    if (!Array.isArray(data.warianty)) data.warianty = [];   // Guard (T2 25.09): draft bez `warianty` (np. profim-noor-barowe) — renderBody uzywa data.warianty.some/map/length; guard z defVarIdx nie wystarczyl (crash w renderBody). Normalizacja = caly render lagodny, bramka flaguje brak danych.
    const vIdx = defVarIdx(data), v = activeVariant(data, vIdx);
    const _cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
    // A.5.3 (BETI 24.09): drop puste + kolejne duplikaty (byl „Krzesła konferencyjne › Krzesła konferencyjne" gdy podkategoria==kategoria).
    // F4 i18n breadcrumb (T2 27.10): „Producenci" -> bc.producenci; kategorie -> cat.<slug> (brak slug kategorii -> uzyj podkat slug gdy nazwy rowne). PL: pl.json bez cat.* -> fallback PL (0 regresji). Producent = nazwa marki, bez tlumaczenia.
    const _pkSlug = (data.kategoria && data.kategoria.podkategoria_slug) || "";
    const _nkSlug = (data.kategoria && data.kategoria.kategoria_slug) || ((data.kategoria && data.kategoria.nazwa_kategorii === data.kategoria.podkategoria_nazwa) ? _pkSlug : "");
    const _catT = (slug, fb) => slug ? uiT("cat." + slug, fb != null ? fb : "") : fb;
    const bcPath = [uiT("bc.producenci", "Producenci"), _cap(data.producent), _catT(_nkSlug, data.kategoria.nazwa_kategorii), _catT(_pkSlug, data.kategoria.podkategoria_nazwa)]
      .filter(Boolean).map(s => String(s).trim()).filter(Boolean)
      .reduce((acc, x) => (acc.length && acc[acc.length - 1].toLowerCase() === x.toLowerCase()) ? acc : (acc.push(x), acc), []);
    const gimgs = getGalleryImgs(data, v, cfg);
    const tabs = buildTabs(data, v, cfg), tm = tabsMarkup(tabs, cfg);
    const tel = site.telefon, telD = site.telefon_display;
    // P0-B: nawigacja RELATYWNA — zostaje w /new/ (NIGDY absolutny root → stary WP). pref z imageBase.
    const pref = (cfg.imageBase || "../").replace(/images\/$/, "");
    // FIX filtr (T2 12.09): nowe karty maja sciezka=[producenci,marka] -> _kat bralo marke jako "kategorie" (?kategoria=maro/mdd). kategorie[0] = poprawny slug (zgodny z filtrem katalogu); fallback na sciezka[ostatni] dla starych Profim/Bejot z kategorie[]=[].
    const _kat = (data.kategorie && data.kategorie.length) ? data.kategorie[0] : data.kategoria.sciezka[data.kategoria.sciezka.length - 1];
    const prodSlug = (data.producent || "").toLowerCase().replace(/\s+/g, "-");   // FIX prodSlug (T2 24.08): „Nowy Styl" → „nowy-styl" w URL (spacja w slugu = 404); no-op dla 1-wyrazowych
    const catUrl = pref + "producenci/" + prodSlug + (data.hasCatalog === "hub" ? "/" : "/katalog/?kategoria=" + encodeURIComponent(_kat));   // 1129napr-S1: producent bez strony katalogu -> hub producenta
    // Z-A 14.08: karta z miniaturą (MDD) i >12 wariantów → blok wariantów full-width pod pe-top (siatka+scroll). Profim/Bejot (bez miniatury) NIETKNIĘTE.
    // DECYZJA DARIO 19.08: kafel wariantu (MDD) pokazuje miniaturę rysunku wymiarowego (rysunek_wymiarowy, SVG lazy) — nie sam tekst.
    // SCOPE = MDD (Profim/Bejot mają rysunek_wymiarowy, ale zostają NIETKNIĘTE per decyzja layoutu). hasThumb/manyVar → siatka-miniatur + scroll selektora dla Y=106.
    const isMdd = (data.producent || "").toUpperCase() === "MDD";
    const hasThumb = data.warianty.some(x => x.miniatura || (isMdd && x.rysunek_wymiarowy));
    // 1130c: nowy kafel tylko gdy KAŻDY wariant ma własne zdjęcie albo własny rysunek (karta z lukami = kafel jak dotąd, lista luk w audycie)
    const plan = tilePlan(data), fotoTiles = data.warianty.length > 1 && plan.every(t => t.file);
    const manyVar = (hasThumb || fotoTiles) && data.warianty.length > 12;
    const oneVar = (data.warianty || []).length <= 1;   // kanon 24.09: 1 wariant = info, NIE selektor (bez „Wybierz wariant" i bez kafla-pickera)
    // Kafel wariantu = packshot (nie rysunek) — Dario 10.10 ~12:20 wymaganie 1; rysunek_wymiarowy wyłącznie w zakładce Wymiary. hasThumb bez zmian (MDD + miniatura) → zero flipu layoutu Profim/Bejot.
    const varCollapse = false;   // Dario 03.12 (TAK, wszystkie karty): wszystkie kafle wariantów od razu, bez „Pokaż wszystkie" (klient nie zauważa rozwijania). Było NS-FIX B1: >6 wariantów = collapse do 6 + „Pokaż wszystkie (N)"
    // Dario 1127fix2 — SYSTEM MODUŁOWY: kafel „Wybierz wariant" = rysunek wymiarowy symbolu (jednolity obraz dla WSZYSTKICH wariantów), nie packshot/ikonka. Wyjątek od reguły „kafel NIGDY rysunek" (Dario 10.10), zawężony do typ==system_modulowy. Klasa pe-variants-rys sterująca CSS (rysunek wypełnia ~75% kafla).
    const isModul = data.typ === "system_modulowy";
    const varThumbOf = (x, i) => isModul ? ((x.rysunek_wymiarowy && !/^(https?:)?\/\//.test(x.rysunek_wymiarowy)) ? x.rysunek_wymiarowy : (x.miniatura || varThumbFile(data, x, i === vIdx))) : (x.miniatura || (isMdd ? varThumbFile(data, x, i === vIdx) : null));
    const variantsInner = `<div class="pe-variants${fotoTiles ? " pe-variants-foto" : (hasThumb ? " pe-variants-thumb" : "") + (isModul ? " pe-variants-rys" : "")} pe-variants-scroll${varCollapse ? " pe-collapsed" : ""}">${data.warianty.map((x, i) => { if (fotoTiles) return tileHTML(data, x, i, plan[i], cfg, vIdx); const th = varThumbOf(x, i); const img = th ? `<img class="pe-var-thumb" src="${cfg.imageBase + th}" alt="${esc(x.kod)}" loading="lazy" decoding="async">` : ""; return `<button class="pe-var ${i === vIdx ? "active" : ""}" data-i="${i}">${img}${varKafelHead(x)}${(x.kafel_opis && String(x.kafel_opis).trim() && String(x.kafel_opis).trim() !== tileName(x)) ? `<small class="pe-var-opis">${esc(String(x.kafel_opis).trim())}</small>` : ""}<small>${esc(varSubtitle2(data, x))}</small>${(isCenaOd(data) && lkPrice(data, x)) ? odSpan(lkPrice(data, x).net) : ""}</button>`; }).join("")}</div>${varCollapse ? `<button class="pe-var-more" type="button">${esc(uiT("var.pokazWszystkie", "Pokaż wszystkie"))} (${data.warianty.length})</button>` : ""}`;
    return `<div class="pe" data-gallery="${esc(cfg.gallery)}" data-tabs="${esc(cfg.tabs)}" data-bg="${esc(cfg.bg)}">
      <div class="pe-bg" aria-hidden="true">${cfg.bg === "sketch" ? SVG_SKETCH : ""}</div>
      <div class="pe-wrap">
        <section class="pe-top" id="sec-produkt">
          <div class="pe-gallery">${galleryMarkup(gimgs, v, data, cfg)}</div>
          <div class="pe-info">
            <div class="pe-bc">${bcPath.map((x, i) => i === bcPath.length - 1 ? `<span class="cur">${esc(x)}</span>` : `<span>${esc(x)}</span><span>›</span>`).join("")}</div>
            <p class="eyebrow">${esc(uiT("eyebrow.kolekcja", "Kolekcja"))} ${esc(data.kolekcja)} <a class="pe-prod" href="${pref}producenci/${esc(prodSlug)}/" title="Zobacz wszystkie produkty ${esc(data.producent)}">${data.prodLogo ? `<img class="pe-prod-logo" src="${cfg.imageBase}${esc(data.prodLogo)}" alt="${esc(data.producent)}" loading="lazy" onerror="this.style.display='none'">` : ""}</a></p>
            <h1 class="pe-h1">${esc(data.h1 || titleName(data, v))}</h1>
            ${segBadge(v) ? `<p class="pe-sub">${segBadge(v)}</p>` : ""}
            ${oneVar ? "" : `<div class="pe-vlabel">${esc(uiT("var.wybierz", "Wybierz wariant"))}${manyVar ? ` <span class="pe-vlabel-hint">(${data.warianty.length} — ${esc(uiT("var.ponizej", "poniżej"))} ↓)</span>` : ""}:</div>`}
            ${(manyVar || oneVar) ? "" : variantsInner}
            <p class="pe-wyroznik">${(v.wyroznik && v.wyroznik.trim() && v.wyroznik.trim() !== (v.nazwa || "").trim()) ? esc(v.wyroznik) : ""}</p>
            ${(() => { /* A.5.4 (BETI 24.09): lead = opis_krotki (krotki); dlugi opis_nadrzedny idzie do Cech/opisu. Fallback na opis_nadrzedny gdy brak krotkiego (zero regresji dla starszych kart). */ const short = (data.opis_krotki || v.opis_krotki || "").trim(); const on = short || (data.opis_nadrzedny || v.opis_nadrzedny || "").trim(); return (on && on !== (v.opis_db || "").trim()) ? `<div class="pe-lead">${on.split(/\n\n+/).map(p => `<p>${esc(p).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")}</p>`).join("")}</div>` : ""; })()}
            ${/* TERMIN (decyzja Dario 24.09, ZASTĘPUJE stałą formułę „Podajemy przy wycenie" z 03.09): z pola karty `termin_realizacji` (.wartosc lub string); gdy puste/niepotwierdzone — wiersz się NIE renderuje (T2 03.10, BETI zad.1: usuniety globalny default „15–20 dni"; MDD zostaje, bo karty MDD maja `.wartosc`). GWARANCJA — z data.gwarancja (Dario 21.09); brak = wiersz się nie renderuje. */ (() => { const _tt = terminText(data); /* ZAD4 ZASADA 29 (BETI 26.10): verified→karta; Malow (a)/(b); reszta (c) — logika w terminText() */ const _g = warrantyText(data); const _tR = _tt ? `<div class="row"><span class="k">${esc(uiT("meta.termin", "Termin"))}</span><span>${esc(_tt)}</span></div>` : ""; const _gR = _g ? `<div class="row"><span class="k">${esc(uiT("meta.gwarancja", "Gwarancja"))}</span><span>${esc(_g)}</span></div>` : ""; return (_tR || _gR) ? `<div class="pe-meta">${_tR}${_gR}</div>` : ""; })()}
            <div class="pe-price-slot">${pricePanelHTML(data, v)}</div>
            <div class="pe-quote" id="kontakt">
              <h3>${esc(uiT("cta.pyt_wycena", "Potrzebna wycena?"))}</h3>
              <p class="ql">${ctaWycenaText(data)}</p>
              <a class="phone" href="tel:${tel}">${esc(telD)}</a>
              <div class="qbtns">
                <a class="pe-btn primary pe-wycena" href="mailto:${esc(site.email)}">✉ ${esc(uiT("cta.wycena", "Wyślij zapytanie"))}</a>
                <button class="pe-btn ghost pe-dodaj" type="button">+ ${esc(uiT("cta.dodaj", "Dodaj do oferty"))}</button>
              </div>
              <p class="pe-cart-info" hidden></p>
            </div>
          </div>
        </section>
        ${grupyOdHTML(data, cfg)}
        ${manyVar ? `<section class="pe-variants-wide"><div class="pe-vlabel">${esc(uiT("var.wybierz", "Wybierz wariant"))} (${data.warianty.length}):</div>${variantsInner}</section>` : ""}
        <section class="pe-tabs" id="sec-szczegoly"><div class="pe-tabs-inner">
          <div class="pe-tabnav">${tm.nav}</div>
          <div class="pe-panels">${tm.panels}</div>
        </div></section>
        ${(data.uzup && data.uzup.length) ? `<section class="pe-related pe-uzup-sec"><span class="lbl">${esc(uiT("rel.uzup", "Pasuje do / Uzupełnij"))}</span><div class="pe-uzup">${data.uzup.map(u => `<a class="pe-uzup-card" href="${esc(u.url)}"><span class="pe-uzup-img"><img src="${esc(cfg.imageBase + u.thumb)}" alt="${esc(u.kolekcja)}" loading="lazy"></span><span class="pe-uzup-t"><b>${esc(u.kolekcja)}</b><small>${esc(u.label)}</small></span></a>`).join("")}</div></section>` : ""}
        ${(data.kolekcja_reszta && data.kolekcja_reszta.length) ? `<section class="pe-related pe-rodzina-sec"><span class="lbl">${esc(uiT("rel.reszta", "Reszta kolekcji"))} ${esc(data.kolekcja)}</span><div class="pe-uzup">${data.kolekcja_reszta.map(u => `<a class="pe-uzup-card" href="${esc(u.url)}"><span class="pe-uzup-img">${u.thumb ? `<img src="${esc(cfg.imageBase + u.thumb)}" alt="${esc(u.kolekcja)}" loading="lazy">` : ""}</span><span class="pe-uzup-t"><b>${esc(u.kolekcja)}</b><small>${esc(u.label)}</small></span></a>`).join("")}</div></section>` : ""}
${(() => {
          // Dario 1127fix2: „Powiązane" renderuj TYLKO gdy ma choć jeden link (kolUrl albo katalog). Pusta sekcja (kolUrl brak + hasCatalog:false) = nie pokazuj gołej etykiety.
          const _cala = data.kolUrl ? `<a href="${esc(data.kolUrl)}">${esc(uiT("rel.cala_kolekcja", "Cała kolekcja"))} ${esc(data.kolekcja)} →</a>` : "";
          const _kat = data.hasCatalog !== false ? `<a href="${esc(catUrl)}">${esc(uiT("rel.wiecej_kat", "Więcej z kategorii"))} ${esc(_catT(_nkSlug, data.kategoria.nazwa_kategorii))} — ${esc(data.producent)} →</a>` : "";
          return (_cala || _kat) ? `<section class="pe-related"><span class="lbl">${esc(uiT("rel.powiazane", "Powiązane"))}</span>${_cala}${_kat}</section>` : "";
        })()}
        <!-- stopka: wspólny footer.js (slim) wstrzykiwany na końcu <body> -->
      </div>
      <nav class="pe-dots" aria-label="Nawigacja sekcji">
        <a class="pe-dot active" href="#sec-produkt" data-t="sec-produkt" title="Produkt"></a>
        <a class="pe-dot" href="#sec-szczegoly" data-t="sec-szczegoly" title="Szczegóły"></a>
      </nav>
      <div class="pe-lb"><button class="x">✕</button><button class="a prev">‹</button><img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="><span class="pe-lb-color" hidden></span><button class="a next">›</button><span class="c"></span></div>
    </div>`;
  }

  /* ---------------- MOUNT (przeglądarka: render + bind) ---------------- */
  function mount(root, data, cfg, site) {
    if (isLocker(data)) return mountLocker(root, data, cfg, site);
    cfg = Object.assign({ gallery: "A", tabs: "tabs", bg: "depth", imageBase: "../images/", fileBase: "../files/" }, cfg || {});
    uiSet(cfg);   // i18n F4: UI-stringi jezyka tez w czesciach mount-only (poza renderBody)
    // warstwa wizualna (preview): bg-fx.js (świetliki wariantu B ?bg=b) — ścieżka względna z imageBase, defer, nie blokuje LCP
    if (typeof document !== "undefined" && !window.__bgfxLoaded) { window.__bgfxLoaded = 1; try { var _s = document.createElement("script"); _s.src = (cfg.imageBase || "").replace(/images\/$/, "") + "bg-fx.js"; _s.defer = true; document.body.appendChild(_s); } catch (e) {} }
    site = mergeSite(data, site);
    try { root.innerHTML = renderBody(data, cfg, site); }
    catch (e) { root.innerHTML = `<div class="pe-placeholder" style="margin:80px auto;max-width:600px">${esc(uiT("err.produkt", "Nie udało się wyświetlić produktu. Zapraszamy do kontaktu:"))} <a href="tel:${site.telefon}">${esc(site.telefon_display)}</a>.</div>`; return; }
    const pe = root.querySelector(".pe");
    let vIdx = defVarIdx(data), v = activeVariant(data, vIdx);
    let gimgs = getGalleryImgs(data, v, cfg), images = [], curImg = 0;
    const _defKod = String(activeVariant(data, defVarIdx(data)).kod || "").toUpperCase();   // hero: zdjecie_glowne tylko dla wariantu domyslnego (reguła BETI 11.10)

    injectHead(data, v, site);
    updateLogo(pe, cfg, site);

    // ozdoby tła
    if (cfg.bg === "starfield") for (let i = 0; i < 60; i++) { const s = document.createElement("span"); s.className = "pe-star"; const sz = Math.random() * 2.4 + 0.6; Object.assign(s.style, { width: sz + "px", height: sz + "px", left: Math.random() * 100 + "%", top: Math.random() * 100 + "%", animationDelay: (Math.random() * 6) + "s" }); pe.querySelector(".pe-bg").appendChild(s); }
    if (cfg.bg === "glow") for (let i = 0; i < 7; i++) { const o = document.createElement("span"); o.className = "pe-orb"; const sz = Math.random() * 220 + 120; Object.assign(o.style, { width: sz + "px", height: sz + "px", left: Math.random() * 100 + "%", top: Math.random() * 100 + "%" }); pe.querySelector(".pe-bg").appendChild(o); }

    let mainImg = pe.querySelector(".pe-main img"); const mainEl = pe.querySelector(".pe-main"), thumbsEl = pe.querySelector(".pe-thumbs"), countEl = pe.querySelector(".pe-count");
    // Dario 03.11d: wariant bez własnego zdjęcia → główny kadr = placeholder „Zdjęcie wariantu wkrótce" (NIGDY hero/zdjecie_glowne/cudzy); galeria wspólna zostaje w thumbs niżej.
    function ensureMainImg() { if (mainImg) return mainImg; let lk = mainEl.querySelector(".pe-main-link"); if (!lk) { lk = document.createElement("span"); lk.className = "pe-main-link"; mainEl.insertBefore(lk, mainEl.firstChild); } mainImg = document.createElement("img"); lk.appendChild(mainImg); return mainImg; }
    function setMainPlaceholder(on) {
      let ph = mainEl.querySelector(".pe-main-ph");
      if (on) {
        if (!ph) { ph = document.createElement("div"); ph.className = "pe-main-ph"; ph.setAttribute("role", "img"); ph.innerHTML = galleryPhInner(); mainEl.insertBefore(ph, mainEl.firstChild); }
        ph.hidden = false; const lk = mainEl.querySelector(".pe-main-link"); if (lk) lk.hidden = true;
        if (mainImg) mainImg.removeAttribute("src");   // nie trzymaj cudzego src (lightbox/koszyk/og)
        mainEl.classList.add("pe-main-empty");
      } else {
        if (ph) ph.hidden = true; const lk = mainEl.querySelector(".pe-main-link"); if (lk) lk.hidden = false;
        mainEl.classList.remove("pe-main-empty");
      }
    }
    function vk() { return String(v.kod || "").toUpperCase(); }
    let _klikWar = false;   // 1129g: system modulowy - klik kafla (takze domyslnego) = zdjecie modulu, baner kolekcji tylko na wejsciu
    function isDefV() { return vk() === _defKod && !(galOdAranz(data) && _klikWar); }
    function actList() { return heroOrder(data, v, gimgs, cfg, isDefV()); }
    function markActive() { const s = images[curImg] && images[curImg].src; thumbsEl.querySelectorAll(".pe-thumb").forEach(t => t.classList.toggle("active", !!s && t.dataset.src === s)); }
    function setSubBadge(on) { let bd = mainEl.querySelector(".pe-sub-badge"); if (on) { if (!bd) { bd = document.createElement("span"); bd.className = "pe-sub-badge"; mainEl.appendChild(bd); } bd.textContent = (v && v.zdjecie_zastepcze_opis) || uiT("gallery.pogladowe", "Zdjęcie poglądowe"); bd.hidden = false; } else if (bd) { bd.hidden = true; } }
    function setImg(i) { if (!images.length) return; ensureMainImg(); setMainPlaceholder(false); curImg = (i + images.length) % images.length; mainImg.src = images[curImg].src; setSubBadge(!!(images[curImg] && images[curImg].zastepcze)); if (countEl) countEl.textContent = (curImg + 1) + " / " + images.length; markActive(); }
    function buildThumbs() {
      const all = heroOrder(data, v, gimgs, cfg, isDefV());
      thumbsEl.innerHTML = all.map(x => `<div class="pe-thumb" data-src="${x.src}" data-var="${esc(x.wariant)}"><img src="${x.src}" loading="lazy" alt=""></div>`).join("");
      thumbsEl.querySelectorAll(".pe-thumb").forEach(t => t.onclick = () => { const idx = images.findIndex(y => y.src === t.dataset.src); if (idx >= 0) setImg(idx); else { ensureMainImg(); setMainPlaceholder(false); mainImg.src = t.dataset.src; thumbsEl.querySelectorAll(".pe-thumb").forEach(z => z.classList.remove("active")); t.classList.add("active"); } });
      markActive();
    }
    var _cardPV = _cardHasPerVariantImgs(data);   // placeholder tylko na kartach z per-wariant zdjęciami (Case X); wspólna galeria (Case Y) = bez zmian
    function refreshGallery() { images = actList(); buildThumbs(); const own = _varHasOwnImg(v, gimgs), isDefView = isDefV(), hasSub = !!_varSub(v); if (own || isDefView || !_cardPV || hasSub) { setMainPlaceholder(false); setImg(0); } else { setSubBadge(false); setMainPlaceholder(true); curImg = 0; if (countEl) countEl.textContent = ""; markActive(); } }
    // Jesli aktywny wariant nie ma zadnych obrazow w gimgs, dociagnij jego pliki przez wzorzec (probe). Fix 4.1 dla wariantow z pusta lista.
    function loadGallery() {
      const k = vk();
      if (gimgs.some(x => x.wariant === k) || !(v.zdjecia && v.zdjecia.wzorzec)) { refreshGallery(); return; }
      discoverImages(v.zdjecia.wzorzec, cfg.imageBase, (v.zdjecia && v.zdjecia.od) || 1, urls => {
        urls.forEach(u => { if (!gimgs.some(x => x.src === u)) gimgs.push({ src: u, wariant: k }); });
        refreshGallery();
      });
    }
    loadGallery();
    pe.querySelector(".pe-arrow.prev").onclick = () => setImg(curImg - 1);
    pe.querySelector(".pe-arrow.next").onclick = () => setImg(curImg + 1);

    // lightbox
    const lb = pe.querySelector(".pe-lb"), lbImg = lb.querySelector("img"), lbC = lb.querySelector(".c");
    // FIX 3-bugi lightbox: JEDEN lightbox, ale ŚWIADOMY ŹRÓDŁA. lbList!=null -> nawiguje własną listę (próbki tkanin / rysunki), NIE galerię produktu.
    let lbList = null, lbIdx = 0, lbZoom = false;
    function lbResetZoom() { lbZoom = false; lbImg.style.transform = ""; lbImg.style.cursor = ""; }
    function lbShow() { lbResetZoom(); const it = lbList[lbIdx]; const colorEl = lb.querySelector(".pe-lb-color"); if (it.hex) { lb.classList.add("lb-color"); if (colorEl) { colorEl.hidden = false; colorEl.style.background = it.hex; } lbImg.hidden = true; } else { lb.classList.remove("lb-color"); if (colorEl) colorEl.hidden = true; lbImg.hidden = false; if (it.src && lbImg.getAttribute("src") !== it.src) lbImg.src = it.src; } const _n = lbList.length; lbC.textContent = (_n > 1 ? (lbIdx + 1) + " / " + _n : "") + (it.cap ? ((_n > 1 ? " · " : "") + it.cap) : ""); }   /* ZAD16 Z2: licznik n/N w trybie listy (rysunki/swatche) */
    function openLb() { lbList = null; lbResetZoom(); lb.classList.remove("lb-single", "lb-list", "lb-color", "lb-swatch"); const colorEl = lb.querySelector(".pe-lb-color"); if (colorEl) colorEl.hidden = true; lbImg.hidden = false; if (!mainImg || !mainImg.getAttribute("src")) return; lbImg.src = mainImg.src; lbC.textContent = countEl.textContent; lb.classList.add("open"); }
    // otwórz z własną listą (swatche: nawigowalne; rysunek: single=true → bez strzałek, brak nakładki)
    function openLbList(list, idx, single, kind) { lbList = list || []; lbIdx = idx || 0; lb.classList.add("lb-list"); lb.classList.toggle("lb-swatch", kind === "swatch"); lb.classList.toggle("lb-single", !!single || lbList.length <= 1); lbShow(); lb.classList.add("open"); }
    // KLIK-TEST #4: tap/klik obrazu w trybie single (tkanina/rysunek) -> powiększenie 2.4x w punkcie dotknięcia (mobile pinch-zoom fallback + desktop bonus)
    lbImg.addEventListener("click", e => { if (!lb.classList.contains("lb-single")) return; e.stopPropagation(); lbZoom = !lbZoom; if (lbZoom) { const r = lbImg.getBoundingClientRect(); lbImg.style.transformOrigin = ((e.clientX - r.left) / r.width * 100) + "% " + ((e.clientY - r.top) / r.height * 100) + "%"; lbImg.style.transform = "scale(2.4)"; lbImg.style.cursor = "zoom-out"; } else { lbImg.style.transform = ""; lbImg.style.cursor = ""; } });
    pe._lbOpenList = openLbList; // ekspozycja dla bindZoom (rysunki wymiarowe)
    function lbStep(d) {
      if (lbList) { if (lbList.length <= 1) return; lbIdx = (lbIdx + d + lbList.length) % lbList.length; lbShow(); }
      else { setImg(curImg + d); lbImg.src = mainImg.src; lbC.textContent = countEl.textContent; }
    }
    pe.querySelector(".pe-main").onclick = e => { if (!e.target.classList.contains("pe-arrow") && !mainEl.classList.contains("pe-main-empty")) openLb(); };
    lb.querySelector(".x").onclick = () => { lbResetZoom(); lb.classList.remove("open"); };
    lb.querySelector(".a.prev").onclick = e => { e.stopPropagation(); lbStep(-1); };
    lb.querySelector(".a.next").onclick = e => { e.stopPropagation(); lbStep(1); };
    lb.onclick = e => { if (e.target === lb) { lbResetZoom(); lb.classList.remove("open"); } };
    document.addEventListener("keydown", e => { if (!lb.classList.contains("open")) return; if (e.key === "Escape") { lbResetZoom(); lb.classList.remove("open"); } if (e.key === "ArrowLeft") lbStep(-1); if (e.key === "ArrowRight") lbStep(1); });
    // ZAD16 Z2: swipe mobile (próg 40 px) — nawigacja galerii/rysunków/próbek
    let _tsx = null;
    lb.addEventListener("touchstart", e => { _tsx = e.changedTouches[0].clientX; }, { passive: true });
    lb.addEventListener("touchend", e => { if (_tsx == null) return; const dx = e.changedTouches[0].clientX - _tsx; if (Math.abs(dx) > 40) lbStep(dx < 0 ? 1 : -1); _tsx = null; }, { passive: true });

    // wybór klienta — mail + koszyk
    const wybor = Object.assign({ produkt: data.kolekcja, ilosc: 1 }, data.wybor_klienta || {});
    function buildMailto() {
      const label = v.wycena_label || v.nazwa;
      const body = "Dzień dobry,\n\nProszę o wycenę:\n• Produkt: " + label + "\n• Grupa tkanin (dokładną wycenę podajemy w ofercie)\n• Ilość: " + (wybor.ilosc || 1) + "\n\n[proszę o kontakt / podaję dane do oferty]\n\nPozdrawiam";
      return "mailto:" + site.email + "?subject=" + encodeURIComponent("Zapytanie o wycenę — " + label) + "&body=" + encodeURIComponent(body);
    }
    function syncWybor() { wybor.wariant = v.kod; const a = pe.querySelector(".pe-wycena"); if (a) a.href = buildMailto(); try { window.DB_WYBOR = wybor; } catch (e) {} }
    const dodajBtn = pe.querySelector(".pe-dodaj"); dodajBtn.setAttribute("data-dbm-wired", "1");  // UX 1202 B: offer.js nie podpina drugiego handlera
    dodajBtn.onclick = () => {
      // Moja Oferta — localStorage (trwałe, jak regulamin §X). Dane bogate pod PDF/koszyk. ZERO cen.
      const pref = (cfg.imageBase || "../").replace(/images\/$/, "");
      const imgEl = pe.querySelector(".pe-main img");
      const thumb = ((imgEl && imgEl.getAttribute("src")) || "").replace(/^(\.\.?\/)+/, ""); // "images/..." (placeholder → brak src → "")
      // UX 1202 B: jedna lista = window.DBMOffer (offer.js, klucz dbm_offer_v1) → panel/licznik odświeżają się od razu; miniatura od korzenia /images/...
      if (window.DBMOffer && window.DBMOffer.add) {
        const canon = (document.querySelector('link[rel="canonical"]') || {}).href || (typeof location !== "undefined" ? location.href : "");
        window.DBMOffer.add({ name: data.kolekcja, prod: data.producent, cat: (data.kategoria && data.kategoria.nazwa_kategorii) || "", wariant: v.kod, wname: v.nazwa, url: canon, img: thumb ? (/^(https?:|\/)/.test(thumb) ? thumb : "/" + thumb) : "" });
        const info0 = pe.querySelector(".pe-cart-info");
        if (info0) { info0.hidden = false; info0.innerHTML = "✓ Dodano: " + esc(v.nazwa) + " — <a href=\"" + pref + "moja-oferta/\" style=\"color:var(--gold);font-weight:600\">Moja Oferta (" + window.DBMOffer.count() + ") →</a>"; }
        return;
      }
      const KEY = "db_oferta"; let cart = [];
      try { cart = JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) {}
      const id = (data.id || data.kolekcja) + "__" + v.kod;
      const ex = cart.filter(x => x.id === id)[0];
      if (ex) { ex.ilosc = (ex.ilosc || 1) + 1; }
      else { cart.push({ id: id, nazwa: v.nazwa, produkt: data.kolekcja, wariant: v.kod, producent: data.producent, kod: v.kod, thumb: thumb, url: (typeof location !== "undefined" ? location.pathname : ""), ilosc: 1, uwagi: "" }); }
      try { localStorage.setItem(KEY, JSON.stringify(cart)); window.DB_OFERTA = cart; } catch (e) {}
      const n = cart.reduce((a, x) => a + (x.ilosc || 1), 0);
      const info = pe.querySelector(".pe-cart-info");
      if (info) { info.hidden = false; info.innerHTML = "✓ Dodano: " + esc(v.nazwa) + " — <a href=\"" + pref + "moja-oferta/\" style=\"color:var(--gold);font-weight:600\">Moja Oferta (" + n + ") →</a>"; }
    };
    syncWybor();

    // #1 r2 (20.08 Dario): lightbox rysunków wariantów — klik miniatury w selektorze (i w kaflach wymiarów) → fullscreen, strzałki po wariantach, X/Esc.
    const drawList = [];
    data.warianty.forEach((x, k) => {
      const src = x.rysunek_wymiarowy || x.miniatura;
      if (!src) return;
      const wm = x.specyfikacja && x.specyfikacja.wymiary_mm;
      const wym = (wm && typeof wm.wartosc === "string" && wm.wartosc !== "na_zapytanie") ? wm.wartosc : "";
      drawList.push({ vi: k, src: cfg.imageBase + src, cap: [x.kod, wym].filter(Boolean).join(" · ") });
    });
    function openDrawLb(vi) { const idx = drawList.findIndex(d => d.vi === vi); if (idx >= 0) openLbList(drawList.map(d => ({ src: d.src, cap: d.cap })), idx, false, "draw"); }
    pe._openDrawLb = openDrawLb;
    // BETI 29.09 (reguła klik-zdjęcie): klik w zdjęcie wariantu w „Wybierz wariant" = WYBÓR wariantu (bąbelkuje do .pe-var, l.1139), NIE lightbox. Lightbox tylko w głównej galerii (l.1090). Usunięto stopPropagation+openDrawLb z pe-var-thumb.
    pe.querySelectorAll(".pe-var-thumb").forEach(th => { th.style.cursor = "pointer"; });

    bindTabs(pe, cfg, data);

    // przełącznik wariantów
    pe.querySelectorAll(".pe-var").forEach(b => b.onclick = () => {
      _klikWar = true; vIdx = +b.dataset.i; v = activeVariant(data, vIdx);
      pe.querySelectorAll(".pe-var").forEach(x => x.classList.toggle("active", x === b));
      var _h1 = pe.querySelector(".pe-h1"); if (_h1) _h1.textContent = data.h1 || v.nazwa;
      var _sub = pe.querySelector(".pe-sub"); if (_sub) _sub.innerHTML = esc(archLabel(data)) + segBadge(v);   // FIX T2 30.09 (handoff T6): brak .pe-sub (wariant bez segmentu) NIE wywraca handlera — cena/wyroznik przelaczaja sie dalej
      const wr = pe.querySelector(".pe-wyroznik"); if (wr) wr.textContent = (v.wyroznik && v.wyroznik.trim() && v.wyroznik.trim() !== (v.nazwa || "").trim()) ? v.wyroznik : "";
      injectHead(data, v, site);
      const tm2 = tabsMarkup(buildTabs(data, v, cfg), cfg);
      pe.querySelector(".pe-tabnav").innerHTML = tm2.nav; pe.querySelector(".pe-panels").innerHTML = tm2.panels;
      bindTabs(pe, cfg, data);
      gimgs = getGalleryImgs(data, v, cfg);
      loadGallery();
      var _ps = pe.querySelector(".pe-price-slot"); if (_ps) _ps.innerHTML = pricePanelHTML(data, v);   // FIX T2 21.09: przelicz cene per wariant (bazowy archetyp)
      syncWybor();
    });

    // ZAD 1128ceny-profim: kafel grupy „od" = klik w najtańszy wariant grupy + przewinięcie do karty
    pe.querySelectorAll(".pe-grupa").forEach(function (gb) {
      gb.onclick = function () {
        var t = pe.querySelector('.pe-var[data-i="' + gb.dataset.i + '"]'); if (!t) return;
        t.click();
        var top = pe.querySelector(".pe-top"); if (top && top.scrollIntoView) top.scrollIntoView({ behavior: "smooth", block: "start" });
      };
    });

    // NS-FIX B1 (04.11c): „Pokaż wszystkie (N)" — rozwiń selektor wariantów (>6); bez wewn. scrolla
    pe.querySelectorAll(".pe-var-more").forEach(function (mb) {
      mb.onclick = function () {
        var cont = mb.previousElementSibling;
        if (cont && cont.classList && cont.classList.contains("pe-variants")) cont.classList.remove("pe-collapsed");
        mb.style.display = "none";
      };
    });

    // motyw + logo swap
    // .pe-nav usunięty (decyzja Dario 14.09) — przełącznik motywu jest w nav głównym. Guard na wypadek braku przycisku.
    const _themeBtn = pe.querySelector(".pe-theme");
    if (_themeBtn) _themeBtn.onclick = () => {
      const cur = document.documentElement.getAttribute("data-theme") === "light" ? "" : "light";
      if (cur) document.documentElement.setAttribute("data-theme", "light"); else document.documentElement.removeAttribute("data-theme");
      try { localStorage.setItem("dbm_theme", cur || "dark"); } catch (e) {}
      updateLogo(pe, cfg, site);
    };

    // kropki nawigacji
    const dots = pe.querySelectorAll(".pe-dot");
    dots.forEach(d => d.onclick = e => { e.preventDefault(); const t = document.getElementById(d.dataset.t); if (t) t.scrollIntoView({ behavior: "smooth", block: "start" }); });
    if (typeof IntersectionObserver !== "undefined") {
      const secObs = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) dots.forEach(d => d.classList.toggle("active", d.dataset.t === en.target.id)); }), { rootMargin: "-45% 0px -45% 0px" });
      ["sec-produkt", "sec-szczegoly"].forEach(id => { const el = document.getElementById(id); if (el) secObs.observe(el); });
    }
    try { window.PRODUCT_DATA = data; } catch (e) {}                  // T2 24.09: wystaw ZAMONTOWANE dane dla gate_render/gate_widok (patrz mountLocker)
    try { root.setAttribute("data-pe-mounted", "1"); } catch (e) {}   // T2 23.09: sygnal konca mount (patrz mountLocker) — deterministyczny odczyt gate_render
    return { setImg };
  }

  // logo theme-aware
  function updateLogo(pe, cfg, site) { const img = pe.querySelector(".pe-logo"); if (!img) return; const light = document.documentElement.getAttribute("data-theme") === "light"; img.src = cfg.imageBase + (light ? site.logo_black : site.logo_white) + "?v=" + (site.logo_ver || "1"); }

  // bind tabów + wzornika + zoomu (na istniejącym DOM, działa po SSG)
  function bindTabs(pe, cfg, data) {
    const nav = pe.querySelector(".pe-tabnav"), panels = pe.querySelector(".pe-panels");
    if (cfg.tabs === "accordion") { panels.querySelectorAll(".pe-acc-head").forEach(h => h.onclick = () => h.parentElement.classList.toggle("open")); }
    else {
      nav.querySelectorAll(".pe-tabbtn").forEach(b => b.onclick = () => {
        nav.querySelectorAll(".pe-tabbtn").forEach(x => x.classList.remove("active"));
        panels.querySelectorAll(".pe-panel").forEach(x => x.classList.remove("active"));
        b.classList.add("active"); const p = panels.querySelector(`.pe-panel[data-tab="${b.dataset.tab}"]`); if (p) p.classList.add("active");
      });
    }
    bindWzornik(pe, data, cfg.imageBase);
    bindOsPicker(pe);
    bindZoom(pe, pe.querySelector(".pe-lb"));
    bindMagnifier(pe);
    bindVideo(pe);
    // c/1 r2 (20.08 Dario): kafle wymiarów — klik miniatury rysunku → lightbox nawigowalny po wariantach (ten sam co selektor).
    pe.querySelectorAll(".pe-wymtile-thumb").forEach(th => { if (th.dataset.drawBound) return; th.dataset.drawBound = "1"; th.style.cursor = "zoom-in"; th.addEventListener("click", () => { if (pe._openDrawLb) pe._openDrawLb(+th.dataset.vi); }); });
  }
  // ZADANIE 2: klik facade -> wstaw iframe YouTube (nocookie, autoplay DOPIERO po kliknięciu = intencjonalne, nie na starcie). Zero JS YouTube na load = Core Web Vitals.
  function bindVideo(pe) {
    pe.querySelectorAll(".pe-yt").forEach(btn => {
      if (btn.dataset.bound) return; btn.dataset.bound = "1";
      // fallback miniaturki maxres->hq = inline onerror w wideoHTML (działa też bez JS/przed hydratacją)
      btn.addEventListener("click", () => {
        const id = btn.dataset.yt; if (!id) return;
        const ifr = document.createElement("iframe");
        ifr.src = "https://www.youtube-nocookie.com/embed/" + id + "?autoplay=1&rel=0&modestbranding=1";
        ifr.title = btn.getAttribute("aria-label") || "Film produktowy";
        ifr.setAttribute("allow", "accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen");
        ifr.setAttribute("allowfullscreen", "");
        ifr.loading = "lazy";
        ifr.className = "pe-yt-frame";
        btn.replaceWith(ifr);
      });
    });
  }
  // KLIK-TEST #4/#5: powiększanie — DESKTOP lupa soczewkowa na kursorze (tkaniny + rysunki wymiarowe); MOBILE tap -> pełny ekran (zoom w lightboxie). Jeden mechanizm, hi-res leniwie z data-hi.
  function bindMagnifier(pe) {
    const fine = !(window.matchMedia && window.matchMedia("(hover: none), (pointer: coarse)").matches);
    // WZORNIK (.pe-zoomable): klik -> lightbox na KAŻDYM urządzeniu. BEZ lupy soczewkowej (.pe-lens) —
    // to ona dawała „obcy złoty okrąg" w podglądzie próbki (Dario 20.08). „powiększ" = klik -> lightbox.
    pe.querySelectorAll(".pe-zoomable").forEach(box => {
      if (box.dataset.magBound) return; box.dataset.magBound = "1";
      const img = box.querySelector("img"); if (!img) return;
      box.classList.add("pe-mag");   // tylko kursor zoom-in
      box.addEventListener("click", () => { const src = img.dataset.hi || img.currentSrc || img.src; if (pe._lbOpenList) pe._lbOpenList([{ src: src, cap: "" }], 0, true); });
    });
    // RYSUNKI techniczne (.pe-wymimg): lupa soczewkowa na desktopie (uzasadniona — czytanie kot).
    if (fine) pe.querySelectorAll(".pe-wymimg").forEach(box => {
      if (box.dataset.magBound) return; box.dataset.magBound = "1";
      const img = box.querySelector("img"); if (!img) return;
      box.classList.add("pe-mag");
      let lens = null;
      box.addEventListener("mousemove", e => {
        const r = img.getBoundingClientRect();
        const x = e.clientX - r.left, y = e.clientY - r.top;
        if (x < 0 || y < 0 || x > r.width || y > r.height) { if (lens) lens.style.opacity = "0"; return; }
        if (!lens) { lens = document.createElement("span"); lens.className = "pe-lens"; box.appendChild(lens); }
        const src = img.dataset.hi || img.currentSrc || img.src, Z = 2.6;
        lens.style.backgroundImage = 'url("' + src + '")';
        lens.style.backgroundSize = (r.width * Z) + "px " + (r.height * Z) + "px";
        lens.style.backgroundPosition = (x / r.width * 100) + "% " + (y / r.height * 100) + "%";
        lens.style.left = x + "px"; lens.style.top = y + "px"; lens.style.opacity = "1";
      });
      box.addEventListener("mouseleave", () => { if (lens) lens.style.opacity = "0"; });
    });
  }
  // picker osi 2-kol (siatka/stelaż/tworzywo…): klik itemu LEWA -> panel PRAWA; klik próbki -> duży podgląd (obraz+lupka LUB kolor). Wzór = tkaniny.
  function bindOsPicker(pe) {
    pe.querySelectorAll(".pe-wz-os").forEach(wz => {
      const list = wz.querySelector(".pe-wz-tkaniny"), body = wz.querySelector(".pe-wz-body");
      if (!list || !body) return;
      function bindSw(set) {
        if (!set) return;
        const bigImg = set.querySelector(".pe-wz-bigimg"), bigC = set.querySelector(".pe-os-bigc"), lbl = set.querySelector(".pe-wz-duza-lbl");
        const sws = Array.from(set.querySelectorAll(".pe-sw")).filter(x => x.dataset.img || x.dataset.hex);
        const swCap = x => x.dataset.lbl || (x.querySelector(".code") ? x.querySelector(".code").textContent : "");
        const lbData = () => sws.map(x => x.dataset.img ? { src: x.dataset.hi || x.dataset.img, cap: swCap(x) } : { hex: x.dataset.hex, cap: swCap(x) });
        set.querySelectorAll(".pe-sw").forEach(b => b.onclick = () => {
          set.querySelectorAll(".pe-sw").forEach(x => x.classList.remove("active")); b.classList.add("active");
          if (b.dataset.img && bigImg) { bigImg.src = b.dataset.img; bigImg.dataset.hi = b.dataset.hi || b.dataset.img; }
          else if (b.dataset.hex && bigC) { bigC.style.background = b.dataset.hex; }
          if (lbl && b.dataset.lbl) lbl.textContent = b.dataset.lbl;
          const i = sws.indexOf(b);   // #3 (20.08 Dario): klik próbki -> fullscreen lightbox nawigowalny po osi
          if (i >= 0 && pe._lbOpenList) pe._lbOpenList(lbData(), i, false, "swatch");
        });
      }
      list.querySelectorAll(".pe-os-item").forEach(b => b.onclick = () => {
        list.querySelectorAll(".pe-os-item").forEach(x => x.classList.remove("active")); b.classList.add("active");
        body.querySelectorAll(".pe-os-swset").forEach(s => s.hidden = s.dataset.i !== b.dataset.i);
        bindSw(body.querySelector('.pe-os-swset[data-i="' + b.dataset.i + '"]'));
      });
      bindSw(body.querySelector(".pe-os-swset:not([hidden])"));
    });
  }
  function bindWzornik(pe, data, base) {
    // Z2 (02.07): wszystko w DOM statycznie (fabset/swset). JS tylko przełącza [hidden] — bez innerHTML re-render.
    // FIX 28.07: bierz TYLKO picker tkanin (.pe-wz bez .pe-wz-os). Karta osie-only ma pierwszy .pe-wz = picker osi
    // (bez .pe-wz-grupy) -> gCol=null -> crash na querySelectorAll, który BLOKOWAŁ bindOsPicker => picker osi martwy.
    const wz = pe.querySelector(".pe-wz:not(.pe-wz-os)"); if (!wz) return;
    const gCol = wz.querySelector(".pe-wz-grupy"), tCol = wz.querySelector(".pe-wz-tkaniny"), body = wz.querySelector(".pe-wz-body");
    function bindSwIn(set) {
      if (!set) return;
      // KLIK-TEST #2 -> #3 (20.08 Dario): klik próbki AKTUALIZUJE duże okno inline ORAZ otwiera fullscreen lightbox nawigowalny po tkaninie.
      const bigImg = set.querySelector(".pe-wz-bigimg");
      const lbl = set.querySelector(".pe-wz-duza-lbl");
      const sws = Array.from(set.querySelectorAll(".pe-sw")).filter(x => x.dataset.img);
      const lbData = () => sws.map(x => ({ src: x.dataset.hi || x.dataset.img, cap: [x.dataset.tk, x.dataset.kod].filter(Boolean).join(" · ") }));
      set.querySelectorAll(".pe-sw").forEach(b => b.onclick = () => {
        set.querySelectorAll(".pe-sw").forEach(x => x.classList.remove("active")); b.classList.add("active");
        if (!b.dataset.img) return;
        // hi-res do lupki: użyj data-hi próbki (tekstura diffuse) gdy jest, inaczej zwykłe zdjęcie
        if (bigImg) { bigImg.src = b.dataset.img; bigImg.dataset.hi = b.dataset.hi || b.dataset.img; }
        if (lbl) lbl.textContent = [b.dataset.tk, b.dataset.kod].filter(Boolean).join(" · ");
        const i = sws.indexOf(b);
        if (i >= 0 && pe._lbOpenList) pe._lbOpenList(lbData(), i, false);
      });
    }
    function showSwset(gi, fi) {
      body.querySelectorAll(".pe-wz-swset").forEach(s => s.hidden = !(s.dataset.g === String(gi) && s.dataset.f === String(fi)));
      bindSwIn(body.querySelector('.pe-wz-swset[data-g="' + gi + '"][data-f="' + fi + '"]'));
    }
    // klik tkaniny -> pokaż jej swatche
    tCol.querySelectorAll(".pe-wz-fab").forEach(b => b.onclick = () => {
      const gi = b.dataset.g;
      tCol.querySelectorAll('.pe-wz-fab[data-g="' + gi + '"]').forEach(x => x.classList.remove("active")); b.classList.add("active");
      showSwset(gi, b.dataset.i);
    });
    // klik grupy -> pokaż jej tkaniny + aktywuj pierwszą + jej swatche
    gCol.querySelectorAll(".pe-wz-grp").forEach(b => b.onclick = () => {
      gCol.querySelectorAll(".pe-wz-grp").forEach(x => x.classList.remove("active")); b.classList.add("active");
      const gi = b.dataset.i;
      tCol.querySelectorAll(".pe-wz-fabset").forEach(s => s.hidden = s.dataset.g !== String(gi));
      tCol.querySelectorAll(".pe-wz-fab").forEach(x => x.classList.remove("active"));
      const ff = tCol.querySelector('.pe-wz-fabset[data-g="' + gi + '"] .pe-wz-fab');
      if (ff) { ff.classList.add("active"); showSwset(gi, ff.dataset.i); }
    });
    bindSwIn(body.querySelector(".pe-wz-swset:not([hidden])"));
  }
  // FIX Bug 3: rysunek wymiarowy = pojedynczy obraz (single), strzałki ukryte -> brak nawigacji do galerii/nakładania.
  function bindZoom(pe, lb) { pe.querySelectorAll(".pe-zoom").forEach(a => a.onclick = e => { e.preventDefault(); const src = a.getAttribute("href"); if (pe._lbOpenList) pe._lbOpenList([{ src: src, cap: "" }], 0, true); else { lb.querySelector("img").src = src; lb.querySelector(".c").textContent = ""; lb.classList.add("open"); } }); }

  // auto-discovery (tylko przeglądarka, fallback gdy brak listy w danych)
  function discoverImages(pattern, base, from, cb) {
    if (typeof Image === "undefined") return cb([]);
    const urls = []; let miss = 0;
    (function probe(n) { const url = base + pattern.replace("{n}", n); const img = new Image(); img.onload = () => { urls.push(url); miss = 0; if (n < 200) probe(n + 1); else cb(urls); }; img.onerror = () => { miss++; if (miss < 2 && n < (from + 1)) probe(n + 1); else cb(urls); }; img.src = url; })(from || 1);
  }

  global.ProductEngine = { mount, renderBody, headTags, buildTabs, computeHead, heroSrc, heroOrder, galeriaWariantu, getGalleryImgs, defVarIdx, varHasOwnImg: _varHasOwnImg, varThumbFile, tilePlan, tileName, tileThumbName, isLocker, version: "2.1-locker" };
  if (typeof module !== "undefined" && module.exports) module.exports = global.ProductEngine;
})(typeof window !== "undefined" ? window : globalThis);
