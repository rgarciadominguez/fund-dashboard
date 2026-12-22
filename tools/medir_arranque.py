"""Mide lo que tarda en abrir el dashboard (encargo #1543): 3 cargas en frío (contexto nuevo) y 3 en caliente (con caché).
Uso: python tools/medir_arranque.py URL [movil] [salida.json]    (LENTO=1: red lenta y CPU x4, como un móvil)
Da, por carga: primer pintado (fcp), DOMContentLoaded, load, cuándo queda listo el repositorio («N fondos») y las 12 peticiones más lentas.
Necesita playwright (pip install playwright; playwright install chromium)."""
import sys, json, time
from playwright.sync_api import sync_playwright
URL = sys.argv[1]; MOVIL = len(sys.argv) > 2 and sys.argv[2] == "movil"
import os
LENTO = os.environ.get("LENTO") == "1"
SUF = os.environ.get("SUF","")
SALIDA = sys.argv[3] if len(sys.argv) > 3 else None
def una(ctx, etiqueta):
    page = ctx.new_page()
    if LENTO:
        cdp = ctx.new_cdp_session(page); cdp.send("Network.enable")
        cdp.send("Network.emulateNetworkConditions", {"offline": False, "latency": 150, "downloadThroughput": 1.6*1024*1024/8, "uploadThroughput": 750*1024/8})
        cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4})
    reqs = {}
    t0 = time.time()
    def on_req(r): reqs[r] = {"url": r.url, "t0": time.time() - t0, "m": r.method}
    def on_done(r):
        d = reqs.get(r)
        if d:
            d["t1"] = time.time() - t0
            try: d["status"] = r.response().status; d["size"] = int((r.response().headers or {}).get("content-length") or 0)
            except Exception: pass
    page.on("request", on_req); page.on("requestfinished", on_done); page.on("requestfailed", lambda r: reqs.get(r, {}).update({"t1": time.time()-t0, "status": "FAIL"}))
    page.goto(URL, wait_until="commit")
    marcas = {}
    page.evaluate("""() => { window.__m = {}; new PerformanceObserver(l => l.getEntries().forEach(e => { if (e.name==='first-contentful-paint') window.__m.fcp = e.startTime; })).observe({type:'paint', buffered:true}); }""")
    # espera a que la píldora diga «N fondos» (repositorio cargado) o 60 s
    fin = None
    for i in range(1200):
        txt = page.evaluate("() => { const p=document.getElementById('hfLoad'); const c=document.getElementById('hfCarga'); const v = c && c.offsetParent !== null && c.getBoundingClientRect().height>0 ? (document.getElementById('hfCargaT')||c).textContent : null; return (p && p.textContent) || v || (window.__fdLoadedText||null) }")
        if i == 0 or (txt and txt != marcas.get('ultimo')):
            marcas.setdefault('hitos', []).append((round(time.time()-t0, 2), txt))
            marcas['ultimo'] = txt
        if txt and "fondos" in txt and "Cargando" not in txt and "722" in txt or (txt and "fondos ·" in txt):
            fin = time.time() - t0; break
        time.sleep(0.05)
    nav = page.evaluate("() => { const n=performance.getEntriesByType('navigation')[0]; return {dcl:n.domContentLoadedEventEnd, load:n.loadEventEnd, resp:n.responseEnd, fcp: window.__m && window.__m.fcp} }")
    page.wait_for_timeout(1500)
    vis = page.evaluate("() => document.body.innerText.length")
    out = {"etiqueta": etiqueta, "repo_listo_s": fin and round(fin, 2), "nav": nav, "hitos": marcas.get('hitos'), "texto_visible": vis,
           "peticiones": sorted([{"url": d["url"][:140], "ini": round(d["t0"],2), "fin": round(d.get("t1", -1),2), "dur": round(d.get("t1",0)-d["t0"],2), "status": d.get("status"), "kb": round(d.get("size",0)/1024)} for d in reqs.values()], key=lambda x: -x["dur"])[:12],
           "n_peticiones": len(reqs)}
    page.screenshot(path=f"{etiqueta}.png")
    page.close()
    return out
res = []
with sync_playwright() as p:
    b = p.chromium.launch()
    kw = dict(viewport={"width": 390, "height": 844}, is_mobile=True, device_scale_factor=2) if MOVIL else dict(viewport={"width": 1366, "height": 800})
    for n in range(3):   # frío: contexto nuevo cada vez
        ctx = b.new_context(**kw); res.append(una(ctx, f"frio{n+1}" + ("_movil" if MOVIL else ""))); ctx.close()
    ctx = b.new_context(**kw)   # caliente: misma sesión, caché del navegador
    una(ctx, "precalentar")
    for n in range(3): res.append(una(ctx, f"caliente{n+1}" + ("_movil" if MOVIL else "")))
    b.close()
txt = json.dumps(res, ensure_ascii=False, indent=1)
if SALIDA: open(SALIDA, "w", encoding="utf-8").write(txt)
for r in res: print(r["etiqueta"], "repo_listo=", r["repo_listo_s"], "fcp=", r["nav"].get("fcp") and round(r["nav"]["fcp"]/1000,2), "dcl=", round(r["nav"]["dcl"]/1000,2), "load=", round(r["nav"]["load"]/1000,2), "n=", r["n_peticiones"])
