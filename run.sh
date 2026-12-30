#!/data/data/com.termux/files/usr/bin/bash
cd "$(dirname "$0")"

echo ">> หยุดของเก่า..."
pkill -f "main.py" 2>/dev/null
pkill -f "cloudflared tunnel" 2>/dev/null
sleep 2

echo ">> ตรวจไฟล์..."
[ -f main.py ] || { echo "❌ ไม่เจอ main.py — cd ผิดโฟลเดอร์"; exit 1; }
node --check app.js && echo "✅ app.js OK"

echo ">> รัน Flask..."
nohup python3 main.py > backend.log 2>&1 &
sleep 3
curl -s http://localhost:8080/api/health && echo ""

echo ">> รัน tunnel..."
nohup cloudflared tunnel --url http://localhost:8080 --protocol http2 > cf.log 2>&1 &
echo $! > cf.pid

echo ">> รอ tunnel..."
for i in $(seq 1 20); do
  URL=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' cf.log | head -1)
  if [ -n "$URL" ]; then
    echo ""
    echo "✅ เปิดเว็บได้ที่: $URL"
    echo "⏳ รอ 10 วิก่อนเปิดครั้งแรก"
    exit 0
  fi
  sleep 1
done

echo "❌ ไม่ได้ลิงก์ — ดู cf.log:"
tail -20 cf.log
