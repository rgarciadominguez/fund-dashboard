"""Construye v2/index.html = base (commit de la capa de datos v2) + capa HF2 (css+js) + ajustes del tema."""
import sys, pathlib
here = pathlib.Path(__file__).parent
s = (here / "base_v2.html").read_text(encoding="utf-8")
def rep(a, b, n=1):
    global s
    assert s.count(a) == n, (s.count(a), a[:60]); s = s.replace(a, b)
# la capa HF expone lo que HF2 necesita
rep("  var slotInfo = {};   // slot -> {name, isin, start, end, src}\n", "  var slotInfo = {};   // slot -> {name, isin, start, end, src}\n  HF.slotInfo = slotInfo; HF.slotSource = function(i){ return slotSource(i); };\n")
# los gráficos propios de HF2 no pasan por el tema antiguo; los antiguos, sin barra ni rejilla vertical
rep('      var id = (typeof el === "string") ? el : ((el && el.id) || "");\n', '      var id = (typeof el === "string") ? el : ((el && el.id) || "");\n      if (id.indexOf("hf2") === 0) return;\n')
rep('    a.gridcolor = "#E6EAF0"; a.zerolinecolor = "#C9D2E0"; a.linecolor = "#C9D2E0";', '    a.gridcolor = "#EEF1F6"; a.zerolinecolor = "#CBD3E0"; a.linecolor = "#E3E8F0"; a.showline = false; a.ticks = "";')
rep('''Object.keys(layout).forEach(function(k){ if (/^[xy]axis\\d*$/.test(k) && layout[k] && typeof layout[k]==="object") axis(layout[k]); });''',
    '''Object.keys(layout).forEach(function(k){ if (/^[xy]axis\\d*$/.test(k) && layout[k] && typeof layout[k]==="object"){ axis(layout[k]); if (k.charAt(0)==="x" && !(Array.isArray(data) && data[0] && data[0].type==="heatmap")) layout[k].showgrid = false; } });''')
rep("      Plotly[fn] = function(el, data, layout, cfg){ theme(el, data, layout); return orig.call(this, el, data, layout, cfg); };",
    "      Plotly[fn] = function(el, data, layout, cfg){ theme(el, data, layout); return orig.call(this, el, data, layout, Object.assign({}, cfg, { displayModeBar:false })); };")
# lo que el buscador nuevo necesita de los módulos existentes
rep("  window.mstBuildParsed = mstBuildParsed;\n", "  window.mstBuildParsed = mstBuildParsed;\n  window.mstSearch = mstSearch;\n")
rep("  window.__fdStore = store;\n", """  window.__fdStore = store;
  window.__fdLazy = fdLazyMap;
  window.__fdEnsure = fdEnsureSeries;   // serie de un fondo del repositorio bajo demanda (libre de riesgo del Sharpe, encargo #1548)
  // escribe UN campo de la ficha (meta) de un fondo: lee la ficha de la nube, añade el campo y la devuelve; la serie no se toca
  window.__fdSaveMeta = async function(isin, field, value){
    const filtro = "/rest/v1/funds?isin=eq." + encodeURIComponent(isin);
    const r0 = await sbFetch(SB_URL + filtro.replace("?", "?select=meta&"), {headers: SB_HDR()});
    if (!r0.ok) throw new Error("la nube respondió " + r0.status);
    const cur = await r0.json();
    if (!cur.length) throw new Error("el fondo no está en el repositorio");
    const meta = Object.assign({}, cur[0].meta || {}); meta[field] = value;
    const r = await sbFetch(SB_URL + filtro, {method: "PATCH", headers: Object.assign(SB_HDR(), {"Prefer": "return=minimal"}), body: JSON.stringify({meta})});
    if (!r.ok) throw new Error("la nube respondió " + r.status);
    if (store[isin]){ store[isin].meta = meta; fdSigMap().set(isin, fdSig(isin)); }
    return true;
  };
  window.__fdAddIsin = async function(isin, name, cur){   // alta en el repositorio de un fondo cargado desde Morningstar
    if (store[isin] && ((store[isin].rows || []).length >= 2 || fdIsLazy(isin))) return false;
    // ficha: el screener puede no responder (401 desde nov-2026); con tope y sin bloquear el alta
    let meta = {isin, name: isin, category: "", assetType: "", geography: "", currency: "", issuer: "", className: ""};
    try { meta = await Promise.race([dpFetchMeta(isin), new Promise((_, j) => setTimeout(() => j(new Error("ficha")), 12000))]); } catch(_){}
    if (name && (!meta.name || meta.name === isin)) meta.name = name;
    const mc = (window.MST && MST.metaCache && MST.metaCache.get(isin)) || {};
    const ccy = [cur, meta.currency, mc.baseCurrency].map(x => String(x || "").trim().toUpperCase()).find(x => /^[A-Z]{3}$/.test(x)) || "";
    if (ccy) meta.currency = ccy;
    let daily = [], weekly = [], monthly = [];
    try { daily   = await dpFetchSeries(isin, ccy, "daily");   } catch(_){}
    try { weekly  = await dpFetchSeries(isin, ccy, "weekly");  } catch(_){}
    try { monthly = await dpFetchSeries(isin, ccy, "monthly"); } catch(_){}
    const rows = dpMerge(daily, weekly, monthly);
    if (!rows.length) throw new Error("Sin histórico disponible");
    store[isin] = {meta, rows, updatedAt: Date.now()};
    dpSyncToDatapack(); dpUpdateStats(); dpRenderFundsList();
    return true;
  };
""")
# búsqueda Morningstar: por ISIN primero security_details (directo, ~0,2 s; el proxy del Worker devuelve 202
# vacío por el WAF y la cadena de proxies públicos colgaba la búsqueda); y tope de tiempo a cada ruta lenta
rep("""    if (mstIsIsin(tRaw)){
      try {
        const results = await mstSearchLegacyAPI(tRaw, 5);""", """    if (mstIsIsin(tRaw)){
      try {
        const d = await mstFetchSecurityDetails(tRaw);
        if (d && d.name) return [{ name: d.name, isin: (d.isin || tRaw).toUpperCase(), msId: d.msId || "", baseCurrency: d.currency || "" }];
      } catch(_){}
      try {
        const results = await mstWithTimeout(mstSearchLegacyAPI(tRaw, 5), 6000);""")
rep("""      return await mstSearchGlobal(tRaw, 5);
    }""", """      return await mstWithTimeout(mstSearchGlobal(tRaw, 5), 8000).catch(() => []);
    }""")
rep("""      const results = await mstSearchLegacyAPI(tRaw, limit || 25);
      if (results.length) return results;
    } catch(e){
      if (e && e.message && /aws-waf-token/i.test(e.message)) throw e;
    }
    return await mstSearchGlobal(tRaw, limit);
  }""", """      const results = await mstWithTimeout(mstSearchLegacyAPI(tRaw, limit || 25), 6000);
      if (results.length) return results;
    } catch(e){
      if (e && e.message && /aws-waf-token/i.test(e.message)) throw e;
    }
    return await mstWithTimeout(mstSearchGlobal(tRaw, limit), 8000).catch(() => []);
  }
  function mstWithTimeout(p, ms){
    return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("Morningstar no responde")), ms))]);
  }""")
# descargas del alta: cada intento con tope (la cadena de proxies públicos colgaba sin límite)
rep("""      try{
        const res = await fetch(u, {credentials:"omit", cache:"default"});
        if (!res.ok){ lastErr = new Error("HTTP "+res.status); continue; }""", """      try{
        const ctl = new AbortController(); const tmr = setTimeout(() => ctl.abort(), 9000);
        const res = await fetch(u, {credentials:"omit", cache:"default", signal: ctl.signal});
        clearTimeout(tmr);
        if (!res.ok){ lastErr = new Error("HTTP "+res.status); if (u === url && res.status === 401) break; continue; }""")
# INCRUSTADO EN EL PORTAL (encargo #1531, antes #1427 en index_fixed.html): ?embed=1&action=fund|compare&isins=…
# deja solo la ficha o la comparación (sin la barra superior de la web), es de solo lectura (toda escritura devuelve 403
# sin salir a la red) y avisa a la ventana que la incrusta por postMessage
# {tipo:"hf-ficha-fondo", isin, estado:"cargando|listo|sin-serie|error", alto, msg}. ?tema=oscuro|claro manda el tema.
EMBED = """<!-- FICHA INCRUSTADA (encargo #1531) -->
<script id="hfEmbedArranque">
(function(){
  var p; try{ p = new URLSearchParams(location.search); }catch(_){ return; }
  if (p.get("embed") !== "1") return;
  window.HF_EMBED = true;
  document.documentElement.classList.add("hfEmbed");
  var isin = String((p.get("isins") || "").split(",")[0] || "").trim().toUpperCase();
  var f0 = window.fetch;
  window.fetch = function(u, o){
    var m = String((o && o.method) || (u && u.method) || "GET").toUpperCase();
    if (m !== "GET" && m !== "HEAD"){
      try{ console.warn("[embed] solo lectura: " + m + " bloqueado"); }catch(_){}
      return Promise.resolve(new Response("", {status: 403, statusText: "incrustado: solo lectura"}));
    }
    return f0.apply(this, arguments);
  };
  var ultimo = { estado: "cargando", msg: "" };
  function alto(){ var b = document.body, d = document.documentElement; return Math.max(b ? b.scrollHeight : 0, d ? d.scrollHeight : 0); }
  function enviar(){
    try{ if (window.parent && window.parent !== window) window.parent.postMessage(
      { tipo: "hf-ficha-fondo", isin: isin, estado: ultimo.estado, msg: ultimo.msg, alto: alto() }, "*"); }catch(_){}
  }
  window.hfEmbedAviso = function(estado, msg){ ultimo = { estado: estado, msg: String(msg || "") }; enviar(); };
  var pend = false;
  function programar(){ if (pend) return; pend = true; (window.requestAnimationFrame || setTimeout)(function(){ pend = false; enviar(); }); }
  document.addEventListener("DOMContentLoaded", function(){
    try{ new ResizeObserver(programar).observe(document.body); }catch(_){ setInterval(enviar, 1000); }
    enviar();
  });
})();
</script>
<style id="hfEmbedCss">
html.hfEmbed header.hfTop, html.hfEmbed #autoFlowStatus, html.hfEmbed #dpDrawerBtn, html.hfEmbed #hf2MenuBtn, html.hfEmbed #hf2FMenuBtn,
html.hfEmbed .hf2-admin, html.hfEmbed [data-pdf-skip] { display: none !important; }
</style>
<body>
<!-- HORFIN: barra superior"""
rep("<body>\n<!-- HORFIN: barra superior", EMBED)
# la web nueva no enlaza a la antigua (Rafa, 21-dic-2026: el bueno es v2; el antiguo se queda publicado, sin enlazar)
rep('<a class="hfTop__btn hfTop__back" href="../" title="Versión anterior del dashboard (respaldo)">Versión anterior</a>\n', "")
# fondo sin serie: se dice, no se pinta una ficha vacía; y el autoflow avisa al portal al terminar o al fallar
rep("""    const parsed = await loadFundByIsinWithFallback(isin, "fund", null);
    const STATE = window.STATE;""", """    const parsed = await loadFundByIsinWithFallback(isin, "fund", null);
    if (!parsed || !Array.isArray(parsed.series) || parsed.series.length < 2){
      const e = new Error("sin serie de precios para " + isin); e.sinSerie = true; throw e;   // encargo #1531
    }
    const STATE = window.STATE;""")
rep("""      showStatus("✅ Completado" + (exportPdf ? " y PDF descargado" : ""));""", """      showStatus("✅ Completado" + (exportPdf ? " y PDF descargado" : ""));
      if (window.hfEmbedAviso) window.hfEmbedAviso("listo", (window.STATE && window.STATE.sourceName) || "");""")
rep("""      showStatus("❌ Error: " + (err.message || err));""", """      showStatus("❌ Error: " + (err.message || err));
      if (window.hfEmbedAviso) window.hfEmbedAviso(
        (err && err.sinSerie) || /no encuentra ISIN|no en datapack/i.test(String(err && err.message)) ? "sin-serie" : "error",
        (err && err.message) || String(err));""")
import json
cfg = json.loads((here / "config.json").read_text(encoding="utf-8"))
css = (here / "hf2.css").read_text(encoding="utf-8")
# análisis guardados (Comparación y Backtest): también el estado de los índices de referencia
rep("        hiddenIsins: (window.HF && HF.hiddenIsins) ? HF.hiddenIsins() : []\n", "        hiddenIsins: (window.HF && HF.hiddenIsins) ? HF.hiddenIsins() : [],\n        hf2Idx: window.HF2I ? HF2I.exportState() : null\n")
rep("        benchBandX:    Number(($('btBenchBandX')||{}).value || BTref.benchBandX || 5)\n", "        benchBandX:    Number(($('btBenchBandX')||{}).value || BTref.benchBandX || 5),\n        hf2Idx: window.HF2I ? HF2I.exportState() : null\n")
rep("    const settings = data.settings || {};\n\n    if (!window.DATAPACK || !window.DATAPACK.loaded){", "    const settings = data.settings || {};\n    try{ if (window.HF2I && settings.hf2Idx) HF2I.importState(settings.hf2Idx); }catch(_){ }\n\n    if (!window.DATAPACK || !window.DATAPACK.loaded){", 2)
# SERIE AL DÍA AL PEDIRLA (encargo #1537): sin refresco diario del catálogo; al abrir un fondo con el último dato de
# hace más de 3 días se pide a Morningstar solo lo nuevo (hf2-cola.js, la misma guarda que fund-analyzer y la ficha)
# y lo que pasa se guarda en la base. Si Morningstar no contesta, lo guardado con su fecha; si no cuadra, marcado.
rep("""      const f = store[isin] || (store[isin] = {meta: {}, rows: [], updatedAt: Date.now()});
      f.rows = rows; f.updatedAt = Date.now();
      fdSigMap().set(isin, fdSig(isin));
      dpSyncToDatapack();
""", """      const f = store[isin] || (store[isin] = {meta: {}, rows: [], updatedAt: Date.now()});
      f.rows = rows; f.updatedAt = Date.now();
      fdSigMap().set(isin, fdSig(isin));
      if (window.hfColaAlDia){
        let est;
        try{ est = await window.hfColaAlDia(isin, f, {guardarMeta: (i, k, v) => window.__fdSaveMeta(i, k, v)}); }
        catch(e){ est = {estado: "guardada_sin_actualizar", hasta: String(rows[rows.length - 1].date).slice(0, 10), motivo: (e && e.message) || "error"}; }
        (window.__hfSerieEstado = window.__hfSerieEstado || {})[isin] = est;
        if (est.estado === "actualizada"){ f.updatedAt = Date.now(); try{ await fdSaveDirty(); }catch(_){ } }
        // aviso en la franja de avisos (visible también incrustado en la ficha del portal, donde la barra de arriba no sale)
        const aviso = est.estado === "guardada_sin_actualizar" ? nombre + ": serie guardada hasta el " + fdFmt(est.hasta) + " (" + est.motivo + ")."
          : est.estado === "no_cuadra" ? nombre + ": lo nuevo de Morningstar no cuadra con lo guardado; se enseña hasta el " + fdFmt(est.hasta) + " (" + est.motivo + ")." : "";
        const bar = $("fdDataMsg");
        if (bar && aviso){ bar.textContent = aviso; bar.dataset.serie = "1"; bar.style.background = "#FFF4DB"; bar.style.color = "#6B4A00"; bar.style.display = "flex"; }
        else if (bar && bar.dataset.serie){ delete bar.dataset.serie; bar.style.background = bar.style.color = ""; bar.style.display = "none"; }
      }
      dpSyncToDatapack();
""")
rep('dpSetStatus("ok","Ya está en el repositorio: "+isin+". Se actualiza solo cada noche.");',
    'dpSetStatus("ok","Ya está en el repositorio: "+isin+". Lo nuevo se pide a Morningstar al abrirlo.");')
rep('n+" fondos. Las series se actualizan solas cada noche en el servidor."',
    'n+" fondos. Lo nuevo de cada serie se pide a Morningstar al abrir el fondo."')
js = "\n".join((here / f).read_text(encoding="utf-8") for f in ("hf2.js", "hf2-pick.js", "hf2-idx.js", "hf2-bt.js", "hf2-cola.js"))
js = js.replace("__CAT_URL__", cfg["catalog_url"]).replace("__CAT_KEY__", cfg["catalog_anon_key"])
rep("</body>", "<style id=\"hf2-css\">\n" + css + "\n</style>\n<script id=\"hf2-layer\">\n" + js + "\n</script>\n</body>")
out = pathlib.Path(sys.argv[1]); out.write_text(s, encoding="utf-8"); print("ok", len(s))
