// Casos compartidos de las reglas de la base de fondos (encargo #1612; contrato horizonte-copilot docs/BASE-FONDOS.md §3,
// invariante 5 «una regla, un sitio»): tests/base_reglas_casos.json es copia TAL CUAL del de fund-analyzer
// (generador tools/base_reglas_casos.py). Aquí se comprueba que las copias del fund-dashboard dan lo mismo:
//   · forma de ISIN   → ISIN_RE de v2/index.html (y la de la cola de la v2)
//   · cola (HF_COLA)  → HF_COLA y hfColaVieja de v2/src/hf2-cola.js
// La acumulación/reparto por el nombre y la clase de referencia no se calculan aquí: la v2 las LEE del portal.
// No se cambia un umbral aquí: se cambia en fund-analyzer, se regenera el fichero y se copia a los tres repos.
//   node tests/base-reglas.test.mjs → «OK: N comprobaciones»
import fs from "node:fs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const C = require("../v2/src/hf2-cola.js");
const d = JSON.parse(fs.readFileSync(new URL("./base_reglas_casos.json", import.meta.url), "utf8"));
let n = 0;
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

// forma de ISIN: la de la v2 es la del contrato
const html = fs.readFileSync(new URL("../v2/index.html", import.meta.url), "utf8");
const m = html.match(/var ISIN_RE = \/(.+?)\/;/);
eq(!!m, true, "v2/index.html declara ISIN_RE");
eq(m[1], d.parametros.isin_regex, "ISIN_RE de la v2 = la del contrato");
const re = new RegExp(m[1]);
for (const c of d.isin) eq(re.test(String(c.codigo).trim().toUpperCase()), c.esperado.forma_isin, "isin/" + c.id);

// cola: mismos parámetros y misma decisión
eq(C.HF_COLA, d.parametros.hf_cola, "HF_COLA = parámetros del contrato");
for (const c of d.hf_cola) {
  if (c.ultimo === null) continue;   // sin serie guardada la v2 no completa nada (la da de alta el servidor, altas-base)
  eq(C.hfColaVieja([{ date: c.ultimo, value: 1 }], c.hoy), c.esperado.pide_cola, "cola/" + c.id);
}
console.log(`OK: ${n} comprobaciones`);
