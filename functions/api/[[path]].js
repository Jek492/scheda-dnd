/* Server di sincronizzazione di "Scheda DnD Sbrecia" (Cloudflare Worker o Pages Functions + database D1).
 *
 * Configurazione:
 *   - Binding D1 con nome  DB
 *   - Secret  ACCESS_CODES = uno o più codici invito separati da virgola. Servono solo per CREARE un profilo:
 *     chi li conosce può registrarsi con nome e password. Ogni profilo ha le sue schede, separate dalle altre.
 *
 * API profili (senza autenticazione):
 *   POST /api/register  ← { name, password, invite }  → { token, name }
 *   POST /api/login     ← { name, password }          → { token, name }
 * API amministratore (secret ADMIN_CODE; la password va nel corpo come "admin"):
 *   POST /api/admin/users   ← { admin }               → [{ name, createdAt, locked, sessions }]
 *   POST /api/admin/reset   ← { admin, name }         → { name, password }  password provvisoria, chiude le sessioni
 *   POST /api/admin/delete  ← { admin, name }         → { ok }  elimina profilo e schede
 * API con intestazione  Authorization: Bearer <token>:
 *   POST /api/logout                                  → chiude la sessione di questo dispositivo
 *   POST /api/password  ← { old, password }           → { token }  (chiude le sessioni degli altri dispositivi)
 *   GET  /api/me                                      → { name }
 *   GET  /api/data           → { rev, savedAt, data }   (ETag = rev, risponde 304 se non è cambiato)
 *   PUT  /api/data           ← { baseRev, data }  → { rev, savedAt }   (409 se nel frattempo un altro dispositivo ha salvato)
 *   GET  /api/history        → [{ rev, savedAt }]  ultime versioni salvate
 *   GET  /api/history/<rev>  → { rev, savedAt, data }
 */
const KEEP = 60;                  /* versioni conservate nella cronologia */
const MAX_BODY = 4 * 1024 * 1024; /* 4 MB per salvataggio (le foto sono già rimpicciolite dall'app) */
const ITER = 100000;              /* PBKDF2: il massimo accettato da Cloudflare */
const MAX_FAILS = 5, LOCK_MS = 15 * 60 * 1000; /* dopo 5 password sbagliate il profilo si blocca per 15 minuti */

const json = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), {
  status, headers: Object.assign({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }, extra)
});
const hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, "0")).join("");
const randHex = n => hex(crypto.getRandomValues(new Uint8Array(n)));
async function sha256(t){ return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))); }
async function pbkdf2(password, salt, iter){
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: iter }, key, 256));
}
/* confronto a tempo costante, per non rivelare nulla con misure di tempo */
function sameText(a, b){
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const cleanName = s => String(s || "").trim().replace(/\s+/g, " ");
const nameKey = s => cleanName(s).toLowerCase();

let ready = false;
async function init(db){
  if (ready) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS spaces (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, saved_at INTEGER NOT NULL, data TEXT NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS history (id TEXT NOT NULL, rev INTEGER NOT NULL, saved_at INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (id, rev))"),
    db.prepare("CREATE TABLE IF NOT EXISTS users (key TEXT PRIMARY KEY, name TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL, iter INTEGER NOT NULL, space TEXT NOT NULL, created_at INTEGER NOT NULL, fails INTEGER NOT NULL DEFAULT 0, lock_until INTEGER NOT NULL DEFAULT 0)"),
    db.prepare("CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_key TEXT NOT NULL, created_at INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL)")
  ]);
  ready = true;
}
async function readJson(request){
  const t = await request.text(); if (t.length > MAX_BODY) return null;
  try { const o = JSON.parse(t); return o && typeof o === "object" ? o : null; } catch(e){ return null; }
}
async function newSession(db, key){
  const token = randHex(32);
  await db.prepare("INSERT INTO sessions (id, user_key, created_at) VALUES (?, ?, ?)").bind(await sha256(token), key, Date.now()).run();
  return token;
}

export async function onRequest({ request, env, params }){
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  if (!env.DB) return json({ error: "Database non collegato: aggiungi un binding D1 chiamato DB." }, 500);
  const invites = String(env.ACCESS_CODES || "").split(",").map(s => s.trim()).filter(Boolean);
  if (!invites.length) return json({ error: "Manca il secret ACCESS_CODES (codici invito)." }, 500);
  await init(env.DB);
  const db = env.DB;
  const path = [].concat(params.path || []).join("/");
  const method = request.method;

  /* ---------- profili ---------- */
  if (path === "register" && method === "POST"){
    const b = await readJson(request); if (!b) return json({ error: "Dati non leggibili." }, 400);
    const invite = String(b.invite || "").trim(), name = cleanName(b.name), password = String(b.password || "");
    if (!invite || !invites.some(c => sameText(c, invite))) return json({ error: "Codice invito non valido." }, 403);
    if (!/^[\p{L}\p{N} ._-]{3,24}$/u.test(name)) return json({ error: "Il nome deve avere da 3 a 24 caratteri: lettere, numeri, spazio, punto, trattino." }, 400);
    if (password.length < 8) return json({ error: "La password deve avere almeno 8 caratteri." }, 400);
    if (password.length > 200) return json({ error: "Password troppo lunga." }, 400);
    const key = nameKey(name), salt = randHex(16), hash = await pbkdf2(password, salt, ITER);
    const r = await db.prepare("INSERT OR IGNORE INTO users (key, name, salt, hash, iter, space, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(key, name, salt, hash, ITER, randHex(16), Date.now()).run();
    if (!r.meta || !r.meta.changes) return json({ error: "Questo nome è già usato: scegline un altro." }, 409);
    return json({ token: await newSession(db, key), name });
  }

  if (path === "login" && method === "POST"){
    const b = await readJson(request); if (!b) return json({ error: "Dati non leggibili." }, 400);
    const key = nameKey(b.name), password = String(b.password || "").slice(0, 200), now = Date.now();
    const u = key ? await db.prepare("SELECT * FROM users WHERE key = ?").bind(key).first() : null;
    if (u && u.lock_until > now) return json({ error: `Troppi tentativi sbagliati: riprova tra ${Math.ceil((u.lock_until - now) / 60000)} minuti.` }, 429);
    /* calcolo comunque l'hash, così un nome inesistente non risponde più in fretta */
    const hash = await pbkdf2(password, u ? u.salt : "x", u ? u.iter : ITER);
    if (!u || !sameText(hash, u.hash)){
      if (u){
        const fails = u.fails + 1;
        await db.prepare("UPDATE users SET fails = ?, lock_until = ? WHERE key = ?").bind(fails >= MAX_FAILS ? 0 : fails, fails >= MAX_FAILS ? now + LOCK_MS : 0, key).run();
      }
      return json({ error: "Nome o password sbagliati." }, 401);
    }
    if (u.fails) await db.prepare("UPDATE users SET fails = 0, lock_until = 0 WHERE key = ?").bind(key).run();
    return json({ token: await newSession(db, key), name: u.name });
  }

  /* ---------- amministratore ---------- */
  if (path.startsWith("admin/") && method === "POST"){
    const adminCode = String(env.ADMIN_CODE || "").trim();
    if (!adminCode) return json({ error: "Pannello amministratore non attivo: manca il secret ADMIN_CODE." }, 403);
    const b = await readJson(request); if (!b) return json({ error: "Dati non leggibili." }, 400);
    const now = Date.now();
    const lock = await db.prepare("SELECT v FROM meta WHERE k = 'admin_lock'").first();
    if (lock && lock.v > now) return json({ error: `Troppi tentativi sbagliati: riprova tra ${Math.ceil((lock.v - now) / 60000)} minuti.` }, 429);
    if (!sameText(await sha256(String(b.admin || "")), await sha256(adminCode))){
      const f = await db.prepare("SELECT v FROM meta WHERE k = 'admin_fails'").first(), fails = (f ? f.v : 0) + 1;
      await db.batch([
        db.prepare("INSERT OR REPLACE INTO meta (k, v) VALUES ('admin_fails', ?)").bind(fails >= MAX_FAILS ? 0 : fails),
        db.prepare("INSERT OR REPLACE INTO meta (k, v) VALUES ('admin_lock', ?)").bind(fails >= MAX_FAILS ? now + LOCK_MS : 0)
      ]);
      return json({ error: "Password da amministratore sbagliata." }, 401);
    }
    await db.prepare("DELETE FROM meta WHERE k = 'admin_fails'").run();
    const what = path.slice(6);
    if (what === "users"){
      const r = await db.prepare("SELECT u.name, u.created_at, u.lock_until, (SELECT COUNT(*) FROM sessions s WHERE s.user_key = u.key) AS n FROM users u ORDER BY u.name COLLATE NOCASE").all();
      return json((r.results || []).map(x => ({ name: x.name, createdAt: x.created_at, locked: x.lock_until > now, sessions: x.n })));
    }
    const key = nameKey(b.name);
    const u = key ? await db.prepare("SELECT * FROM users WHERE key = ?").bind(key).first() : null;
    if (!u) return json({ error: "Profilo non trovato." }, 404);
    if (what === "reset"){
      const W = ["drago", "luna", "zaino", "lupo", "ascia", "elfo", "runa", "torre", "fiume", "corvo", "spada", "mago", "stella", "orco", "gemma", "ponte", "bosco", "fuoco", "vento", "scudo"];
      const pick = () => W[crypto.getRandomValues(new Uint32Array(1))[0] % W.length];
      const password = pick() + "-" + pick() + "-" + (1000 + crypto.getRandomValues(new Uint32Array(1))[0] % 9000);
      const salt = randHex(16), hash = await pbkdf2(password, salt, ITER);
      await db.batch([
        db.prepare("UPDATE users SET salt = ?, hash = ?, iter = ?, fails = 0, lock_until = 0 WHERE key = ?").bind(salt, hash, ITER, key),
        db.prepare("DELETE FROM sessions WHERE user_key = ?").bind(key)
      ]);
      return json({ name: u.name, password });
    }
    if (what === "delete"){
      await db.batch([
        db.prepare("DELETE FROM sessions WHERE user_key = ?").bind(key),
        db.prepare("DELETE FROM history WHERE id = ?").bind(u.space),
        db.prepare("DELETE FROM spaces WHERE id = ?").bind(u.space),
        db.prepare("DELETE FROM users WHERE key = ?").bind(key)
      ]);
      return json({ ok: true });
    }
    return json({ error: "Indirizzo sconosciuto." }, 404);
  }

  /* ---------- da qui serve una sessione ---------- */
  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  const sid = token ? await sha256(token) : "";
  const user = sid ? await db.prepare("SELECT u.* FROM sessions s JOIN users u ON u.key = s.user_key WHERE s.id = ?").bind(sid).first() : null;
  if (!user) return json({ error: "Sessione scaduta: accedi di nuovo con nome e password." }, 401);
  const space = user.space;

  if (path === "me" && method === "GET") return json({ name: user.name });

  if (path === "logout" && method === "POST"){
    await db.prepare("DELETE FROM sessions WHERE id = ?").bind(sid).run();
    return json({ ok: true });
  }

  if (path === "password" && method === "POST"){
    const b = await readJson(request); if (!b) return json({ error: "Dati non leggibili." }, 400);
    const old = String(b.old || "").slice(0, 200), password = String(b.password || "");
    if (!sameText(await pbkdf2(old, user.salt, user.iter), user.hash)) return json({ error: "La password attuale è sbagliata." }, 403);
    if (password.length < 8) return json({ error: "La nuova password deve avere almeno 8 caratteri." }, 400);
    if (password.length > 200) return json({ error: "Password troppo lunga." }, 400);
    const salt = randHex(16), hash = await pbkdf2(password, salt, ITER);
    await db.batch([
      db.prepare("UPDATE users SET salt = ?, hash = ?, iter = ?, fails = 0, lock_until = 0 WHERE key = ?").bind(salt, hash, ITER, user.key),
      db.prepare("DELETE FROM sessions WHERE user_key = ?").bind(user.key)
    ]);
    return json({ token: await newSession(db, user.key) });
  }

  /* ---------- schede ---------- */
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
