"""Crea deploy/dist/worker.mjs: un Worker Cloudflare con dentro i file di sbrecia/ e il server /api/ (functions/api/[[path]].js).
Uso: python3 deploy/build_worker.py  poi  deploy/upload.sh"""
import base64, json, os, shutil
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = os.path.join(R, "deploy", "dist"); os.makedirs(D, exist_ok=True)
T = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".png": "image/png",
     ".webmanifest": "application/manifest+json"}
files = {}
for f in sorted(os.listdir(os.path.join(R, "sbrecia"))):
    ext = os.path.splitext(f)[1]
    if ext not in T: continue
    files["/" + f] = [T[ext], base64.b64encode(open(os.path.join(R, "sbrecia", f), "rb").read()).decode()]
shutil.copyfile(os.path.join(R, "functions", "api", "[[path]].js"), os.path.join(D, "api.mjs"))
open(os.path.join(D, "worker.mjs"), "w").write("""import { onRequest } from "./api.mjs";
const FILES = %s;
const bin = {};
function body(p){ if (!bin[p]){ const s = atob(FILES[p][1]); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); bin[p] = u; } return bin[p]; }
export default {
  async fetch(request, env, ctx){
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) return onRequest({ request, env, params: { path: url.pathname.slice(5).split("/").filter(Boolean) } });
    let p = url.pathname === "/" ? "/index.html" : url.pathname;
    if (!FILES[p]) return new Response("Non trovato", { status: 404 });
    const h = { "Content-Type": FILES[p][0], "Cache-Control": p === "/index.html" || p === "/sw.js" ? "no-cache" : "public, max-age=3600" };
    if (request.method === "HEAD") return new Response(null, { headers: h });
    return new Response(body(p), { headers: h });
  }
};
""" % json.dumps(files))
print("ok", sum(os.path.getsize(os.path.join(D, x)) for x in os.listdir(D)) // 1024, "KB")
