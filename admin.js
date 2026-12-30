const API = "";
const $ = (id) => document.getElementById(id);

function msg(el, text, ok = true) {
  el.textContent = text;
  el.className = "admin-msg " + (ok ? "ok" : "err");
  setTimeout(() => { el.className = "admin-msg"; }, 3500);
}
function token() { return localStorage.getItem("virusgpt_admin_token") || ""; }

function showLogin() {
  $("loginBox").classList.remove("hidden");
  $("dashBox").classList.add("hidden");
}
function showDash() {
  $("loginBox").classList.add("hidden");
  $("dashBox").classList.remove("hidden");
  loadStatus();
}

$("loginBtn").addEventListener("click", async () => {
  const code = $("adminCode").value.trim();
  if (!code) return;
  msg($("loginMsg"), "⏳ กำลังตรวจสอบ...");
  try {
    const r = await fetch(`${API}/api/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    if (!r.ok) {
      msg($("loginMsg"), "❌ รหัสไม่ถูกต้อง", false);
      return;
    }
    const data = await r.json();
    localStorage.setItem("virusgpt_admin_token", data.token);
    $("adminCode").value = "";
    showDash();
  } catch {
    msg($("loginMsg"), "❌ เชื่อมต่อไม่ได้", false);
  }
});
$("adminCode").addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("loginBtn").click();
});
$("logoutBtn").addEventListener("click", () => {
  localStorage.removeItem("virusgpt_admin_token");
  showLogin();
});

async function loadStatus() {
  const t = token();
  if (!t) { showLogin(); return; }
  try {
    const r = await fetch(`${API}/api/admin/status`, {
      headers: { "Authorization": "Bearer " + t },
    });
    if (r.status === 401) {
      localStorage.removeItem("virusgpt_admin_token");
      showLogin();
      return;
    }
    const data = await r.json();
    $("stKeyStatus").textContent = data.key_masked || "NO KEY";
    $("stKeyStatus").style.color = "#00ffc6";
    $("hordeKey").placeholder = "คีย์ปัจจุบัน: " + (data.key_masked || "—");
  } catch {
    $("stKeyStatus").textContent = "ERROR";
    $("stKeyStatus").style.color = "#ff5577";
  }

  try {
    const t0 = performance.now();
    const res = await fetch(`${API}/api/status`);
    const ms = Math.round(performance.now() - t0);
    $("stPing").textContent = res.ok ? ms + " ms" : "HTTP " + res.status;
    $("stPing").style.color = res.ok ? "#00ffc6" : "#ff5577";
  } catch {
    $("stPing").textContent = "OFFLINE";
    $("stPing").style.color = "#ff5577";
  }
}

$("saveKeyBtn").addEventListener("click", async () => {
  const key = $("hordeKey").value.trim();
  if (!key) { msg($("dashMsg"), "⚠️ กรุณาใส่ API Key", false); return; }
  const t = token();
  if (!t) { showLogin(); return; }
  msg($("dashMsg"), "⏳ กำลังตรวจสอบคีย์...");
  try {
    const r = await fetch(`${API}/api/admin/key`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + t,
      },
      body: JSON.stringify({ key }),
    });
    if (!r.ok) {
      const err = await r.json().catch(() => ({}));
      msg($("dashMsg"), "❌ " + (err.detail || "คีย์ไม่ถูกต้อง"), false);
      return;
    }
    $("hordeKey").value = "";
    msg($("dashMsg"), "✅ บันทึก API Key ใหม่แล้ว");
    loadStatus();
  } catch {
    msg($("dashMsg"), "❌ บันทึกไม่สำเร็จ", false);
  }
});

$("testKeyBtn").addEventListener("click", async () => {
  const t = token();
  if (!t) { showLogin(); return; }
  msg($("dashMsg"), "⏳ กำลังทดสอบ...");
  try {
    const r = await fetch(`${API}/api/admin/status`, {
      headers: { "Authorization": "Bearer " + t },
    });
    if (r.ok) msg($("dashMsg"), "✅ คีย์ใช้งานได้");
    else msg($("dashMsg"), "❌ คีย์ใช้งานไม่ได้", false);
  } catch {
    msg($("dashMsg"), "❌ ทดสอบไม่สำเร็จ", false);
  }
});

$("clearKeyBtn").addEventListener("click", async () => {
  if (!confirm("ลบ API Key?")) return;
  const t = token();
  if (!t) { showLogin(); return; }
  try {
    await fetch(`${API}/api/admin/key`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + t,
      },
      body: JSON.stringify({ key: "0000000000" }),
    });
    msg($("dashMsg"), "🗑️ รีเซ็ตคีย์แล้ว");
    loadStatus();
  } catch {
    msg($("dashMsg"), "❌ ล้มเหลว", false);
  }
});

$("clearDataBtn").addEventListener("click", () => {
  if (!confirm("ล้างข้อมูลในเบราว์เซอร์?")) return;
  localStorage.clear();
  sessionStorage.clear();
  setTimeout(() => location.reload(), 800);
});

if (token()) showDash();
else showLogin();
