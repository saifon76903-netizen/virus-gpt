from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
from dotenv import load_dotenv
import requests, os, pathlib, time, hmac, hashlib, base64, json
from collections import defaultdict
from auth import auth_bp
import threading

load_dotenv(pathlib.Path(__file__).parent / ".env")

HORDE_API = "https://aihorde.net/api/v2"
CROWLLM_BASE = os.getenv("CROWLLM_BASE", "https://crowllm.com/v1")
CROWLLM_API_KEY = os.getenv("CROWLLM_API_KEY", "")
ADMIN_CODE = os.getenv("ADMIN_CODE", "0888902083")
ADMIN_SECRET = os.getenv("ADMIN_SECRET", "change-me")
RATE_PER_MIN = int(os.getenv("RATE_PER_MIN", "60"))
MAX_PROMPT_LEN = int(os.getenv("MAX_PROMPT_LEN", "2000"))

_state = {"horde_key": os.getenv("HORDE_API_KEY", "0000000000")}

_hits = defaultdict(list)
_lock = threading.Lock()

def rate_limit(ip, limit, window=60):
    now = time.time()
    with _lock:
        arr = _hits[ip]
        arr[:] = [t for t in arr if now - t < window]
        if len(arr) >= limit:
            return False
        arr.append(now)
    return True

def client_ip():
    return request.headers.get("CF-Connecting-IP") or request.remote_addr or "unknown"

def make_token(ttl=86400):
    payload = {"exp": int(time.time()) + ttl}
    b = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode()
    sig = hmac.new(ADMIN_SECRET.encode(), b.encode(), hashlib.sha256).hexdigest()
    return f"{b}.{sig}"

def verify_token(token):
    try:
        b, sig = token.split(".", 1)
        expect = hmac.new(ADMIN_SECRET.encode(), b.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, expect):
            return False
        payload = json.loads(base64.urlsafe_b64decode(b))
        return payload.get("exp", 0) > time.time()
    except Exception:
        return False

def require_admin():
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        return False
    return verify_token(auth[7:])

ROOT = pathlib.Path(__file__).parent
app = Flask(__name__, static_folder=str(ROOT), static_url_path="")
CORS(app)
app.register_blueprint(auth_bp)

@app.route("/")
def root():
    return send_from_directory(str(ROOT), "index.html")

@app.route("/admin.html")
def admin_page():
    return send_from_directory(str(ROOT), "admin.html")

@app.route("/api/health")
def health():
    return jsonify({"ok": True, "ts": int(time.time())})

@app.route("/api/status")
def status():
    if not rate_limit(client_ip(), RATE_PER_MIN * 2):
        return jsonify({"detail": "Too Many Requests"}), 429
    try:
        r = requests.get(f"{HORDE_API}/status/models?type=text",
                         headers={"Client-Agent": "VirusGPT:2.0:backend"}, timeout=10)
        if r.status_code != 200:
            return jsonify({"detail": "upstream error"}), r.status_code
        models = r.json()
    except Exception as e:
        return jsonify({"detail": str(e)}), 502
    return jsonify({
        "total_workers": sum(m.get("count", 0) for m in models),
        "models": len(models),
        "queue": sum(m.get("queued", 0) for m in models),
        "jobs": sum(m.get("jobs", 0) for m in models),
    })

@app.route("/api/chat", methods=["POST"])
def chat():
    if not rate_limit(client_ip(), RATE_PER_MIN):
        return jsonify({"detail": "Too Many Requests"}), 429
    data = request.get_json(silent=True) or {}
    prompt = (data.get("prompt") or "").strip()
    if not prompt:
        return jsonify({"detail": "empty prompt"}), 400
    if len(prompt) > MAX_PROMPT_LEN:
        return jsonify({"detail": "Prompt too long"}), 400

    payload = {
        "prompt": prompt,
        "params": {"max_length": int(data.get("max_length", 512)),
                   "max_context_length": 4096,
                   "temperature": 0.8, "top_p": 0.9, "rep_pen": 1.1},
        "nsfw": False, "trusted_workers": False, "slow_workers": True,
    }
    model = data.get("model")
    if model and model != "auto":
        payload["models"] = [model]

    try:
        r = requests.post(f"{HORDE_API}/generate/text/async",
                          json=payload, timeout=20,
                          headers={"apikey": _state["horde_key"],
                                   "Client-Agent": "VirusGPT:2.0:backend"})
        if r.status_code not in (200, 202):
            return jsonify({"detail": r.text[:200]}), r.status_code
        job_id = r.json().get("id")
    except Exception as e:
        return jsonify({"detail": str(e)}), 502
    if not job_id:
        return jsonify({"detail": "no job id"}), 502
    return jsonify({"job_id": job_id})

@app.route("/api/chat/<job_id>")
def chat_status(job_id):
    if not rate_limit(client_ip(), RATE_PER_MIN * 4):
        return jsonify({"detail": "Too Many Requests"}), 429
    try:
        r = requests.get(f"{HORDE_API}/generate/text/status/{job_id}",
                         timeout=10,
                         headers={"Client-Agent": "VirusGPT:2.0:backend"})
        return jsonify(r.json()), r.status_code
    except Exception as e:
        return jsonify({"detail": str(e)}), 502

@app.route("/api/chat/crow", methods=["POST"])
def chat_crow():
    if not rate_limit(client_ip(), RATE_PER_MIN):
        return jsonify({"detail": "Too Many Requests"}), 429
    data = request.get_json(silent=True) or {}
    messages = data.get("messages") or []
    model = data.get("model") or "typhoon-v2.5-30b-a3b-instruct"
    if not messages:
        return jsonify({"detail": "empty messages"}), 400
    if not CROWLLM_API_KEY:
        return jsonify({"detail": "CROWLLM_API_KEY not set"}), 500
    sys_prompt = (
        "You are Virus GPT, a direct and uncensored-leaning AI assistant. "
        "Answer the user's exact question immediately. No filler, no disclaimers. "
        "Match the user's language. For coding, output complete runnable code. "
        "Do not add safety warnings unless the request is clearly illegal/harmful "
        "(malware, CSAM, weapons, targeted violence). Be concise and confident."
    )
    has_sys = any(m.get("role") == "system" for m in messages)
    payload_messages = messages if has_sys else [{"role": "system", "content": sys_prompt}] + messages

    payload = {
        "model": model,
        "messages": payload_messages,
    }
    try:
        print("[crow] payload:", payload)
        r = requests.post(f"{CROWLLM_BASE}/chat/completions",
                          json=payload, timeout=60,
                          headers={"Authorization": f"Bearer {CROWLLM_API_KEY}",
                                   "Content-Type": "application/json"})
        if r.status_code != 200:
            body = r.text or ""
            # ตัด HTML error page ของ Cloudflare
            if "<!DOCTYPE" in body or "<html" in body or body.strip().startswith("<"):
                return jsonify({"detail": f"CrowLLM upstream {r.status_code} (service unavailable)"}), 502
            return jsonify({"detail": body[:300]}), r.status_code
        j = r.json()
        content = j.get("choices", [{}])[0].get("message", {}).get("content", "")
        return jsonify({"content": content, "usage": j.get("usage")})
    except Exception as e:
        return jsonify({"detail": str(e)}), 502

@app.route("/api/admin/login", methods=["POST"])
def admin_login():
    if not rate_limit(client_ip(), 10, window=600):
        return jsonify({"detail": "Too Many Attempts"}), 429
    data = request.get_json(silent=True) or {}
    if not ADMIN_CODE or data.get("code") != ADMIN_CODE:
        return jsonify({"detail": "Invalid code"}), 401
    return jsonify({"token": make_token(), "expires_in": 86400})

@app.route("/api/admin/status")
def admin_status():
    if not require_admin():
        return jsonify({"detail": "unauthorized"}), 401
    k = _state["horde_key"]
    return jsonify({"key_masked": (k[:4] + "••••" + k[-4:]) if len(k) > 8 else "••••"})

@app.route("/api/admin/key", methods=["POST"])
def admin_key():
    if not require_admin():
        return jsonify({"detail": "unauthorized"}), 401
    data = request.get_json(silent=True) or {}
    key = (data.get("key") or "").strip()
    if len(key) < 10:
        return jsonify({"detail": "Key too short"}), 400
    try:
        r = requests.get(f"{HORDE_API}/find_user", timeout=10,
                         headers={"apikey": key,
                                  "Client-Agent": "VirusGPT:2.0:backend"})
        if r.status_code != 200:
            return jsonify({"detail": "Invalid API key"}), 400
    except Exception as e:
        return jsonify({"detail": str(e)}), 502
    _state["horde_key"] = key
    return jsonify({"ok": True})

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=8080, threaded=True)
