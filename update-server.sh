#!/usr/bin/env bash
# Run this ON THE SERVER (37.27.53.14), from the project root, after the latest
# code is present (see "GET THE CODE THERE FIRST" below).
#
#   bash update-server.sh
#
set -e
cd "$(dirname "$0")"

echo "==> 1/3  Building the frontend (Caddy serves apps/web/dist)"
cd apps/web
npm install
npm run build
cd ../..

echo "==> 2/3  Updating + restarting the backend on 127.0.0.1:8016"
cd apps/server
if [ ! -d .venv ]; then python3 -m venv .venv; fi
# shellcheck disable=SC1091
source .venv/bin/activate
pip install -q -r requirements.txt
pkill -f "uvicorn app.main" || true
sleep 1
nohup uvicorn app.main:app --host 127.0.0.1 --port 8016 > uvicorn.log 2>&1 &
cd ../..

sleep 3
echo "==> 3/3  Verifying the backend"
if curl -fs -X POST http://127.0.0.1:8016/api/warm >/dev/null; then
  echo "    OK: /api/warm responded 200"
else
  echo "    WARNING: /api/warm did not respond. Check apps/server/uvicorn.log and that .env has GROQ_API_KEY."
fi

echo ""
echo "Done. Backend on 127.0.0.1:8016, frontend built to apps/web/dist."
echo "Make sure Caddy is running:  sudo caddy run --config Caddyfile"
echo "Then hard-refresh https://interview-train.duckdns.org"
