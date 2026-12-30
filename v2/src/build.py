"""Construye v2/index.html = base (commit de la capa de datos v2) + capa HF2 (css+js) + ajustes del tema."""
import sys, pathlib, re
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
# repositorio de fondos: recoge las páginas que ya salieron desde <head> y avisa de la carga (encargo #1543)
rep("""      const sel = "isin,updated_at,meta,d0:rows->0->>date,d1:rows->-1->>date";
      const page = async (off) => {
        const r = await sbFetch(SB_URL + "/rest/v1/funds?select=" + encodeURIComponent(sel) + "&order=isin&limit=200&offset=" + off, {headers: SB_HDR()});
        if (!r.ok) throw new Error("la nube respondió " + r.status);
        return r.json();
      };
      fdState("cargando");""", """      const pre = manual ? null : window.HFIDX;            // la primera carga recoge lo ya pedido desde <head>
      const page = async (off) => {
        const ya = pre && pre.take(off), d0 = ya ? await ya : null;
        if (Array.isArray(d0)) return d0;
        const r = await sbFetch(window.HFIDX.url(off), {headers: SB_HDR()});
        if (!r.ok) throw new Error("la nube respondió " + r.status);
        return r.json();
      };
      fdState("cargando");
      if (window.HFCarga) HFCarga.on("repo", "Cargando fondos…");""")
rep("    })().finally(() => { fdIndexLoading = null; });", "    })().finally(() => { fdIndexLoading = null; if (window.HFCarga) HFCarga.off('repo'); });")
rep("""    const pr = (async () => {
      let rows;""", """    if (window.HFCarga) HFCarga.on("s:" + isin, "Cargando series…");
    const pr = (async () => {
      let rows;""")
rep("    })().finally(() => fdPending.delete(isin));", "    })().finally(() => { fdPending.delete(isin); if (window.HFCarga) HFCarga.off('s:' + isin); });")
# lo que el buscador nuevo necesita de los módulos existentes
rep("  window.mstBuildParsed = mstBuildParsed;\n", "  window.mstBuildParsed = mstBuildParsed;\n  window.mstSearch = mstSearch;\n")
rep("  window.__fdStore = store;\n", """  window.__fdStore = store;
  window.__fdLazy = fdLazyMap;
  window.__fdEnsure = fdEnsureSeries;   // serie de un fondo del repositorio bajo demanda (libre de riesgo del Sharpe, encargo #1548)
  // la v2 NO escribe la ficha (meta) de ningún fondo: ni el índice elegido (lo elige Rafa en el portal, #1599) ni la
  // marca de la cola (la pone el servidor). Contrato de la base §1, encargo #1602: la web solo lee.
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
  // «Pedir alta» (encargo #1612, contrato de la base §2): la v2 no escribe fondos; deja el ISIN en la tabla `pedidos`
  // (sql/funddash_pedidos_1612.sql de fund-analyzer) y el servidor lo da de alta esa noche (tools/lote_base, altas-base:
  // ficha en el portal por el camino único, serie entera una vez y KPIs). Repetir un pedido no hace nada.
  // → "pedida" | "sin_tabla" (aún no está creada: se pide en el portal) ; otro fallo, lanza.
  window.__fdPedirAlta = async function(isin){
    isin = String(isin || "").trim().toUpperCase();
    if (!/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(isin)) throw new Error("no es un ISIN");
    const r = await sbFetch(SB_URL + "/rest/v1/pedidos", {method: "POST",
      headers: Object.assign({}, SB_HDR(), {"Content-Type": "application/json", "Prefer": "resolution=ignore-duplicates,return=minimal"}),
      body: JSON.stringify({isin, origen: "v2"})});
    if (r.ok) return "pedida";
    const t = await r.text().catch(() => "");
    if (r.status === 404 || /PGRST205|does not exist/.test(t)) return "sin_tabla";
    throw new Error("la nube respondió " + r.status);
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
# CLASE SIN DATOS EN MORNINGSTAR (encargo #1772, punto 2): si la clase pedida no tiene serie y su ficha trae la clase
# más parecida del mismo fondo (meta.claseParecida, fund-analyzer tools/clase_parecida), se carga esa y se dice en una
# frase junto al fondo (hf2.js serieAviso). Antes caía a Morningstar, que no tiene nada, y la ficha decía «sin serie».
rep("""    const isinNorm = String(isin || "").trim().toUpperCase();
    const dpFund = findFundInDatapack(isinNorm);
""", """    const isinNorm = String(isin || "").trim().toUpperCase();
    let dpFund = findFundInDatapack(isinNorm);
    const par = !dpFund && window.HFABRIR && window.__fdStore ? window.HFABRIR.parecida(window.__fdStore[isinNorm]) : null;
    if (par){
      dpFund = findFundInDatapack(par.isin);
      // la frase va con las dos claves: la ficha se identifica a veces por la clase pedida y a veces por la que se enseña
      if (dpFund){ const pd = (window.__hfParecidaDe = window.__hfParecidaDe || {}); pd[par.isin] = par.texto; pd[isinNorm] = par.texto; }
    }
""")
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
      const sinSerie = !!((err && err.sinSerie) || /no encuentra ISIN|no en datapack/i.test(String(err && err.message)));
      // clase sin serie (encargo #1851): la ficha enseña la frase de fondo cerrado o de «aún no hay datos» (hf2.js), no un hueco
      const C = window.__hfCola, f0 = window.__fdStore && window.__fdStore[String(isins[0] || "").toUpperCase()];
      const frase = sinSerie && C && C.hfTextoSinSerie ? C.hfTextoSinSerie(isins[0], f0 && f0.meta) : "";
      if (sinSerie && action === "fund"){ window.__hfSinSerie = { isin: String(isins[0] || "").toUpperCase(), texto: frase }; if (window.HF2) HF2.tick(); hideStatus(); }
      if (window.hfEmbedAviso) window.hfEmbedAviso(sinSerie ? "sin-serie" : "error", frase || (err && err.message) || String(err));""")
import json
cfg = json.loads((here / "config.json").read_text(encoding="utf-8"))

# ═══ ARRANQUE RÁPIDO Y AVISO DE CARGA (encargo #1543) ═══
# Medido antes (red lenta, móvil): pantalla en blanco ~13 s (5 librerías bloqueaban el pintado y la petición de fondos
# solo salía al terminar de ejecutar 1 MB de JS). Ahora: (1) el aviso «Cargando…» sale con la cabecera, antes de las
# librerías; (2) las 4 peticiones del repositorio salen desde <head> (HFIDX) y fdLoadIndex las recoge; (3) conexión
# anticipada a Supabase. La URL y la clave se leen de la capa de datos (un solo sitio).
SB_URL = re.search(r'const SB_URL\s*=\s*"([^"]+)"', s).group(1)
SB_KEY = re.search(r'const SB_KEY\s*=\s*"([^"]+)"', s).group(1)
CARGA_HEAD = """<link rel="preconnect" href="__SB_URL__" crossorigin>
<link rel="preconnect" href="__CAT_URL__" crossorigin>
<style id="hfCargaCss">
#hfCarga{display:none;position:fixed;left:50%;top:76px;transform:translateX(-50%);z-index:4900;box-sizing:border-box;width:max-content;max-width:min(92vw,460px);align-items:center;gap:12px;padding:11px 16px;border-radius:12px;background:#0C1726;color:#fff;box-shadow:0 8px 28px rgba(12,23,38,.3);font:500 14px/1.35 'Instrument Sans',Arial,sans-serif}
html.hfCargando #hfCarga{display:flex}
html.hfEmbed #hfCarga{top:10px}
#hfCarga .hfsp{width:18px;height:18px;flex:none;border:2.5px solid rgba(255,255,255,.28);border-top-color:#fff;border-radius:50%;animation:hfspin .8s linear infinite}
#hfCarga .hfcx{min-width:0}
#hfCarga small{display:none;margin-top:2px;font-weight:400;font-size:12.5px;opacity:.82}
#hfCarga.lento small{display:block}
#hfCarga button{display:none;flex:none;font:600 13px 'Instrument Sans',Arial,sans-serif;padding:6px 12px;border-radius:8px;border:1px solid rgba(255,255,255,.55);background:transparent;color:#fff;cursor:pointer}
#hfCarga.muy.rec #hfCargaR, #hfCarga.err #hfCargaR, #hfCarga.err #hfCargaX{display:inline-block}
#hfCarga.err{background:#7A1F16}
#hfCarga.err .hfsp{display:none}
#hfCarga.err small{display:none}
@keyframes hfspin{to{transform:rotate(360deg)}}
@media (max-width:900px){#hfCarga{top:auto;bottom:18px}}
@media (prefers-reduced-motion:reduce){#hfCarga .hfsp{animation-duration:2.4s}}
</style>
<script id="hf2-abrir">
__HF2_ABRIR__
</script>
<script id="hfCargaIdx">
(function(){
  /* repositorio de fondos: las 4 páginas salen YA, sin esperar al resto de la página (fdLoadIndex las recoge) */
  var U = "__SB_URL__", K = "__SB_KEY__"; /* filtro-secretos: ignorar (clave anon pública de Supabase, igual que SB_KEY) */
  /* encargo #1596: el índice ya NO pide rows->0 / rows->-1 (la base leía la serie entera de los ~1.000 fondos: ~1 s por
     página y error 500 por tiempo); la fecha inicial y final van en la ficha (meta.serieRango, fund-analyzer). */
  var SEL = "isin,updated_at,meta";
  var I = window.HFIDX = { url: function(off){ return U + "/rest/v1/funds?select=" + encodeURIComponent(SEL) + "&order=isin&limit=200&offset=" + off; }, pre: null };
  /* ficha o comparación (?action=…&isins=…): primero SOLO esos fondos con su serie, luego sus índices de referencia;
     el índice del buscador sale después, sin quitarles ancho de banda (hf2-abrir.js) */
  var AB = window.HFABRIR, abrir = AB ? AB.isinsDeUrl(location.search) : [];
  if (abrir.length){
    I.abrir = AB.cargar(abrir, { url: U, key: K }).then(function(m){
      /* clase sin datos propios (encargo #1772): su clase parecida (meta.claseParecida) va en esta misma tanda */
      var par = AB.parecidasDe(m);
      return par.length ? AB.cargar(par, { url: U, key: K }).then(function(m2){ Object.keys(m2).forEach(function(k){ m[k] = m2[k]; }); return m; }) : m;
    }).catch(function(e){ try{ console.warn("[hf2-abrir] apertura directa", e); }catch(_){ } return {}; });
    I.abrirRef = I.abrir.then(function(m){
      var ya = {}; Object.keys(m).forEach(function(k){ ya[k] = 1; });
      return AB.cargar(AB.refsDeMeta(Object.keys(m).map(function(k){ return m[k].meta; })).filter(function(k){ return !ya[k]; }), { url: U, key: K });
    }).catch(function(){ return {}; });
  }
  function paginas(){
    return [0, 1, 2, 3].map(function(k){
      return fetch(I.url(k * 200), { headers: { apikey: K, Authorization: "Bearer " + K } })
        .then(function(r){ return r.ok ? r.json() : null; }).catch(function(){ return null; });
    });
  }
  try{
    if (I.abrir){ var pp = I.abrir.then(paginas); I.pre = [0, 1, 2, 3].map(function(k){ return pp.then(function(a){ return a[k]; }); }); }
    else I.pre = paginas();
  }catch(_){ I.pre = null; }
  I.take = function(off){ var k = off / 200, p = I.pre && I.pre[k]; if (I.pre && p) I.pre[k] = null; return p || null; };

  /* aviso de carga: HFCarga.on(clave, texto) / off(clave) / error(texto, reintentar) */
  var act = {}, orden = [], err = null, t1 = 0, t2 = 0, de = document.documentElement;
  function $(i){ return document.getElementById(i); }
  function pintar(){
    var c = $("hfCarga"); if (!c) return;
    var n = orden.length, k = orden[n - 1];
    de.classList[(n || err) ? "add" : "remove"]("hfCargando");
    var T = $("hfCargaT"), S = $("hfCargaS");
    if (err){ T.textContent = err.texto; c.classList.add("err"); c.classList.remove("lento", "muy"); return; }
    c.classList.remove("err");
    if (n) T.textContent = act[k];
    S.textContent = c.classList.contains("muy") ? "Está tardando más de lo normal; comprueba tu conexión." : "Esto puede tardar unos segundos.";
    c.classList[act.repo ? "add" : "remove"]("rec");
  }
  function relojes(){
    var c = $("hfCarga");
    if (!orden.length){ clearTimeout(t1); clearTimeout(t2); t1 = t2 = 0; if (c) c.classList.remove("lento", "muy"); return; }
    if (t1) return;
    t1 = setTimeout(function(){ var c = $("hfCarga"); if (c && orden.length) c.classList.add("lento"); pintar(); }, 4000);
    t2 = setTimeout(function(){ var c = $("hfCarga"); if (c && orden.length) c.classList.add("muy"); pintar(); }, 20000);
  }
  window.HFCarga = {
    on: function(k, t){ if (!(k in act)) orden.push(k); act[k] = t; relojes(); pintar(); },
    off: function(k){ if (k in act){ delete act[k]; orden.splice(orden.indexOf(k), 1); } relojes(); pintar(); },
    error: function(texto, reintentar){ err = { texto: texto, reintentar: reintentar || null }; var b = $("hfCargaR"); if (b) b.textContent = reintentar ? "Reintentar" : "Recargar"; pintar(); },
    cerrar: function(){ err = null; var b = $("hfCargaR"); if (b) b.textContent = "Recargar"; pintar(); },
    accion: function(){ var f = err && err.reintentar; if (!f){ location.reload(); return; } this.cerrar(); try{ f(); }catch(_){ } },
    pintar: pintar
  };
  HFCarga.on("repo", "Cargando fondos…");
})();
</script>
"""
CARGA_HEAD = CARGA_HEAD.replace("__HF2_ABRIR__", (here / "hf2-abrir.js").read_text(encoding="utf-8").strip())
CARGA_HEAD = CARGA_HEAD.replace("__SB_URL__", SB_URL).replace("__SB_KEY__", SB_KEY).replace("__CAT_URL__", cfg["catalog_url"])
rep('<link rel="preconnect" href="https://fonts.googleapis.com">\n', CARGA_HEAD + '<link rel="preconnect" href="https://fonts.googleapis.com">\n')
# aviso en el cuerpo (sale con la cabecera) y las librerías, que antes bloqueaban el pintado desde <head>, después de él
LIBS = """<script src="https://cdn.plot.ly/plotly-2.30.0.min.js"></script><style id="plotly.js-style-global"></style>
<script src="https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js"></script>
<!-- PDF deliverables: jsPDF + jspdf-autotable (legacy: html2canvas se mantiene por compatibilidad) -->
<script src="https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js"></script>
"""
rep(LIBS, "")
rep('<div id="fdDataMsg" role="alert" style="display:none"></div>\n', '<div id="fdDataMsg" role="alert" style="display:none"></div>\n' + LIBS)
rep("<body>\n<!-- HORFIN: barra superior", """<body>
<div id="hfCarga" role="status" aria-live="polite"><span class="hfsp" aria-hidden="true"></span><div class="hfcx"><span id="hfCargaT">Cargando fondos…</span><small id="hfCargaS">Esto puede tardar unos segundos.</small></div><button type="button" id="hfCargaR" onclick="HFCarga.accion()">Recargar</button><button type="button" id="hfCargaX" onclick="HFCarga.cerrar()">Cerrar</button></div>
<script>HFCarga.pintar();</script>
<!-- HORFIN: barra superior""")
css = (here / "hf2.css").read_text(encoding="utf-8")
# análisis guardados (Comparación y Backtest): también el estado de los índices de referencia
rep("        hiddenIsins: (window.HF && HF.hiddenIsins) ? HF.hiddenIsins() : []\n", "        hiddenIsins: (window.HF && HF.hiddenIsins) ? HF.hiddenIsins() : [],\n        hf2Idx: window.HF2I ? HF2I.exportState() : null\n")
rep("        benchBandX:    Number(($('btBenchBandX')||{}).value || BTref.benchBandX || 5)\n", "        benchBandX:    Number(($('btBenchBandX')||{}).value || BTref.benchBandX || 5),\n        hf2Idx: window.HF2I ? HF2I.exportState() : null\n")
rep("    const settings = data.settings || {};\n\n    if (!window.DATAPACK || !window.DATAPACK.loaded){", "    const settings = data.settings || {};\n    try{ if (window.HF2I && settings.hf2Idx) HF2I.importState(settings.hf2Idx); }catch(_){ }\n\n    if (!window.DATAPACK || !window.DATAPACK.loaded){", 2)
# SERIE AL DÍA AL PEDIRLA (encargo #1537): sin refresco diario del catálogo; al abrir un fondo con el último dato de
# hace más de 3 días se pide a Morningstar solo lo nuevo (hf2-cola.js, la misma guarda que fund-analyzer y la ficha)
# y lo que pasa se guarda en la base. Si Morningstar no contesta, lo guardado con su fecha; si no cuadra, marcado.
# AL INSTANTE (encargo #1582): se pinta YA con lo guardado y la cola va DESPUÉS, en segundo plano; cuando llega algo
# nuevo, la acción abierta (ficha, comparación o backtest) se repinta sola (__hfColaPendientes en el autoFlow).
# El único aviso es el que sirve a Rafa, junto al fondo y en llano: «Fondo con datos hasta el dd/mm/aaaa» (encargo #1595:
# antes iba a la franja de arriba). Solo se pide la cola de los ISIN: los índices IDX_* no están en Morningstar.
rep("""      const f = store[isin] || (store[isin] = {meta: {}, rows: [], updatedAt: Date.now()});
      f.rows = rows; f.updatedAt = Date.now();
      fdSigMap().set(isin, fdSig(isin));
      dpSyncToDatapack();
""", """      const f = store[isin] || (store[isin] = {meta: {}, rows: [], updatedAt: Date.now()});
      f.rows = rows; f.updatedAt = Date.now();
      fdSigMap().set(isin, fdSig(isin));
      dpSyncToDatapack();
      // solo los ISIN: los índices IDX_* (Investing) y las carteras C-* no están en Morningstar (encargo #1595: pedirles
      // la cola daba «no cuadra» / «serie hasta el …» con el nombre del índice a secas en la franja de arriba)
      if (window.hfColaAlDia && /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(isin)) fdColaEnSegundoPlano(isin, f, nombre, rows);
""")
rep("""  const fdPending = new Map();
  function fdEnsureSeries(isin){""", """  const fdPending = new Map();
  const fdColas = new Map();   // isin -> promesa de la cola de Morningstar (segundo plano, encargo #1582)
  function fdColaEnSegundoPlano(isin, f, nombre, rows){
    const pr = (async () => {
      let est;
      try{ est = await window.hfColaAlDia(isin, f, {}); }   // en memoria: la web no guarda nada (#1602)
      catch(e){ est = {estado: "guardada_sin_actualizar", hasta: String(rows[rows.length - 1].date).slice(0, 10), motivo: (e && e.message) || "error"}; }
      (window.__hfSerieEstado = window.__hfSerieEstado || {})[isin] = est;
      if (est.estado === "actualizada"){
        f.updatedAt = Date.now();
        dpSyncToDatapack();                       // guarda (fuera del modo incrustado) y deja la serie completa en memoria
      }
      // encargo #1595: el aviso ya NO va a la franja de arriba (a todo el ancho y con el nombre a secas parecía un fondo
      // que nadie había pedido): la v2 lo enseña junto al fondo («Fondo con datos hasta el …», hf2.js serieAviso) al
      // recibir hf:serie-al-dia; la franja queda para lo que impide usar la herramienta (no carga el repositorio).
      try{ window.dispatchEvent(new CustomEvent("hf:serie-al-dia", {detail: {isin, estado: est}})); }catch(_){ }
      return est;
    })();
    fdColas.set(isin, pr);
    return pr;
  }
  // ¿Ha llegado algo nuevo de Morningstar para lo abierto? Espera las colas en curso y dice cuántas añadieron días.
  window.__hfColaPendientes = async function(){
    const ps = Array.from(fdColas.values()); fdColas.clear();
    const rs = await Promise.allSettled(ps);
    return rs.filter(r => r.status === "fulfilled" && r.value && r.value.estado === "actualizada").length;
  };
  function fdEnsureSeries(isin){""")
# INCRUSTADO = SOLO LECTURA (encargo #1582): no se intenta guardar nada en la nube; antes lo intentaba, el bloqueo
# del modo incrustado lo rechazaba y salía «No se han podido guardar 1 fondo(s) en la nube» en la comparación del portal.
rep("""  async function fdSaveDirty(){
    let n = 0, err = 0;""", """  async function fdSaveDirty(){
    let n = 0, err = 0;
    if (window.HF_EMBED) return {n, err};""")
# la acción abierta se repinta sola cuando la cola trae días nuevos (una vez; la segunda pasada ya no pide nada)
rep("""      let result;
      if (action === "fund") result = await actionFund(isins);
      else if (action === "compare") result = await actionCompare(isins);
      else if (action === "backtest") result = await actionBacktest(isins, weights);
      else throw new Error("action desconocido: "+action);
""", """      const correr = async () => {
        if (action === "fund") return actionFund(isins);
        if (action === "compare") return actionCompare(isins);
        if (action === "backtest") return actionBacktest(isins, weights);
        throw new Error("action desconocido: "+action);
      };
      let result = await correr();
      if (window.__hfColaPendientes) window.__hfColaPendientes().then(async (n) => {
        if (!n) return;
        log("cola de Morningstar: " + n + " fondo(s) con días nuevos, se repinta");
        try{ await correr(); }catch(e){ console.warn("[autoFlow] repintado tras la cola", e); }
      });
""")
rep('dpSetStatus("ok","Ya está en el repositorio: "+isin+". Se actualiza solo cada noche.");',
    'dpSetStatus("ok","Cargado en esta pestaña: "+isin+". La web no da de alta fondos en la base: lo hace el servidor.");')
# LA WEB SOLO LEE (contrato de la base §1, encargo #1602): ni subir cambios ni borrar fondos de la base desde aquí
rep("""      const res = await fdSaveDirty();
      dpSetStatus(res.err?"warn":"ok", res.n+" fondo(s) con cambios guardados en la nube"+(res.err?" ("+res.err+" con error)":"")+".");""",
    """      await fdSaveDirty();
      dpSetStatus("info", "La web no guarda en la base de fondos: la pone al día el servidor (encargo #1602).");""")
rep("""    if (!confirm("¿Eliminar " + isin + " del datapack?")) return;
    fetch(SB_URL+"/rest/v1/funds?isin=eq."+encodeURIComponent(isin),{method:"DELETE",headers:SB_HDR()}).catch(function(e){console.warn(e);});
    delete store[isin];
    dpUpdateStats(); dpRenderFundsList(); dpSyncToDatapack();
    dpSetStatus("ok", isin + " eliminado.");""", """    if (!confirm("¿Quitar " + isin + " de esta pestaña? La base de fondos no se toca.")) return;
    delete store[isin];
    dpUpdateStats(); dpRenderFundsList(); dpSyncToDatapack();
    dpSetStatus("ok", isin + " quitado de esta pestaña (la base no se borra desde la web).");""")
rep('n+" fondos. Las series se actualizan solas cada noche en el servidor."',
    'n+" fondos. Lo nuevo de cada serie se pide a Morningstar al abrir el fondo."')
# ═══ VELOCIDAD (encargo #1596, sigue al #1582) ═══
# (a) el índice lee la fecha inicial y final de la ficha (meta.serieRango); los fondos sin ella (antes de la pasada de
#     fund-analyzer, tools/funddash_rango.py) se piden después, de 50 en 50 y solo esos, sin bloquear nada.
rep("""        all.forEach(f => {
          if (!f || !f.isin) return;
          const cur = store[f.isin];""", """        const sinRango = [];
        all.forEach(f => {
          if (!f || !f.isin) return;
          const rg = (f.meta && f.meta.serieRango) || {};
          if (!f.d1 && rg.d1){ f.d0 = rg.d0 || ""; f.d1 = rg.d1; }
          else if (!f.d1) sinRango.push(f.isin);
          const cur = store[f.isin];""")
rep("""        dpSyncToDatapack(); dpUpdateStats(); dpRenderFundsList();
        fdState("ok", all.length + " fondos" + (maxd ? " · datos hasta " + fdFmt(maxd) : ""));
        return all.length;""", """        dpSyncToDatapack(); dpUpdateStats(); dpRenderFundsList();
        fdState("ok", all.length + " fondos" + (maxd ? " · datos hasta " + fdFmt(maxd) : ""));
        fdRepoListo(all.length);
        if (sinRango.length) fdRangosQueFaltan(sinRango);
        return all.length;""")
rep("""  const fdPending = new Map();
  const fdColas = new Map();""", """  // fondos cuya ficha aún no trae meta.serieRango: su fecha inicial y final, leyendo la serie solo de esos (encargo #1596)
  async function fdRangosQueFaltan(isins){
    const sel = "isin,d0:rows->0->>date,d1:rows->-1->>date";
    let n = 0;
    for (let i = 0; i < isins.length; i += 50){
      const lote = isins.slice(i, i + 50);
      try{
        const r = await sbFetch(SB_URL + "/rest/v1/funds?select=" + encodeURIComponent(sel) + "&isin=in.(" + lote.map(encodeURIComponent).join(",") + ")", {headers: SB_HDR()});
        if (!r.ok) throw new Error("la nube respondió " + r.status);
        (await r.json()).forEach(f => {
          if (!f || !f.isin || !f.d1) return;
          const lz = fdLazyMap().get(f.isin);
          if (lz && !lz.d1){ lz.d0 = f.d0 ? String(f.d0).slice(0, 10) : ""; lz.d1 = String(f.d1).slice(0, 10); n++; }
        });
      }catch(e){ console.warn("[índice] fechas de " + lote.length + " fondos sin meta.serieRango", e); }
    }
    if (n){ dpSyncToDatapack(); dpUpdateStats(); dpRenderFundsList(); fdRepoListo(n); }
  }
  // el índice de fondos (o las fechas que faltaban) ya está en memoria: el buscador abierto rehace su lista (encargo
  // #1766: abierto en los ~2 s de carga se quedaba con lo que había y lo que faltaba salía como «Morningstar · Pedir alta»)
  function fdRepoListo(n){ try{ window.dispatchEvent(new CustomEvent("hf:repo-listo", {detail: {n}})); }catch(_){ } }
  const fdPending = new Map();
  const fdColas = new Map();""")
# (b) [#1602] la v2 ya no guarda series: el rango de la ficha lo pone el servidor (funddash_rango)
# (c) poner en memoria lo que trajo la apertura directa (hf2-abrir.js) sin esperar al índice
rep("  window.__fdStore = store;\n", """  window.__fdStore = store;
  window.__fdPoner = function(m){   // {clave: {meta, rows}} de HFABRIR.cargar → memoria (encargo #1596)
    let n = 0;
    Object.keys(m || {}).forEach(k => {
      const f = m[k];
      // clase sin serie propia con su clase parecida (encargo #1772): se guarda SOLO su ficha, para saber cuál cargar
      if (f && !store[k] && window.HFABRIR && HFABRIR.parecida(f)) store[k] = {meta: f.meta || {}, rows: [], updatedAt: Date.now()};
      if (!f || !Array.isArray(f.rows) || f.rows.length < 2) return;
      const cur = store[k];
      if (cur && cur.rows && cur.rows.length >= 2) return;            // ya estaba cargada: no se pisa
      store[k] = {meta: f.meta || (cur && cur.meta) || {}, rows: f.rows, updatedAt: Date.now()};
      fdLazyMap().set(k, window.HFABRIR ? HFABRIR.rango(f.rows) : {d0: "", d1: ""});
      fdSigMap().set(k, fdSig(k));
      n++;
      if (window.hfColaAlDia && /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(k)) fdColaEnSegundoPlano(k, store[k], (f.meta && f.meta.name) || k, f.rows);
    });
    if (n) dpSyncToDatapack();
    return n;
  };
""")
# (d) el autoFlow arranca con la página lista (antes, al terminar de cargar todo y +800 ms; encargo #1610: con
#     DOMContentLoaded, ~0,35 s antes en frío: Plotly es un <script> síncrono anterior, ya está), no espera al índice si
#     ya tiene los fondos que abre, sondea cada 50 ms (antes 250) y cambia de pestaña sin la pausa de 400 ms
rep("""    if (document.readyState === "complete") setTimeout(run, 800);
    else window.addEventListener("load", () => setTimeout(run, 800));""", """    if (document.readyState !== "loading") setTimeout(run, 0);
    else document.addEventListener("DOMContentLoaded", () => setTimeout(run, 0));   // encargo #1610: antes, con load""")
rep("""      try{ if (predicate()) return true; }catch(_){}
      await new Promise(r=>setTimeout(r, 250));""", """      try{ if (predicate()) return true; }catch(_){}
      await new Promise(r=>setTimeout(r, 50));""")
rep("    await new Promise(r=>setTimeout(r, 400));\n", "    await new Promise(r=>setTimeout(r, 30));\n", 3)
rep("""    try {
      // Wait for DATAPACK fully populated (loaded flag + funds array non-empty).""", """    try {
      if (window.HFIDX && HFIDX.abrir && window.__fdPoner){   // encargo #1596: los fondos que se abren, ya pedidos desde <head>
        try{ window.__fdPoner(await HFIDX.abrir); }catch(e){ log("apertura directa: " + ((e && e.message) || e) + "; se espera al índice"); }
      }
      // Wait for DATAPACK fully populated (loaded flag + funds array non-empty).""")
rep("""      let result = await correr();
      if (window.__hfColaPendientes) window.__hfColaPendientes().then(async (n) => {
        if (!n) return;
        log("cola de Morningstar: " + n + " fondo(s) con días nuevos, se repinta");
        try{ await correr(); }catch(e){ console.warn("[autoFlow] repintado tras la cola", e); }
      });
""", """      let result = await correr();
      // el portal quita su «Cargando…» en cuanto se ve el gráfico (antes, 2,5 s después) — encargo #1596
      if (window.hfEmbedAviso && !exportPdf) window.hfEmbedAviso("listo", (window.STATE && window.STATE.sourceName) || "");
      // repintados en fila (nunca dos a la vez): índices de referencia que llegan después y cola de Morningstar
      let fila = Promise.resolve();
      const repintar = (motivo) => { fila = fila.then(async () => {
        log(motivo + ", se repinta");
        try{ await correr(); }catch(e){ console.warn("[autoFlow] repintado: " + motivo, e); }
      }); return fila; };
      if (window.HFIDX && HFIDX.abrirRef && window.__fdPoner) HFIDX.abrirRef.then((m) => {
        if (window.__fdPoner(m)) repintar("índices de referencia cargados");
      });
      if (window.__hfColaPendientes) window.__hfColaPendientes().then(async (n) => {
        if (!n) return;
        repintar("cola de Morningstar: " + n + " fondo(s) con días nuevos");
      });
""")
# ═══ VELOCIDAD 2 (encargo #1610, sigue al #1596): primero lo que se ve ═══
# La ficha nueva (hf2) es lo que se ve; la vista clásica (#screen1 > * fuera de #hf2Fund) está fuera de pantalla y solo
# sirve para «Más análisis», PDF y análisis guardados. Antes, al abrir una ficha, la clásica se dibujaba TRES veces
# (computeAndRender con rolling 1 año, el change del selector y otra vez con 5 años: ~0,9 s) y la nueva salía después,
# en el siguiente tick de 300 ms. Ahora: (1) se pinta la nueva, (2) se deja pintar al navegador y se avisa al portal
# («listo») y (3) la clásica UNA vez, ya con el rolling de 5 años. Mismo estado final, mismas cifras.
# En la comparación, la nueva se pinta en cuanto cmpHandleInputs deja las series (sin esperar al tick).
rep("""      computeAndRender = function(){ try{ document.body.dataset.s1 = "1"; }catch(_){ }
        try{""", """      var s1Cabecera = HF.s1Cabecera = function(){ try{ document.body.dataset.s1 = "1"; }catch(_){ }   // encargo #1610: la usa el autoFlow antes de pintar la ficha nueva
        try{""")
rep("""        }catch(_){ } var r = _car.apply(this, arguments); try{ if (typeof resizePlotsIn==="function") setTimeout(function(){ resizePlotsIn("screen1"); }, 60); }catch(_){ } return r; };""",
    """        }catch(_){ } };
      computeAndRender = function(){ s1Cabecera(); var r = _car.apply(this, arguments); try{ if (typeof resizePlotsIn==="function") setTimeout(function(){ resizePlotsIn("screen1"); }, 60); }catch(_){ } return r; };""")
rep("""  function switchToScreen(screenId){""", """  // encargo #1610: deja que el navegador pinte lo ya dibujado (rAF + tarea; con tope por si la pestaña está oculta y no
  // hay rAF) y avisa una vez: evento hf-primer-grafico (librerías diferidas) y «listo» al portal si va incrustada
  let _primero = false;
  async function primerPintado(){
    await new Promise(r => { let ok = false; const fin = () => { if (!ok){ ok = true; setTimeout(r, 0); } };
      try{ requestAnimationFrame(fin); }catch(_){} setTimeout(fin, 100); });
    if (_primero) return; _primero = true;
    window.__hfPrimerGrafico = true;
    try{ document.dispatchEvent(new Event("hf-primer-grafico")); }catch(_){}
    const p = getParams(), pdf = p && ["1","true","yes"].includes(String(p.get("exportPdf") || "").toLowerCase());
    if (window.hfEmbedAviso && !pdf) window.hfEmbedAviso("listo", (window.STATE && window.STATE.sourceName) || "");
  }
  // la vista que se ve (hf2) en cuanto hay datos, sin esperar a su tick de 300 ms
  async function pintarVistaNueva(){
    if (!(window.HF2 && HF2.tick)) return;
    try{ HF2.tick(); }catch(e){ console.warn("[autoFlow] vista nueva", e); }
    await primerPintado();
  }

  function switchToScreen(screenId){""")
rep("""    if (typeof renderQuality === "function") renderQuality();
    if (typeof computeAndRender === "function") await computeAndRender();

    // [autoflow] Forzar rolling 5 años (60 meses).
    const _rollWinEl = document.getElementById("rollWin");
    if (_rollWinEl){
      _rollWinEl.value = "60";
      try{ _rollWinEl.dispatchEvent(new Event("change", {bubbles:true})); }catch(_){}
      try{ if (typeof computeAndRender === "function") await computeAndRender(); }catch(_){}
    }
""", """    // [autoflow] Forzar rolling 5 años (60 meses), ya antes del único dibujo de la vista clásica (encargo #1610)
    const _rollWinEl = document.getElementById("rollWin");
    if (_rollWinEl) _rollWinEl.value = "60";
    // primero la ficha que se ve; después, ya en pantalla, la vista clásica (encargo #1610)
    if (window.HF && HF.s1Cabecera){ HF.s1Cabecera(); await pintarVistaNueva(); }
    if (typeof renderQuality === "function") renderQuality();
    if (typeof computeAndRender === "function") await computeAndRender();
""")
# En la comparación, la vista nueva se pinta dentro de cmpHandleInputs en cuanto están las series, el periodo común y la
# info de cada hueco (HF.cmpInfo, la primera mitad de HF.cmpAfter), antes de los gráficos clásicos ocultos; el resto
# (lista de fondos, leyendas) sigue tras ellos como antes. Solo cuando lo pide el autoFlow (window.__hfAntesDeClasica).
rep("""  HF.cmpAfter = function(){
    if (!window.CMP) return;
    var slots = CMP.fundSlots || [];
    CMP.funds.forEach(function(f, k){ var s = slots[k]; if (s===undefined) return; try{ slotInfo[s] = infoFrom(f, slotSource(s)); }catch(_){} });
    document.body.dataset.cmp = CMP.funds.length ? "1" : "0";
    renderFunds();""", """  HF.cmpInfo = function(){   // info de cada hueco con fondo (la lee la vista nueva); encargo #1610
    if (!window.CMP) return;
    var slots = CMP.fundSlots || [];
    CMP.funds.forEach(function(f, k){ var s = slots[k]; if (s===undefined) return; try{ slotInfo[s] = infoFrom(f, slotSource(s)); }catch(_){} });
    document.body.dataset.cmp = CMP.funds.length ? "1" : "0";
  };
  HF.cmpAfter = function(){
    if (!window.CMP) return;
    HF.cmpInfo();
    renderFunds();""")
rep("""    // auto-render if ready
    renderCmpGrowth();""", """    // encargo #1610: al abrir una comparación (autoFlow), primero la vista nueva (lo que se ve) y después la clásica
    if (window.__hfAntesDeClasica){
      const antes = window.__hfAntesDeClasica; window.__hfAntesDeClasica = null;
      try{ if (window.HF && HF.cmpInfo) HF.cmpInfo(); await antes(); }catch(e){ console.warn("[HF] vista nueva primero", e); }
    }
    // auto-render if ready
    renderCmpGrowth();""")
rep("""    await cmpHandleInputs();

    // [autoflow] Rolling: 5y por defecto, 3y si el histórico común no llega.""", """    window.__hfAntesDeClasica = pintarVistaNueva;   // encargo #1610: la comparación que se ve, antes que la clásica
    await cmpHandleInputs();
    window.__hfAntesDeClasica = null;
    await pintarVistaNueva();   // si cmpHandleInputs salió antes (sin fondos), sin esperar al tick de 300 ms

    // [autoflow] Rolling: 5y por defecto, 3y si el histórico común no llega.""")
rep("""        await exportPdfFromScreen(result.screenId, filename);""", """        if (window.HFLibs) await HFLibs.cargar();   // encargo #1610: Excel/PDF se cargan tras el primer gráfico
        await exportPdfFromScreen(result.screenId, filename);""")

# (e) las librerías de Excel y PDF ya no bloquean el primer gráfico: se cargan al terminar la página (solo se usan al
#     exportar); Plotly sigue antes porque pinta los gráficos
#     encargo #1610: si la página abre una ficha o una comparación (?action=), se cargan DESPUÉS del primer gráfico
#     (evento hf-primer-grafico; si no llega, a los 4 s), para que leerlas (~1 MB) no se cruce con el dibujo. El PDF
#     automático (exportPdf=1) las espera con HFLibs.cargar().
LIBS_DIFERIDAS = """<script id="hfLibsDiferidas">
window.HFLibs = (function(){
  var pr = null;
  function cargar(){
    if (pr) return pr;
    var urls = ["https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js",
      "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js",
      "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
      "https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js"];
    pr = new Promise(function(res){
      var n = urls.length;
      urls.forEach(function(u){
        var sc = document.createElement("script"); sc.src = u; sc.async = false;   // en orden: autotable va tras jspdf
        sc.onload = sc.onerror = function(){ if (--n === 0) res(); };
        document.head.appendChild(sc);
      });
    });
    return pr;
  }
  return { cargar: cargar };
})();
window.addEventListener("load", function(){
  if (!/[?&]action=/.test(location.search) || window.__hfPrimerGrafico) return void setTimeout(HFLibs.cargar, 0);
  var t = setTimeout(HFLibs.cargar, 4000);
  document.addEventListener("hf-primer-grafico", function(){ clearTimeout(t); setTimeout(HFLibs.cargar, 300); }, { once: true });
});
</script>
"""
rep("""<script src="https://cdn.plot.ly/plotly-2.30.0.min.js"></script><style id="plotly.js-style-global"></style>
<script src="https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js"></script>
<!-- PDF deliverables: jsPDF + jspdf-autotable (legacy: html2canvas se mantiene por compatibilidad) -->
<script src="https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js"></script>
""", """<script src="https://cdn.plot.ly/plotly-cartesian-2.30.0.min.js"></script><style id="plotly.js-style-global"></style>
""" + LIBS_DIFERIDAS)
# encargo #1610: Plotly en su paquete «cartesian» de la MISMA versión (2.30.0): solo trae los tipos cartesianos; la página
# solo usa scatter, bar y heatmap (lo comprueba tests/v2-primero-lo-visible.test.mjs). 1,3 MB en vez de 3,6 MB: menos que
# bajar en frío y ~la mitad que leer al arrancar, también con todo ya en el navegador.
js = "\n".join((here / f).read_text(encoding="utf-8") for f in ("hf2.js", "hf2-pick.js", "hf2-idx.js", "hf2-bt.js", "hf2-cola.js"))
js = js.replace("__CAT_URL__", cfg["catalog_url"]).replace("__CAT_KEY__", cfg["catalog_anon_key"])
# registro de fondos cerrados (encargo #1851): copia TAL CUAL del de fund-analyzer; en la página, solo lo que enseña la ficha
_reg = json.loads((here / "clases_cerradas.json").read_text(encoding="utf-8"))
_reg = {"fondos": [{k: f.get(k) for k in ("fondo", "isins", "estado", "fecha", "motivo")} for f in _reg.get("fondos", [])]}
assert js.count('"__HF_CERRADOS__"') == 1, "hf2-cola.js sin el hueco del registro de cerrados"
js = js.replace('"__HF_CERRADOS__"', json.dumps(_reg, ensure_ascii=False).replace("</", r"<\/"))
# CSS en <head>, antes del primer pintado: con la cabecera ya visible (aviso de carga, #1543) un estilo al final del documento
# dejaba un instante la cabecera sin estilo. Mismo orden relativo que antes (hf-skin, hf2-css); el JS sigue al final.
skin = re.search(r'<style id="hf-skin">.*?</style>\n?', s, re.S)
assert skin, "no encuentro hf-skin"
rep(skin.group(0), "")
rep("</head>", skin.group(0) + '<style id="hf2-css">\n' + css + "\n</style>\n</head>")
rep("</body>", '<script id="hf2-layer">\n' + js + "\n</script>\n</body>")
# LA WEB SOLO LEE (contrato de la base §1, encargo #1602): fdSaveDirty ya no escribe nada en la base de fondos (antes
# guardaba la ficha y la serie que hubiera cambiado en la pestaña; ahora lo hace solo el servidor, con su clave).
_i = s.index("  async function fdSaveDirty(){")
_fin = "\n    return {n, err};\n  }\n"
_j = s.index(_fin, _i) + len(_fin)
s = s[:_i] + "  async function fdSaveDirty(){   // la web NO escribe en la base de fondos (contrato §1, encargo #1602)\n    return {n: 0, err: 0};\n  }\n" + s[_j:]
rep("el.innerHTML='✅ Sincronización automática activa (Supabase). Los cambios se guardan en la nube al instante.';",
    "el.innerHTML='Solo lectura: la base de fondos la pone al día el servidor (encargo #1602).';")
out = pathlib.Path(sys.argv[1]); out.write_text(s, encoding="utf-8"); print("ok", len(s))
