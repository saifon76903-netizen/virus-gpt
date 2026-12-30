import sqlite3, hashlib, secrets, time, base64, json, hmac, os, pathlib
from flask import Blueprint, request, jsonify
from functools import wraps

AUTH_SECRET = os.getenv("ADMIN_SECRET", "change-me")
DB_PATH = pathlib.Path(__file__).parent / "users.db"

auth_bp = Blueprint("auth", __name__)

# ===== DB =====
def db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    with db() as c:
        c.execute("""
            CREATE TABLE IF NOT EXISTS users(
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              email TEXT UNIQUE NOT NULL,
              password_hash TEXT NOT NULL,
              nickname TEXT,
              created_at INTEGER NOT NULL,
              verified INTEGER DEFAULT 0,
              verification_code TEXT,
              verification_exp INTEGER
            )
        """)

init_db()

# ===== HASH =====
def hash_pw(pw: str) -> str:
    salt = secrets.token_hex(16)
    h = hashlib.pbkdf2_hmac("sha256", pw.encode(), salt.encode(), 120000).hex()
    return f"{salt}${h}"

def verify_pw(pw: str, stored: str) -> bool:
    try:
        salt, h = stored.split("$", 1)
        calc = hashlib.pbkdf2_hmac("sha256", pw.encode(), salt.encode(), 120000).hex()
        return hmac.compare_digest(h, calc)
    except Exception:
        return False

# ===== TOKEN =====
def make_token(email: str, ttl: int = 7 * 86400) -> str:
    payload = {"email": email, "exp": int(time.time()) + ttl}
    b = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode()
    sig = hmac.new(AUTH_SECRET.encode(), b.encode(), hashlib.sha256).hexdigest()
    return f"{b}.{sig}"

def verify_token(token: str):
    try:
        b, sig = token.split(".", 1)
        expect = hmac.new(AUTH_SECRET.encode(), b.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, expect):
            return None
        payload = json.loads(base64.urlsafe_b64decode(b))
        if payload.get("exp", 0) < time.time():
            return None
        return payload.get("email")
    except Exception:
        return None

def current_user():
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        return None
    email = verify_token(auth[7:])
    if not email:
        return None
    with db() as c:
        row = c.execute("SELECT id, email, nickname, verified, created_at FROM users WHERE email=?", (email,)).fetchone()
    return dict(row) if row else None

def require_auth(f):
    @wraps(f)
    def wrap(*args, **kwargs):
        user = current_user()
        if not user:
            return jsonify({"detail": "unauthorized"}), 401
        return f(user, *args, **kwargs)
    return wrap

# ===== ROUTES =====
@auth_bp.route("/api/auth/register", methods=["POST"])
def register():
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    pw = data.get("password") or ""
    nick = (data.get("nickname") or "").strip()

    if not email or "@" not in email:
        return jsonify({"detail": "invalid email"}), 400
    if len(pw) < 6:
        return jsonify({"detail": "password too short (min 6)"}), 400

    code = "".join(secrets.choice("0123456789") for _ in range(6))
    with db() as c:
        exists = c.execute("SELECT id FROM users WHERE email=?", (email,)).fetchone()
        if exists:
            return jsonify({"detail": "email already registered"}), 409
        c.execute(
            "INSERT INTO users(email, password_hash, nickname, created_at, verified, verification_code, verification_exp) VALUES(?,?,?,?,?,?,?)",
            (email, hash_pw(pw), nick, int(time.time()), 0, code, int(time.time()) + 600)
        )

    # DEV MODE — แสดง code ใน response (Production ต้องส่ง email จริง)
    print(f"[AUTH] verification code for {email}: {code}")
    return jsonify({"ok": True, "message": "registered — check verification code", "dev_code": code}), 201

@auth_bp.route("/api/auth/verify", methods=["POST"])
def verify():
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    code = (data.get("code") or "").strip()

    with db() as c:
        row = c.execute("SELECT id, verification_code, verification_exp, verified FROM users WHERE email=?", (email,)).fetchone()
        if not row:
            return jsonify({"detail": "user not found"}), 404
        if row["verified"]:
            return jsonify({"ok": True, "message": "already verified"})
        if not row["verification_code"] or row["verification_code"] != code:
            return jsonify({"detail": "invalid code"}), 400
        if row["verification_exp"] < int(time.time()):
            return jsonify({"detail": "code expired"}), 400
        c.execute("UPDATE users SET verified=1, verification_code=NULL, verification_exp=NULL WHERE id=?", (row["id"],))

    token = make_token(email)
    return jsonify({"ok": True, "token": token, "email": email})

@auth_bp.route("/api/auth/login", methods=["POST"])
def login():
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    pw = data.get("password") or ""

    with db() as c:
        row = c.execute("SELECT id, password_hash, verified FROM users WHERE email=?", (email,)).fetchone()
    if not row or not verify_pw(pw, row["password_hash"]):
        return jsonify({"detail": "invalid credentials"}), 401
    if not row["verified"]:
        return jsonify({"detail": "email not verified"}), 403

    token = make_token(email)
    return jsonify({"ok": True, "token": token, "email": email})

@auth_bp.route("/api/auth/me")
def me():
    user = current_user()
    if not user:
        return jsonify({"detail": "unauthorized"}), 401
    return jsonify(user)
