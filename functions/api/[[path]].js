/* Server di sincronizzazione di "Scheda DnD Sbrecia" (Cloudflare Pages Functions + database D1).
 *
 * Configurazione nel progetto Cloudflare Pages:
 *   - Binding D1 con nome  DB
 *   - Variabile segreta     ACCESS_CODES  = uno o più codici separati da virgola (ognuno ha il suo spazio)
 *
 * API (tutte con intestazione  Authorization: Bearer <codice>):
 *   GET  /api/data           → { rev, savedAt, data }   (ETag = rev, risponde 304 se non è cambiato)
 *   PUT  /api/data           ← { baseRev, data }  → { rev, savedAt }   (409 se nel frattempo un altro dispositivo ha salvato)
 *   GET  /api/history        → [{ rev, savedAt }]  ultime versioni salvate
 *   GET  /api/history/<rev>  → { rev, savedAt, data }
 */
const KEEP = 60;                 /* versioni conservate nella cronologia */
const MAX_BODY = 4 * 1024 * 1024; /* 4 MB per salvataggio (le foto sono già rimpicciolite dall'app) */

const json = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), {
  status, headers: Object.assign({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }, extra)
});

async function sha256(t){
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  return Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, "0")).join("");
}
/* confronto a tempo costante, per non rivelare i codici con misure di tempo */
function sameText(a, b){
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

let ready = false;
async function init(db){
  if (ready) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS spaces (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, saved_at INTEGER NOT NULL, data TEXT NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS history (id TEXT NOT NULL, rev INTEGER NOT NULL, saved_at INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (id, rev))")
  ]);
  ready = true;
}

export async function onRequest({ request, env, params }){
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  if (!env.DB) return json({ error: "Database non collegato: nel progetto Cloudflare aggiungi un binding D1 chiamato DB, poi rifai il deploy." }, 500);
  const codes = String(env.ACCESS_CODES || "").split(",").map(s => s.trim()).filter(Boolean);
  if (!codes.length) return json({ error: "Manca la variabile ACCESS_CODES nel progetto Cloudflare." }, 500);

  const code = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!code || !codes.some(c => sameText(c, code))) return json({ error: "Codice non valido." }, 401);
  const space = (await sha256("sbrecia:" + code)).slice(0, 32);

  await init(env.DB);
  const db = env.DB;
  const path = [].concat(params.path || []).join("/");
  const method = request.method;

  if (path === "data" && method === "GET"){
    const row = await db.prepare("SELECT rev, saved_at, data FROM spaces WHERE id = ?").bind(space).first();
    if (!row) return json({ rev: 0, savedAt: 0, data: null }, 200, { etag: '"0"' });
    const etag = `"${row.rev}"`;
    if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: { etag, "cache-control": "no-store" } });
    return new Response(`{"rev":${row.rev},"savedAt":${row.saved_at},"data":${row.data}}`, {
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", etag }
    });
  }

  if (path === "data" && method === "PUT"){
    const text = await request.text();
    if (text.length > MAX_BODY) return json({ error: "Salvataggio troppo grande." }, 413);
    let body; try { body = JSON.parse(text); } catch(e){ return json({ error: "Dati non leggibili." }, 400); }
    if (!body || typeof body.data !== "object" || body.data === null || Array.isArray(body.data)) return json({ error: "Dati mancanti." }, 400);
    const base = Number(body.baseRev) || 0, rev = base + 1, now = Date.now(), data = JSON.stringify(body.data);
    /* scrive solo se nessun altro ha salvato dopo la versione letta dal dispositivo */
    const res = base === 0
      ? await db.prepare("INSERT OR IGNORE INTO spaces (id, rev, saved_at, data) VALUES (?, ?, ?, ?)").bind(space, rev, now, data).run()
      : await db.prepare("UPDATE spaces SET rev = ?, saved_at = ?, data = ? WHERE id = ? AND rev = ?").bind(rev, now, data, space, base).run();
    if (!res.meta || !res.meta.changes){
      const cur = await db.prepare("SELECT rev FROM spaces WHERE id = ?").bind(space).first();
      return json({ error: "conflict", rev: cur ? cur.rev : 0 }, 409);
    }
    await db.batch([
      db.prepare("INSERT OR REPLACE INTO history (id, rev, saved_at, data) VALUES (?, ?, ?, ?)").bind(space, rev, now, data),
      db.prepare("DELETE FROM history WHERE id = ? AND rev <= ?").bind(space, rev - KEEP)
    ]);
    return json({ rev, savedAt: now }, 200, { etag: `"${rev}"` });
  }

  if (path === "history" && method === "GET"){
    const r = await db.prepare("SELECT rev, saved_at FROM history WHERE id = ? ORDER BY rev DESC LIMIT ?").bind(space, KEEP).all();
    return json((r.results || []).map(x => ({ rev: x.rev, savedAt: x.saved_at })));
  }

  const m = /^history\/(\d+)$/.exec(path);
  if (m && method === "GET"){
    const row = await db.prepare("SELECT rev, saved_at, data FROM history WHERE id = ? AND rev = ?").bind(space, Number(m[1])).first();
    if (!row) return json({ error: "Versione non trovata." }, 404);
    return new Response(`{"rev":${row.rev},"savedAt":${row.saved_at},"data":${row.data}}`, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
  }

  return json({ error: "Indirizzo sconosciuto." }, 404);
}
