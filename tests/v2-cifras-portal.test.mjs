// Cifras de la v2 iguales que las del portal (encargo #1548): node tests/v2-cifras-portal.test.mjs
// 1) Sharpe sobre el monetario en euros (€STR, RF_ISIN de fund-analyzer), no contra 0 %: sharpeRf / sharpeRolling de
//    v2/src/hf2.js dan EXACTAMENTE lo que fund-analyzer (tools/morningstar_daily.py: metrics_from_series._sharpe y
//    kpis_comparador) en casos reales: tests/sharpe_casos.json (generado con ese código sobre las series guardadas).
// 2) Los KPIs «desde el inicio» de la comparación salen de meta.kpisFA (los de fund-analyzer, los del portal) y no se
//    recalculan; sin kpisFA, los propios. 3) La v2 publicada (v2/index.html) lleva esa misma capa y ya no mide contra 0 %.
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
const kfa0 = J.indexOf("var KFA = "), KFA = J.slice(kfa0, J.indexOf(";", kfa0) + 1);
const F = new Function("window", ["sd", "mean", "sharpeRf", "sharpeRolling", "kpisFA", "conFA"].map(n => sacar(J, n)).join("\n") + "\n" + KFA +
  "\nreturn {sharpeRf, sharpeRolling, kpisFA, conFA, KFA};");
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

// KPIs de fund-analyzer: mismas claves que el portal, en % → fracción; el Sharpe tal cual; null se queda null
assert.deepEqual(Object.values(f.KFA).sort(), ["max_drawdown_mensual", "rentab_rolling_10a", "rentab_rolling_3a", "rentab_rolling_5a",
  "sharpe_rolling_3a", "sharpe_rolling_5a", "volatilidad"], "las claves de morningstar_daily.CLAVES_KPIS_COMPARADOR + volatilidad"); n++;
W.__fdStore.LU0028118809 = { meta: { kpisFA: { volatilidad: 18.02, max_drawdown_mensual: -72.41, rentab_rolling_3a: 7.69, rentab_rolling_5a: 7.11,
  rentab_rolling_10a: 5.42, sharpe_rolling_3a: 0.47, sharpe_rolling_5a: 0.4, historia_anios: 35.95 } } };
const propio = { t0: 1, ann: 0.045, vol: 0.181, mddM: -0.724, sh3: 0.37, sh5: 0.31, r3: 0.04, r5: 0.044, r10: 0.045 };
const con = f.conFA(propio, f.kpisFA("LU0028118809"));
assert.equal(con.fa, true); n++;
const cerca = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-12, m + ": " + a + " ≠ " + b);
cerca(con.vol, 0.1802, "vol"); n++;
cerca(con.mddM, -0.7241, "mddM"); n++;
cerca(con.r3, 0.0769, "r3"); n++;
cerca(con.r10, 0.0542, "r10"); n++;
assert.equal(con.sh3, 0.47); n++;
assert.equal(con.sh5, 0.4); n++;
assert.equal(con.ann, 0.045, "la anualizada desde el inicio sigue siendo la de la serie"); n++;
assert.equal(propio.vol, 0.181, "no toca el objeto de la serie"); n++;
W.__fdStore.X = { meta: { kpisFA: { volatilidad: 9.31, rentab_rolling_10a: null } } };
assert.equal(f.conFA(propio, f.kpisFA("X")).r10, null, "sin 10 años en fund-analyzer → «—», no la propia"); n++;
assert.equal(f.conFA(propio, f.kpisFA("NADA")), propio, "sin kpisFA, las propias"); n++;

// lo publicado: la capa HF2 de v2/index.html es la de v2/src/hf2.js (build.py) y ya no mide contra 0 %
assert.ok(IDX.includes(sacar(J, "sharpeRolling")), "v2/index.html sin reconstruir (python v2/src/build.py v2/index.html)"); n++;
assert.ok(IDX.includes("window.__fdEnsure = fdEnsureSeries;"), "la v2 expone la carga de la serie del libre de riesgo"); n++;
for (const [nombre, H] of [["hf2.js", J], ["hf2-bt.js", BT], ["v2/index.html", IDX]]){
  assert.ok(!/sin riesgo 0 %/.test(H), nombre + " aún mide el Sharpe contra 0 %"); n++;
  assert.ok(!/st\.ann \/ st\.vol/.test(H), nombre + " aún calcula Sharpe = anualizada / volatilidad"); n++;
}
assert.match(J, /it\.fs = conFA\(/, "la comparación usa los KPIs de fund-analyzer"); n++;
console.log("OK", n);
