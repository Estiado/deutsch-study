(function () {
  if (window.__FR_CLOUD_SYNC_INIT) return;
  window.__FR_CLOUD_SYNC_INIT = true;

  const CRED_KEY = "fr_cloud_sync_cred_v1";
  const META_KEY = "fr_cloud_sync_meta_v1";
  const REMOTE_API = "https://deutsch-study.pages.dev/api/sync";
  const API_URL = (location.protocol === "http:" || location.protocol === "https:") ? "/api/sync" : REMOTE_API;
  const K_DE_ORAL = "deutsch_study_progress_v1";
  const PREF_KEYS = ["deutsch_study_rate"];
  const TRACKED = new Set([K_DE_ORAL, ...PREF_KEYS]);

  let applyingRemote = false, dirty = false, pushTimer = null, lastPullAt = 0, syncStatus = "idle";

  function sha256Fallback(ascii) {
    const rr = (v, a) => (v >>> a) | (v << (32 - a));
    const maxW = Math.pow(2, 32), words = [];
    const utf8 = unescape(encodeURIComponent(ascii));
    const bitLen = utf8.length * 8;
    let hash = [], k = [], pc = 0, result = "";
    const comp = {};
    for (let c = 2; pc < 64; c++) {
      if (!comp[c]) {
        for (let i = 0; i < 313; i += c) comp[i] = c;
        hash[pc] = (Math.pow(c, 0.5) * maxW) | 0;
        k[pc++] = (Math.pow(c, 1 / 3) * maxW) | 0;
      }
    }
    let msg = utf8 + "\x80";
    while ((msg.length % 64) - 56) msg += "\x00";
    for (let i = 0; i < msg.length; i++) words[i >> 2] |= msg.charCodeAt(i) << (((3 - i) % 4) * 8);
    words[words.length] = (bitLen / maxW) | 0;
    words[words.length] = bitLen;
    for (let j = 0; j < words.length; ) {
      const w = words.slice(j, (j += 16)), oh = hash.slice(0);
      hash = hash.slice(0, 8);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15], w2 = w[i - 2], a = hash[0], e = hash[4];
        const t1 = hash[7] + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & hash[5]) ^ (~e & hash[6])) + k[i]
          + (w[i] = i < 16 ? w[i] : (w[i - 16] + (rr(w15, 7) ^ rr(w15, 18) ^ (w15 >>> 3)) + w[i - 7] + (rr(w2, 17) ^ rr(w2, 19) ^ (w2 >>> 10))) | 0);
        const t2 = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(t1 + t2) | 0].concat(hash);
        hash[4] = (hash[4] + t1) | 0;
      }
      for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oh[i]) | 0;
    }
    for (let i = 0; i < 8; i++) for (let j = 3; j + 1; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? "0" : "") + b.toString(16);
    }
    return result;
  }

  async function sha256Hex(str) {
    try {
      if (window.crypto && crypto.subtle && typeof TextEncoder !== "undefined") {
        const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
        return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
      }
    } catch {}
    return sha256Fallback(str);
  }

  function safeParse(r, fb) { try { return r ? JSON.parse(r) : fb; } catch { return fb; } }
  const getCred = () => safeParse(localStorage.getItem(CRED_KEY), null);
  const setCred = c => c ? localStorage.setItem(CRED_KEY, JSON.stringify(c)) : localStorage.removeItem(CRED_KEY);
  const getMeta = () => safeParse(localStorage.getItem(META_KEY), { version: 0, updatedAt: 0 });
  const setMeta = m => localStorage.setItem(META_KEY, JSON.stringify(m));

  function collectLocalPayload() {
    const deOral = safeParse(localStorage.getItem(K_DE_ORAL), { dlg: {}, a1: {}, quizOk: {}, quizWrong: {} });
    const prefs = {};
    for (const k of PREF_KEYS) { const v = localStorage.getItem(k); if (v !== null) prefs[k] = v; }
    return { deOral, prefs, updatedAt: Date.now() };
  }

  function applyRemotePayload(payload) {
    if (!payload || typeof payload !== "object") return false;
    applyingRemote = true;
    let changed = false;
    try {
      const wr = (k, s) => { if (s && localStorage.getItem(k) !== s) { localStorage.setItem(k, s); changed = true; } };
      if (payload.deOral) wr(K_DE_ORAL, JSON.stringify(payload.deOral));
      if (payload.prefs) for (const k of PREF_KEYS) if (payload.prefs[k] != null) wr(k, String(payload.prefs[k]));
    } finally { applyingRemote = false; }
    if (changed) {
      try {
        if (typeof window.loadProg === "function") window.loadProg();
        if (typeof window.updateTopStats === "function") window.updateTopStats();
        if (typeof window.render === "function") window.render();
      } catch {}
    }
    return changed;
  }

  async function apiCall(body, keepalive) {
    const res = await fetch(API_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: Boolean(keepalive) });
    const data = await res.json().catch(() => ({ ok: false, message: "响应异常" }));
    if (!res.ok || !data.ok) throw new Error(data.message || ("HTTP " + res.status));
    return data;
  }

  function fmtTime(ts) {
    if (!ts) return "未同步";
    if (Date.now() - ts < 60000) return "刚刚";
    const d = new Date(ts), p = n => String(n).padStart(2, "0");
    return `${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  const esc = s => String(s || "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function updatePillUi() {
    const btn = document.getElementById("fr-sync-pill");
    if (!btn) return;
    const cred = getCred();
    if (!cred) {
      btn.className = "fr-sync-pill";
      btn.innerHTML = '<span class="fr-sync-dot"></span>云端同步';
      return;
    }
    btn.className = "fr-sync-pill " + (syncStatus === "syncing" ? "syncing" : (syncStatus === "ok" || syncStatus === "synced" ? "ok" : "warn"));
    btn.innerHTML = `<span class="fr-sync-dot"></span>${esc(cred.nick)}`;
  }

  async function syncNow(mode, opts) {
    const cred = getCred();
    if (!cred) return null;
    syncStatus = "syncing"; updatePillUi();
    try {
      const action = mode || (dirty ? "push" : "pull");
      const data = await apiCall({
        action, nickHash: cred.nickHash, pinHash: cred.pinHash,
        payload: action === "pull" ? undefined : collectLocalPayload(),
        forceReplace: Boolean(opts && opts.forceReplace)
      }, Boolean(opts && opts.keepalive));
      if (data.payload) applyRemotePayload(data.payload);
      dirty = false; lastPullAt = Date.now();
      setMeta({ version: data.version || 1, updatedAt: data.updatedAt || Date.now() });
      syncStatus = "synced"; updatePillUi(); renderModalBody();
      return data;
    } catch {
      syncStatus = navigator.onLine ? "error" : "offline"; updatePillUi();
      return null;
    }
  }

  function schedulePush() {
    if (!getCred()) return;
    dirty = true; clearTimeout(pushTimer);
    pushTimer = setTimeout(() => syncNow("push"), 1400);
  }

  const oSet = Storage.prototype.setItem, oRem = Storage.prototype.removeItem;
  Storage.prototype.setItem = function (k, v) {
    const r = oSet.call(this, k, v);
    if (!applyingRemote && this === window.localStorage && TRACKED.has(String(k))) schedulePush();
    return r;
  };
  Storage.prototype.removeItem = function (k) {
    const r = oRem.call(this, k);
    if (!applyingRemote && this === window.localStorage && TRACKED.has(String(k)) && getCred()) {
      dirty = true; clearTimeout(pushTimer);
      pushTimer = setTimeout(() => syncNow("push", { forceReplace: true }), 600);
    }
    return r;
  };

  function injectStyles() {
    if (document.getElementById("fr-sync-style")) return;
    const st = document.createElement("style");
    st.id = "fr-sync-style";
    st.textContent = `
      .fr-sync-pill{
        display:inline-flex;align-items:center;gap:7px;cursor:pointer;
        font-family:"IBM Plex Mono","SFMono-Regular",monospace;font-size:.72rem;font-weight:500;letter-spacing:.05em;
        padding:6px 14px;border-radius:999px;border:none;color:#181715;
        background:rgba(255,255,255,0.58);backdrop-filter:blur(20px) saturate(180%);-webkit-backdrop-filter:blur(20px) saturate(180%);
        box-shadow:inset 0 1px 0 rgba(255,255,255,0.9),0 4px 16px rgba(20,18,15,0.06);
        transition:background .2s,transform .2s;white-space:nowrap;
      }
      .fr-sync-pill:hover{background:rgba(255,255,255,0.9);transform:translateY(-1px);}
      .fr-sync-dot{width:6px;height:6px;border-radius:50%;background:#9d1d20;}
      .fr-sync-pill.ok .fr-sync-dot{background:#166534;}
      .fr-sync-pill.syncing .fr-sync-dot{background:#925b12;animation:frP 1s infinite;}
      @keyframes frP{0%,100%{opacity:1}50%{opacity:.25}}

      #fr-sync-backdrop{
        position:fixed;inset:0;z-index:99999;background:rgba(18,16,14,0.28);
        display:none;align-items:center;justify-content:center;padding:18px;
        backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);
      }
      #fr-sync-backdrop.open{display:flex;}
      .fr-sync-dialog{
        width:100%;max-width:420px;color:#141311;border:none;border-radius:22px;padding:32px 28px 26px;position:relative;
        background:rgba(255,255,255,0.82);backdrop-filter:blur(32px) saturate(190%);-webkit-backdrop-filter:blur(32px) saturate(190%);
        box-shadow:inset 0 1px 0 rgba(255,255,255,0.95),0 28px 70px rgba(18,16,14,0.16);
        font-family:"Inter","PingFang SC","Microsoft YaHei",sans-serif;
      }
      .fr-sync-close{
        position:absolute;top:16px;right:16px;width:32px;height:32px;border:none;border-radius:999px;
        background:rgba(0,0,0,0.05);color:#555;font-size:1.1rem;cursor:pointer;display:grid;place-items:center;
      }
      .fr-sync-close:hover{background:rgba(0,0,0,0.1);color:#000;}
      .fr-sync-kicker{font-family:"IBM Plex Mono",monospace;font-size:.66rem;letter-spacing:.14em;text-transform:uppercase;color:#9d1d20;margin-bottom:6px;}
      .fr-sync-title{font-family:"Newsreader",Georgia,"Noto Serif SC",serif;font-size:1.6rem;font-weight:500;margin:0 0 8px;letter-spacing:-0.02em;}
      .fr-sync-desc{font-size:.86rem;color:#5c5852;line-height:1.6;margin:0 0 16px;}
      .fr-sync-field{margin-bottom:12px;}
      .fr-sync-field label{display:block;font-size:.72rem;color:#6e6a63;margin-bottom:5px;}
      .fr-sync-field input{
        width:100%;padding:11px 14px;font-size:16px;border-radius:12px;border:none;
        background:rgba(20,18,15,0.05);color:#141311;outline:none;box-sizing:border-box;
      }
      .fr-sync-field input:focus{background:#ffffff;box-shadow:0 0 0 2px #141311;}
      .fr-sync-err{font-size:.8rem;color:#9d1d20;background:rgba(157,29,32,0.08);border-radius:10px;padding:9px 12px;margin-bottom:12px;display:none;}
      .fr-sync-err.show{display:block;}
      .fr-sync-msg{font-size:.8rem;color:#14532d;background:rgba(22,101,52,0.09);border-radius:10px;padding:9px 12px;margin-bottom:12px;display:none;}
      .fr-sync-msg.show{display:block;}
      .fr-sync-actions{display:flex;gap:10px;align-items:center;margin-top:18px;}
      .fr-sync-primary{
        background:#141311;color:#fff;border:none;padding:11px 22px;font-size:.86rem;font-weight:500;
        border-radius:999px;cursor:pointer;flex:1;
      }
      .fr-sync-primary:hover:not(:disabled){background:#9d1d20;}
      .fr-sync-secondary{
        background:rgba(20,18,15,0.06);color:#141311;border:none;padding:11px 16px;font-size:.84rem;
        border-radius:999px;cursor:pointer;
      }
      .fr-sync-secondary:hover{background:rgba(20,18,15,0.12);}
      .fr-sync-stats{
        display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:14px 0 18px;padding:14px 10px;
        background:rgba(20,18,15,0.04);border-radius:14px;text-align:center;
      }
      .fr-sync-stat b{display:block;font-family:"Newsreader",Georgia,serif;font-size:1.45rem;font-weight:500;}
      .fr-sync-stat span{font-size:.72rem;color:#6e6a63;}
    `;
    document.head.appendChild(st);
  }

  function openModal() {
    if (!document.getElementById("fr-sync-backdrop")) {
      const d = document.createElement("div");
      d.id = "fr-sync-backdrop";
      d.innerHTML = `<div class="fr-sync-dialog"><button class="fr-sync-close" id="fr-sync-close">&times;</button><div id="fr-sync-body"></div></div>`;
      d.addEventListener("click", e => { if (e.target === d) d.classList.remove("open"); });
      document.body.appendChild(d);
      document.getElementById("fr-sync-close").onclick = () => d.classList.remove("open");
    }
    renderModalBody();
    document.getElementById("fr-sync-backdrop").classList.add("open");
  }

  function renderModalBody() {
    const box = document.getElementById("fr-sync-body");
    if (!box) return;
    const cred = getCred(), meta = getMeta();
    const d = collectLocalPayload().deOral || {};
    const st = {
      dlg: Object.values(d.dlg || {}).filter(Boolean).length,
      a1: Object.values(d.a1 || {}).filter(Boolean).length,
      quiz: Object.values(d.quizOk || {}).filter(Boolean).length
    };
    if (!cred) {
      box.innerHTML = `
        <div class="fr-sync-kicker">Cloud Sync</div>
        <h3 class="fr-sync-title">跨设备进度同步</h3>
        <p class="fr-sync-desc">设一组自定义昵称与密码（勿填真实姓名或学号），在手机和电脑输入同一口令即自动同步。</p>
        <div class="fr-sync-err" id="fr-sync-err"></div>
        <div class="fr-sync-field"><label for="fr-nick">昵称</label><input id="fr-nick" type="text" placeholder="linde-2026" maxlength="24" /></div>
        <div class="fr-sync-field"><label for="fr-pin">密码</label><input id="fr-pin" type="text" placeholder="4–24 位字符" maxlength="24" /></div>
        <div class="fr-sync-actions">
          <button class="fr-sync-primary" id="fr-login-btn">开启同步</button>
          <button class="fr-sync-secondary" id="fr-gen-btn" type="button">随机</button>
        </div>
      `;
      document.getElementById("fr-gen-btn").onclick = () => {
        const w = ["linde","rhein","alpen","stern","wald","licht","klang","fluss"];
        document.getElementById("fr-nick").value = `${w[Math.floor(Math.random()*w.length)]}-${Math.floor(1000+Math.random()*9000)}`;
        document.getElementById("fr-pin").value = String(Math.floor(100000+Math.random()*900000));
      };
      const doLogin = async () => {
        const errEl = document.getElementById("fr-sync-err"); errEl.classList.remove("show");
        const nick = document.getElementById("fr-nick").value.trim();
        const pin = document.getElementById("fr-pin").value.trim();
        if (nick.length < 3 || pin.length < 4) { errEl.textContent = "昵称至少 3 位，密码至少 4 位。"; errEl.classList.add("show"); return; }
        const btn = document.getElementById("fr-login-btn"); btn.disabled = true; btn.textContent = "同步中…";
        try {
          const n = nick.toLowerCase();
          const nickHash = await sha256Hex("fr-nick-v1:" + n);
          const pinHash = await sha256Hex("fr-pin-v1:" + n + ":" + pin);
          const data = await apiCall({ action: "login", nickHash, pinHash, payload: collectLocalPayload() });
          setCred({ nick, nickHash, pinHash });
          if (data.payload) applyRemotePayload(data.payload);
          setMeta({ version: data.version || 1, updatedAt: data.updatedAt || Date.now() });
          dirty = false; syncStatus = "synced"; updatePillUi(); renderModalBody();
        } catch (err) {
          errEl.textContent = err.message || "连接失败"; errEl.classList.add("show");
          btn.disabled = false; btn.textContent = "开启同步";
        }
      };
      document.getElementById("fr-login-btn").onclick = doLogin;
      document.getElementById("fr-pin").onkeydown = e => { if (e.key === "Enter") doLogin(); };
      return;
    }
    box.innerHTML = `
      <div class="fr-sync-kicker">Synced · v${meta.version || 1}</div>
      <h3 class="fr-sync-title">${esc(cred.nick)}</h3>
      <p class="fr-sync-desc">最近同步：${fmtTime(meta.updatedAt)}</p>
      <div class="fr-sync-msg" id="fr-sync-msg"></div>
      <div class="fr-sync-stats">
        <div class="fr-sync-stat"><b>${st.dlg}/6</b><span>对话</span></div>
        <div class="fr-sync-stat"><b>${st.a1}/4</b><span>A1 短文</span></div>
        <div class="fr-sync-stat"><b>${st.quiz}/45</b><span>堂测</span></div>
      </div>
      <div class="fr-sync-actions">
        <button class="fr-sync-primary" id="fr-sync-now-btn">立即同步</button>
        <button class="fr-sync-secondary" id="fr-logout-btn" type="button">退出</button>
      </div>
    `;
    document.getElementById("fr-sync-now-btn").onclick = async () => {
      const ok = await syncNow("push");
      const m = document.getElementById("fr-sync-msg");
      if (m) { m.textContent = ok ? "已同步" : "同步失败"; m.classList.add("show"); }
    };
    document.getElementById("fr-logout-btn").onclick = () => {
      setCred(null); syncStatus = "idle"; updatePillUi(); renderModalBody();
    };
  }

  function boot() {
    injectStyles();
    const slot = document.getElementById("fr-sync-slot");
    if (slot && !document.getElementById("fr-sync-pill")) {
      const btn = document.createElement("button");
      btn.id = "fr-sync-pill"; btn.type = "button"; btn.className = "fr-sync-pill"; btn.onclick = openModal;
      slot.appendChild(btn);
      updatePillUi();
    }
    if (getCred()) syncNow("pull");
    document.addEventListener("visibilitychange", () => {
      if (!getCred()) return;
      if (document.visibilityState === "hidden" && dirty) { clearTimeout(pushTimer); syncNow("push", { keepalive: true }); }
      else if (document.visibilityState === "visible" && Date.now() - lastPullAt > 15000) syncNow("pull");
    });
    window.addEventListener("online", () => { if (getCred() && dirty) syncNow("push"); });
  }

  window.FRCloudSync = { open: openModal, syncNow };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
