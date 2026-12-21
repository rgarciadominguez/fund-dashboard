// Limpieza de series compartida (encargo #1324): node tests/limpieza-series.test.mjs
// Saca hfLimpiarSerie / fixOutliers de index_fixed.html y comprueba que dejan EXACTAMENTE lo mismo que la
// implementación de referencia de fund-analyzer (tools/morningstar_daily.py: limpiar_serie) en los casos
// compartidos: tests/limpieza_series_casos.json, copia tal cual del de fund-analyzer (la misma copia usa
// tests/test_limpieza_serie.php de horfin_seguimiento para la ficha «Ver» del portal).
import fs from "node:fs";
import assert from "node:assert/strict";
const H = fs.readFileSync(new URL("../index_fixed.html", import.meta.url), "utf8");
const CASOS = JSON.parse(fs.readFileSync(new URL("./limpieza_series_casos.json", import.meta.url), "utf8"));
function sacar(nombre){
  const at = H.indexOf("function " + nombre + "(");
  assert.ok(at >= 0, "no encuentro " + nombre);
  let i = H.indexOf("{", at), dep = 0, j = i;
  for (; j < H.length; j++){ if (H[j] === "{") dep++; else if (H[j] === "}"){ dep--; if (!dep) break; } }
  return H.slice(at, j + 1);
}
const c0 = H.indexOf("const HF_LIMPIEZA = ");
const constante = H.slice(c0, H.indexOf("};", c0) + 2);
const F = new Function(constante + "\n" + sacar("hfLimpiarSerie") + "\n" + sacar("hfLimpiezaTexto") + "\n" + sacar("fixOutliers")
  + "\nreturn {HF_LIMPIEZA, hfLimpiarSerie, hfLimpiezaTexto, fixOutliers};")();

let n = 0;
// Los umbrales son los de la referencia.
assert.deepEqual(F.HF_LIMPIEZA, CASOS.parametros, "umbrales distintos de los de fund-analyzer"); n++;

const aSerie = c => c.serie.map(([d, v]) => ({ date: new Date(d + "T00:00:00Z"), nav: v }));
for (const c of CASOS.casos){
  const r = F.hfLimpiarSerie(aSerie(c), c.inicio_politica);
  const quedan = new Set(r.series.map(p => p.date.toISOString().slice(0, 10)));
  const excluidos = c.serie.map(p => p[0]).filter(d => !quedan.has(d)).sort();
  assert.equal(r.corte, c.esperado.corte, c.id + ": corte"); n++;
  if (c.inicio_politica){ assert.equal(r.politica, c.esperado.politica, c.id + ": cambio de política"); n++; }
  assert.deepEqual(excluidos, c.esperado.excluidos, c.id + ": fechas excluidas"); n++;
  assert.equal(r.tramos.length, c.esperado.tramos.length, c.id + ": nº de tramos"); n++;
  r.tramos.forEach((t, k) => {
    const e = c.esperado.tramos[k];
    assert.deepEqual([t.desde, t.hasta, t.puntos], [e.desde, e.hasta, e.puntos], c.id + ": tramo " + k); n++;
    assert.ok(Math.abs(t.extremo_pct - e.extremo_pct) < 0.006, c.id + ": extremo_pct " + t.extremo_pct + " vs " + e.extremo_pct); n++;
  });
  // fixOutliers (lo que usan todas las pantallas) es esa misma limpieza.
  const fx = F.fixOutliers(aSerie(c), c.inicio_politica);
  assert.equal(fx.series.length, c.serie.length - c.esperado.excluidos.length, c.id + ": fixOutliers"); n++;
  assert.equal(!!fx.limpieza.texto, !!(c.esperado.corte || c.esperado.politica || c.esperado.tramos.length), c.id + ": aviso en pantalla"); n++;
}
// Lo que se enseña en pantalla para DWS.
const dws = F.fixOutliers(aSerie(CASOS.casos.find(c => c.id.startsWith("DWS"))));
assert.match(dws.limpieza.texto, /anterior al 04\/01\/1999/); n++;
// Lo que se enseña para Gestión Boutique (cambio de política, encargo #1345); sin la fecha, el pico de julio sigue.
const gbCaso = CASOS.casos.find(c => c.id === "GB_ES0168798041_cambio_politica");
assert.match(F.fixOutliers(aSerie(gbCaso), gbCaso.inicio_politica).limpieza.texto, /^Cambio de política de inversión registrado en la CNMV el 15\/12\/2023/); n++;
assert.ok(F.hfLimpiarSerie(aSerie(gbCaso)).tramos.length > 0 && F.hfLimpiarSerie(aSerie(gbCaso)).politica === null); n++;
// Corte por vehículo anterior (encargo #1536): la línea de fund-analyzer sustituye a la de la CNMV; no cambia el corte.
const tv = "Histórico desde el 15/12/2023: lo anterior era otro vehículo, sin el mismo gestor y estrategia, y no cuenta.";
const fv = F.fixOutliers(aSerie(gbCaso), gbCaso.inicio_politica, tv);
assert.ok(fv.limpieza.texto.startsWith(tv) && !fv.limpieza.texto.includes("CNMV"), fv.limpieza.texto); n++;
assert.equal(fv.series.length, F.fixOutliers(aSerie(gbCaso), gbCaso.inicio_politica).series.length); n++;
assert.equal(F.fixOutliers(aSerie(gbCaso), null, tv).limpieza.texto, F.fixOutliers(aSerie(gbCaso)).limpieza.texto); n++;
// Entrada desordenada: se ordena antes (como la referencia).
const des = aSerie(CASOS.casos[0]).reverse();
assert.equal(F.hfLimpiarSerie(des).corte, CASOS.casos[0].esperado.corte); n++;
// La v2 (v2/index.html, la que incrusta el portal con ?embed=1) usa la MISMA limpieza y el mismo corte (encargo #1536): su
// copia, construida desde v2/src/base_v2.html, es idéntica carácter a carácter a la de index_fixed.html; si una cambia y la
// otra no, este test lo para. Y la v2 lleva a la limpieza la fecha y la línea del corte de la ficha (meta).
const LF = s => s.split(String.fromCharCode(13, 10)).join(String.fromCharCode(10));   // el checkout de Windows las deja en CRLF
const V2 = LF(fs.readFileSync(new URL("../v2/index.html", import.meta.url), "utf8"));
const BASE2 = LF(fs.readFileSync(new URL("../v2/src/base_v2.html", import.meta.url), "utf8"));
function sacarDe(src, nombre){
  const at = src.indexOf("function " + nombre + "(");
  assert.ok(at >= 0, "no encuentro " + nombre);
  let i = src.indexOf("{", at), dep = 0, j = i;
  for (; j < src.length; j++){ if (src[j] === "{") dep++; else if (src[j] === "}"){ dep--; if (!dep) break; } }
  return src.slice(at, j + 1);
}
for (const [nom, src] of [["v2/index.html", V2], ["v2/src/base_v2.html", BASE2]]){
  const k0 = src.indexOf("const HF_LIMPIEZA = ");
  assert.ok(k0 >= 0, nom + ": sin HF_LIMPIEZA");
  assert.equal(src.slice(k0, src.indexOf("};", k0) + 2), LF(constante), nom + ": HF_LIMPIEZA distinta de index_fixed.html"); n++;
  for (const f of ["hfLimpiarSerie", "hfLimpiezaTexto", "fixOutliers"]){
    assert.equal(src.split("function " + f + "(").length, 2, nom + ": " + f + " repetida o ausente"); n++;
    assert.equal(sacarDe(src, f), LF(sacar(f)), nom + ": " + f + " distinta de index_fixed.html"); n++;
  }
  assert.ok(!/fixOutliers\(\s*built\.series\s*\)/.test(src),nom + ": una carga del repositorio llama a fixOutliers sin el corte"); n++;
  assert.equal((src.match(/fixOutliers\([^)]*fund\.inicioPolitica, fund\.inicioPoliticaTexto\)/g) || []).length, 2, nom + ": las cargas del repositorio pasan el corte"); n++;
  assert.ok(src.includes("inicioPoliticaTexto: meta.inicioPoliticaTexto || null"), nom + ": la ficha del fondo no trae la línea del corte"); n++;
}
assert.ok(V2.includes('id="hf2FCortes"') && V2.includes('id="hf2CmpCortes"'), "v2: sin la línea del corte en ficha y comparación"); n++;
console.log("OK: " + n + " comprobaciones");
