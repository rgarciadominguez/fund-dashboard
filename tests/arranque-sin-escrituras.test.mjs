// Abrir la página no escribe en Supabase (encargo #1274): node tests/arranque-sin-escrituras.test.mjs
// Lo que corre solo al abrir (dpInit, gistAutoLoad) y la descarga manual (gistDownload) pasan por dpSyncToDatapack, que por
// defecto programa la subida de TODO el repositorio (sbAutoSave). Al abrir no ha cambiado nada: cada llamada de esas funciones
// tiene que ir con {sinGuardar:true}, y ninguna puede llamar directamente a sbAutoSave, sbSaveFund ni hacer un POST/PATCH/DELETE.
// Hasta el #1274 la de dpInit iba sin él y, a los 1,5 s, reescribía en Supabase los fondos que gistAutoLoad acababa de bajar.
// Lo que va dentro de un botón (wire(...), addEventListener(...)) no corre al abrir y no se mira.
import fs from "node:fs";
import assert from "node:assert/strict";
const H = fs.readFileSync(process.argv[2] || new URL("../index_fixed.html", import.meta.url), "utf8");
function cuerpo(firma){
  const at = H.indexOf(firma);
  assert.ok(at >= 0, "no encuentro " + firma);
  assert.equal(H.indexOf(firma, at + 1), -1, "hay más de un " + firma);
  let i = H.indexOf("{", at), dep = 0, j = i;
  for (; j < H.length; j++){ if (H[j] === "{") dep++; else if (H[j] === "}"){ dep--; if (!dep) break; } }
  return H.slice(at, j + 1);
}
// Quita cada llamada wire(...) / addEventListener(...) con todo lo que lleva dentro (paréntesis equilibrados).
function sinManejadores(t){
  const re = /\b(wire|addEventListener)\(/g;
  let out = "", desde = 0, m;
  while ((m = re.exec(t))){
    let j = m.index + m[0].length, dep = 1;
    for (; j < t.length && dep; j++){ if (t[j] === "(") dep++; else if (t[j] === ")") dep--; }
    out += t.slice(desde, m.index); desde = j; re.lastIndex = j;
  }
  return out + t.slice(desde);
}
let n = 0;
for (const firma of ["function dpInit(", "async function gistAutoLoad(", "async function gistDownload("]){
  const c = sinManejadores(cuerpo(firma)).split("\n").filter(l => !/^\s*\/\//.test(l)).join("\n");
  const llamadas = c.match(/dpSyncToDatapack\([^)]*\)/g) || [];
  assert.ok(llamadas.length > 0, firma + " sincroniza el datapack");
  for (const l of llamadas) { assert.match(l, /sinGuardar\s*:\s*true/, firma + ": " + l + " subiría el repositorio entero al abrir"); n++; }
  assert.doesNotMatch(c, /\b(sbAutoSave|gistAutoSave|sbSaveFund)\s*\(/, firma + " no guarda");
  assert.doesNotMatch(c, /method\s*:\s*["'](POST|PATCH|PUT|DELETE)["']/, firma + " no escribe");
  n += 2;
}
// Y dpSyncToDatapack respeta la opción (si alguien la quitara, las de arriba volverían a subir).
assert.match(cuerpo("function dpSyncToDatapack("), /if \(!\(opts && opts\.sinGuardar\)\) gistAutoSave\(\);/);
n++;
console.log("OK: " + n + " comprobaciones");
