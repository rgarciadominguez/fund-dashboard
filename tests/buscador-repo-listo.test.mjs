// Buscador abierto mientras carga el índice de fondos (encargo #1766): node tests/buscador-repo-listo.test.mjs
// Antes la lista se construía al abrir y no se rehacía: abierto en los ~2 s de carga se quedaba vacía y lo que faltaba
// salía como «Morningstar · Pedir alta». Ahora el índice avisa al terminar (hf:repo-listo) y el buscador rehace su lista.
import fs from "node:fs";
import assert from "node:assert/strict";
import vm from "node:vm";
const leer = p => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
let n = 0;
const B = leer("v2/src/build.py"), K = leer("v2/src/hf2-pick.js"), I = leer("v2/index.html");
assert.ok(/fdState\("ok"[^\n]*\n\s*fdRepoListo\(all\.length\);/.test(B), "el índice avisa al terminar"); n++;
assert.ok(/dpRenderFundsList\(\); fdRepoListo\(n\);/.test(B), "y al completar las fechas que faltaban"); n++;
assert.ok(I.includes('new CustomEvent("hf:repo-listo"') && I.includes('addEventListener("hf:repo-listo", repoListo)'),
  "v2/index.html sin reconstruir (python v2/src/build.py v2/index.html)"); n++;
// el buscador, de verdad: abierto con el índice vacío, se rellena al llegar hf:repo-listo sin perder lo escrito
const oyentes = {}, el = {};
const nodo = id => el[id] || (el[id] = { id, hidden: true, value: "", innerHTML: "", textContent: "", className: "", style: {}, scrollTop: 0,
  dataset: {}, addEventListener(){}, focus(){}, querySelectorAll(){ return []; }, appendChild(){}, classList: { add(){}, remove(){} } });
const win = { __fdStore: {}, addEventListener(t, f){ (oyentes[t] = oyentes[t] || []).push(f); }, setTimeout: () => 0, clearTimeout(){},
  fetch: () => new Promise(() => {}), console };
const doc = { readyState: "complete", getElementById: id => (id === "hf2Pick" && !el.hf2Pick) ? null : nodo(id),
  createElement: () => nodo("x" + Math.random()), body: { appendChild(n){ el.hf2Pick = n; }, classList: { add(){}, remove(){} } },
  addEventListener(){}, head: { appendChild(){} } };
win.window = win; win.document = doc;
vm.runInNewContext(K, Object.assign(win, { document: doc, window: win, fetch: win.fetch, setTimeout: win.setTimeout, clearTimeout: win.clearTimeout,
  Promise, Map, Object, Array, String, Number, Math, JSON, Error, isFinite }));
win.HF2P.open({ kind: "screen1" });
win.HF2P.state.q = "magallanes";
assert.equal(win.HF2P.state.rows.length, 0, "al abrir no hay índice"); n++;
win.__fdStore.ES0159259011 = { meta: { name: "Magallanes European Equity M, FI" }, rows: [{ date: "2010-01-04" }, { date: "2026-12-23" }] };
(oyentes["hf:repo-listo"] || []).forEach(f => f({ detail: { n: 1 } }));
assert.equal(win.HF2P.state.rows.length, 1, "la lista se rehace con el índice ya cargado"); n++;
assert.equal(win.HF2P.state.q, "magallanes", "sin perder lo escrito"); n++;
assert.ok(win.HF2P.state.vis.some(v => v.src === "repo" && v.isin === "ES0159259011"), "sale en la lista de la base"); n++;
console.log("buscador-repo-listo: " + n + " comprobaciones OK");
