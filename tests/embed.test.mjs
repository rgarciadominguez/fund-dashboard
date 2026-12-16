// Ficha incrustada en el portal (encargo #1427): node tests/embed.test.mjs
// ?embed=1&action=fund&isins=<ISIN> deja solo la ficha del fondo, es de solo lectura (ninguna escritura llega a la red),
// baja de Supabase solo el fondo pedido y avisa al portal (postMessage) de su altura y de si hay serie.
import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const H = fs.readFileSync(process.argv[2] || new URL("../index_fixed.html", import.meta.url), "utf8");
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };

// 1. El arranque del modo embed, ejecutado de verdad con un navegador falso.
const m = /<script id="hfEmbedArranque">([\s\S]*?)<\/script>/.exec(H);
ok(m, "falta el arranque del modo embed");
function navegador(search){
  const red = [], mensajes = [], escuchas = {};
  const ctx = {
    location: { search },
    URLSearchParams,
    console: { warn(){} },
    Response: class { constructor(b, o){ this.status = o.status; } },
    document: {
      documentElement: { classList: { add(c){ ctx._clase = c; } }, scrollHeight: 900 },
      body: { scrollHeight: 1234 },
      addEventListener(ev, fn){ escuchas[ev] = fn; },
    },
    ResizeObserver: class { observe(){} },
    requestAnimationFrame: fn => fn(),
    setInterval(){},
  };
  ctx.fetch = (u, o) => { red.push([u, (o && o.method) || "GET"]); return Promise.resolve({ status: 200 }); };
  ctx.window = ctx;
  ctx.parent = { postMessage: (d, o) => mensajes.push([d, o]) };
  vm.createContext(ctx);
  vm.runInContext(m[1], ctx);
  return { ctx, red, mensajes, escuchas };
}
{
  const { ctx, red } = navegador("?action=fund&isins=LU0000000001");
  ok(!ctx.HF_EMBED && !ctx._clase, "sin embed=1 la página es la de siempre");
  await ctx.fetch("https://x/rest/v1/funds", { method: "POST" });
  ok(red.length === 1, "sin embed=1 no se bloquea nada");
}
{
  const { ctx, red, mensajes, escuchas } = navegador("?embed=1&action=fund&isins=lu0000000001,XX");
  ok(ctx.HF_EMBED === true && ctx._clase === "hfEmbed", "embed=1 activa el modo ficha");
  for (const met of ["POST", "PATCH", "PUT", "DELETE", "delete"]){
    const r = await ctx.fetch("https://x/rest/v1/funds", { method: met });
    ok(r.status === 403, met + " devuelve 403 sin salir a la red");
  }
  ok(red.length === 0, "ninguna escritura llega a la red");
  await ctx.fetch("https://x/rest/v1/funds?select=isin");
  await ctx.fetch("https://x/a", { method: "HEAD" });
  ok(red.length === 2, "las lecturas sí salen");
  escuchas.DOMContentLoaded();
  ok(mensajes.length >= 1 && mensajes[0][0].tipo === "hf-ficha-fondo" && mensajes[0][0].estado === "cargando", "avisa de que está cargando");
  ok(mensajes[0][0].isin === "LU0000000001" && mensajes[0][0].alto === 1234, "con el ISIN pedido y la altura");
  ctx.hfEmbedAviso("sin-serie", "sin serie de precios");
  const u = mensajes[mensajes.length - 1][0];
  ok(u.estado === "sin-serie" && u.msg === "sin serie de precios", "avisa si el fondo no tiene serie");
}

// 2. Lo que se oculta: cabeceras, intro, tarjeta de entrada y el estado del autoflow.
for (const sel of [".hf-bar", "body > header", "#screen1 > .wrap:has(> h1)", "#screen1 > [data-pdf-temp]", "[data-pdf-skip]", "#autoFlowStatus", "#dpDrawerBtn"])
  ok(H.includes("html.hfEmbed " + sel), "el modo embed oculta " + sel);

// 3. Solo el fondo pedido: gistAutoLoad vuelve antes de bajar el repositorio entero; el autoflow no espera a los 200 fondos.
const g = H.slice(H.indexOf("async function gistAutoLoad("), H.indexOf("async function dpAutoFillSeries("));
const iEmbed = g.indexOf("if (window.HF_EMBED && pedidos.length){ window.HF_EMBED_CARGADO = true; return; }");
ok(iEmbed > 0 && iEmbed < g.indexOf("sbBajarTodo("), "en embed no se baja el repositorio entero");
ok(/catch\(e\)\{[\s\S]*if \(window\.HF_EMBED\) window\.HF_EMBED_CARGADO = true;/.test(g), "si Supabase falla, la ficha no se queda esperando 45 s");
ok(H.includes("&& (window.DATAPACK.funds.length > 0 || window.HF_EMBED_CARGADO === true),"), "el autoflow arranca con solo el fondo pedido");

// 4. Fondo sin serie: se dice, no se pinta una ficha vacía.
ok(/e\.sinSerie = true; throw e;/.test(H), "actionFund corta si no hay serie");
ok(/hfEmbedAviso\("listo"/.test(H) && /\? "sin-serie" : "error"/.test(H), "avisa al portal al terminar o al fallar");
console.log("OK: " + n + " comprobaciones");
