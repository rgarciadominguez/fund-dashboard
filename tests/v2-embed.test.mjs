// v2 incrustada en el portal (encargo #1531): node tests/v2-embed.test.mjs [v2/index.html]
// ?embed=1&action=fund|compare&isins=… deja solo la ficha o la comparación (sin la barra de la web), es de solo lectura,
// avisa al portal (postMessage) de su altura y de si hay serie, y ?tema=oscuro|claro manda el tema. La v2 no enlaza a la antigua.
import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const H = fs.readFileSync(process.argv[2] || new URL("../v2/index.html", import.meta.url), "utf8");
const B = fs.readFileSync(new URL("../v2/src/build.py", import.meta.url), "utf8");
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };

// 0. index.html es lo que sale de build.py (nadie lo edita a mano).
ok(B.includes("EMBED = ") && B.includes('rep("<body>\\n<!-- HORFIN: barra superior", EMBED)'), "el modo embed se mete en build.py");

// 1. El arranque, ejecutado con un navegador falso.
const m = /<script id="hfEmbedArranque">([\s\S]*?)<\/script>/.exec(H);
ok(m, "falta el arranque del modo embed");
ok(H.indexOf('<script id="hfEmbedArranque">') < H.indexOf('<header class="hfTop">'), "el arranque va antes de todo lo demás");
function navegador(search){
  const red = [], mensajes = [], escuchas = {};
  const ctx = {
    location: { search }, URLSearchParams, console: { warn(){} },
    Response: class { constructor(b, o){ this.status = o.status; } },
    document: {
      documentElement: { classList: { add(c){ ctx._clase = c; } }, scrollHeight: 900 },
      body: { scrollHeight: 1234 },
      addEventListener(ev, fn){ escuchas[ev] = fn; },
    },
    ResizeObserver: class { observe(){} }, requestAnimationFrame: fn => fn(), setInterval(){},
  };
  ctx.fetch = (u, o) => { red.push([u, (o && o.method) || "GET"]); return Promise.resolve({ status: 200 }); };
  ctx.window = ctx;
  ctx.parent = { postMessage: (d, o) => mensajes.push([d, o]) };
  vm.createContext(ctx);
  vm.runInContext(m[1], ctx);
  return { ctx, red, mensajes, escuchas };
}
{
  const { ctx, red } = navegador("?action=compare&isins=LU0000000001,ES0000000002");
  ok(!ctx.HF_EMBED && !ctx._clase, "sin embed=1 la página es la de siempre");
  await ctx.fetch("https://x/rest/v1/funds", { method: "PATCH" });
  ok(red.length === 1, "sin embed=1 no se bloquea nada");
}
{
  const { ctx, red, mensajes, escuchas } = navegador("?embed=1&action=fund&isins=lu0000000001");
  ok(ctx.HF_EMBED === true && ctx._clase === "hfEmbed", "embed=1 activa el modo incrustado");
  for (const met of ["POST", "PATCH", "PUT", "DELETE"]){
    const r = await ctx.fetch("https://x/rest/v1/funds", { method: met });
    ok(r.status === 403, met + " devuelve 403 sin salir a la red");
  }
  ok(red.length === 0, "ninguna escritura llega a la red");
  await ctx.fetch("https://x/rest/v1/funds?select=isin");
  ok(red.length === 1, "las lecturas sí salen");
  escuchas.DOMContentLoaded();
  ok(mensajes[0][0].tipo === "hf-ficha-fondo" && mensajes[0][0].estado === "cargando" && mensajes[0][0].isin === "LU0000000001" && mensajes[0][0].alto === 1234,
    "avisa de que está cargando, con el ISIN y la altura");
  ctx.hfEmbedAviso("sin-serie", "sin serie de precios");
  ok(mensajes.at(-1)[0].estado === "sin-serie", "avisa si el fondo no tiene serie");
}

// 2. Lo que se oculta en el modo incrustado.
for (const sel of ["header.hfTop", "#autoFlowStatus", "#hf2MenuBtn", "#hf2FMenuBtn", ".hf2-admin"])
  ok(H.includes("html.hfEmbed " + sel), "el modo embed oculta " + sel);

// 3. El autoflow avisa al terminar y al fallar; un fondo sin serie lo dice.
ok(/e\.sinSerie = true; throw e;/.test(H), "actionFund corta si no hay serie");
ok(/hfEmbedAviso\("listo"/.test(H) && /\? "sin-serie" : "error"/.test(H), "avisa al portal al terminar o al fallar");

// 4. Tema mandado por la URL y sin enlace a la versión antigua.
ok(H.includes('get("tema"); if (tq === "oscuro") dark = true; if (tq === "claro") dark = false;'), "?tema=oscuro|claro manda el tema");
ok(!H.includes("Versión anterior") && !/href="\.\.\/"/.test(H), "la v2 no enlaza a la versión antigua");
console.log("OK: " + n + " comprobaciones");
