// Ejes en % de la v2 sin marcas repetidas (encargo #1748): node tests/v2-eje-pct.test.mjs
// Con «.0%» fijo y una caída pequeña (ES0175316019, −1,9 %) Plotly ponía marcas cada 0,5 % y el eje decía
// «0 %, −1 %, −1 %, −2 %, −2 %». pctFmt (v2/src/hf2.js) da los decimales que necesita el paso de Plotly;
// con rangos grandes sigue siendo «.0%» (los fondos con caídas grandes no cambian).
import fs from "node:fs";
import assert from "node:assert/strict";
const J = fs.readFileSync(new URL("../v2/src/hf2.js", import.meta.url), "utf8");
const IDX = fs.readFileSync(new URL("../v2/index.html", import.meta.url), "utf8");
function sacar(H, nombre){
  const at = H.indexOf("function " + nombre + "(");
  assert.ok(at >= 0, "no encuentro " + nombre);
  let i = H.indexOf("{", at), dep = 0, j = i;
  for (; j < H.length; j++){ if (H[j] === "{") dep++; else if (H[j] === "}"){ dep--; if (!dep) break; } }
  return H.slice(at, j + 1);
}
const pctFmt = new Function(sacar(J, "pctFmt") + "\nreturn pctFmt;")();
let n = 0;

// paso que elige Plotly 2.x en un eje lineal con nticks: base·(primer 2, 5 o 10 MAYOR que rango/nticks/base)
// (Lib.roundUp devuelve el primero estrictamente mayor), marcas en múltiplos del paso dentro del rango.
function marcasPlotly(lo, hi, nt = 6){
  const r = Math.abs(hi - lo) / nt, b = Math.pow(10, Math.floor(Math.log10(r))), k = r / b;
  const step = b * (k < 2 ? 2 : k < 5 ? 5 : 10), out = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-12; v += step) out.push(v);
  return out;
}
// lo que pinta Plotly (d3-format) con «.d%» / «.d~%»: d decimales y, con «~», sin ceros finales
function pinta(v, fmt){
  const m = /^(\+?)\.(\d+)(~?)%$/.exec(fmt); assert.ok(m, "formato raro " + fmt);
  let s = (Math.abs(v) * 100).toFixed(Number(m[2]));
  if (m[3] && s.includes(".")) s = s.replace(/\.?0+$/, "");
  const cero = Number(s) === 0;
  return (cero ? (m[1] ? "+" : "") : v < 0 ? "−" : m[1] ? "+" : "") + s.replace(".", ",") + "%";   // separators ",."
}
function sinRepetir(lo, hi, sign){
  const fmt = pctFmt(lo, hi, sign), t = marcasPlotly(lo, hi).map(v => pinta(v, fmt));
  assert.equal(new Set(t).size, t.length, `[${lo}, ${hi}] con ${fmt}: ${t.join(", ")}`); n++;
  return { fmt, t };
}

// 1) el caso de la ficha: rango del eje de caídas con caída de −1,9 % (min(−2 %, mdd)·1,22 … +0,4 %)
const caso = sinRepetir(-0.02 * 1.22, 0.004);
assert.equal(caso.fmt, ".1~%"); n++;
assert.deepEqual(caso.t, ["−2%", "−1,5%", "−1%", "−0,5%", "0%"]); n++;

// 2) rangos grandes: el formato de siempre (ES0159259011, caída de −34 %, no cambia)
assert.equal(pctFmt(-0.342 * 1.22, 0.004), ".0%"); n++;
assert.equal(pctFmt(-0.1, 2.1, true), "+.0%"); n++;
assert.equal(pctFmt(-0.08, 0.004), ".0%"); n++;   // paso 2 %: entero basta

// 3) barrido: ningún rango entre 0,05 y 300 puntos repite marcas, con y sin signo
for (let w = 0.0005; w < 3; w *= 1.07){ sinRepetir(-w, 0.004, false); sinRepetir(-w * 0.3, w, true); }

// 4) rango vacío o roto: no revienta y vuelve al formato entero
assert.equal(pctFmt(0, 0), ".0%"); n++;
assert.equal(pctFmt(NaN, 0.1, true), "+.0%"); n++;

// 5) los ejes en % con rango calculado usan pctFmt (no «.0%» fijo) y la v2 publicada lleva el cambio
for (const f of ["plotEvolution", "plotDrawdown", "plotLoss", "ddRender"]){
  const src = sacar(J, f);
  assert.match(src, /tickformat: pctFmt\(/, f + " usa pctFmt"); n++;
  assert.doesNotMatch(src, /tickformat: "\+?\.0%"/, f + " sin «.0%» fijo"); n++;
}
assert.match(IDX, /function pctFmt\(lo, hi, sign, nt\)/, "v2/index.html reconstruido con build.py"); n++;
console.log("ok", n);
