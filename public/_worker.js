const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store"
};

function jsonResp(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS }
  });
}

function isObj(v) {
  return v && typeof v === "object" && !Array.isArray(v);
}

function mergeBoolMap(a, b) {
  const out = Object.assign({}, isObj(a) ? a : {});
  if (isObj(b)) {
    for (const [k, v] of Object.entries(b)) if (v) out[k] = true;
  }
  return out;
}

function mergeDeOral(a, b) {
  const dlg = mergeBoolMap(a && a.dlg, b && b.dlg);
  const a1 = mergeBoolMap(a && a.a1, b && b.a1);
  const quizOk = mergeBoolMap(a && a.quizOk, b && b.quizOk);
  const quizWrong = mergeBoolMap(a && a.quizWrong, b && b.quizWrong);
  for (const k of Object.keys(quizOk)) if (quizOk[k]) delete quizWrong[k];
  return { dlg, a1, quizOk, quizWrong };
}

function mergePayloads(remote, incoming) {
  const r = isObj(remote) ? remote : {};
  const i = isObj(incoming) ? incoming : {};
  const rTs = Number(r.updatedAt || 0);
  const iTs = Number(i.updatedAt || 0);
  const prefs = Object.assign({}, isObj(r.prefs) ? r.prefs : {});
  if (isObj(i.prefs)) {
    for (const [k, v] of Object.entries(i.prefs)) {
      if (v != null && (iTs >= rTs || prefs[k] === undefined)) prefs[k] = v;
    }
  }
  return {
    deOral: mergeDeOral(r.deOral, i.deOral),
    prefs,
    updatedAt: Math.max(rTs, iTs, Date.now())
  };
}

const HEX64 = /^[0-9a-f]{64}$/;

async function handleSync(request, env) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "POST") return jsonResp({ ok: false, error: "METHOD_NOT_ALLOWED" }, 405);
  if (!env.SYNC_DB) return jsonResp({ ok: false, error: "NO_DB", message: "Database binding SYNC_DB is missing" }, 500);

  let body;
  try {
    const raw = await request.text();
    if (raw.length > 200000) return jsonResp({ ok: false, error: "PAYLOAD_TOO_LARGE" }, 413);
    body = JSON.parse(raw);
  } catch {
    return jsonResp({ ok: false, error: "BAD_JSON" }, 400);
  }

  const { action, nickHash, pinHash, payload, forceReplace } = body || {};
  if (!HEX64.test(String(nickHash || "")) || !HEX64.test(String(pinHash || ""))) {
    return jsonResp({ ok: false, error: "INVALID_CRED" }, 400);
  }

  const now = Date.now();
  const existing = await env.SYNC_DB.prepare(
    "SELECT pin_hash, payload, version, updated_at FROM sync_profiles WHERE nick_hash = ?"
  ).bind(nickHash).first();

  if (action === "login") {
    if (!existing) {
      const clean = mergePayloads({}, payload);
      await env.SYNC_DB.prepare(
        "INSERT INTO sync_profiles (nick_hash, pin_hash, payload, version, updated_at, created_at) VALUES (?, ?, ?, 1, ?, ?)"
      ).bind(nickHash, pinHash, JSON.stringify(clean), now, now).run();
      return jsonResp({ ok: true, created: true, payload: clean, version: 1, updatedAt: now });
    }
    if (existing.pin_hash !== pinHash) {
      return jsonResp({ ok: false, error: "PIN_MISMATCH", message: "昵称已被占用或密码错误" }, 401);
    }
    let remoteObj = {};
    try { remoteObj = JSON.parse(existing.payload || "{}"); } catch {}
    const merged = mergePayloads(remoteObj, payload);
    const nextVer = Number(existing.version || 1) + 1;
    await env.SYNC_DB.prepare(
      "UPDATE sync_profiles SET payload = ?, version = ?, updated_at = ? WHERE nick_hash = ?"
    ).bind(JSON.stringify(merged), nextVer, now, nickHash).run();
    return jsonResp({ ok: true, created: false, payload: merged, version: nextVer, updatedAt: now });
  }

  if (!existing) return jsonResp({ ok: false, error: "NOT_FOUND" }, 404);
  if (existing.pin_hash !== pinHash) return jsonResp({ ok: false, error: "PIN_MISMATCH" }, 401);

  if (action === "pull") {
    let remoteObj = {};
    try { remoteObj = JSON.parse(existing.payload || "{}"); } catch {}
    return jsonResp({
      ok: true,
      payload: remoteObj,
      version: Number(existing.version || 1),
      updatedAt: Number(existing.updated_at || now)
    });
  }

  if (action === "push") {
    let remoteObj = {};
    try { remoteObj = JSON.parse(existing.payload || "{}"); } catch {}
    const nextObj = forceReplace ? mergePayloads({}, payload) : mergePayloads(remoteObj, payload);
    const nextVer = Number(existing.version || 1) + 1;
    await env.SYNC_DB.prepare(
      "UPDATE sync_profiles SET payload = ?, version = ?, updated_at = ? WHERE nick_hash = ?"
    ).bind(JSON.stringify(nextObj), nextVer, now, nickHash).run();
    return jsonResp({ ok: true, payload: nextObj, version: nextVer, updatedAt: now });
  }

  return jsonResp({ ok: false, error: "BAD_ACTION" }, 400);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      return jsonResp({ ok: true, db: Boolean(env.SYNC_DB), ts: Date.now() });
    }
    if (url.pathname === "/api/sync") {
      try {
        return await handleSync(request, env);
      } catch (err) {
        return jsonResp({ ok: false, error: "SERVER_ERROR", message: String((err && err.message) || err) }, 500);
      }
    }
    return env.ASSETS.fetch(request);
  }
};
