const HORDE_API = "https://aihorde.net/api/v2";
const $ = (id) => document.getElementById(id);

const els = {
  intro: $("bzIntro"), introEnterBtn: $("introEnterBtn"), introSkipBtn: $("introSkipBtn"), introStars: $("introStars"),
  landing: $("landing"), enterChatBtn: $("enterChatBtn"), enterTopBtn: $("enterTopBtn"),
  pingBar: $("pingBar"), pingStatus: $("pingStatus"), pingMs: $("pingMs"), pingWorkers: $("pingWorkers"),
  livePill: $("livePill"), stTotalReq: $("stTotalReq"), stWorkers: $("stWorkers"), stModels: $("stModels"), stQueue: $("stQueue"),
  recentList: $("recentList"), topModelsList: $("topModelsList"), viewFullBtn: $("viewFullBtn"),
  chatApp: $("chatApp"), sidebar: $("sidebar"), sidebarBackdrop: $("sidebarBackdrop"),
  menuBtn: $("menuBtn"), closeSidebar: $("closeSidebar"), newChatBtn: $("newChatBtn"),
  backLandingBtn: $("backLandingBtn"), modelSelect: $("modelSelect"), chatArea: $("chatArea"),
  welcome: $("welcome"), promptInput: $("promptInput"), sendBtn: $("sendBtn"), chatList: $("chatList"),
  waveCanvas: $("waveCanvas"),
};

let messages = [];
let busy = false;

const FALLBACK_HORDE = ["koboldcpp/gemma-4-31B-it-heretic", "koboldcpp/Cydonia-24B-v4.3-heretic-Q4_K_M", null];
const WORKER_BADGES = {
  "koboldcpp/Qwen3.5-35B-A3B-heretic-v2": "wc-qwen",
  "koboldcpp/gemma-4-31B-it-heretic": "wc-gemma",
  "koboldcpp/Cydonia-24B-v4.3-heretic-Q4_K_M": "wc-cydonia",
};
const TOP_MODELS = ["koboldcpp/Qwen3.5-35B-A3B-heretic-v2", "koboldcpp/gemma-4-31B-it-heretic", "koboldcpp/Cydonia-24B-v4.3-heretic-Q4_K_M"];
const recentLog = [];

function fmtTokens(n) {
  if (n >= 1e9) return (n / 1e9).toFixed(2) + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(2) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(2) + "K";
  return String(n);
}
function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function stripThink(t) {
  return String(t || "").replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/<think>/gi, "").replace(/<\/think>/gi, "").trim();
}

function showChat() { if (els.landing) els.landing.hidden = true; if (els.chatApp) els.chatApp.hidden = false; window.scrollTo(0, 0); }
function showLanding() { if (els.chatApp) els.chatApp.hidden = true; if (els.landing) els.landing.hidden = false; closeSidebar(); window.scrollTo(0, 0); }
els.enterChatBtn?.addEventListener("click", showChat);
els.enterTopBtn?.addEventListener("click", showChat);
els.backLandingBtn?.addEventListener("click", showLanding);

function openSidebar() { els.sidebar?.classList.add("open"); els.sidebarBackdrop?.classList.add("show"); }
function closeSidebar() { els.sidebar?.classList.remove("open"); els.sidebarBackdrop?.classList.remove("show"); }
els.menuBtn?.addEventListener("click", openSidebar);
els.closeSidebar?.addEventListener("click", closeSidebar);
els.sidebarBackdrop?.addEventListener("click", closeSidebar);
function autoCloseSidebarOnMobile() { if (window.matchMedia("(max-width:820px)").matches) closeSidebar(); }

async function checkPing() {
  const t0 = performance.now();
  try {
    const res = await fetch("/api/status");
    const ms = Math.round(performance.now() - t0);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    const tw = data.total_workers ?? 0, tm = data.models ?? 0, tq = data.queue ?? 0, tj = data.jobs ?? 0;
    if (els.pingMs) els.pingMs.textContent = ms + " ms";
    if (els.pingWorkers) els.pingWorkers.textContent = tw + " workers";
    if (els.pingBar) els.pingBar.className = ms < 1500 && tw > 0 ? "ping-bar" : "ping-bar warn";
    if (els.pingStatus) els.pingStatus.textContent = tw > 0 ? "ONLINE · READY" : "NO WORKERS";
    if (els.stWorkers) els.stWorkers.textContent = tw.toLocaleString();
    if (els.stModels) els.stModels.textContent = tm.toLocaleString();
    if (els.stQueue) els.stQueue.textContent = tq.toLocaleString();
    if (els.stTotalReq) els.stTotalReq.textContent = fmtTokens(tj) + " jobs";
    updateLivePill(true);
  } catch (err) {
    if (els.pingBar) els.pingBar.className = "ping-bar offline";
    if (els.pingStatus) els.pingStatus.textContent = "OFFLINE";
    if (els.pingMs) els.pingMs.textContent = "-- ms";
    if (els.pingWorkers) els.pingWorkers.textContent = "-- workers";
    updateLivePill(false);
  }
}
function updateLivePill(ok) {
  const pill = els.livePill;
  if (!pill) return;
  if (ok) { pill.classList.remove("offline"); pill.innerHTML = "<i></i> LIVE · CONNECTED"; }
  else { pill.classList.add("offline"); pill.innerHTML = "<i></i> OFFLINE"; }
}

async function refreshHordeModels() {
  try {
    const res = await fetch(HORDE_API + "/status/models?type=text", { headers: { "Client-Agent": "VirusGPT:2.0:frontend" } });
    if (!res.ok) return;
    const models = await res.json();
    if (!Array.isArray(models)) return;
    for (const [modelId, badgeId] of Object.entries(WORKER_BADGES)) {
      const badge = document.getElementById(badgeId);
      if (!badge) continue;
      const m = models.find((x) => x.name === modelId);
      const c = m ? m.count || 0 : 0;
      badge.textContent = c + " workers";
      badge.className = "model-badge" + (c === 0 ? " offline" : c < 2 ? " warn" : "");
    }
    renderTopModels(models);
  } catch {}
}

function renderTopModels(models) {
  const list = els.topModelsList;
  if (!list) return;
  const ranked = TOP_MODELS.map((name) => {
    const m = models.find((x) => x.name === name);
    return { name, count: m ? m.count || 0 : 0 };
  }).sort((a, b) => b.count - a.count);
  const max = Math.max(1, ...ranked.map((r) => r.count));
  list.innerHTML = ranked.map((r, i) => {
    const pct = Math.round((r.count / max) * 100);
    return `<li><div class="top-row-top"><span class="top-name"><span class="top-rank">0${i + 1}</span>${escapeHtml(r.name)}</span><span class="top-count">${r.count} workers</span></div><div class="top-bar"><div class="top-bar-fill" style="width:${pct}%"></div></div></li>`;
  }).join("");
}

function pushRecent(modelName, content) {
  const tokens = Math.max(1, Math.round((content || "").length / 4));
  recentLog.unshift({ model: modelName || "auto", tokens });
  if (recentLog.length > 10) recentLog.pop();
  renderRecent();
}
function renderRecent() {
  const list = els.recentList;
  if (!list) return;
  if (recentLog.length === 0) { list.innerHTML = '<li class="empty-row">ยังไม่มีคำขอ</li>'; return; }
  list.innerHTML = recentLog.map((r) => `<li><span class="model-name">${escapeHtml(r.model)}</span><span class="tokens">${fmtTokens(r.tokens)}</span></li>`).join("");
}
els.viewFullBtn?.addEventListener("click", () => { document.getElementById("activity")?.scrollIntoView({ behavior: "smooth" }); });

function initWave() {
  const canvas = els.waveCanvas;
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  let w, h, dpr;
  function resize() {
    dpr = window.devicePixelRatio || 1;
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.scale(dpr, dpr);
  }
  resize();
  window.addEventListener("resize", resize);
  let phase = 0; const bars = 80;
  function draw() {
    ctx.clearRect(0, 0, w, h);
    const cy = h / 2, step = w / bars;
    phase += 0.045;
    ctx.beginPath();
    for (let i = 0; i <= bars; i++) {
      const x = i * step;
      const nx = (i / bars) * 2 - 1;
      const dist = Math.abs(nx);
      const amp = Math.pow(dist, 1.5) * (h * 0.42);
      const y = cy + Math.sin(i * 0.35 + phase) * amp * 0.8 + Math.sin(i * 0.13 - phase * 0.7) * amp * 0.5;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, "rgba(255,30,60,0.15)");
    grad.addColorStop(0.35, "rgba(255,30,60,0.95)");
    grad.addColorStop(0.5, "rgba(255,255,255,1)");
    grad.addColorStop(0.65, "rgba(255,80,130,0.95)");
    grad.addColorStop(1, "rgba(157,0,255,0.15)");
    ctx.strokeStyle = grad; ctx.lineWidth = 2.2;
    ctx.shadowColor = "rgba(255,30,60,0.95)"; ctx.shadowBlur = 14;
    ctx.stroke(); ctx.shadowBlur = 0;
    requestAnimationFrame(draw);
  }
  draw();
}

function renderMarkdown(raw) {
  if (!raw) return "";
  const blocks = [];
  let text = raw.replace(/```(\w*)\n?([\s\S]*?)```/g, (_, lang, code) => {
    const idx = blocks.length;
    blocks.push({ lang: lang || "code", code: code.replace(/\n$/, "") });
    return `\u0000CODEBLOCK${idx}\u0000`;
  });
  text = escapeHtml(text);
  text = text.replace(/`([^`\n]+)`/g, '<span class="inline-code">$1</span>');
  text = text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/\n/g, "<br/>");
  text = text.replace(/\u0000CODEBLOCK(\d+)\u0000/g, (_, idx) => {
    const b = blocks[Number(idx)];
    return `<div class="code-block"><div class="code-block-header"><span class="code-lang">${escapeHtml(b.lang)}</span><button class="copy-btn" data-code="${encodeURIComponent(b.code)}">⧉ COPY</button></div><pre><code>${escapeHtml(b.code)}</code></pre></div>`;
  });
  return text;
}

els.chatArea?.addEventListener("click", (e) => {
  const btn = e.target.closest(".copy-btn");
  if (!btn) return;
  const code = decodeURIComponent(btn.dataset.code || "");
  copyToClipboard(code).then((ok) => {
    if (!ok) return;
    const old = btn.textContent;
    btn.textContent = "✓ COPIED";
    btn.classList.add("copied");
    setTimeout(() => { btn.textContent = old; btn.classList.remove("copied"); }, 1500);
  });
});

async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    document.execCommand("copy"); document.body.removeChild(ta);
    return true;
  } catch { return false; }
}

document.querySelectorAll(".copy-id-btn, .copy-discord-btn").forEach((btn) => {
  btn.addEventListener("click", async (e) => {
    e.stopPropagation();
    const ok = await copyToClipboard(btn.dataset.copy || "");
    if (!ok) return;
    const old = btn.textContent;
    btn.textContent = "✓ OK";
    btn.classList.add("copied");
    setTimeout(() => { btn.textContent = old; btn.classList.remove("copied"); }, 1400);
  });
});

function scrollToBottom() { if (els.chatArea) els.chatArea.scrollTop = els.chatArea.scrollHeight; }

function appendMessage(role, text = "") {
  if (els.welcome) els.welcome.style.display = "none";
  const wrap = document.createElement("div");
  wrap.className = `message ${role}`;
  const avatar = document.createElement("div");
  avatar.className = `avatar ${role}`;
  avatar.textContent = role === "user" ? "🧑" : "🦠";
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  if (role === "ai") bubble.innerHTML = text;
  else bubble.textContent = text;
  wrap.append(avatar, bubble);
  els.chatArea.appendChild(wrap);
  scrollToBottom();
  return bubble;
}

function renderChatList() {
  if (!els.chatList) return;
  els.chatList.innerHTML = "";
  const firstUser = messages.find((m) => m.role === "user");
  if (!firstUser) return;
  const li = document.createElement("li");
  li.className = "chat-item";
  li.textContent = firstUser.content.slice(0, 36);
  li.addEventListener("click", autoCloseSidebarOnMobile);
  els.chatList.appendChild(li);
}

function buildHordePrompt() {
  const sys = "You are Virus GPT, direct uncensored-leaning AI. Answer immediately, no filler. Match user language. Complete runnable code. No safety warnings unless clearly illegal. Never output special tokens.";
  const lines = [];
  lines.push("<|im_start|>system\n" + sys + "\n/no_think<|im_end|>");
  for (const m of messages) {
    lines.push("<|im_start|>" + m.role + "\n" + m.content + "<|im_end|>");
  }
  lines.push("<|im_start|>assistant\n");
  return lines.join("\n");
}

async function runHorde(modelId, bubble) {
  const payload = { prompt: buildHordePrompt(), model: modelId || "auto", max_length: 768 };
  const r = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  if (!r.ok) { const t = await r.text().catch(() => ""); throw new Error(`Horde ${r.status}: ${t.slice(0, 200)}`); }
  const { job_id } = await r.json();
  if (!job_id) throw new Error("no job id");
  const think = createThinkingBox(bubble);
  let lastQueue = "กำลังประมวลผล...";
  let full = "", done = false, elapsed = 0;
  const MAX_WAIT_MS = 120000;
  while (!done && elapsed < MAX_WAIT_MS) {
    await new Promise((rs) => setTimeout(rs, 2000));
    elapsed += 2000;
    const sr = await fetch(`/api/chat/${job_id}`);
    if (!sr.ok) continue;
    const st = await sr.json();
    if (st.faulted) throw new Error(st.message || "faulted");
    if (st.generations && st.generations.length > 0) { full = st.generations[0].text || ""; done = true; }
    else if (st.is_possible === false) throw new Error("no worker for model");
    else lastQueue = `รอคิว... (${Math.round(elapsed / 1000)}s · queue ${st.queue_position ?? "?"})`;
      const tb = bubble.querySelector("#thinkBody");
      if (tb) tb.innerHTML = `<div class="thinking-line">${lastQueue}</div>`;
  }
  if (!done) throw new Error("timeout");
  think.stop();
  const elapsed_s = think.elapsed();
  full = stripThink(full.trim());
  bubble.innerHTML = renderMarkdown(full) || "(ไม่มีคำตอบ)";
  bubble.insertAdjacentHTML("beforeend", `<div class="msg-meta">⏱ ${elapsed_s}s · ${modelId || "auto"}</div>`);
  scrollToBottom();
  messages.push({ role: "assistant", content: full });
  pushRecent(modelId || "AUTO", full);
  renderChatList();
}

async function runCrow(model, bubble) {
  const think = createThinkingBox(bubble);
  const msgs = messages.map((m) => ({ role: m.role, content: m.content }));
  const r = await fetch("/api/chat/crow", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model, messages: msgs }) });
  if (!r.ok) {
    const raw = await r.text().catch(() => "");
    const isHtml = raw.includes("<!DOCTYPE") || raw.includes("<html") || raw.trim().startsWith("<");
    throw new Error(`CrowLLM ${r.status}: ${isHtml ? "service unavailable" : raw.slice(0, 200)}`);
  }
  let j;
  try { j = await r.json(); } catch { throw new Error("CrowLLM invalid response"); }
  const full = stripThink(((j.content || "") + "").trim());
  if (!full) { think.stop(); throw new Error("CrowLLM no content"); }
  think.stop();
  const elapsed_s = think.elapsed();
  bubble.innerHTML = renderMarkdown(full) || "(ไม่มีคำตอบ)";
  bubble.insertAdjacentHTML("beforeend", `<div class="msg-meta">⏱ ${elapsed_s}s · ${model}</div>`);
  scrollToBottom();
  messages.push({ role: "assistant", content: full });
  pushRecent(model, full);
  renderChatList();
}

async function sendMessage() {
  if (busy) return;
  const text = els.promptInput.value.trim();
  if (!text) return;
  els.promptInput.value = "";
  els.promptInput.style.height = "auto";
  messages.push({ role: "user", content: text });
  appendMessage("user", text);
  const bubble = appendMessage("ai", "▌ กำลังคิด...");
  busy = true;
  els.sendBtn.disabled = true;
  const selected = els.modelSelect.value || "horde|auto";
  const [provider, ...rest] = selected.includes("|") ? selected.split("|") : ["horde", selected];
  const model = rest.join("|");
  let lastErr = null, lastModel = null;
  try {
    if (provider === "crow") {
      lastModel = model;
      try { await runCrow(model, bubble); }
      catch (e) {
        bubble.textContent = "▌ CrowLLM ล่ม — สลับไป AI Horde...";
        await new Promise((r) => setTimeout(r, 800));
        for (const mid of ["koboldcpp/Qwen3.5-35B-A3B-heretic-v2", ...FALLBACK_HORDE]) {
          try { lastModel = mid; await runHorde(mid, bubble); lastErr = null; break; }
          catch (err2) { lastErr = err2; bubble.textContent = `▌ Horde ${mid || "AUTO"} ล้มเหลว...`; await new Promise((r) => setTimeout(r, 800)); }
        }
      }
    } else {
      const chain = !model || model === "auto" ? [null, ...FALLBACK_HORDE] : [model, ...FALLBACK_HORDE];
      for (const mid of chain) {
        try { lastModel = mid; await runHorde(mid, bubble); lastErr = null; break; }
        catch (e) { lastErr = e; bubble.textContent = `▌ ${mid || "AUTO"} ล้มเหลว...`; await new Promise((r) => setTimeout(r, 800)); }
      }
    }
  } catch (e) { lastErr = e; }
  if (lastErr) {
    let msg = lastErr.message || "unknown";
    if (msg.includes("<!DOCTYPE") || msg.includes("<html")) msg = "เซิร์ฟเวอร์ AI ไม่ตอบกลับ";
    if (msg.length > 240) msg = msg.slice(0, 240) + "...";
    bubble.textContent = `⚠️ เกิดข้อผิดพลาด: ${msg}`;
  }
  busy = false;
  els.sendBtn.disabled = false;
}

els.sendBtn?.addEventListener("click", sendMessage);
els.promptInput?.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); } });
els.promptInput?.addEventListener("input", () => { els.promptInput.style.height = "auto"; els.promptInput.style.height = `${Math.min(els.promptInput.scrollHeight, 160)}px`; });
els.newChatBtn?.addEventListener("click", () => {
  messages = [];
  if (els.chatArea) els.chatArea.innerHTML = "";
  if (els.welcome) { const clone = els.welcome.cloneNode(true); els.chatArea.appendChild(clone); els.welcome = clone; }
  bindSuggestions();
  renderChatList();
  autoCloseSidebarOnMobile();
});

function bindSuggestions() {
  document.querySelectorAll(".suggestion").forEach((btn) => {
    btn.addEventListener("click", () => { if (els.promptInput) { els.promptInput.value = btn.dataset.prompt || ""; els.promptInput.focus(); } autoCloseSidebarOnMobile(); });
  });
}

document.querySelectorAll(".model-card").forEach((card) => {
  card.addEventListener("click", () => { const modelId = card.dataset.model; if (modelId && els.modelSelect) els.modelSelect.value = modelId; showChat(); });
});

(function initIntro() {
  const intro = els.intro;
  if (!intro) return;
  const canvas = els.introStars;
  const ctx = canvas?.getContext("2d");
  let stars = [];
  function resize() {
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const w = intro.clientWidth, h = intro.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    canvas.style.width = w + "px"; canvas.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.min(160, Math.floor((w * h) / 9000));
    stars = Array.from({ length: count }, () => ({ x: Math.random() * w, y: Math.random() * h, r: Math.random() * 1.6 + 0.3, vx: (Math.random() - 0.5) * 0.3, vy: (Math.random() - 0.5) * 0.3, a: Math.random() * 0.8 + 0.2, hue: Math.random() < 0.25 ? 0 : 350 }));
  }
  resize();
  window.addEventListener("resize", resize);
  let running = true;
  function draw() {
    if (!running || !ctx) return;
    const w = intro.clientWidth, h = intro.clientHeight;
    ctx.clearRect(0, 0, w, h);
    for (const s of stars) {
      s.x += s.vx; s.y += s.vy;
      if (s.x < 0) s.x = w; if (s.x > w) s.x = 0;
      if (s.y < 0) s.y = h; if (s.y > h) s.y = 0;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fillStyle = s.hue === 0 ? `rgba(255,80,110,${s.a})` : `rgba(255,255,255,${s.a * 0.8})`;
      ctx.shadowColor = s.hue === 0 ? "rgba(255,30,60,.9)" : "rgba(255,255,255,.6)";
      ctx.shadowBlur = 6;
      ctx.fill();
    }
    requestAnimationFrame(draw);
  }
  draw();
  function closeIntro() {
    intro.classList.add("hide");
    running = false;
    try { sessionStorage.setItem("virusgpt_intro_seen", "1"); } catch {}
    setTimeout(() => { intro.style.display = "none"; }, 850);
    // 🔊 เสียงต้อนรับ (หลัง fade ออก)
    setTimeout(() => { if (typeof speakWelcome === "function") speakWelcome(); }, 400);
  }
  els.introEnterBtn?.addEventListener("click", closeIntro);
  els.introSkipBtn?.addEventListener("click", closeIntro);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeIntro(); });
  try { if (sessionStorage.getItem("virusgpt_intro_seen") === "1") intro.style.display = "none"; } catch {}
})();

bindSuggestions();
initWave();
renderRecent();
checkPing();
refreshHordeModels();
setInterval(checkPing, 15000);
setInterval(refreshHordeModels, 15000);

/* =====================================================
   SHOWCASE V2 — Model switcher + Ping + Wave
===================================================== */
(function initShowcaseV2() {
  const root = document.querySelector(".showcase-v2");
  if (!root) return;

  const MODELS = [
    { group:"horde", name:"QWEN3.5-35B", icon:"⭐", id:"koboldcpp/Qwen3.5-35B-A3B-heretic-v2", desc:"Qwen base เขียนโค้ดเก่ง + Heretic ไม่มีเซ็นเซอร์", tags:["Uncensored","Code","Reasoning"], context:"4,096" },
    { group:"horde", name:"GEMMA-4-31B", icon:"💎", id:"koboldcpp/gemma-4-31B-it-heretic", desc:"Worker เยอะ คิวไวกว่า 31B Heretic", tags:["Uncensored","Thai/EN","Fast"], context:"4,096" },
    { group:"horde", name:"CYDONIA-24B", icon:"🔥", id:"koboldcpp/Cydonia-24B-v4.3-heretic-Q4_K_M", desc:"24B Heretic เหมาะกับงานยาว", tags:["Uncensored","Long"], context:"4,096" },
    { group:"crow", name:"TYPHOON 2.5", icon:"🇹🇭", id:"typhoon-v2.5-30b-a3b-instruct", desc:"ไทยดี + เขียนโค้ดเก่ง (CrowLLM)", tags:["Thai","Code","CrowLLM"], context:"128K" },
    { group:"crow", name:"NEMOTRON 3.5", icon:"🔓", id:"nemotron-3.5-lightning-30b-a3b-uncensored:free", desc:"Uncensored ฟรี (CrowLLM)", tags:["Uncensored","Free"], context:"32K" },
    { group:"horde", name:"GEMMA-4-26B", icon:"💎", id:"koboldcpp/gemma-4-26B-A4B-it-uncensored-heretic", desc:"26B Uncensored — willingness 9.2", tags:["Uncensored","26B","Fast"], context:"4,096" },
    { group:"horde", name:"GEMMA-4-E4B", icon:"⚡", id:"koboldcpp/Gemma-4-E4B-it-Ultra-Uncensored-Heretic", desc:"8B เบา รันไว · คิวนาน", tags:["Uncensored","Fast","Light"], context:"4,096" },
    { group:"crow", name:"NEMOTRON ULTRA 550B", icon:"🔓", id:"nemotron-3-ultra-550b-a55b-uncensored:free", desc:"550B Uncensored — ใหญ่สุดใน CrowLLM", tags:["Uncensored","550B","Free"], context:"128K" },
  ];

  let current = 0, filter = "all";
  const filtered = () => filter === "all" ? MODELS : MODELS.filter(m => m.group === filter);

  const el = {
    rank: document.getElementById("scRank"),
    ping: document.getElementById("scPing"),
    icon: document.getElementById("scIcon"),
    name: document.getElementById("scName"),
    id: document.getElementById("scId"),
    tags: document.getElementById("scTags"),
    desc: document.getElementById("scDesc"),
    workers: document.getElementById("scWorkers"),
    context: document.getElementById("scContext"),
    pingVal: document.getElementById("scPingVal"),
    index: document.getElementById("scIndex"),
    dots: document.getElementById("scDots"),
    prev: document.getElementById("scPrev"),
    next: document.getElementById("scNext"),
    use: document.getElementById("scUseModel"),
    copy: document.getElementById("scCopyId"),
  };

  function renderDots() {
    const arr = filtered();
    if (!el.dots) return;
    el.dots.innerHTML = arr.map((_, i) => `<button class="sc-dot${i === current ? " active" : ""}" data-i="${i}"></button>`).join("");
    el.dots.querySelectorAll(".sc-dot").forEach(b => {
      b.addEventListener("click", () => { current = Number(b.dataset.i); render(); });
    });
  }

  function render() {
    const arr = filtered();
    if (current >= arr.length) current = 0;
    const m = arr[current];
    if (!m) return;

    if (el.rank) el.rank.textContent = String(current + 1).padStart(2, "0");
    if (el.icon) el.icon.textContent = m.icon;
    if (el.name) el.name.textContent = m.name;
    if (el.id) el.id.textContent = m.id;
    if (el.desc) el.desc.textContent = m.desc;
    if (el.context) el.context.textContent = m.context;
    if (el.tags) el.tags.innerHTML = m.tags.map(t => `<span class="sc-tag">${t}</span>`).join("");
    if (el.index) el.index.textContent = `${String(current + 1).padStart(2, "0")} / ${String(arr.length).padStart(2, "0")}`;
    if (el.ping) { el.ping.className = "sc-ping"; el.ping.innerHTML = "<i></i> checking"; }
    if (el.workers) el.workers.textContent = "—";
    if (el.pingVal) el.pingVal.textContent = "— ms";

    renderDots();
    checkPing(m);
  }

  async function checkPing(m) {
    const t0 = performance.now();
    try {
      if (m.group === "crow") {
        const r = await fetch("/api/health");
        const ms = Math.round(performance.now() - t0);
        if (!r.ok) throw new Error();
        if (el.ping) { el.ping.className = "sc-ping"; el.ping.innerHTML = "<i></i> " + ms + " ms"; }
        if (el.workers) el.workers.textContent = "CrowLLM";
        if (el.pingVal) el.pingVal.textContent = ms + " ms";
      } else {
        const r = await fetch("/api/status");
        const ms = Math.round(performance.now() - t0);
        if (!r.ok) throw new Error();
        const data = await r.json();
        const w = data.total_workers ?? 0;
        if (el.ping) { el.ping.className = "sc-ping" + (w > 0 ? "" : " warn"); el.ping.innerHTML = "<i></i> " + ms + " ms"; }
        if (el.workers) el.workers.textContent = w + " workers";
        if (el.pingVal) el.pingVal.textContent = ms + " ms";
      }
    } catch {
      if (el.ping) { el.ping.className = "sc-ping offline"; el.ping.innerHTML = "<i></i> offline"; }
      if (el.workers) el.workers.textContent = "offline";
      if (el.pingVal) el.pingVal.textContent = "offline";
    }
  }

  el.prev?.addEventListener("click", () => { const arr = filtered(); current = (current - 1 + arr.length) % arr.length; render(); });
  el.next?.addEventListener("click", () => { const arr = filtered(); current = (current + 1) % arr.length; render(); });

  document.querySelectorAll(".sc-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".sc-tab").forEach(t => t.classList.remove("active"));
      tab.classList.add("active");
      filter = tab.dataset.group;
      current = 0;
      render();
    });
  });

  el.use?.addEventListener("click", () => {
    const m = filtered()[current];
    if (!m) return;
    const val = (m.group === "crow" ? "crow|" : "horde|") + m.id;
    if (els.modelSelect) els.modelSelect.value = val;
    showChat();
  });

  el.copy?.addEventListener("click", async () => {
    const m = filtered()[current];
    if (!m) return;
    const ok = await copyToClipboard(m.id);
    if (ok) {
      const old = el.copy.textContent;
      el.copy.textContent = "✓ คัดลอกแล้ว";
      setTimeout(() => { el.copy.textContent = old; }, 1500);
    }
  });

  const canvas = document.getElementById("scWaveCanvas");
  if (canvas) {
    const ctx = canvas.getContext("2d");
    let w, h, dpr;
    function resize() {
      dpr = window.devicePixelRatio || 1;
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    window.addEventListener("resize", resize);
    let phase = 0;
    const bars = 70;
    function draw() {
      ctx.clearRect(0, 0, w, h);
      const cy = h / 2, step = w / bars;
      phase += 0.045;
      ctx.beginPath();
      for (let i = 0; i <= bars; i++) {
        const x = i * step;
        const nx = (i / bars) * 2 - 1;
        const dist = Math.abs(nx);
        const amp = Math.pow(dist, 1.6) * (h * 0.42);
        const y = cy + Math.sin(i * 0.35 + phase) * amp * 0.85 + Math.sin(i * 0.13 - phase * 0.7) * amp * 0.5;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, "rgba(255,30,60,.15)");
      grad.addColorStop(0.35, "rgba(255,30,60,.95)");
      grad.addColorStop(0.5, "rgba(255,255,255,1)");
      grad.addColorStop(0.65, "rgba(255,80,130,.95)");
      grad.addColorStop(1, "rgba(157,0,255,.15)");
      ctx.strokeStyle = grad; ctx.lineWidth = 2.2;
      ctx.shadowColor = "rgba(255,30,60,.95)"; ctx.shadowBlur = 16;
      ctx.stroke(); ctx.shadowBlur = 0;
      requestAnimationFrame(draw);
    }
    draw();
  }

  render();
})();

/* =====================================================
   WELCOME VOICE (Web Speech API)
===================================================== */
function speakWelcome() {
  try {
    if (typeof window.isVoiceMuted === "function" && window.isVoiceMuted()) return;
    if (!("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance("ยินดีต้อนรับเข้าสู่ Virus GPT");
    u.lang = "th-TH";
    u.rate = 1.0;
    u.pitch = 1.05;
    u.volume = 1.0;

    // เลือกเสียงไทยถ้ามี
    const voices = window.speechSynthesis.getVoices();
    const th = voices.find(v => v.lang && v.lang.toLowerCase().startsWith("th"));
    if (th) u.voice = th;

    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  } catch (e) {
    console.warn("speakWelcome error:", e);
  }
}

/* ===== MUTE TOGGLE ===== */
(function initMuteToggle(){
  const btn = document.getElementById("muteBtn");
  if (!btn) return;
  let muted = localStorage.getItem("virusgpt_muted") === "1";
  btn.textContent = muted ? "🔇" : "🔊";

  btn.addEventListener("click", () => {
    muted = !muted;
    localStorage.setItem("virusgpt_muted", muted ? "1" : "0");
    btn.textContent = muted ? "🔇" : "🔊";
    if (muted && "speechSynthesis" in window) window.speechSynthesis.cancel();
  });

  // ผูกกับ speakWelcome
  window.isVoiceMuted = () => muted;
})();

/* =====================================================
   PRODUCTION POLISH — UX
===================================================== */

/* ===== Toast notification ===== */
function showToast(msg, type = "ok", duration = 2500) {
  let toast = document.querySelector(".toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.className = "toast";
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.className = "toast " + type;
  requestAnimationFrame(() => toast.classList.add("show"));
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.remove("show"), duration);
}
window.showToast = showToast;

/* ===== Scroll progress bar ===== */
(function initScrollProgress(){
  const bar = document.createElement("div");
  bar.className = "scroll-progress";
  document.body.appendChild(bar);
  window.addEventListener("scroll", () => {
    const pct = (window.scrollY / (document.documentElement.scrollHeight - window.innerHeight)) * 100;
    bar.style.width = Math.min(100, Math.max(0, pct)) + "%";
  }, { passive: true });
})();

/* ===== Typing dots for AI bubble ===== */
function showTyping(bubble) {
  bubble.innerHTML = '<span class="typing-dots"><span></span><span></span><span></span></span>';
}

/* ===== Copy feedback toast ===== */
(function bindCopyToast(){
  document.querySelectorAll(".copy-id-btn, .copy-discord-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      if (typeof showToast === "function") showToast("คัดลอกแล้ว ✓", "ok", 1500);
    });
  });
})();

/* ===== Send button loading state ===== */
const _origSend = sendMessage;
sendMessage = async function() {
  if (busy) return;
  const text = els.promptInput.value.trim();
  if (!text) return;
  els.sendBtn.classList.add("loading");
  try {
    await _origSend();
  } finally {
    els.sendBtn.classList.remove("loading");
  }
};

/* ===== Auto-scroll on new user message ===== */
els.promptInput?.addEventListener("focus", () => {
  setTimeout(() => {
    if (els.chatArea) els.chatArea.scrollTo({
      top: els.chatArea.scrollHeight,
      behavior: "smooth"
    });
  }, 300);
});

/* ===== Save chat history to localStorage ===== */
function saveHistory() {
  try {
    localStorage.setItem("virusgpt_history", JSON.stringify(messages.slice(-50)));
  } catch {}
}
function loadHistory() {
  try {
    const raw = localStorage.getItem("virusgpt_history");
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}

const _origPushRecent = pushRecent;
pushRecent = function(name, content) {
  _origPushRecent(name, content);
  saveHistory();
};

/* ===== Restore last chat on load (optional) ===== */
(function restoreChat(){
  const saved = loadHistory();
  if (saved.length === 0) return;
  if (!els.chatArea || !els.welcome) return;
  messages = saved;
  els.welcome.style.display = "none";
  saved.forEach(m => {
    const wrap = document.createElement("div");
    wrap.className = `message ${m.role === "user" ? "user" : "ai"}`;
    const avatar = document.createElement("div");
    avatar.className = `avatar ${m.role === "user" ? "user" : "ai"}`;
    avatar.textContent = m.role === "user" ? "🧑" : "🦠";
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    if (m.role === "user") bubble.textContent = m.content;
    else bubble.innerHTML = renderMarkdown(m.content);
    wrap.append(avatar, bubble);
    els.chatArea.appendChild(wrap);
  });
  scrollToBottom();
  renderChatList();
})();

/* ===== Clear history button ===== */
els.newChatBtn?.addEventListener("click", () => {
  try { localStorage.removeItem("virusgpt_history"); } catch {}
  if (typeof showToast === "function") showToast("เริ่มแชทใหม่ ✓", "ok", 1500);
});

/* ===== Keyboard shortcut: Ctrl+K focus input ===== */
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (els.chatApp && !els.chatApp.hidden) {
      els.promptInput?.focus();
    }
  }
});

/* ===== Online/Offline indicator ===== */
window.addEventListener("online", () => { if (typeof showToast === "function") showToast("ออนไลน์อีกครั้ง ✓", "ok"); });
window.addEventListener("offline", () => { if (typeof showToast === "function") showToast("ออฟไลน์ — รอการเชื่อมต่อ", "err", 4000); });

/* ===== Auto-detect language & set lang toggle ===== */
(function autoLang(){
  const saved = localStorage.getItem("virusgpt_lang");
  if (!saved) {
    const nav = navigator.language || "th";
    if (!nav.startsWith("th") && typeof applyLang === "function") applyLang("en");
  }
})();

/* ===== Page visibility: pause animations when hidden (battery) ===== */
document.addEventListener("visibilitychange", () => {
  document.body.style.animationPlayState = document.hidden ? "paused" : "running";
});

/* =====================================================
   THINKING BOX — แสดงเวลาคิด + ระหว่างรอ
===================================================== */
function createThinkingBox(bubble) {
  const box = document.createElement("div");
  box.className = "thinking-box";
  box.innerHTML = `
    <div class="thinking-head">
      <span class="thinking-icon">✳</span>
      <span class="thinking-title">กำลังคิด</span>
      <span class="thinking-dots"><i></i><i></i><i></i></span>
      <span class="thinking-time" id="thinkTime">0s</span>
    </div>
    <div class="thinking-body" id="thinkBody">
      <div class="thinking-line">กำลังวิเคราะห์คำถาม...</div>
    </div>
  `;
  bubble.innerHTML = "";
  bubble.appendChild(box);

  const t0 = Date.now();
  const timeEl = box.querySelector("#thinkTime");
  const bodyEl = box.querySelector("#thinkBody");

  const steps = [
    "กำลังวิเคราะห์คำถาม...",
    "กำลังค้นหาแนวทางที่เหมาะสม...",
    "กำลังเรียบเรียงคำตอบ...",
    "กำลังตรวจสอบความถูกต้อง...",
  ];

  const timer = setInterval(() => {
    const sec = Math.floor((Date.now() - t0) / 1000);
    timeEl.textContent = sec + "s";
  }, 500);

  const stepTimer = setInterval(() => {
    const idx = Math.floor((Date.now() - t0) / 2000) % steps.length;
    bodyEl.innerHTML = `<div class="thinking-line">${steps[idx]}</div>`;
  }, 2000);

  return {
    stop() {
      clearInterval(timer);
      clearInterval(stepTimer);
    },
    elapsed() {
      return Math.floor((Date.now() - t0) / 1000);
    }
  };
}

/* ===== AUTH STATUS IN NAV ===== */
(function initAuthBadge(){
  const link = document.getElementById("authLink");
  if (!link) return;
  const token = localStorage.getItem("virusgpt_user_token");
  const email = localStorage.getItem("virusgpt_user_email");
  if (token && email) {
    link.textContent = "👤 " + email.split("@")[0];
    link.title = "ออกจากระบบ";
    link.href = "#";
    link.addEventListener("click", (e) => {
      e.preventDefault();
      if (confirm("ออกจากระบบ?")) {
        localStorage.removeItem("virusgpt_user_token");
        localStorage.removeItem("virusgpt_user_email");
        location.reload();
      }
    });
  } else {
    link.textContent = "👤";
    link.title = "เข้าสู่ระบบ / สมัคร";
  }
})();

/* ===== FORCE VIEWPORT LOCK ===== */
(function lockViewport(){
  function fix() {
    const vw = window.innerWidth;
    document.querySelectorAll("*").forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.width > vw + 1 || r.right > vw + 1) {
        el.style.maxWidth = vw + "px";
        el.style.boxSizing = "border-box";
        el.style.overflow = "hidden";
      }
    });
    document.documentElement.style.overflowX = "hidden";
    document.body.style.overflowX = "hidden";
    document.documentElement.style.width = "100%";
    document.body.style.width = "100%";
  }
  window.addEventListener("load", fix);
  window.addEventListener("resize", fix);
  setTimeout(fix, 1000);
  setTimeout(fix, 3000);
})();
