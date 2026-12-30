// Cifras de la v2 iguales que las del portal (encargo #1548): node tests/v2-cifras-portal.test.mjs
// 1) Sharpe sobre el monetario en euros (€STR, RF_ISIN de fund-analyzer), no contra 0 %: sharpeRf / sharpeRolling de
//    v2/src/hf2.js dan EXACTAMENTE lo que fund-analyzer (tools/morningstar_daily.py: metrics_from_series._sharpe y
//    kpis_comparador) en casos reales: tests/sharpe_casos.json (generado con ese código sobre las series guardadas).
// 2) Los KPIs «desde el inicio» son los de la serie de cada CLASE (encargo #1851: meta.kpisFA es del grupo y ya no se
//    usa; lo prueba tests/v2-clase-exacta.test.mjs). 3) La v2 publicada (v2/index.html) lleva esa misma capa y ya no mide contra 0 %.
import fs from "node:fs";
import assert from "node:assert/strict";
const J = fs.readFileSync(new URL("../v2/src/hf2.js", import.meta.url), "utf8");
const IDX = fs.readFileSync(new URL("../v2/index.html", import.meta.url), "utf8");
const BT = fs.readFileSync(new URL("../v2/src/hf2-bt.js", import.meta.url), "utf8");
const CASOS = JSON.parse(fs.readFileSync(new URL("./sharpe_casos.json", import.meta.url), "utf8"));
function sacar(H, nombre){
  const at = H.indexOf("function " + nombre + "(");
  assert.ok(at >= 0, "no encuentro " + nombre);
  let i = H.indexOf("{", at), dep = 0, j = i;
  for (; j < H.length; j++){ if (H[j] === "{") dep++; else if (H[j] === "}"){ dep--; if (!dep) break; } }
  return H.slice(at, j + 1);
}
const F = new Function("window", ["sd", "mean", "sharpeRf", "sharpeRolling"].map(n => sacar(J, n)).join("\n") +
  "\nreturn {sharpeRf, sharpeRolling};");
const W = { __fdStore: {} }, f = F(W);
const r2 = x => x == null ? null : Math.round(x * 100) / 100;
let n = 0;

assert.match(J, /var RF_ISIN = "FR0000989626"/, "el libre de riesgo es el de fund-analyzer (RF_ISIN)"); n++;
assert.equal(CASOS.rf_isin, "FR0000989626"); n++;
const rf = CASOS.rf_mensual;
for (const c of CASOS.casos){
  const me = c.cierres_mes, e = c.esperado;
  assert.equal(r2(f.sharpeRolling(me, rf, 3)), e.sharpe_rolling_3a, c.id + ": Sharpe rolling 3A"); n++;
  assert.equal(r2(f.sharpeRolling(me, rf, 5)), e.sharpe_rolling_5a, c.id + ": Sharpe rolling 5A"); n++;
  // Sharpe de un tramo = el de fund-analyzer en sus ventanas de 1, 3, 5 y 10 años (últimos 12·N meses)
  const mr = {}; for (let i = 1; i < me.length; i++) mr[new Date(me[i][0]).toISOString().slice(0, 7)] = me[i][1] / me[i-1][1] - 1;
  const ks = Object.keys(mr).sort();
  for (const N of [1, 3, 5, 10]){
    const esp = e["sharpe_" + N + "a"];
    if (esp == null) continue;
    const win = Object.fromEntries(ks.slice(-12 * N).map(k => [k, mr[k]]));
    assert.equal(r2(f.sharpeRf(win, rf)), esp, c.id + ": Sharpe " + N + " años"); n++;
  }
}
assert.equal(f.sharpeRf({"2024-01": 0.01}, null), null, "sin libre de riesgo no hay Sharpe (nunca contra 0 %)"); n++;
assert.equal(f.sharpeRolling([[0, 1], [1, 2]], null, 3), null); n++;

// lo publicado: la capa HF2 de v2/index.html es la de v2/src/hf2.js (build.py) y ya no mide contra 0 %
assert.ok(IDX.includes(sacar(J, "sharpeRolling")), "v2/index.html sin reconstruir (python v2/src/build.py v2/index.html)"); n++;
assert.ok(IDX.includes("window.__fdEnsure = fdEnsureSeries;"), "la v2 expone la carga de la serie del libre de riesgo"); n++;
for (const [nombre, H] of [["hf2.js", J], ["hf2-bt.js", BT], ["v2/index.html", IDX]]){
  assert.ok(!/sin riesgo 0 %/.test(H), nombre + " aún mide el Sharpe contra 0 %"); n++;
  assert.ok(!/st\.ann \/ st\.vol/.test(H), nombre + " aún calcula Sharpe = anualizada / volatilidad"); n++;
}
assert.match(J, /it\.fs = it\.f\._hf2 \|\| \{\};/, "la comparación usa las cifras de la serie de cada clase (encargo #1851)"); n++;
console.log("OK", n);
