// Serie al día al pedirla (encargo #1537): node tests/serie-cola.test.mjs
// v2/src/hf2-cola.js decide si se añade la cola de Morningstar a la serie guardada con la MISMA guarda que
// fund-analyzer (tools/funddash_refresh.build_update) y la ficha del portal (HF_Seg_Precios::cola_valida).
import fs from "node:fs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const C = require("../v2/src/hf2-cola.js");

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

// mismos parámetros que fund-analyzer
eq(C.HF_COLA, { umbral_dias: 3, solape_dias: 45, tol_mediana: 0.003, tol_punto: 0.01, min_dentro: 0.80, max_salto: 0.25 }, "parámetros");

const dias = (d0, n) => Array.from({ length: n }, (_, i) => new Date(Date.parse(d0 + "T00:00:00Z") + i * 86400000).toISOString().slice(0, 10));
const D = dias("2026-11-01", 50);                       // 1-nov … 20-dic
const guard = D.slice(0, 40).map((d, i) => ({ date: d, freq: "daily", value: 100 + i }));   // hasta 10-dic
const price = D.slice(20).map((d, i) => [d, 120 + i]);  // 21-nov … 20-dic: solapa 20 días y trae 10 nuevos

// 1) umbral
ok(!C.hfColaVieja(guard, "2026-12-13"), "3 días: no se pide");
ok(C.hfColaVieja(guard, "2026-12-14"), "4 días: se pide");
ok(!C.hfColaVieja([], "2026-12-14"), "sin serie: nada que completar aquí");

// 2) acumulación: se añade solo lo posterior, lo guardado intacto
let r = C.hfColaDecidir(guard, price, []);
eq(r.estado, "actualizar", "cola buena");
eq(r.filas.map(f => f.date), D.slice(40), "solo las fechas nuevas");
eq(r.filas[0], { date: "2026-12-11", freq: "daily", value: 140 }, "mismo formato que lo guardado");

// 3) otra divisa (cociente 0,877) → no cuadra
r = C.hfColaDecidir(guard, price.map(([d, v]) => [d, v * 0.877]), []);
eq(r.estado, "no_cuadra", "otra divisa");
ok(/cociente/.test(r.motivo), r.motivo);

// 4) salto > 25 % en lo nuevo → no cuadra
r = C.hfColaDecidir(guard, price.map(([d, v]) => [d, d > "2026-12-15" ? v * 1.5 : v]), []);
eq(r.estado, "no_cuadra", "salto");
ok(/salto/.test(r.motivo), r.motivo);

// 5) sin solape / acaba antes / nada nuevo
eq(C.hfColaDecidir(guard, [["2026-12-15", 150]], []).estado, "no_cuadra", "sin solape");
eq(C.hfColaDecidir(guard, price.slice(0, 5), []).estado, "no_cuadra", "Morningstar acaba antes");
eq(C.hfColaDecidir(guard, price.slice(0, 20), []).estado, "al_dia", "nada nuevo");

// 6) clase de reparto: value = rentabilidad total (growth anclado en las fechas del VL), vl = VL puro
const gRep = D.slice(0, 40).map((d, i) => ({ date: d, freq: "daily", value: 2 * (100 + i), vl: 100 + i }));
const growth = D.slice(20).map((_, i) => [D[20 + i], 10 * (120 + i) * (D[20 + i] > "2026-12-15" ? 1.01 : 1)]);   // reparto del 1 % el 16-dic
growth.push(["2026-12-21", 999]);                     // growth trae un día que el VL no tiene: no cuenta
r = C.hfColaDecidir(gRep, price, growth);
eq(r.estado, "actualizar", "reparto");
eq(r.filas.length, 10, "solo las fechas del VL");
eq(r.filas[0], { date: "2026-12-11", freq: "daily", value: 280, vl: 140 }, "sigue el factor guardado");
eq(r.filas[9], { date: "2026-12-20", freq: "daily", value: Math.round(2 * 149 * 1.01 * 1e4) / 1e4, vl: 149 }, "con el salto del reparto");
// sin growth: VL × factor guardado (como las métricas: mejor el VL que nada)
eq(C.hfColaDecidir(gRep, price, []).filas[9].value, 298, "sin growth");

// 6b) encargo #1609: ETF/ETC con ruido diario en growth (el cociente growth/VL baila ±0,5 % cada día). La regla de
// repartos no mete saltos en la cola de una serie ruidosa: VL × factor guardado, como funddash_refresh; sin el baile.
const CASOS = JSON.parse(fs.readFileSync(new URL("./repartos_casos.json", import.meta.url), "utf8"));
eq(C.HF_RUIDO, { umbral_reparto: CASOS.parametros.umbral_reparto, ventana_ruido: CASOS.parametros.ventana_ruido },
   "prueba de ruido con las constantes de la regla de fund-analyzer");
const gRuido = price.map(([d, v], i) => [d, 10 * v * (i % 2 ? 1.005 : 0.995)]);
ok(C.hfCocienteRuidoso(price.map(([d, v], i) => gRuido[i][1] / v)), "cociente que baila cada día = ruidoso");
ok(!C.hfCocienteRuidoso(price.map(([d, v]) => 10 * (d > "2026-12-15" ? 1.01 : 1))), "un reparto suelto no es ruido");
ok(!C.hfCocienteRuidoso([1, 1.01, 1, 1.01]), "con menos de 21 cambios no se puede decir: limpia");
r = C.hfColaDecidir(gRep, price, gRuido);
eq(r.filas.map(f => f.value), price.slice(20).map(([, v]) => 2 * v), "ruidosa: VL × factor guardado, sin el baile");
// y una de reparto limpia sigue con growth (arriba, 6): el salto del 16-dic entra
eq(C.hfColaDecidir(gRep, price, growth).filas[9].value, Math.round(2 * 149 * 1.01 * 1e4) / 1e4, "limpia: con el reparto");

// 7) hfColaAlDia: guarda, marca y Morningstar caído
const fondo = () => ({ meta: { currency: "EUR", name: "X" }, rows: guard.slice() });
const bajar = (p, g) => async (tipo) => (tipo === "price" ? p : g);
let f = fondo(), marcas = [];
const guardarMeta = async (i, k, v) => { marcas.push([i, k, v]); };
let e = await C.hfColaAlDia("ES0000000001", f, { hoy: "2026-12-21", bajar: bajar(price, []), guardarMeta });
eq([e.estado, e.hasta, f.rows.length], ["actualizada", "2026-12-20", 50], "se añade y se guarda");
eq(f.rows.slice(0, 40), guard, "lo guardado intacto");
eq(marcas, [], "sin marca");

f = fondo();
e = await C.hfColaAlDia("ES0000000001", f, { hoy: "2026-12-12", bajar: async () => { throw new Error("no debía pedirse"); } });
eq(e.estado, "guardada", "al día: no se pide");

f = fondo();
e = await C.hfColaAlDia("ES0000000001", f, { hoy: "2026-12-21", bajar: async () => { throw new Error("tiempo de espera agotado"); }, guardarMeta });
eq([e.estado, e.hasta, f.rows.length], ["guardada_sin_actualizar", "2026-12-10", 40], "Morningstar no contesta: lo guardado con su fecha");
ok(/no contesta/.test(e.motivo), e.motivo);

f = fondo(); marcas = [];
e = await C.hfColaAlDia("ES0000000001", f, { hoy: "2026-12-21", bajar: bajar(price.map(([d, v]) => [d, v * 0.877]), []), guardarMeta });
eq([e.estado, f.rows.length], ["no_cuadra", 40], "no cuadra: nada se añade");
eq(marcas.length, 1, "queda marcado");
eq([marcas[0][1], marcas[0][2].cuadra, marcas[0][2].fecha], ["serieEstado", false, "2026-12-21"], "la misma marca que fund-analyzer");

f = fondo(); f.meta.serieEstado = { cuadra: false, motivo: "viejo" }; marcas = [];
e = await C.hfColaAlDia("ES0000000001", f, { hoy: "2026-12-21", bajar: bajar(price, []), guardarMeta });
eq([e.estado, marcas], ["actualizada", [["ES0000000001", "serieEstado", null]]], "vuelve a cuadrar: se quita la marca");

// sin divisa en la ficha: se prueba EUR; si cuadra, se añade; si no, lo guardado SIN marcar (la divisa era supuesta)
f = fondo(); delete f.meta.currency; let pedida = null;
e = await C.hfColaAlDia("ES0000000001", f, { hoy: "2026-12-21", bajar: async (tipo, i, cur) => { pedida = cur; return tipo === "price" ? price : []; } });
eq([e.estado, pedida], ["actualizada", "EUR"], "sin divisa: EUR y cuadra");
f = fondo(); delete f.meta.currency; marcas = [];
e = await C.hfColaAlDia("ES0000000001", f, { hoy: "2026-12-21", bajar: bajar(price.map(([d, v]) => [d, v * 0.877]), []), guardarMeta });
eq([e.estado, f.rows.length, marcas], ["guardada_sin_actualizar", 40, []], "sin divisa y en EUR no cuadra: sin marca");


// 7b) encargo #1582: la ficha dice USD pero la serie guardada está en EUR (altas de fund-analyzer): se prueba USD, no
// cuadra, se prueba EUR y cuadra → se añade sin marcar el fondo. Si tampoco cuadra en EUR, marcado.
f = fondo(); f.meta.currency = "USD"; marcas = []; let pedidas = [];
e = await C.hfColaAlDia("IE0000000001", f, { hoy: "2026-12-21", guardarMeta,
  bajar: async (tipo, i, cur) => { pedidas.push(tipo + ":" + cur); return tipo === "price" ? (cur === "USD" ? price.map(([d, v]) => [d, v * 1.07]) : price) : []; } });
eq([e.estado, f.rows.length, marcas], ["actualizada", 50, []], "USD en la ficha, EUR en la base: cuadra en EUR");
eq(pedidas, ["price:USD", "growth:USD", "price:EUR", "growth:EUR"], "primero la divisa de la ficha, después EUR");
f = fondo(); f.meta.currency = "USD"; marcas = [];
e = await C.hfColaAlDia("IE0000000001", f, { hoy: "2026-12-21", guardarMeta, bajar: bajar(price.map(([d, v]) => [d, v * 0.877]), []) });
eq([e.estado, marcas.length], ["no_cuadra", 1], "ni en USD ni en EUR: marcado");
ok(/^EUR: /.test(e.motivo), e.motivo);

// Morningstar sin datos recientes (índices de referencia, fondos parados): lo guardado con su fecha, SIN marcar
f = fondo(); marcas = [];
e = await C.hfColaAlDia("IDX_X", f, { hoy: "2026-12-21", guardarMeta, bajar: bajar([], []) });
eq([e.estado, e.hasta, marcas], ["guardada_sin_actualizar", "2026-12-10", []], "sin datos recientes: sin marca");

// 7b) fondo cerrado del registro de fund-analyzer (config/clases_cerradas.json, encargo #1654): no se pide nada a
// Morningstar, no se marca nada y el motivo es la frase llana para la ficha; la marca derivada (sin `estado`) no cuenta
const FRASE = "Fondo fusionado en «Vontobel Fund - European Equity Income Plus» el 13/11/2026: su serie acaba ahí y ya no se actualiza.";
f = fondo(); f.meta.serieEstado = { cerrada: true, estado: "fusionado", desde: "2026-12-10", motivo: FRASE, fuente: "Informe anual" };
marcas = [];
e = await C.hfColaAlDia("LU0153585137", f, { hoy: "2026-12-23", guardarMeta, bajar: async () => { throw new Error("no debía pedirse"); } });
eq([e.estado, e.hasta, e.motivo, f.rows.length, marcas], ["cerrada", "2026-12-10", FRASE, 40, []], "cerrado: la frase, sin pedir ni marcar");
ok(C.hfFondoCerrado(f.meta) && !C.hfFondoCerrado({ serieEstado: { cerrada: true, desde: "2026-09-17", motivo: "Morningstar no publica datos posteriores al 2026-09-17" } }), "la marca derivada no es la del registro");
f = fondo(); f.meta.serieEstado = { cerrada: true, desde: "2026-12-10", motivo: "Morningstar no publica datos posteriores al 2026-12-10" };
e = await C.hfColaAlDia("ES0000000001", f, { hoy: "2026-12-21", guardarMeta, bajar: bajar([], []) });
eq(e.estado, "guardada_sin_actualizar", "marca derivada: el aviso de siempre");

// divisa de la ficha como la guarda el dashboard (mismos casos que funddash_refresh.norm_ccy)
eq(["Euro", "EuroHedge", "EUR", "USD Hedged", "usd", "", "n.a."].map(c => C.divisaIso({ currency: c })),
   ["EUR", "EUR", "EUR", "USD", "USD", null, null], "etiquetas de divisa");

// 8) el v2 construido lleva la cola enganchada a la apertura de un fondo y ya no promete el refresco nocturno
const H = fs.readFileSync(new URL("../v2/index.html", import.meta.url), "utf8");
ok(H.includes("window.hfColaAlDia(isin, f, {})"), "enganchada en fdEnsureSeries, sin guardar nada (#1602)");
// encargo #1582: se pinta con lo guardado ANTES de pedir la cola (segundo plano) y la acción abierta se repinta sola
const ens = H.slice(H.indexOf("function fdEnsureSeries"), H.indexOf("window.__fdEnsureSeries = fdEnsureSeries"));
ok(ens.indexOf("dpSyncToDatapack();") >= 0 && ens.indexOf("dpSyncToDatapack();") < ens.indexOf("fdColaEnSegundoPlano(isin"), "pinta antes de la cola");
ok(!/await\s+window\.hfColaAlDia/.test(ens) && !/await\s+fdColaEnSegundoPlano/.test(ens), "la carga no espera a Morningstar");
ok(H.includes("window.__hfColaPendientes().then"), "repintado de la acción cuando llega la cola");
ok(/async function fdSaveDirty\(\)\{[^\n]*\n\s*return \{n: 0, err: 0\};\s*\}/.test(H), "la web no guarda en la base, incrustada o no (#1602)");
ok(!H.includes("window.__fdSaveMeta"), "la web no marca la ficha (#1602)");
// encargo #1595: el aviso va JUNTO AL FONDO y dice que es un fondo; nunca a la franja de arriba con el nombre a secas
ok(!H.includes('": serie hasta el " + fdFmt(est.hasta) + "."') && !H.includes('bar.dataset.serie = "1"'), "la cola no escribe en la franja de arriba");
ok(H.includes('"Fondo con datos hasta el " + dES('), "aviso en llano junto al fondo, sin motivo técnico");
ok(H.includes('if (window.hfColaAlDia && /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(isin)) fdColaEnSegundoPlano('), "solo se pide la cola de los ISIN (no de los índices IDX_*)");
ok(H.includes("root.hfColaAlDia = hfColaAlDia"), "hf2-cola.js dentro del v2");
ok(H.includes('if (e && e.estado === "cerrada" && e.motivo) return e.motivo;'), "la ficha y la comparación enseñan la frase del fondo cerrado (#1654)");
ok(/html\.hfEmbed header\.hfTop/.test(H) && !/html\.hfEmbed[^{]*#fdDataMsg/.test(H), "la franja de avisos no se oculta incrustado");
ok(!/cada noche/.test(H.slice(H.indexOf("function fdEnsureSeries"))) , "sin «cada noche» en la carga");

console.log("serie-cola: " + n + " comprobaciones OK");
