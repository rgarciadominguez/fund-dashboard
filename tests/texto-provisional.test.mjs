// Frase de «datos provisionales» de la ficha (encargo #1766): node tests/texto-provisional.test.mjs
// v2/src/hf2-cola.js hfTextoProvisional es copia exacta de fund-analyzer tools/cierre_definitivo.texto_provisional;
// tests/texto_provisional_casos.json se genera allí (tools.texto_provisional_casos) y se copia TAL CUAL.
import fs from "node:fs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const C = require("../v2/src/hf2-cola.js");
const casos = JSON.parse(fs.readFileSync(new URL("./texto_provisional_casos.json", import.meta.url), "utf-8")).casos;
assert.ok(casos.length >= 10, "casos");
for (const c of casos) assert.equal(C.hfTextoProvisional(c.cierre, c.d1, c.hoy), c.texto, c.caso);
// la ficha la enseña en la línea de debajo del nombre (hf2.js)
const hf2 = fs.readFileSync(new URL("../v2/src/hf2.js", import.meta.url), "utf-8");
assert.ok(/hf2FSub[\s\S]{0,200}provisionalAviso\(isin\)/.test(hf2), "la ficha enseña la frase");
console.log("texto-provisional: " + casos.length + " casos ok");
