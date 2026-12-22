// Índice de referencia en la v2 (encargo #1595): node tests/v2-indices.test.mjs
// La sugerencia NO se calcula aquí: se lee de la ficha (meta.indiceSugerido, la deja fund-analyzer tools/indice_referencia
// con la regla de config/indices_referencia.json). Una clase sin ficha usa la de otra clase de su mismo fondo. El aviso
// de un índice va junto al índice y con su nombre: «Índice X: datos hasta el dd/mm/aaaa».
import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const src = fs.readFileSync(new URL("../v2/src/hf2-idx.js", import.meta.url), "utf8");
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }; const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };
const dES = t => { const d = new Date(t); return String(d.getUTCDate()).padStart(2, "0") + "/" + String(d.getUTCMonth() + 1).padStart(2, "0") + "/" + d.getUTCFullYear(); };
const T = s => Date.parse(s + "T00:00:00Z");
const fila = (d, v) => ({ date: d, value: v });
const monetario = { spec: "FR0000989626", nombre: "Monetario euro (€STR)", motivo: "categoría Horizonte: Euribor → monetario en euros (€STR)", nombres: { FR0000989626: "Monetario euro (€STR)" } };
const store = {
  LU0034353002: { meta: { indiceSugerido: monetario }, rows: [] },                       // DWS Floating Rate Notes
  FR0000989626: { meta: {}, rows: [fila("2026-12-01", 100), fila("2026-12-21", 100.1)] },
  ES0116567035: { meta: { indiceSugerido: { spec: "IDX_MSCI_ACWI_GROSS_Euro*25+FR0000989626*75", nombre: "x", motivo: "m",
                  nombres: { IDX_MSCI_ACWI_GROSS_Euro: "MSCI ACWI", FR0000989626: "Monetario euro (€STR)" } } }, rows: [] },
  ES0175316019: { meta: { indiceSugerido: { spec: "IDX_HF_CARTERA_PERMANENTE", nombre: "Cartera permanente", motivo: "elegido por Rafa en el Catálogo", origen: "elegido", nombres: { IDX_HF_CARTERA_PERMANENTE: "Cartera permanente" } } }, rows: [] },
  XX0000000001: { meta: { benchmark: [{ id: "IDX_SP500_GROSS_Euro", peso: 100 }], indiceSugerido: monetario }, rows: [] },
};
const lazy = new Map([["FR0000989626", { d0: "2026-12-01", d1: "2026-12-21" }], ["IDX_MSCI_ACWI_GROSS_Euro", { d0: "2014-03-31", d1: "2026-12-15" }], ["IDX_SP500_GROSS_Euro", { d0: "2014-03-31", d1: "2026-12-15" }], ["IDX_HF_CARTERA_PERMANENTE", { d0: "2005-01-31", d1: "2026-12-15" }]]);
const listeners = [];
const win = { HF2: { lib: { $: () => null, esc: s => String(s), h: () => ({}), dES, tOf: r => T(r.date), pts: () => [], monthEnds: a => a, dISO: t => new Date(t).toISOString().slice(0, 10), clip: s => s, num: x => String(x) } },
  __fdStore: store, __fdLazy: () => lazy,
  HF2P: { info: isin => ({ LU0034353002: { grupo: "g-dws" }, LU1673806201: { grupo: "g-dws" }, LU9999999999: { grupo: "g-x" } })[isin] || null,
          tax: { by: { LU0034353002: { grupo: "g-dws" }, LU1673806201: { grupo: "g-dws" }, LU9999999999: { grupo: "g-x" } } } } };
const ctx = Object.assign(win, { document: { addEventListener: (t, f) => listeners.push(f), body: {} }, console });
ctx.window = ctx; vm.createContext(ctx);   // como en el navegador: window es el global
vm.runInContext(src, ctx);
const I = win.HF2I;

// 1) la sugerencia es la guardada en la ficha (DWS Floating Rate: monetario en euros, ya no «Deuda eurozona 3A»)
eq([I.choice("LU0034353002").spec, I.choice("LU0034353002").src], ["FR0000989626", "sugerido"], "DWS → monetario en euros");
ok(/Horizonte/.test(I.choice("LU0034353002").why), "el porqué es el de la regla única");
eq(I.label("FR0000989626"), "Monetario euro (€STR)", "nombre del índice desde la ficha, no la clave");
// 2) una clase sin ficha usa la de otra clase de su mismo fondo; sin nada, sin índice dicho claro
eq(I.choice("LU1673806201").spec, "FR0000989626", "clase hermana sin ficha");
eq(I.choice("LU9999999999").spec, "", "sin sugerencia: sin índice");
ok(/sin índice sugerido/.test(I.choice("LU9999999999").why), "dicho claro");
// 3) lo elegido a mano manda
eq(I.choice("XX0000000001").spec, "IDX_SP500_GROSS_Euro", "meta.benchmark manda sobre la sugerencia");
// 3b) lo que Rafa eligió en el Catálogo del portal (encargo #1599) no sale como «sugerido»
eq([I.choice("ES0175316019").spec, I.choice("ES0175316019").src], ["IDX_HF_CARTERA_PERMANENTE", "catalogo"], "elegido en el Catálogo");
eq(I.label("IDX_HF_CARTERA_PERMANENTE"), "Cartera permanente", "nombre en llano del perfil");
ok(!/<em>sugerido<\/em>/.test(I.button("ES0175316019", "Dunas")) && /Catálogo de fondos/.test(I.button("ES0175316019", "Dunas")), "el botón no dice «sugerido» y explica de dónde sale");
ok(/<em>sugerido<\/em>/.test(I.button("LU0034353002", "DWS")), "lo sugerido sí lo dice");
// 4) mezcla: nombres de cada parte desde la ficha
eq(I.label("IDX_MSCI_ACWI_GROSS_Euro*25+FR0000989626*75"), "25 % MSCI ACWI + 75 % Monetario euro (€STR)", "mezcla con nombres");
// 5) cobertura: «empieza el …» y «datos hasta el …», con el nombre del índice delante
const ip = [[T("2000-01-31"), 100], [T("2026-12-11"), 120]];
eq(I.coverText("IDX_MSCI_ACWI_GROSS_Euro", ip, T("1995-01-02"), T("2026-12-21")), "Índice MSCI ACWI: empieza el 31/01/2000 · datos hasta el 11/12/2026", "aviso junto al índice");
eq(I.coverText("IDX_MSCI_ACWI_GROSS_Euro", ip, T("2001-01-02"), T("2026-12-13")), "", "cubre el periodo (un fin de semana no cuenta)");
// 6) ya no hay reglas propias en la v2
ok(!/TEXT_RULES|byTax/.test(src), "sin reglas de sugerencia en la v2");
console.log("v2-indices: " + n + " comprobaciones OK");
