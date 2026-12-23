// «Pedir alta» de la v2 (encargo #1612): un fondo que solo está en Morningstar se deja en la tabla `pedidos` y el
// servidor lo da de alta esa noche (fund-analyzer tools/lote_base). node tests/v2-pedir-alta.test.mjs → «OK: N comprobaciones»
import fs from "node:fs"; import vm from "node:vm"; import assert from "node:assert/strict";
const h = fs.readFileSync(new URL("../v2/index.html", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const i = h.indexOf("  window.__fdPedirAlta = async function(isin){"), j = h.indexOf("\n  };\n", i);
assert.ok(i > 0 && j > i, "v2/index.html lleva __fdPedirAlta");
let n = 1;
const prueba = async (respuesta) => {
  const llamadas = [];
  const ctx = { window: {}, SB_URL: "https://x.supabase.co", SB_HDR: () => ({ apikey: "k" }), JSON,
    sbFetch: async (url, o) => { llamadas.push([url, o]); return respuesta; } };
  vm.runInNewContext(h.slice(i, j + 5), ctx);
  return { f: ctx.window.__fdPedirAlta, llamadas };
};
{ const { f, llamadas } = await prueba({ ok: true, status: 201, text: async () => "" });
  assert.equal(await f(" lu1050469870 "), "pedida"); n++;
  assert.equal(llamadas[0][0], "https://x.supabase.co/rest/v1/pedidos"); n++;
  assert.equal(llamadas[0][1].method, "POST"); n++;
  assert.deepEqual(JSON.parse(llamadas[0][1].body), { isin: "LU1050469870", origen: "v2" }, "ISIN limpio y origen"); n++;
  assert.match(llamadas[0][1].headers.Prefer, /resolution=ignore-duplicates/, "pedir dos veces no hace nada"); n++;
  await assert.rejects(f("IDX_MSCI_ACWI"), /no es un ISIN/); n++;
  assert.equal(llamadas.length, 1, "lo que no es un ISIN ni se envía"); n++; }
{ const { f } = await prueba({ ok: false, status: 404, text: async () => '{"code":"PGRST205"}' });
  assert.equal(await f("LU1050469870"), "sin_tabla", "tabla aún sin crear: se dice, no rompe"); n++; }
{ const { f } = await prueba({ ok: false, status: 500, text: async () => "x" });
  await assert.rejects(f("LU1050469870"), /500/); n++; }
assert.ok(h.includes('data-pedir="') && h.includes("Pedir alta"), "el buscador enseña el botón en los resultados de Morningstar"); n++;
console.log(`OK: ${n} comprobaciones`);
