// Arranque de la v2 y aviso de carga (encargo #1543): node tests/carga-aviso.test.mjs [v2/index.html]
// Antes: pantalla en blanco hasta que bajaban 5 librerías (~13 s en móvil con red lenta) y el repositorio de fondos solo se
// pedía al acabar de ejecutar 1 MB de JS. Ahora el aviso «Cargando…» sale con la cabecera, las páginas del repositorio salen
// desde <head> y las librerías van después de la cabecera. Se ejecuta el script de <head> con un navegador falso.
import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const H = fs.readFileSync(process.argv[2] || new URL("../v2/index.html", import.meta.url), "utf8");
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const at = s => { const i = H.indexOf(s); assert.ok(i >= 0, "no encuentro " + s); assert.equal(H.indexOf(s, i + 1), -1, "hay más de uno: " + s); return i; };

// 1. Orden del documento: aviso y petición del repositorio antes que nada pesado; CSS en <head>; librerías tras la cabecera.
const head = H.indexOf("</head>");
ok(at('<script id="hfCargaIdx">') < at('<link rel="stylesheet" href="https://fonts.googleapis.com'), "la petición del repositorio sale antes que las fuentes");
ok(at('<script id="hfCargaIdx">') < head, "el script de arranque está en <head>");
for (const id of ['id="hf-skin"', 'id="hf2-css"', 'id="hfCargaCss"']) ok(at("<style " + id) < head, id + " va en <head> (sin él la cabecera pinta sin estilo)");
ok(at('<div id="hfCarga"') > head && at('<div id="hfCarga"') < at('<header class="hfTop">'), "el aviso va justo antes de la cabecera");
for (const lib of ["plotly-cartesian-2.30.0.min.js", "xlsx@0.18.5", "html2canvas.min.js", "jspdf.umd.min.js", "jspdf.plugin.autotable.min.js"]) {
  const i = H.indexOf(lib); ok(i > at('</header>'), lib + " ya no bloquea el pintado desde <head>");
}
ok(at('id="hf2-layer"') > at("jspdf.plugin.autotable.min.js"), "la capa HF2 se ejecuta con las librerías ya cargadas");
ok(at('<link rel="preconnect" href="https://dcnvdaaexyuhqvyrrkob.supabase.co" crossorigin>') < head, "conexión anticipada al repositorio");

// 2. Un solo sitio para la URL y la clave: salen de la capa de datos.
const url = /const SB_URL\s*=\s*"([^"]+)"/.exec(H)[1], key = /const SB_KEY\s*=\s*"([^"]+)"/.exec(H)[1];
const src = /<script id="hfCargaIdx">([\s\S]*?)<\/script>/.exec(H)[1];
ok(src.includes('var U = "' + url + '", K = "' + key + '"'), "el script de <head> usa la misma URL y clave que fdLoadIndex");

// 3. El script con un navegador falso.
function navegador(){
  const pedidas = [], clases = new Set(), els = {}, timers = [];
  const mk = id => (els[id] = { id, textContent: "", className: "", classList: {
    add(c){ const s = new Set(els[id].className.split(" ").filter(Boolean)); s.add(c); els[id].className = [...s].join(" "); },
    remove(...c){ const s = new Set(els[id].className.split(" ").filter(Boolean)); c.forEach(x => s.delete(x)); els[id].className = [...s].join(" "); },
    contains(c){ return els[id].className.split(" ").includes(c); } } });
  ["hfCarga", "hfCargaT", "hfCargaS", "hfCargaR", "hfCargaX"].forEach(mk);
  const ctx = {
    document: { getElementById: id => els[id] || null, documentElement: { classList: { add: c => clases.add(c), remove: c => clases.delete(c) } } },
    fetch: (u, o) => { pedidas.push([u, o]); return Promise.resolve({ ok: true, json: async () => [{ isin: "X" }] }); },
    setTimeout: (f, ms) => { timers.push({ f, ms, vivo: true }); return timers.length; },
    clearTimeout: i => { if (timers[i - 1]) timers[i - 1].vivo = false; },
    encodeURIComponent, Promise, location: { reload(){ ctx._recargado = true; } },
  };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(src, ctx);
  return { ctx, pedidas, clases, els, timers };
}
{
  const { ctx, pedidas, clases, els, timers } = navegador();
  ok(pedidas.length === 4, "pide 4 páginas del repositorio al arrancar");
  ok(pedidas.map(p => /offset=(\d+)/.exec(p[0])[1]).join() === "0,200,400,600", "páginas de 200 en paralelo");
  ok(pedidas.every(p => p[0].startsWith(url + "/rest/v1/funds?select=") && p[1].headers.apikey === key), "cada una con la URL y la clave de la capa de datos");
  // encargo #1596: la fecha inicial y final ya no se leen de la serie (la base leía la serie entera de cada fondo: ~1 s por
  // página y error 500 por tiempo); van en la ficha, meta.serieRango
  ok(decodeURIComponent(pedidas[0][0]).includes("select=isin,updated_at,meta&"), "solo isin, updated_at y la ficha");
  ok(!decodeURIComponent(pedidas[0][0]).includes("rows"), "el índice no lee series");
  ok(ctx.HFIDX.url(0) === pedidas[0][0], "fdLoadIndex pide con la misma URL");
  // recoger lo ya pedido: una sola vez por página
  ok(ctx.HFIDX.take(0) && !ctx.HFIDX.take(0), "cada página se recoge una vez");
  ok(ctx.HFIDX.take(800) === null, "más allá de la 4.ª, petición normal");

  // aviso: encendido desde el arranque, texto, retraso y apagado
  ctx.HFCarga.pintar();
  ok(clases.has("hfCargando") && els.hfCargaT.textContent === "Cargando fondos…", "el aviso sale desde el principio");
  ok(els.hfCarga.className.includes("rec"), "durante la carga inicial ofrece recargar si tarda mucho");
  ctx.HFCarga.on("s:ES1", "Cargando series…");
  ok(els.hfCargaT.textContent === "Cargando series…", "enseña lo último que se pide");
  const [t4, t20] = timers.filter(t => t.vivo).map(t => t.ms); ok(t4 === 4000 && t20 === 20000, "a los 4 s «puede tardar» y a los 20 s «más de lo normal»");
  timers.filter(t => t.vivo)[0].f(); ok(els.hfCarga.className.includes("lento") && /unos segundos/.test(els.hfCargaS.textContent), "a los 4 s avisa de que puede tardar");
  timers.filter(t => t.vivo)[1].f(); ok(els.hfCarga.className.includes("muy") && /más de lo normal/.test(els.hfCargaS.textContent), "a los 20 s lo dice en llano");
  ctx.HFCarga.off("repo"); ok(clases.has("hfCargando"), "sigue mientras quede algo pidiéndose");
  ctx.HFCarga.off("s:ES1"); ok(!clases.has("hfCargando") && !els.hfCarga.className.includes("lento") && !timers.some(t => t.vivo), "al acabar todo se apaga y para los relojes");
  // error con reintento
  let reint = 0; ctx.HFCarga.error("No se ha podido cargar la serie.", () => reint++);
  ok(clases.has("hfCargando") && els.hfCarga.className.includes("err") && els.hfCargaR.textContent === "Reintentar", "un fallo se dice en llano con botón de reintentar");
  ctx.HFCarga.accion(); ok(reint === 1 && !clases.has("hfCargando"), "reintentar vuelve a pedir y cierra el aviso");
  ctx.HFCarga.error("Sin conexión."); ctx.HFCarga.accion(); ok(ctx._recargado === true, "sin función de reintento, recarga la página");
}

// 4. fdLoadIndex y fdEnsureSeries usan el aviso y recogen lo pedido desde <head>.
const li = H.slice(at("function fdLoadIndex(manual){"), at("const fdPending = new Map();"));
ok(li.includes("window.HFIDX") && li.includes("pre.take(off)") && li.includes("manual ? null : window.HFIDX"), "la primera carga recoge lo pedido desde <head>; «Reintentar» pide de nuevo");
ok(li.includes('HFCarga.on("repo"') && li.includes("HFCarga.off('repo')"), "el repositorio enciende y apaga el aviso (también si falla)");
const es = H.slice(at("function fdEnsureSeries(isin){"), at("async function fdEnsureMany("));
ok(es.includes('HFCarga.on("s:" + isin') && es.includes("HFCarga.off('s:' + isin)"), "cada serie enciende y apaga el aviso");
// 5. Un índice cuya serie falla no se reintenta en bucle: se avisa y se puede reintentar.
ok(/FAILED\[x\.k\] = 1;[\s\S]{0,200}HFCarga\.error\(/.test(H), "serie de índice caída: aviso con reintento, no bucle");
// 6. Móvil: la barra no se fuerza a una línea por debajo de 901 px (las pestañas se salían de la pantalla).
ok(H.includes("@media (min-width:901px){ .hfTop, .hfTop__in, .hfTop > div{ flex-wrap:nowrap !important; } }"), "barra superior de dos filas en móvil");
console.log("OK: " + n + " comprobaciones");
