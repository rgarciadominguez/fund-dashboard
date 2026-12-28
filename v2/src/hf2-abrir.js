/* ═════════════ Abrir un fondo SIN esperar al índice (encargo #1596, sigue al #1582) ═════════════
 * Antes, la ficha y la comparación (?action=fund|compare&isins=…, también incrustadas en el portal) esperaban al índice
 * de los ~1.000 fondos, que pedía la fecha inicial y final de cada serie (rows->0 / rows->-1): la base leía la serie
 * entera de los 1.000 fondos (~1 s por página de 200, a veces más de 3 s → error 500 por el límite de tiempo de la
 * consulta). Ahora, desde <head>:
 *   1) se piden SOLO los fondos que se abren, con su serie guardada (una petición), y se pinta con eso;
 *   2) después, los índices de referencia que usa su ficha (meta.indiceSugerido) y el libre de riesgo del Sharpe;
 *   3) el índice del buscador llega aparte, sin bloquear, y ya sin leer series (la fecha inicial y final van en la
 *      ficha: meta.serieRango = {d0, d1}, que deja fund-analyzer, tools/funddash_rango.py).
 * CACHÉ DEL NAVEGADOR (IndexedDB): la serie de cada fondo abierto se guarda en el navegador con su firma (updated_at +
 * primera y última fila). Al volver a abrirlo se pide solo la firma (la base lee 2 filas de UN fondo, no la serie) y,
 * si coincide, se pinta con lo guardado en el navegador sin descargar la serie. Si la base cambió (cola nueva, recálculo)
 * se descarga entera. Además caduca a los CADUCA_DIAS días, por si un recálculo del histórico no tocara ni la primera ni
 * la última fila. Cifras: las de la base, siempre; la caché solo evita bajarlas dos veces.
 * CLASE SIN DATOS (encargo #1772): si un fondo que se abre no tiene serie y su ficha trae meta.claseParecida, esa clase
 * se trae en la misma primera tanda y la ficha la enseña con su frase («Esta clase no tiene datos propios; …»).
 * Funciones puras exportadas para los tests (node): rango, isinsDeUrl, firma, vigente, refsDeMeta, parecida, parecidasDe.
 */
(function (root) {
  "use strict";
  var ISIN_RE = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;
  var CLAVE_RE = /^(?:[A-Z]{2}[A-Z0-9]{9}[0-9]|IDX_[A-Za-z0-9_]+)$/;   // las IDX_* distinguen mayúsculas (IDX_MSCI_ACWI_GROSS_Euro)
  function clave(x) { var k = String(x || "").trim(); return /^IDX_/.test(k) ? k : k.toUpperCase(); }
  var DB = "hf2-series", ST = "series", MAX_CACHE = 80, CADUCA_DIAS = 7, MAX_ABRIR = 10;
  var RF_ISIN = "FR0000989626";   // libre de riesgo del Sharpe (el mismo de hf2.js y morningstar_daily.RF_ISIN)

  function fecha(r) { var d = String((r && r.date) || "").slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : ""; }

  /** {d0, d1}: primera y última fecha válidas de las filas guardadas (ascendentes). La misma regla que
   *  tools/funddash_rango.rango en fund-analyzer. */
  function rango(rows) {
    var d0 = "", d1 = "", i;
    rows = Array.isArray(rows) ? rows : [];
    for (i = 0; i < rows.length && !d0; i++) d0 = fecha(rows[i]);
    for (i = rows.length - 1; i >= 0 && !d1; i--) d1 = fecha(rows[i]);
    return { d0: d0, d1: d1 };
  }

  /** ISIN (o IDX_*) que abre la URL: ?action=fund|compare|backtest&isins=A,B (sin repetidos, como mucho 10). */
  function isinsDeUrl(search) {
    var p; try { p = new URLSearchParams(search || ""); } catch (_) { return []; }
    if (!/^(fund|compare|backtest)$/.test(p.get("action") || "")) return [];
    var vistos = {}, out = [];
    String(p.get("isins") || "").split(",").forEach(function (x) {
      var k = clave(x);
      if (CLAVE_RE.test(k) && !vistos[k] && out.length < MAX_ABRIR) { vistos[k] = 1; out.push(k); }
    });
    return out;
  }

  /** Firma de lo guardado en la base para un fondo: {updated_at, p: primera fila, u: última fila}. */
  function firma(f) {
    if (!f) return "";
    return [String(f.updated_at || ""), JSON.stringify(f.p == null ? null : f.p), JSON.stringify(f.u == null ? null : f.u)].join("|");
  }

  /** ¿Vale la copia del navegador? Misma firma que la base, con serie, y de hace menos de CADUCA_DIAS días. */
  function vigente(copia, firmaBase, ahora) {
    return !!(copia && firmaBase && copia.firma === firmaBase && Array.isArray(copia.rows) && copia.rows.length >= 2
      && (ahora - (copia.ts || 0)) < CADUCA_DIAS * 864e5);
  }

  /** Claves de los índices de referencia que pinta la v2 junto a estos fondos (meta.indiceSugerido o meta.benchmark,
   *  lo elegido a mano manda) + el libre de riesgo. Solo claves que la base puede tener (ISIN o IDX_*). */
  function refsDeMeta(metas) {
    var out = {}, add = function (k) { k = clave(k); if (CLAVE_RE.test(k)) out[k] = 1; };
    (metas || []).forEach(function (m) {
      if (!m) return;
      [m.indiceSugerido && m.indiceSugerido.spec, m.benchmark].forEach(function (spec) {
        if (Array.isArray(spec)) { spec.forEach(function (x) { add(x && typeof x === "object" ? x.id : x); }); return; }   // [{id, peso}] elegido a mano
        String(spec || "").split(/[,;+|\s]+/).forEach(function (parte) { add(String(parte).split(/[:=*@]/)[0]); });
      });
      var nombres = m.indiceSugerido && m.indiceSugerido.nombres;
      if (nombres && typeof nombres === "object") Object.keys(nombres).forEach(add);
    });
    add(RF_ISIN);
    return Object.keys(out);
  }

  /** Clase SIN serie propia (Morningstar no la tiene) con la clase más parecida del mismo fondo que fija fund-analyzer
   *  (tools/clase_parecida, encargo #1772: meta.claseParecida = {isin, nombre, origen, texto}). f = {meta, rows}.
   *  → {isin, texto} o null. Solo para la evolución y las comparaciones: nunca valora participaciones de otra clase. */
  function parecida(f) {
    if (!f || (Array.isArray(f.rows) && f.rows.length >= 2)) return null;
    var p = f.meta && f.meta.claseParecida, k = p && clave(p.isin);
    if (!k || !ISIN_RE.test(k) || k === clave(f.isin) || typeof p.texto !== "string" || !p.texto.trim()) return null;
    return { isin: k, texto: p.texto.trim() };
  }

  /** Clases parecidas que hay que traer además de los fondos que se abren (las que aún no vienen). m = salida de cargar. */
  function parecidasDe(m) {
    var out = {};
    Object.keys(m || {}).forEach(function (k) { var p = parecida(m[k]); if (p && !(m[p.isin])) out[p.isin] = 1; });
    return Object.keys(out);
  }

  // ---- IndexedDB (sin ella, o si falla, se baja de la base como siempre) ----
  function idb() {
    return new Promise(function (ok) {
      try {
        var rq = root.indexedDB.open(DB, 1);
        rq.onupgradeneeded = function () { rq.result.createObjectStore(ST); };
        rq.onsuccess = function () { ok(rq.result); };
        rq.onerror = rq.onblocked = function () { ok(null); };
      } catch (_) { ok(null); }
    });
  }
  function leer(claves) {
    return idb().then(function (db) {
      if (!db) return {};
      return new Promise(function (ok) {
        var out = {}, n = claves.length;
        if (!n) return ok(out);
        try {
          var st = db.transaction(ST, "readonly").objectStore(ST);
          claves.forEach(function (k) {
            var rq = st.get(k);
            rq.onsuccess = function () { if (rq.result) out[k] = rq.result; if (--n === 0) ok(out); };
            rq.onerror = function () { if (--n === 0) ok(out); };
          });
        } catch (_) { ok(out); }
      });
    });
  }
  function guardar(entradas) {
    var ks = Object.keys(entradas); if (!ks.length) return Promise.resolve();
    return idb().then(function (db) {
      if (!db) return;
      try {
        var tx = db.transaction(ST, "readwrite"), st = tx.objectStore(ST);
        ks.forEach(function (k) { st.put(entradas[k], k); });
        // tope: se quitan las más viejas
        var todas = [], cur = st.openCursor();
        cur.onsuccess = function () {
          var c = cur.result;
          if (c) { todas.push([c.key, (c.value && c.value.ts) || 0]); c.continue(); return; }
          if (todas.length > MAX_CACHE) todas.sort(function (a, b) { return a[1] - b[1]; }).slice(0, todas.length - MAX_CACHE).forEach(function (x) { st.delete(x[0]); });
        };
      } catch (e) { try { console.warn("[hf2-abrir] no se pudo guardar la caché del navegador", e); } catch (_) { } }
    });
  }

  /** Trae de la base estos fondos con su serie; usa la copia del navegador si sigue vigente.
   *  → {clave: {isin, meta, rows, updated_at, deCache}} (las que la base no tiene no salen). */
  function cargar(claves, cfg) {
    claves = (claves || []).filter(function (k) { return CLAVE_RE.test(k); });
    if (!claves.length) return Promise.resolve({});
    var H = { apikey: cfg.key, Authorization: "Bearer " + cfg.key };
    var pedir = function (ks, conRows) {
      if (!ks.length) return Promise.resolve([]);
      var sel = "isin,updated_at,meta,p:rows->0,u:rows->-1" + (conRows ? ",rows" : "");
      return fetch(cfg.url + "/rest/v1/funds?select=" + encodeURIComponent(sel) + "&isin=in.(" + ks.map(encodeURIComponent).join(",") + ")", { headers: H })
        .then(function (r) { if (!r.ok) throw new Error("la base respondió " + r.status); return r.json(); });
    };
    var ahora = Date.now();
    var copia = Promise.race([leer(claves).catch(function () { return {}; }), new Promise(function (ok) { setTimeout(function () { ok({}); }, 400); })]);
    return copia.then(function (cache) {
      var enCache = claves.filter(function (k) { return cache[k]; }), sinCache = claves.filter(function (k) { return !cache[k]; });
      return Promise.all([pedir(sinCache, true), pedir(enCache, false)]).then(function (rs) {
        var out = {}, nuevas = {}, faltan = [];
        rs[0].forEach(function (f) { out[f.isin] = { isin: f.isin, meta: f.meta || {}, rows: f.rows || [], updated_at: f.updated_at, deCache: false }; nuevas[f.isin] = { firma: firma(f), rows: f.rows || [], ts: ahora }; });
        rs[1].forEach(function (f) {
          var c = cache[f.isin];
          if (vigente(c, firma(f), ahora)) out[f.isin] = { isin: f.isin, meta: f.meta || {}, rows: c.rows, updated_at: f.updated_at, deCache: true };
          else faltan.push(f.isin);
        });
        return pedir(faltan, true).then(function (r2) {
          r2.forEach(function (f) { out[f.isin] = { isin: f.isin, meta: f.meta || {}, rows: f.rows || [], updated_at: f.updated_at, deCache: false }; nuevas[f.isin] = { firma: firma(f), rows: f.rows || [], ts: ahora }; });
          Object.keys(nuevas).forEach(function (k) { if (!(nuevas[k].rows.length >= 2)) delete nuevas[k]; });
          guardar(nuevas);   // sin esperar
          return out;
        });
      });
    });
  }

  var api = { rango: rango, isinsDeUrl: isinsDeUrl, firma: firma, vigente: vigente, refsDeMeta: refsDeMeta, cargar: cargar, parecida: parecida, parecidasDe: parecidasDe,
              RF_ISIN: RF_ISIN, CADUCA_DIAS: CADUCA_DIAS, ISIN_RE: ISIN_RE };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.HFABRIR = api;
})(typeof window !== "undefined" ? window : globalThis);
