// Regla de divisa de la clase del dashboard (encargo #1272): node tests/divisa.test.mjs
// Saca hfDivisaNorm / hfDivisaDeNombre de index_fixed.html y comprueba los casos que tiene que resolver,
// los mismos que HF_Seg_Ficha_Fondo::divisa_de_nombre del portal (tests/test_ficha_fondo.php de horfin_seguimiento).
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
const F = new Function(sacar("hfDivisaNorm") + "\n" + sacar("hfDivisaDeNombre") + "\nreturn {hfDivisaNorm, hfDivisaDeNombre};")();
const casos = [
  ["Ashoka WhiteOak India Opps A EUR Acc", "", "EUR", false],
  ["Ashoka WhiteOak India Opps A USD Acc", "", "USD", false],
  ["JPM Europe Select Equity A acc USD", "USD", "USD", false],
  ["PIMCO GIS Income Fund E Class EUR (Hedged) Accumulation", "", "EUR", true],
  ["BlackRock US Dollar Short Duration Bond A2 EUR Hedged", "", "EUR", true],
  ["Fidelity America Fund A-Dis-USD", "", "USD", false],
  ["Templeton Global Bond A (Mdis) GBP", "", "GBP", false],
  ["DWS Floating Rate Notes", "Euro", "EUR", false],
  ["Fondo sin pista en el nombre", "chf", "CHF", false],
  ["Fondo sin pista ni ficha", "n.a.", "EUR", false],
  ["Nomura Japan Strategic Value I JPY", "", "JPY", false],
];
let n = 0;
for (const [nombre, ficha, div, cub] of casos){
  const r = F.hfDivisaDeNombre(nombre, ficha);
  assert.equal(r.divisa, div, nombre); assert.equal(r.cubierta, cub, nombre + " (cubierta)"); n++;
}
assert.equal(F.hfDivisaNorm("Euro"), "EUR"); assert.equal(F.hfDivisaNorm("n.a."), ""); assert.equal(F.hfDivisaNorm(" usd "), "USD"); n += 3;
console.log("OK: " + n + " comprobaciones");
