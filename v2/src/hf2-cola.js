/* ═════════════ Serie al día AL PEDIRLA (encargo #1537) ═════════════
 * La serie de cada fondo vive en la base (tabla funds de Supabase): histórico cerrado hasta el último 31-dic y el año
 * en curso. Ya no hay refresco diario de todo el catálogo: al abrir un fondo cuyo último dato tiene más de
 * UMBRAL_DIAS días, se pide a Morningstar SOLO lo nuevo (desde unos días antes del último dato, para el solape),
 * se valida con la MISMA guarda que fund-analyzer (tools/funddash_refresh.build_update y tools/series_base) y la
 * ficha del portal (HF_Seg_Precios::cola_valida) y, si pasa, se añade a lo guardado y se guarda en la base.
 * Si Morningstar no contesta, se enseña lo guardado diciendo de qué fecha es; si la cola no cuadra, no se añade
 * nada y el fondo queda marcado (meta.serieEstado = {cuadra:false, motivo, fecha}, la misma marca de fund-analyzer).
 *
 * Rentabilidad total: `value` = la cola de timeseries_growth (repartos reinvertidos) en las FECHAS del valor
 * liquidativo (growth trae findes y festivos repetidos) y anclada al valor guardado en la primera fecha común
 * (como HF_Seg_Precios::cola_anclada). Si las filas guardadas llevan el VL puro en `vl` (clase de reparto,
 * encargo #1327), las nuevas también. Lo guardado no se toca nunca: solo se añaden fechas posteriores.
 */
(function (root) {
  "use strict";
  // Mismos valores que tools/funddash_refresh.py (SOLAPE_DIAS, TOL_*, MAX_SALTO) y tools/series_base.UMBRAL_DIAS.
  var HF_COLA = { umbral_dias: 3, solape_dias: 45, tol_mediana: 0.003, tol_punto: 0.01, min_dentro: 0.80, max_salto: 0.25 };
  // Prueba de «serie con ruido» de la regla de repartos (tools/morningstar_daily.cociente_ruidoso, encargo #1609): mismas
  // constantes que tests/repartos_casos.json (parametros.umbral_reparto y ventana_ruido; un test lo comprueba).
  var HF_RUIDO = { umbral_reparto: 0.001, ventana_ruido: 10 };
  var CLAVE_ESTADO = "serieEstado";

  function fecha(r) { return String((r && r.date) || "").slice(0, 10); }
  function num(v) { var x = Number(v); return isFinite(x) && x > 0 ? x : null; }
  function valor(r) { return num(r && (r.value != null ? r.value : r.nav)); }
  function vlPuro(r) { return r && r.vl != null ? num(r.vl) : valor(r); }
  function dias(a, b) { return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000); }
  function restarDias(d, n) { return new Date(Date.parse(d + "T00:00:00Z") - n * 86400000).toISOString().slice(0, 10); }

  function mediana(v) {
    var s = v.slice().sort(function (a, b) { return a - b; }), n = s.length;
    return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  }

  /** ¿El cociente growth/VL se mueve más que el umbral en un día típico? = morningstar_daily.cociente_ruidoso. Pura. */
  function hfCocienteRuidoso(cocientes) {
    var cambios = [];
    for (var i = 1; i < cocientes.length; i++) if (cocientes[i - 1]) cambios.push(Math.abs(cocientes[i] / cocientes[i - 1] - 1));
    return cambios.length > 2 * HF_RUIDO.ventana_ruido && mediana(cambios) > HF_RUIDO.umbral_reparto;
  }

  /** ¿Hay que pedir la cola? Último dato con más de umbral_dias días. Pura. */
  function hfColaVieja(rows, hoy) {
    if (!rows || !rows.length) return false;
    var u = fecha(rows[rows.length - 1]);
    return !!u && dias(u, hoy) > HF_COLA.umbral_dias;
  }

  /**
   * Decide qué hacer con la cola. Pura.
   * rows = filas guardadas {date, value[, vl][, freq]} ascendentes; price/growth = [[fecha ISO, valor]] ascendentes
   * (growth puede venir vacío: entonces la rentabilidad total = el VL, como en las métricas).
   * → {estado: 'actualizar'|'al_dia'|'no_cuadra', filas: [filas nuevas], motivo}.
   */
  function hfColaDecidir(rows, price, growth) {
    if (!price || !price.length) return { estado: "no_cuadra", filas: [], motivo: "Morningstar no devolvió datos del tramo reciente" };
    var guard = {}, ult = "";
    rows.slice(-600).forEach(function (r) { var d = fecha(r); if (d) guard[d] = r; });
    rows.forEach(function (r) { var d = fecha(r); if (d > ult) ult = d; });
    if (price[price.length - 1][0] < ult) return { estado: "no_cuadra", filas: [], motivo: "Morningstar acaba (" + price[price.length - 1][0] + ") antes que lo guardado (" + ult + ")" };
    // 1) el VL de la cola es la MISMA serie que la guardada (mismo cociente que funddash_refresh.check_overlap)
    var cs = [];
    price.forEach(function (p) { var g = guard[p[0]]; var o = g && vlPuro(g); if (o && num(p[1])) cs.push(p[1] / o); });
    if (!cs.length) return { estado: "no_cuadra", filas: [], motivo: "sin solape con la serie guardada" };
    var s = cs.slice().sort(function (a, b) { return a - b; });
    var med = s[Math.floor(s.length / 2)];
    var dentro = cs.filter(function (c) { return Math.abs(c - 1) <= HF_COLA.tol_punto; }).length / cs.length;
    if (Math.abs(med - 1) > HF_COLA.tol_mediana) return { estado: "no_cuadra", filas: [], motivo: "cociente nuevo/antiguo " + med.toFixed(4) + " en " + cs.length + " fechas comunes (otra divisa u otro security)" };
    if (dentro < HF_COLA.min_dentro) return { estado: "no_cuadra", filas: [], motivo: "solo el " + Math.round(dentro * 100) + " % de " + cs.length + " fechas comunes coincide (serie distinta)" };
    var nuevos = price.filter(function (p) { return p[0] > ult && num(p[1]); });
    if (!nuevos.length) return { estado: "al_dia", filas: [], motivo: "sin datos posteriores a " + ult };
    // 2) sin saltos de más del 25 % en el VL (split u otro security)
    var ultima = guard[ult], prev = vlPuro(ultima);
    for (var i = 0; i < nuevos.length; i++) {
      if (prev && Math.abs(nuevos[i][1] / prev - 1) > HF_COLA.max_salto) return { estado: "no_cuadra", filas: [], motivo: "salto del " + Math.round(Math.abs(nuevos[i][1] / prev - 1) * 100) + " % el " + nuevos[i][0] + " (posible split u otro security)" };
      prev = nuevos[i][1];
    }
    // 3) rentabilidad total: growth en las fechas del VL, anclada al valor guardado del último dato. Si el cociente
    //    growth/VL del tramo pedido es RUIDOSO (ETF/ETC, encargo #1609), la regla de repartos no mete ningún salto en
    //    la cola (sus últimos puntos no deciden): VL × factor guardado, lo mismo que escribe funddash_refresh.
    var gm = {}; (growth || []).forEach(function (g) { if (num(g[1])) gm[g[0]] = g[1]; });
    var cg = []; price.forEach(function (p) { if (gm[p[0]] && num(p[1]) && p[0] >= "1999-01-01") cg.push(gm[p[0]] / p[1]); });
    var v0 = valor(ultima), g0 = gm[ult], conGrowth = !!g0 && !hfCocienteRuidoso(cg) && nuevos.every(function (p) { return gm[p[0]]; });
    var k0 = vlPuro(ultima) ? v0 / vlPuro(ultima) : 1;                       // sin growth: VL × factor guardado
    var conVl = rows.slice(-50).some(function (r) { return r && r.vl != null; });
    var conFreq = rows.slice(-50).some(function (r) { return r && "freq" in r; });
    var clave = rows.slice(-50).some(function (r) { return r && "value" in r; }) || !rows.some(function (r) { return r && "nav" in r; }) ? "value" : "nav";
    var filas = nuevos.map(function (p) {
      var t = conGrowth ? v0 * gm[p[0]] / g0 : p[1] * k0;
      var f = { date: p[0] };
      if (conFreq) f.freq = "daily";
      f[clave] = Math.round(t * 1e4) / 1e4;
      var vl = Math.round(p[1] * 1e4) / 1e4;
      if (conVl && f[clave] !== vl) f.vl = vl;
      return f;
    });
    return { estado: "actualizar", filas: filas, motivo: "+" + filas.length + " puntos (" + filas[0].date + " → " + filas[filas.length - 1].date + ")" };
  }

  // Etiqueta de divisa de la ficha → ISO (como funddash_refresh.norm_ccy): 'Euro'/'EuroHedge' → EUR; 'USD Hedged' → USD.
  var ISO = ["EUR", "USD", "GBP", "CHF", "JPY", "SEK", "NOK", "DKK", "AUD", "CAD", "SGD", "HKD", "CNY", "PLN"];
  function divisaIso(m) {
    var c = String((m && m.currency) || "").trim().toUpperCase();
    if (!c) return null;
    if (c.indexOf("EURO") === 0 || c === "EUR") return "EUR";
    var t = c.match(/[A-Z]{3}/g) || [];
    for (var i = 0; i < t.length; i++) if (ISO.indexOf(t[i]) >= 0) return t[i];
    return null;
  }

  async function bajar(tipo, isin, cur, desde, hoy) {
    var u = "https://lt.morningstar.com/api/rest.svc/timeseries_" + tipo + "/klr5zyak8x?" + new URLSearchParams({
      id: isin, idtype: "Isin", frequency: "daily", startDate: desde, endDate: hoy, outputType: "compactJSON", currencyId: cur });
    var c = new AbortController(), t = setTimeout(function () { c.abort(); }, 15000);
    try {
      var r = await fetch(u, { signal: c.signal });
      if (!r.ok) throw new Error("Morningstar respondió " + r.status);
      var raw = await r.json(), out = {};
      (Array.isArray(raw) ? raw : []).forEach(function (x) {
        if (!Array.isArray(x) || !num(x[1])) return;
        out[new Date(Number(x[0])).toISOString().slice(0, 10)] = Number(x[1]);
      });
      return Object.keys(out).sort().map(function (d) { return [d, out[d]]; });
    } finally { clearTimeout(t); }
  }

  /**
   * Fondo que ha dejado de existir (fusionado, liquidado o vencido) apuntado en el registro de fund-analyzer
   * (config/clases_cerradas.json, encargos #1652/#1653): la marca meta.serieEstado lleva {cerrada: true, estado, motivo}
   * con la frase llana («Fondo fusionado en «X» el dd/mm/aaaa: su serie acaba ahí y ya no se actualiza.»). La marca
   * derivada (solo «Morningstar no publica datos posteriores…», sin `estado`) NO cuenta: ese fondo sigue con su aviso
   * de siempre y su cola. → la marca o null.
   */
  function hfFondoCerrado(meta) {
    var m = meta && meta[CLAVE_ESTADO];
    return m && m.cerrada === true && m.estado && m.motivo ? m : null;
  }

  /**
   * Registro de fondos cerrados de fund-analyzer para las clases SIN ficha en la base (encargo #1851, fila 22c): la marca
   * meta.serieEstado solo existe en las clases que tienen ficha; las demás (LU1993969606, liquidado) se quedaban en una
   * pantalla vacía. v2/src/clases_cerradas.json es copia TAL CUAL de fund-analyzer tests/fixtures/clases_cerradas_portal.json
   * (la misma que lee el portal, includes/clases_cerradas.json; tools.casos_compartidos vigila que no se desvíe) y build.py
   * la mete en la página. Mismo filtro que el portal (HF_Seg_Ficha_Fondo::cerrados_de_registro): estado conocido y frase.
   * datos = {fondos: [{fondo, isins, estado, fecha, motivo}]} → {ISIN: {fondo, estado, fecha, motivo}}.
   */
  var ESTADOS_CERRADO = ["fusionado", "liquidado", "vencido", "clase_cerrada"];   // tools/clases_cerradas.ESTADOS
  function hfCerradosDeRegistro(datos) {
    var out = {};
    ((datos && typeof datos === "object" && Array.isArray(datos.fondos)) ? datos.fondos : []).forEach(function (f) {
      if (!f || ESTADOS_CERRADO.indexOf(f.estado) < 0 || !String(f.motivo || "").trim() || !Array.isArray(f.isins)) return;
      f.isins.forEach(function (iz) {
        iz = String(iz || "").trim().toUpperCase();
        if (iz) out[iz] = { fondo: f.fondo || "", estado: f.estado, fecha: f.fecha || null, motivo: String(f.motivo).trim() };
      });
    });
    return out;
  }
  var REGISTRO_CERRADOS = "__HF_CERRADOS__";   // build.py pone aquí el registro; en node (tests) se pasa a mano
  /** Fondo cerrado de esta clase: la marca de la base manda; el registro rellena las clases sin ficha (como el portal,
   *  complementar_cerrados). registro: el de la página si no se pasa. → {estado, fecha, motivo} o null. */
  function hfCerradoDe(isin, meta, registro) {
    var m = hfFondoCerrado(meta);
    if (m) return { estado: m.estado, fecha: m.fecha_cierre || null, motivo: String(m.motivo).trim() };
    var reg = hfCerradosDeRegistro(registro === undefined ? REGISTRO_CERRADOS : registro);
    return reg[String(isin || "").trim().toUpperCase()] || null;
  }
  /** Lo que enseña la ficha de una clase SIN serie, nunca un hueco: la frase de fondo cerrado o liquidado (con su fecha)
   *  o, si no está cerrado, que aún no hay datos. */
  function hfTextoSinSerie(isin, meta, registro) {
    var c = hfCerradoDe(isin, meta, registro);
    return c ? c.motivo : "Todavía no hay datos de precios de este fondo: en cuanto lleguen a la base se verán aquí.";
  }

  /**
   * Pone al día la serie ya cargada de un fondo (f = {meta, rows}). Añade a f.rows lo que pasa la guarda.
   * opts.guardarMeta(isin, clave, valor) escribe la marca en la ficha de la base. → {estado, hasta, motivo}
   * con estado guardada | actualizada | guardada_sin_actualizar | no_cuadra (los mismos que series_base.serie) | cerrada
   * (fondo del registro de cerrados: no se pide nada a Morningstar y `motivo` es la frase para la ficha).
   */
  async function hfColaAlDia(isin, f, opts) {
    opts = opts || {};
    var hoy = opts.hoy || new Date().toISOString().slice(0, 10);
    var rows = (f && f.rows) || [], meta = (f && f.meta) || {};
    var hasta = rows.length ? fecha(rows[rows.length - 1]) : null;
    var marca = meta[CLAVE_ESTADO] || {};
    // fondo cerrado del registro: su serie acaba en el cierre; no se pide nada y la ficha enseña la frase (encargo #1654)
    var cerr = hfFondoCerrado(meta);
    if (cerr) return { estado: "cerrada", hasta: hasta, motivo: cerr.motivo };
    var res = { estado: "guardada", hasta: hasta, motivo: marca.cuadra === false ? (marca.motivo || "") : "" };
    if (!hfColaVieja(rows, hoy)) return res;
    // divisa (como funddash_refresh.candidate_currencies): la de la ficha y, si no cuadra, EUR. La serie guardada no
    // siempre está en la divisa de la ficha: las altas de fund-analyzer (build_rows_daily) se guardan en EUR aunque la
    // clase sea USD (encargo #1582: en 137 clases USD la cola salía «no cuadra» por pedirla en USD).
    var cur = divisaIso(meta), supuesta = !cur;
    var monedas = cur && cur !== "EUR" ? [cur, "EUR"] : ["EUR"];
    var bajarFn = opts.bajar || bajar, desde = restarDias(hasta, HF_COLA.solape_dias), d = null, vacias = 0;
    for (var k = 0; k < monedas.length; k++) {
      var price, growth = [];
      try { price = await bajarFn("price", isin, monedas[k], desde, hoy); }
      catch (e) { return { estado: "guardada_sin_actualizar", hasta: hasta, motivo: "Morningstar no contesta (" + ((e && e.message) || "sin conexión") + ")" }; }
      try { growth = await bajarFn("growth", isin, monedas[k], desde, hoy); }
      catch (e) { return { estado: "guardada_sin_actualizar", hasta: hasta, motivo: "Morningstar no contesta la serie con repartos (" + ((e && e.message) || "sin conexión") + ")" }; }
      if (!price || !price.length) { vacias++; d = { estado: "no_cuadra", filas: [], motivo: "Morningstar no devolvió datos del tramo reciente" }; continue; }
      d = hfColaDecidir(rows, price, growth);
      if (d.estado !== "no_cuadra") break;
      if (monedas.length > 1) d.motivo = monedas[k] + ": " + d.motivo;
    }
    // Morningstar sin nada reciente (índices, fondos parados): no es que no cuadre; lo guardado con su fecha y sin marca
    if (vacias === monedas.length) return { estado: "guardada_sin_actualizar", hasta: hasta, motivo: "Morningstar no tiene datos recientes" };
    if (d.estado === "no_cuadra" && supuesta)                  // la divisa era una suposición: no se marca el fondo
      return { estado: "guardada_sin_actualizar", hasta: hasta, motivo: "la ficha no dice la divisa y en EUR no cuadra (" + d.motivo + ")" };
    if (d.estado === "no_cuadra") {
      if (opts.guardarMeta) await opts.guardarMeta(isin, CLAVE_ESTADO, { cuadra: false, motivo: d.motivo.slice(0, 300), fecha: hoy });
      return { estado: "no_cuadra", hasta: hasta, motivo: d.motivo };
    }
    if (marca.cuadra === false && opts.guardarMeta) await opts.guardarMeta(isin, CLAVE_ESTADO, null);   // vuelve a cuadrar
    if (d.estado === "al_dia") return { estado: "guardada", hasta: hasta, motivo: "Morningstar no tiene nada más nuevo" };
    f.rows = rows.concat(d.filas);
    return { estado: "actualizada", hasta: fecha(f.rows[f.rows.length - 1]), motivo: d.motivo };
  }

  /**
   * La frase de «datos provisionales» de la ficha (encargo #1766): copia EXACTA de fund-analyzer
   * tools/cierre_definitivo.texto_provisional, atada por tests/texto_provisional_casos.json. Provisional = el año del
   * último dato no está cerrado en la ficha (meta.cierreAnual: anio, o el año de hasta) y su cierre está por llegar
   * (año en curso, o el anterior hasta el 31 de marzo). → la frase o null.
   */
  function hfTextoProvisional(cierre, d1, hoy) {
    var d = String(d1 || "").slice(0, 10);
    if (!/^\d{4}/.test(d)) return null;
    var y = Number(d.slice(0, 4));
    var h = String(hoy || new Date().toISOString()).slice(0, 10), hy = Number(h.slice(0, 4)), hm = Number(h.slice(5, 7));
    var c = cierre && typeof cierre === "object" ? cierre : {};
    var cerrado = String(c.anio || "") || String(c.hasta || "").slice(0, 4);
    if (/^\d+$/.test(cerrado) && y <= Number(cerrado)) return null;
    if (!(y >= hy || (y === hy - 1 && hm <= 3))) return null;
    return "Datos de " + y + " provisionales hasta el cierre de enero de " + (y + 1) + ".";
  }

  var api = { hfTextoProvisional: hfTextoProvisional, HF_COLA: HF_COLA, HF_RUIDO: HF_RUIDO, hfCocienteRuidoso: hfCocienteRuidoso, divisaIso: divisaIso, hfColaVieja: hfColaVieja, hfColaDecidir: hfColaDecidir, hfColaAlDia: hfColaAlDia, hfFondoCerrado: hfFondoCerrado,
              hfCerradosDeRegistro: hfCerradosDeRegistro, hfCerradoDe: hfCerradoDe, hfTextoSinSerie: hfTextoSinSerie };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else { root.hfColaAlDia = hfColaAlDia; root.__hfCola = api; }
})(typeof window !== "undefined" ? window : this);
