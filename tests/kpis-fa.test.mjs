// KPIs del comparador leídos de fund-analyzer (encargo #1382): node tests/kpis-fa.test.mjs
// El dashboard NO calcula estos KPIs: los lee de meta.kpisFA (los copia fund-analyzer, tools/funddash_sync --kpis) y los
// pinta con hfKpisFA. Aquí: formato, ventana sin historia suficiente («—» con motivo) y que no se inventa nada.
import fs from "node:fs";
import assert from "node:assert/strict";
const H = fs.readFileSync(new URL("../index_fixed.html", import.meta.url), "utf8");
function sacar(nombre){
  const at = H.indexOf("function " + nombre + "(");
  assert.ok(at >= 0, "no encuentro " + nombre);
  let i = H.indexOf("{", at), dep = 0, j = i;
  for (; j < H.length; j++){ if (H[j] === "{") dep++; else if (H[j] === "}"){ dep--; if (!dep) break; } }
  return H.slice(at, j + 1);
}
const c0 = H.indexOf("const HF_KPIS_FA = ");
const constante = H.slice(c0, H.indexOf("];", c0) + 2);
const F = new Function(constante + "\n" + sacar("hfKpisFA") + "\nreturn {HF_KPIS_FA, hfKpisFA};")();
let n = 0;
// Las claves son las de fund-analyzer (morningstar_daily.CLAVES_KPIS_COMPARADOR + volatilidad), sin historia_anios.
assert.deepEqual(F.HF_KPIS_FA.map(x => x[0]).sort(), ["max_drawdown_mensual", "rentab_rolling_10a", "rentab_rolling_3a",
  "rentab_rolling_5a", "sharpe_rolling_3a", "sharpe_rolling_5a", "volatilidad"]); n++;
const k = { rentab_rolling_3a: 8.93, rentab_rolling_5a: 8.72, rentab_rolling_10a: null, volatilidad: 16.63,
  max_drawdown_mensual: -34.16, sharpe_rolling_3a: 0.56, sharpe_rolling_5a: null, historia_anios: 7.2 };
const f = Object.fromEntries(F.hfKpisFA(k).map(([t, v, a]) => [t, [v, a]]));
assert.equal(f["Rent. rolling 5 años"][0], "8,72%"); n++;
assert.equal(f["Máx. caída (mensual)"][0], "-34,16%"); n++;
assert.equal(f["Sharpe rolling 3 años"][0], "0,56"); n++;
assert.deepEqual(f["Rent. rolling 10 años"], ["—", "menos de 10 años de historia"]); n++;
assert.deepEqual(f["Sharpe rolling 5 años"], ["—", "sin dato"], "con 7 años, un Sharpe 5a vacío es falta de dato (p. ej. sin libre de riesgo)"); n++;
assert.equal(F.hfKpisFA(null), null); n++;
assert.equal(F.hfKpisFA(undefined), null); n++;
// El fondo del repositorio lleva meta.kpisFA y computeAndRender lo pinta.
assert.ok(H.includes("kpisFA: meta.kpisFA || null")); n++;
assert.ok(/function computeAndRender\(\)\{\r?\n  hfDivisaPintar\(\);\r?\n  hfPintaKpisFA\(\);/.test(H)); n++;
console.log("OK", n);
