#!/usr/bin/env bash
# Study Infra Notes desktop launcher.
#   ./launch.sh [--chrome | --gtk | --browser] [--port N]
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MODE=chrome
PORT="${STUDY_NOTES_PORT:-18766}"
PORT_EXPLICIT=0

while [ $# -gt 0 ]; do
  case "$1" in
    --gtk) MODE=gtk ;;
    --browser) MODE=browser ;;
    --chrome) MODE=chrome ;;
    --port) PORT="${2:-0}"; PORT_EXPLICIT=1; shift ;;
    -h|--help) sed -n '2,3p' "$0"; exit 0 ;;
    *) ;;
  esac
  shift
done

if [ "$PORT_EXPLICIT" -eq 0 ] && [ "$PORT" != "0" ]; then
  if ! python3 -c "import socket,sys; s=socket.socket(); s.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1); s.bind(('127.0.0.1',int(sys.argv[1]))); s.close()" "$PORT" 2>/dev/null; then
    PORT=0
  fi
fi

DATA_DIR="${STUDY_NOTES_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/study-infra-notes}"
mkdir -p "$DATA_DIR"
LOG="$(mktemp)"

python3 "$HERE/backend/server.py" --port "$PORT" >"$LOG" 2>&1 &
SRV=$!
cleanup() { kill "$SRV" 2>/dev/null; rm -f "$LOG"; }
trap cleanup EXIT INT TERM

URL=""
for _ in $(seq 1 60); do
  URL="$(grep -m1 '^READY ' "$LOG" 2>/dev/null | awk '{print $2}')"
  [ -n "$URL" ] && break
  kill -0 "$SRV" 2>/dev/null || { echo "后端启动失败："; cat "$LOG"; exit 1; }
  sleep 0.1
done
[ -z "$URL" ] && { echo "后端启动超时"; cat "$LOG"; exit 1; }

START_URL="$URL/onenote"
echo "One Note → $START_URL"

case "$MODE" in
  gtk)
    python3 "$HERE/desktop_gtk.py" "$START_URL"
    ;;
  browser)
    xdg-open "$START_URL" >/dev/null 2>&1 &
    echo "已在默认浏览器打开。按 Ctrl+C 结束服务。"
    wait "$SRV"
    ;;
  chrome)
    CHROME="$(command -v google-chrome || command -v google-chrome-stable || command -v chromium || command -v chromium-browser || true)"
    if [ -z "$CHROME" ]; then
      echo "未找到 Chrome/Chromium，改用 GTK 窗口"
      python3 "$HERE/desktop_gtk.py" "$START_URL"
    else
      T0=$(date +%s)
      CHROME_DESKTOP=one-note.desktop "$CHROME" --app="$START_URL" \
        --user-data-dir="$DATA_DIR/chrome-app-profile" \
        --class=chrome-127.0.0.1__onenote-Default --ozone-platform-hint=auto \
        --enable-features=UseOzonePlatform --no-first-run --no-default-browser-check
      if [ $(( $(date +%s) - T0 )) -lt 3 ]; then
        echo "窗口已交给现有 Chrome 实例，按 Ctrl+C 结束服务。"
        wait "$SRV"
      fi
    fi
    ;;
esac
