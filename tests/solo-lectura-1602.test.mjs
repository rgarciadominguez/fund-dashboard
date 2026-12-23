// Encargo #1602 (contrato de la base de fondos §1): la web del fund-dashboard SOLO LEE la base de fondos (tabla funds).
// Ni la v2 (v2/index.html, que sale de v2/src/build.py) ni la v1 (index_fixed.html) hacen POST/PATCH/PUT/DELETE a
// /rest/v1/funds, ni existe __fdSaveMeta, ni «Borrar TODOS». Lo que sí queda: guardar análisis propios (tabla
// analyses), el alta de un índice en el servidor local (/api/index/add) y el «pedir alta» (tabla pedidos, #1612), que no
// son la base de fondos.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const leer = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");

function escriturasAFunds(html) {
  const out = [];
  const re = /method\s*:\s*["'](POST|PATCH|PUT|DELETE)["']/g;
  let m;
  while ((m = re.exec(html))) {
    const antes = html.slice(Math.max(0, m.index - 400), m.index);
    // la tabla `pedidos` (encargo #1612) no es la base de fondos: la v2 solo deja ahí el ISIN que pide dar de alta
    if (/rest\/v1\/analyses|\/api\/index\/add|rest\/v1\/pedidos/.test(antes)) continue;
    out.push(html.slice(Math.max(0, m.index - 120), m.index + 40).replace(/\s+/g, " "));
  }
  return out;
}

test("la v2 y la v1 no escriben en la base de fondos", () => {
  for (const f of ["v2/index.html", "index_fixed.html"]) {
    const h = leer(f);
    assert.deepEqual(escriturasAFunds(h), [], f + " escribe en funds");
    assert.ok(!h.includes("window.__fdSaveMeta"), f + ": __fdSaveMeta");
    assert.ok(!/Borrar TODOS los fondos/.test(h) && !h.includes("isin=not.is.null"), f + ": «Borrar TODOS»");
  }
  const b = leer("v2/src/build.py");
  assert.ok(b.includes("return {n: 0, err: 0};"), "fdSaveDirty no guarda (build.py)");
  assert.ok(!leer("v2/src/hf2-idx.js").includes("__fdSaveMeta"), "el índice elegido en la v2 ya no se guarda en meta.benchmark");
});
