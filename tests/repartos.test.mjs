// Rentabilidad total con repartos compartida (encargo #1327): node tests/repartos.test.mjs
// Saca hfEventosReparto / hfEventosRepartoCombinados / hfAplicarRepartos / hfFilasTotal de index_fixed.html y
// comprueba que dejan EXACTAMENTE lo mismo que la implementación de referencia de fund-analyzer
// (tools/morningstar_daily.py: eventos_reparto_combinados / aplicar_repartos) en los casos compartidos:
// tests/repartos_casos.json, copia tal cual del de fund-analyzer (la misma copia usa
// tests/test_repartos.php de horfin_seguimiento para la ficha «Ver» del portal).
import fs from "node:fs";
import assert from "node:assert/strict";
const H = fs.readFileSync(new URL("../index_fixed.html", import.meta.url), "utf8");
const CASOS = JSON.parse(fs.readFileSync(new URL("./repartos_casos.json", import.meta.url), "utf8"));
function sacar(nombre){
  const at = H.indexOf("function " + nombre + "(");
  assert.ok(at >= 0, "no encuentro " + nombre);
  let i = H.indexOf("{", at), dep = 0, j = i;
  for (; j < H.length; j++){ if (H[j] === "{") dep++; else if (H[j] === "}"){ dep--; if (!dep) break; } }
  return H.slice(at, j + 1);
}
const c0 = H.indexOf("const HF_REPARTOS = ");
const constante = H.slice(c0, H.indexOf("};", c0) + 2);
const F = new Function(constante + "\n" + ["hfOrdenFecha", "hfEsRedenominacion", "hfMediana", "hfCocienteRuidoso", "hfEventosConRuido",
  "hfEventosLimpios", "hfEventosReparto", "hfEventosRepartoCombinados",
  "hfAplicarRepartos", "hfFilasTotal"].map(sacar).join("\n")
  + "\nreturn {HF_REPARTOS, hfEventosReparto, hfEventosRepartoCombinados, hfAplicarRepartos, hfFilasTotal};")();
const r8 = x => Number(x.toPrecision(8));

let n = 0;
assert.deepEqual(F.HF_REPARTOS, CASOS.parametros, "constantes de la regla distintas de las de fund-analyzer"); n++;
for (const c of CASOS.casos){
  const ev = F.hfEventosRepartoCombinados(c.pares.map(f => [f.price, f.growth]));
  assert.deepEqual(ev.map(([d, s]) => [d, r8(s)]), c.esperado.eventos, c.id + ": saltos"); n++;
  const serie = F.hfAplicarRepartos(c.pares[0].price, ev);
  assert.deepEqual(serie.map(([d, v]) => [d, r8(v)]), c.esperado.serie, c.id + ": serie"); n++;
}
// Antes del euro (#1563): BBVA Ahorro CP sin repartos (serie = VL); Groupama del franco: después del euro, el VL tal cual.
const bbva = CASOS.casos.find(c => c.id.startsWith("BBVAAhorroCP")).pares[0];
assert.deepEqual(F.hfEventosReparto(bbva.price, bbva.growth), []); n++;
const gro = CASOS.casos.find(c => c.id.startsWith("Groupama")).pares[0];
const tg = new Map(F.hfAplicarRepartos(gro.price, F.hfEventosReparto(gro.price, gro.growth)));
assert.ok(gro.price.filter(([d]) => d >= "1999-01-01").every(([d, v]) => tg.get(d) === v), "Groupama: tras el euro = VL"); n++;
// Acumulación: las filas no cambian (ni `vl`). Reparto: value = rentabilidad total y vl = VL puro.
const mag = CASOS.casos.find(c => c.id.startsWith("Magallanes")).pares[0];
const filasMag = mag.price.map(([d, v]) => ({ date: d, freq: "daily", value: v }));
assert.deepEqual(F.hfFilasTotal(filasMag, F.hfEventosReparto(mag.price, mag.growth)), filasMag); n++;
const ibex = CASOS.casos.find(c => c.id === "IBEX35ETF_ES0105336038_2023");
const filas = F.hfFilasTotal(ibex.pares[0].price.map(([d, v]) => ({ date: d, freq: "daily", value: v })),
  F.hfEventosReparto(ibex.pares[0].price, ibex.pares[0].growth));
const anual = y => { const a = filas.filter(r => r.date < y + "-01-01").at(-1), b = filas.filter(r => r.date <= y + "-12-31").at(-1); return [b.value / a.value - 1, b.vl / a.value - 1]; };
assert.ok(Math.abs(anual("2023")[0] * 100 - 27.25) < 0.15, "IBEX 35 ETF 2023 con repartos ≈ +27,25 %"); n++;
assert.ok(filas.at(-1).vl > 0 && filas.at(-1).vl !== filas.at(-1).value, "el VL puro queda en vl"); n++;
console.log("OK: " + n + " comprobaciones");
