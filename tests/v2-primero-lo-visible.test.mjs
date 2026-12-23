// Primero lo que se ve (encargo #1610, sigue al #1596): node tests/v2-primero-lo-visible.test.mjs [v2/index.html]
// Al abrir una ficha o una comparación (?action=fund|compare, también incrustada en el portal): el autoFlow arranca con la
// página lista (DOMContentLoaded, no load), pinta primero la vista nueva (la que se ve), deja pintar al navegador, avisa
// «listo» al portal y solo después dibuja la vista clásica oculta, UNA vez y ya con el rolling de 5 años (antes, tres).
// Excel y PDF se cargan tras el primer gráfico; el PDF automático los espera.
import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const H = fs.readFileSync(process.argv[2] || new URL("../v2/index.html", import.meta.url), "utf8");
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };
const trozo = (desde, hasta) => { const i = H.indexOf(desde); assert.ok(i >= 0, "no encuentro " + desde); const j = H.indexOf(hasta, i); assert.ok(j > i, "no encuentro " + hasta); return H.slice(i, j); };

// 1. Arranque con la página lista, no al terminar de cargar todo.
const boot = trozo("  function bootstrap(){", "  bootstrap();");
ok(boot.includes('document.addEventListener("DOMContentLoaded", () => setTimeout(run, 0))'), "el autoFlow arranca con DOMContentLoaded");
ok(!boot.includes('addEventListener("load"'), "el autoFlow ya no espera a load");

// 2. Ficha: la vista nueva antes que la clásica, y la clásica una sola vez con el rolling de 5 años ya puesto.
const fund = trozo("  async function actionFund(isins){", "  async function actionCompare(isins){");
const iRoll = fund.indexOf('_rollWinEl.value = "60"'), iNueva = fund.indexOf("await pintarVistaNueva()"), iClasica = fund.indexOf("await computeAndRender()");
ok(iRoll > 0 && iNueva > iRoll && iClasica > iNueva, "rolling 5 años → vista nueva → vista clásica");
ok(fund.includes("HF.s1Cabecera(); await pintarVistaNueva();"), "la cabecera (nombre y marca de fondo cargado) antes de pintar la vista nueva");
eq(fund.split("computeAndRender()").length - 1, 1, "la vista clásica se dibuja una sola vez");
ok(!fund.includes("dispatchEvent"), "sin el change del selector de rolling (dibujaba otra vez la vista clásica)");
ok(H.includes("var s1Cabecera = HF.s1Cabecera = function(){") && H.includes("computeAndRender = function(){ s1Cabecera(); var r = _car.apply(this, arguments);"),
  "computeAndRender sigue poniendo la cabecera como antes");

// 3. Comparación: la vista nueva en cuanto cmpHandleInputs deja las series, sin esperar al tick de 300 ms.
const cmp = trozo("  async function actionCompare(isins){", "  async function actionBacktest(isins, weights){");
ok(cmp.indexOf("window.__hfAntesDeClasica = pintarVistaNueva;") >= 0 && cmp.indexOf("window.__hfAntesDeClasica = pintarVistaNueva;") < cmp.indexOf("await cmpHandleInputs();"),
  "comparación: pide la vista nueva antes de los gráficos clásicos");
ok(cmp.indexOf("await pintarVistaNueva()") > cmp.indexOf("await cmpHandleInputs();"), "y, si cmpHandleInputs salió antes, la pinta igual");
const inputs = trozo("  cmpHandleInputs = async function(){", "  // Re-bind change listeners to use the patched handler");
const iAntes = inputs.indexOf("await antes();"), iGrowth = inputs.indexOf("renderCmpGrowth();"), iRango = inputs.indexOf("CMP.range = { commonStart:start, commonEnd:end };");
ok(iRango > 0 && iAntes > iRango && iGrowth > iAntes, "dentro de cmpHandleInputs: periodo común → vista nueva → gráficos clásicos");
ok(inputs.indexOf("HF.cmpInfo(); await antes();") > 0 && inputs.lastIndexOf("HF.cmpAfter()") > iGrowth, "la info de los huecos antes; lista de fondos y leyendas, tras los clásicos como antes");
ok(/HF\.cmpAfter = function\(\)\{\r?\n    if \(!window\.CMP\) return;\r?\n    HF\.cmpInfo\(\);\r?\n    renderFunds\(\);/.test(H), "HF.cmpAfter sigue haciendo lo mismo (cmpInfo + lista + leyendas)");

// 4. primerPintado: deja pintar (rAF o, si no hay, a los 100 ms), avisa una sola vez y no avisa «listo» con exportPdf.
const fuente = trozo("  let _primero = false;", "  function switchToScreen(screenId){");
async function probar(search, conRaf){
  const eventos = [], avisos = [];
  const ctx = {
    URLSearchParams, console: { warn(){} }, Event: class { constructor(t){ this.type = t; } },
    getParams: () => new URLSearchParams(search),
    document: { dispatchEvent: e => eventos.push(e.type) },
    requestAnimationFrame: conRaf ? (fn => setTimeout(fn, 1)) : (() => {}),
    setTimeout, STATE: { sourceName: "Fondo X" },
    hfEmbedAviso: (estado, msg) => avisos.push([estado, msg]),
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fuente + "\nwindow.primerPintado = primerPintado;", ctx);
  const t0 = Date.now();
  await ctx.primerPintado(); await ctx.primerPintado();
  return { eventos, avisos, ms: Date.now() - t0, marca: ctx.__hfPrimerGrafico };
}
{
  const r = await probar("?embed=1&action=fund&isins=LU0034353002", true);
  eq(r.eventos, ["hf-primer-grafico"], "el evento sale una sola vez");
  eq(r.avisos, [["listo", "Fondo X"]], "«listo» al portal una sola vez, en cuanto se ve el gráfico");
  ok(r.marca === true, "deja la marca para quien llegue tarde (librerías diferidas)");
}
{
  const r = await probar("?action=fund&isins=LU0034353002&exportPdf=1", false);
  eq(r.avisos, [], "con exportPdf no se dice «listo» hasta tener el PDF");
  ok(r.ms >= 90, "sin rAF (pestaña oculta) sigue a los 100 ms y no se queda colgado");
}

// 5. Librerías de Excel y PDF: en una ficha o comparación, después del primer gráfico; si no, al cargar la página.
const libs = /<script id="hfLibsDiferidas">([\s\S]*?)<\/script>/.exec(H);
ok(libs, "falta el cargador de librerías diferidas");
ok(!/<script src="[^"]*(xlsx|jspdf|html2canvas)[^"]*"><\/script>/.test(H), "Excel y PDF no bloquean la página");
function cargador(search, primero){
  const pedidas = [], ev = {}, wev = {}, timers = [];
  const ctx = {
    location: { search }, __hfPrimerGrafico: primero,
    setTimeout: (fn, ms) => { timers.push([fn, ms]); return timers.length; }, clearTimeout: id => { if (timers[id - 1]) timers[id - 1][0] = null; },
    document: {
      createElement: () => ({}), head: { appendChild: sc => pedidas.push(sc) },
      addEventListener: (t, fn) => { ev[t] = fn; },
    },
    addEventListener: (t, fn) => { wev[t] = fn; },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(libs[1], ctx);
  const correr = (max) => { timers.splice(0).forEach(([fn, ms]) => { if (fn && ms <= max) fn(); }); };
  return { ctx, pedidas, ev, wev, correr };
}
{
  const c = cargador("", false);
  c.wev.load(); c.correr(0);
  eq(c.pedidas.length, 4, "sin action: las cuatro librerías al cargar la página");
  ok(c.pedidas.every(s => s.async === false), "en orden (autotable va tras jspdf)");
}
{
  const c = cargador("?action=fund&isins=LU0034353002", false);
  c.wev.load(); c.correr(300);
  eq(c.pedidas.length, 0, "con action: nada antes del primer gráfico");
  c.ev["hf-primer-grafico"](); c.correr(300);
  eq(c.pedidas.length, 4, "con action: tras el primer gráfico");
}
{
  const c = cargador("?action=compare&isins=A,B", true);
  c.wev.load(); c.correr(0);
  eq(c.pedidas.length, 4, "si el primer gráfico salió antes de load, se cargan ya");
}
{
  const c = cargador("?action=fund&isins=LU0034353002", false);
  c.wev.load(); c.correr(4000);
  eq(c.pedidas.length, 4, "si el primer gráfico no llega, a los 4 s");
}
{
  const c = cargador("", false);
  const p1 = c.ctx.HFLibs.cargar(), p2 = c.ctx.HFLibs.cargar();
  ok(p1 === p2 && c.pedidas.length === 4, "cargar() es idempotente");
  let hecho = false; p1.then(() => { hecho = true; });
  c.pedidas.forEach(s => s.onload());
  await p1; ok(hecho, "cargar() se resuelve cuando han llegado todas");
}
const pdf = trozo("      if (exportPdf){", "      showStatus(\"✅ Completado\"");
ok(pdf.indexOf("await HFLibs.cargar()") >= 0 && pdf.indexOf("await HFLibs.cargar()") < pdf.indexOf("await exportPdfFromScreen("), "el PDF automático espera a las librerías");

// 6. Plotly «cartesian» de la misma versión: solo vale si la página no usa más tipos de gráfico que scatter, bar y heatmap.
ok(H.includes('<script src="https://cdn.plot.ly/plotly-cartesian-2.30.0.min.js"></script>') && !H.includes("plotly-2.30.0.min.js"), "Plotly cartesian 2.30.0");
const tipos = new Set([...H.matchAll(/type\s*:\s*["'](scatter\w*|bar|heatmap|box|violin|histogram\w*|pie|contour\w*|candlestick|ohlc|waterfall|funnel\w*|indicator|table|sankey|treemap|sunburst|choropleth\w*|scattergeo|surface|mesh3d|parcoords|splom|densitymapbox|image)["']/g)].map(m => m[1]));
eq([...tipos].sort(), ["bar", "heatmap", "scatter"], "tipos de gráfico de la página (todos en el paquete cartesian)");

console.log("v2-primero-lo-visible: " + n + " comprobaciones OK");
