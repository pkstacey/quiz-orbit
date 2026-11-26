#!/usr/bin/env bash
set -e
QUIZ_PORT=8765
cd "$(dirname "$0")"
# Require a lecturer passcode, including when the app is exposed by a Cloudflare Tunnel.
# This is not written to a file and isn't a default shared password.
if [ -z "${HOST_PASSCODE:-}" ] && [ -t 0 ]; then
  read -r -s -p "Choose lecturer passcode (12+ characters): " HOST_PASSCODE
  echo
  export HOST_PASSCODE
fi
if [ "${#HOST_PASSCODE}" -lt 12 ]; then
  echo "ERROR: HOST_PASSCODE must contain at least 12 characters."
  exit 1
fi
# Refuse to start if another server already occupies our dedicated port 8765.
if command -v lsof >/dev/null 2>&1 && lsof -nP -iTCP:8765 -sTCP:LISTEN -t | grep -q .; then
  echo 'ERROR: Port 8765 is already occupied. Another Quiz Orbit server may already be running.'
  echo 'Stop the other server with Ctrl+C, then run this script again.'
  lsof -nP -iTCP:8765 -sTCP:LISTEN || true
  exit 1
fi
if [ ! -d .venv ]; then python3 -m venv .venv; fi
source .venv/bin/activate
python -m pip install -r requirements.txt
# On macOS, get the actual Wi-Fi address; Linux falls back to Python network detection.
if [ -z "${PUBLIC_BASE_URL:-}" ] && [ "$(uname)" = 'Darwin' ]; then
  WIFI_DEVICE=$(networksetup -listallhardwareports 2>/dev/null | awk '/Hardware Port: Wi-Fi|Hardware Port: AirPort/ {getline; print $2; exit}')
  for DEVICE in "$WIFI_DEVICE" en0 en1; do
    if [ -n "$DEVICE" ]; then
      IP=$(ipconfig getifaddr "$DEVICE" 2>/dev/null || true)
      if [ -n "$IP" ]; then
        export PUBLIC_BASE_URL="http://${IP}:${QUIZ_PORT}"
        break
      fi
    fi
  done
fi
printf '\nQUIZ ORBIT BUILD 1.0 · OPEN SOURCE — RUNNING ON PORT 8765 (separate from old port 8000)\nHost dashboard: http://localhost:8765/host\n'
python - <<'PY_LAN'
from app import PUBLIC_BASE_URL, detect_lan_ip
lan_ip = detect_lan_ip()
url = PUBLIC_BASE_URL or (f'http://{lan_ip}:8765' if lan_ip else '')
if url:
    print(f'Phone join address: {url}')
else:
    print('Phone join address unavailable. Set PUBLIC_BASE_URL=http://YOUR-MAC-IP:8765')
print('Use the Cloudflare HTTPS address for remote students. Press Ctrl+C to stop.\n')
PY_LAN
uvicorn app:app --host 0.0.0.0 --port "$QUIZ_PORT"
