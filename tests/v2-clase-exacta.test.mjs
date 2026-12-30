// Encargo #1851 (comprobación final): node tests/v2-clase-exacta.test.mjs
// Fila 22c: una clase SIN serie nunca es una pantalla vacía. Si está cerrada o liquidada, la frase del registro de
//   fund-analyzer (marca de la base o, para las clases sin ficha, v2/src/clases_cerradas.json, copia TAL CUAL de
//   fund-analyzer tests/fixtures/clases_cerradas_portal.json, la misma que el portal); si no, que aún no hay datos.
// C1: la línea «Desde el inicio» de la ficha enseña las cifras de la CLASE que se mira (su serie, reglas de
//   fund-analyzer), no las del grupo (meta.kpisFA); si la serie es de otra clase, dice de cuál.
import fs from "node:fs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const C = require("../v2/src/hf2-cola.js");
const AB = require("../v2/src/hf2-abrir.js");
const J = fs.readFileSync(new URL("../v2/src/hf2.js", import.meta.url), "utf8");
const B = fs.readFileSync(new URL("../v2/src/build.py", import.meta.url), "utf8");
const IDX = fs.readFileSync(new URL("../v2/index.html", import.meta.url), "utf8");
const REG = JSON.parse(fs.readFileSync(new URL("../v2/src/clases_cerradas.json", import.meta.url), "utf8"));
const KC = JSON.parse(fs.readFileSync(new URL("./kpis_clase_casos.json", import.meta.url), "utf8"));
function sacar(H, nombre){
  const at = H.indexOf("function " + nombre + "(");
  assert.ok(at >= 0, "no encuentro " + nombre);
  let i = H.indexOf("{", at), dep = 0, j = i;
  for (; j < H.length; j++){ if (H[j] === "{") dep++; else if (H[j] === "}"){ dep--; if (!dep) break; } }
  return H.slice(at, j + 1);
}
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n++; };

/* ───────── Fila 22c: clase sin serie ───────── */
// el registro: copia del de fund-analyzer (la del portal), no se edita a mano
ok(/clases_cerradas_portal\.json|copiada TAL CUAL/.test(REG._que_es), "v2/src/clases_cerradas.json es la copia del registro de fund-analyzer");
const reg = C.hfCerradosDeRegistro(REG);
eq(reg.LU1993969606 && reg.LU1993969606.estado, "liquidado", "LU1993969606 está en el registro como liquidado");
eq(C.hfCerradoDe("lu1993969606", null, REG).motivo, "Fondo liquidado el 23/07/2026: su serie acaba ahí y ya no se actualiza.",
   "clase sin ficha en la base: la frase del registro (la misma que el portal)");
eq(C.hfTextoSinSerie("LU1993969606", undefined, REG), reg.LU1993969606.motivo);
// vale para cualquier clase cerrada del registro, no solo esa
for (const f of REG.fondos) for (const iz of f.isins){ eq(C.hfTextoSinSerie(iz, null, REG), f.motivo, iz); }
// la marca de la base manda sobre el registro (como HF_Seg_Ficha_Fondo::complementar_cerrados)
const marca = { serieEstado: { cerrada: true, estado: "fusionado", motivo: "Fondo fusionado en «X» el 01/02/2026: su serie acaba ahí y ya no se actualiza.", fecha_cierre: "2026-02-01" } };
eq(C.hfCerradoDe("LU1993969606", marca, REG), { estado: "fusionado", fecha: "2026-02-01", motivo: marca.serieEstado.motivo });
// la marca derivada (sin estado) no es «cerrado»; sin registro ni marca → «aún no hay datos», nunca vacío
const sinDatos = C.hfTextoSinSerie("LU9999999990", { serieEstado: { cuadra: false, motivo: "no cuadra" } }, REG);
ok(/^Todavía no hay datos/.test(sinDatos), "clase sin serie y sin cerrar: frase llana de que no hay datos");
ok(sinDatos.length > 20);
// mismo filtro que el portal: estado conocido y frase
eq(C.hfCerradosDeRegistro({ fondos: [{ isins: ["AA0000000001"], estado: "raro", motivo: "x" }, { isins: ["AA0000000002"], estado: "liquidado", motivo: " " }] }), {});
eq(C.hfCerradosDeRegistro(null), {}); eq(C.hfCerradosDeRegistro("__HF_CERRADOS__"), {}, "en node, sin build, no hay registro");
// la página lleva el registro (build.py) y la ficha pinta la frase
ok(B.includes('(here / "clases_cerradas.json")') && B.includes('"__HF_CERRADOS__"'), "build.py mete el registro en la página");
ok(!IDX.includes("__HF_CERRADOS__") && /var REGISTRO_CERRADOS = \{"fondos": \[/.test(IDX) && IDX.includes("LU1993969606"), "v2/index.html sin reconstruir");
ok(IDX.includes(sacar(J, "sinSerieHtml")), "v2/index.html lleva la ficha sin serie de hf2.js");
ok(/window\.__hfSinSerie = \{ isin:/.test(B) && /hfEmbedAviso\(sinSerie \? "sin-serie" : "error", frase/.test(B), "autoflow: apunta la clase sin serie y avisa al portal con la frase");
// la ficha sin serie: nombre, ISIN y frase; sin botón incrustada en el portal
const W = { __hfCola: { hfCerradoDe: (i, m) => C.hfCerradoDe(i, m, REG), hfTextoSinSerie: (i, m) => C.hfTextoSinSerie(i, m, REG) }, __fdStore: {} };
const mk = new Function("window", ["esc", "titleCase", "nameParts"].map(x => sacar(J, x)).join("\n") +
  "\nvar BROKERS = /^(myinvestor)$/i;\n" + sacar(J, "sinSerieHtml") + "\nreturn sinSerieHtml;");
const html = mk(W)({ isin: "LU1993969606", texto: C.hfTextoSinSerie("LU1993969606", null, REG) });
ok(html.includes("Fondo liquidado el 23/07/2026") && html.includes("LU1993969606") && html.includes("European Research Fund") && html.includes("hf2FEmptyAdd"), html);
W.HF_EMBED = true;
ok(!mk(W)({ isin: "LU1993969606", texto: "x" }).includes("hf2FEmptyAdd"), "incrustada: sin botón de elegir otro fondo");
ok(/var ss = window\.__hfSinSerie;[\s\S]{0,200}sinSerieHtml\(ss\)/.test(J), "renderFund enseña la ficha sin serie en vez de «Analiza un fondo»");

/* ───────── C1: cifras de la clase exacta ───────── */
ok(!/meta\.kpisFA|function kpisFA|conFA\(/.test(J.replace(/\/\*[\s\S]*?\*\//g, "")), "la v2 ya no enseña los KPIs del grupo (meta.kpisFA) como de la clase");
ok(/it\.fs = it\.f\._hf2 \|\| \{\};/.test(J), "la comparación usa las cifras de la serie de cada clase");
ok(/faLinea\(fullStats\(series\), claseDeLaSerie\(isin\)\)/.test(J), "la línea de la ficha sale de la serie que se enseña");
const names = ["tOf", "val", "dISO", "num", "pct", "esc", "titleCase", "nameParts", "pts", "monthlyRets", "sd", "stats", "mean", "monthEnds", "rollAnn", "rollVol",
  "resample", "ddOf", "sharpeRolling", "rfMonthly", "fullStats", "faLinea", "claseDeLaSerie"];
const F = new Function("window", names.map(x => sacar(J, x)).join("\n") + "\nvar BROKERS = /^(myinvestor)$/i, RF = { m: null, st: 'error' }, C = {}, F = {};\nreturn {" + names.join(",") + "};");
const w2 = { __fdStore: {} }, f = F(w2);
const r2 = x => x == null ? null : Math.round(x * 10000) / 100;
const porIsin = {};
for (const c of KC.casos){
  const serie = c.cierres_mes.map(([d, v]) => ({ date: new Date(d + "T00:00:00Z"), value: v }));
  const fs1 = f.fullStats(serie); porIsin[c.isin] = fs1;
  eq(r2(fs1.r3), c.esperado.rentab_rolling_3a, c.isin + ": rolling 3A de su clase");
  eq(r2(fs1.r5), c.esperado.rentab_rolling_5a, c.isin + ": rolling 5A de su clase");
  eq(r2(fs1.r10), c.esperado.rentab_rolling_10a, c.isin + ": rolling 10A de su clase");
  eq(r2(fs1.mddM), c.esperado.max_drawdown_mensual, c.isin + ": máx. caída mensual de su clase");
}
// el caso de la comprobación: LU1694789451 enseñaba los del grupo (4,6 / 4,8, los de LU1694789378); ahora 4,0 / 4,1 (3,95 / 4,14)
const linea = f.faLinea(porIsin.LU1694789451, null);
ok(linea.includes("como en el portal") && linea.includes("rolling 3A +4,0%") && linea.includes("5A +4,1%"), linea);
const g = KC.casos[0].kpisFA_grupo;
ok(g.rentab_rolling_3a === 4.57 && !linea.includes("+4,6%") && !linea.includes("+4,8%"), "no enseña las del grupo");
ok(f.faLinea(porIsin.LU1694789378, null).includes("rolling 3A +4,6%"), "la clase del track-record del grupo sigue con las suyas");
eq(f.faLinea(null, null), "");
// la serie es de otra clase (la pedida no tiene datos propios, #1772): se dice de cuál, nunca como suyas
const otra = f.faLinea(porIsin.LU1694789378, { isin: "LU1694789378", nombre: "DNCA Invest Alpha Bonds I EUR" });
ok(otra.includes("cifras de la clase DNCA Invest Alpha Bonds I EUR (LU1694789378)") && !otra.includes("como en el portal"), otra);
w2.HFABRIR = AB;
w2.__fdStore = { IE00BG5H9P57: { meta: { claseParecida: { isin: "IE00B6TYL671", texto: "Esta clase no tiene datos propios; se muestra la clase X (IE00B6TYL671) del mismo fondo." } }, rows: [] },
                 IE00B6TYL671: { meta: { name: "Aegon Absolute Return Bond EURH C Acc" }, rows: [{}, {}] } };
eq(f.claseDeLaSerie("IE00BG5H9P57"), null, "sin la frase de clase parecida, la serie es la suya");
w2.__hfParecidaDe = { IE00BG5H9P57: "x", IE00B6TYL671: "x" };
eq(f.claseDeLaSerie("IE00BG5H9P57"), { isin: "IE00B6TYL671", nombre: "Aegon Absolute Return Bond EURH C Acc" }, "pedida sin datos: la clase de la serie");
eq(f.claseDeLaSerie("IE00B6TYL671").isin, "IE00B6TYL671");
eq(f.claseDeLaSerie("LU1694789451"), null);
ok(IDX.includes(sacar(J, "faLinea")) && IDX.includes(sacar(J, "claseDeLaSerie")), "v2/index.html sin reconstruir (python v2/src/build.py v2/index.html)");
console.log("OK", n);
