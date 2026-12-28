// Abrir un fondo sin esperar al índice y caché del navegador (encargo #1596): node tests/v2-abrir.test.mjs
// La regla del rango es la misma que tools/funddash_rango.rango (fund-analyzer). La caché solo vale con la misma firma de
// la base (updated_at + primera y última fila) y menos de CADUCA_DIAS días. Y la v2 compilada: el índice ya no lee series.
import fs from "node:fs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const A = createRequire(import.meta.url)("../v2/src/hf2-abrir.js");
let n = 0; const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; }; const ok = (c, m) => { assert.ok(c, m); n++; };

// rango: primera y última fecha válidas
eq(A.rango([{ date: "x" }, { date: "2001-01-02T00:00:00" }, { date: "2026-12-19" }, { value: 1 }]), { d0: "2001-01-02", d1: "2026-12-19" });
eq(A.rango([]), { d0: "", d1: "" }); eq(A.rango(null), { d0: "", d1: "" });

// ISIN de la URL: solo con action, sin repetidos, mayúsculas (las IDX_* tal cual), como mucho 10
eq(A.isinsDeUrl("?embed=1&action=compare&isins=lu0034353002,ES0159259011,LU0034353002,xx,IDX_SP500_GROSS_Euro"), ["LU0034353002", "ES0159259011", "IDX_SP500_GROSS_Euro"]);
eq(A.isinsDeUrl("?isins=LU0034353002"), []);
eq(A.isinsDeUrl("?action=fund&isins=" + Array.from({ length: 12 }, (_, i) => "LU00343530" + String(i).padStart(2, "0")).join(",")).length, 10);

// índices de referencia de la ficha + libre de riesgo
eq(A.refsDeMeta([{ indiceSugerido: { spec: "IDX_MSCI_ACWI_GROSS_Euro*25+FR0000989626*75", nombres: { IDX_MSCI_ACWI_GROSS_Euro: "x", FR0000989626: "y" } } },
                 { benchmark: [{ id: "IDX_SP500_GROSS_Euro", peso: 100 }] }, null]).sort(),
   ["FR0000989626", "IDX_MSCI_ACWI_GROSS_Euro", "IDX_SP500_GROSS_Euro"]);
eq(A.refsDeMeta([]), [A.RF_ISIN]);

// caché: misma firma y reciente → vale; otra firma, vieja o sin serie → se descarga
const f = { updated_at: "2026-12-21T10:00:00+00:00", p: { date: "2000-01-03", value: 100 }, u: { date: "2026-12-19", value: 210 } };
const ahora = Date.parse("2026-12-22T12:00:00Z"), filas = [{ date: "2000-01-03" }, { date: "2026-12-19" }];
const copia = { firma: A.firma(f), rows: filas, ts: ahora - 864e5 };
ok(A.vigente(copia, A.firma(f), ahora), "misma firma y de ayer: vale");
ok(!A.vigente(copia, A.firma({ ...f, u: { date: "2026-12-22", value: 211 } }), ahora), "cola nueva en la base: no vale");
ok(!A.vigente(copia, A.firma({ ...f, updated_at: "2026-12-22T08:00:00+00:00" }), ahora), "la base se reescribió: no vale");
ok(!A.vigente({ ...copia, ts: ahora - (A.CADUCA_DIAS + 1) * 864e5 }, A.firma(f), ahora), "caducada");
ok(!A.vigente({ ...copia, rows: [] }, A.firma(f), ahora), "sin serie");
ok(!A.vigente(null, A.firma(f), ahora) && !A.vigente(copia, "", ahora), "sin copia o sin firma");

// cargar() sin IndexedDB (node): pide SOLO los fondos que se abren, con su serie, en UNA petición
const pedidas = [];
globalThis.fetch = async (u) => { pedidas.push(decodeURIComponent(u)); return { ok: true, json: async () => [{ isin: "LU0034353002", updated_at: "t", meta: { name: "DWS" }, rows: filas, p: filas[0], u: filas[1] }] }; };
const m = await A.cargar(["LU0034353002"], { url: "https://x.supabase.co", key: "k" });
eq(Object.keys(m), ["LU0034353002"]); eq(m.LU0034353002.rows, filas); eq(m.LU0034353002.deCache, false);
eq(pedidas.length, 1);
ok(/select=isin,updated_at,meta,p:rows->0,u:rows->-1,rows&isin=in\.\(LU0034353002\)$/.test(pedidas[0]), pedidas[0]);
eq(await A.cargar([], { url: "u", key: "k" }), {});

// clase sin datos propios (encargo #1772): su clase parecida (meta.claseParecida de fund-analyzer) con la frase
const TXT = "Esta clase no tiene datos propios; se muestra la clase C EUR Hedged Acc del mismo fondo.";
const sinSerie = { isin: "IE00BG5H9P57", meta: { claseParecida: { isin: "ie00b6tyl671", nombre: "C EUR Hedged Acc", origen: "auto", texto: TXT } }, rows: [] };
eq(A.parecida(sinSerie), { isin: "IE00B6TYL671", texto: TXT });
eq(A.parecida({ ...sinSerie, rows: filas }), null, "con serie propia no se usa la parecida");
eq(A.parecida({ ...sinSerie, meta: { claseParecida: { isin: "IE00BG5H9P57", texto: TXT } } }), null, "ella misma no");
eq(A.parecida({ ...sinSerie, meta: { claseParecida: { isin: "IE00B6TYL671", texto: "" } } }), null, "sin frase no: siempre se dice");
eq(A.parecida({ ...sinSerie, meta: {} }), null); eq(A.parecida(null), null);
eq(A.parecidasDe({ IE00BG5H9P57: sinSerie }), ["IE00B6TYL671"]);
eq(A.parecidasDe({ IE00BG5H9P57: sinSerie, IE00B6TYL671: { isin: "IE00B6TYL671", meta: {}, rows: filas } }), [], "ya viene");

// la v2 compilada: el índice ya no pide rows->0 / rows->-1 a los ~1.000 fondos y la apertura va en <head>
const html = fs.readFileSync(new URL("../v2/index.html", import.meta.url), "utf8");
const head = html.slice(0, html.indexOf("</head>"));
ok(head.includes('var SEL = "isin,updated_at,meta";'), "índice sin series");
ok(!/SEL = "[^"]*rows->/.test(html), "ninguna selección del índice lee series");
ok(head.includes('<script id="hf2-abrir">') && head.indexOf('id="hf2-abrir"') < head.indexOf('id="hfCargaIdx"'), "hf2-abrir antes del índice");
ok(html.includes("window.__fdPoner(await HFIDX.abrir)"), "el autoFlow usa la apertura directa");
ok(!html.includes("setTimeout(run, 800)"), "sin la pausa de 800 ms al arrancar");
ok(html.includes('window.hfEmbedAviso("listo"') && html.indexOf('window.hfEmbedAviso("listo"') < html.indexOf("setTimeout(r, 2500)"), "«listo» al portal en cuanto se ve el gráfico");
ok(!/<script src="[^"]*(xlsx|jspdf|html2canvas)[^"]*"><\/script>/.test(html), "Excel y PDF ya no bloquean el primer gráfico");
ok(!html.includes("serieRango: HFABRIR.rango(f.rows)"), "la v2 ya no guarda series: el rango lo pone el servidor (#1602)");
ok(head.includes("AB.parecidasDe(m)"), "la apertura directa trae la clase parecida en la misma tanda (#1772)");
ok(html.includes("window.HFABRIR.parecida(window.__fdStore[isinNorm])") && html.includes("window.__hfParecidaDe"), "la ficha carga la parecida y guarda su frase (#1772)");
ok(html.includes("serieAvisoPropio(isin)"), "la frase de la parecida va junto al fondo (#1772)");
console.log("v2-abrir: " + n + " comprobaciones OK");
