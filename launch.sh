#!/usr/bin/env bash
# One Note desktop launcher.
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
    --port) PORT="${2:-18766}"; PORT_EXPLICIT=1; shift ;;
    -h|--help) sed -n '2,3p' "$0"; exit 0 ;;
    *) ;;
  esac
  shift
done

DATA_DIR="${STUDY_NOTES_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/study-infra-notes}"
mkdir -p "$DATA_DIR"
SERVER_LOG="$DATA_DIR/server.log"

is_one_note_healthy() {
  local p="$1"
  python3 - "$p" <<'PY' 2>/dev/null
import json, sys, urllib.request
p = sys.argv[1]
try:
    with urllib.request.urlopen(f"http://127.0.0.1:{p}/api/health", timeout=0.6) as r:
        data = json.loads(r.read().decode("utf-8"))
        sys.exit(0 if data.get("ok") and data.get("service") == "one-note" else 1)
except Exception:
    sys.exit(1)
PY
}

URL=""
if [ "$PORT" != "0" ] && is_one_note_healthy "$PORT"; then
  URL="http://127.0.0.1:$PORT"
else
  # Prefer user-level systemd service on default port so the SQLite backend never dies mid-session
  if [ "$PORT_EXPLICIT" -eq 0 ] && [ "$PORT" = "18766" ] && command -v systemctl >/dev/null 2>&1; then
    if systemctl --user list-unit-files one-note.service >/dev/null 2>&1; then
      systemctl --user start one-note.service >/dev/null 2>&1 || true
      for _ in $(seq 1 40); do
        if is_one_note_healthy "$PORT"; then
          URL="http://127.0.0.1:$PORT"
          break
        fi
        sleep 0.1
      done
    fi
  fi

  if [ -z "$URL" ]; then
    if [ "$PORT_EXPLICIT" -eq 0 ] && [ "$PORT" != "0" ]; then
      if ! python3 -c "import socket,sys; s=socket.socket(); s.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1); s.bind(('127.0.0.1',int(sys.argv[1]))); s.close()" "$PORT" 2>/dev/null; then
        PORT=0
      fi
    fi

    BOOT_LOG="$(mktemp)"
    nohup python3 "$HERE/backend/server.py" --port "$PORT" </dev/null >"$BOOT_LOG" 2>>"$SERVER_LOG" &
    SRV=$!
    disown "$SRV" 2>/dev/null || true

    for _ in $(seq 1 60); do
      URL="$(grep -m1 '^READY ' "$BOOT_LOG" 2>/dev/null | awk '{print $2}')"
      [ -n "$URL" ] && break
      kill -0 "$SRV" 2>/dev/null || { echo "后端启动失败："; cat "$BOOT_LOG" "$SERVER_LOG" | tail -n 20; rm -f "$BOOT_LOG"; exit 1; }
      sleep 0.1
    done
    rm -f "$BOOT_LOG"
    [ -z "$URL" ] && { echo "后端启动超时"; exit 1; }
  fi
fi

START_URL="$URL/onenote"
echo "One Note → $START_URL"

case "$MODE" in
  gtk)
    python3 "$HERE/desktop_gtk.py" "$START_URL"
    ;;
  browser)
    xdg-open "$START_URL" >/dev/null 2>&1 &
    echo "已在默认浏览器打开（本地后台服务保持运行）。"
    ;;
  chrome)
    CHROME="$(command -v google-chrome || command -v google-chrome-stable || command -v chromium || command -v chromium-browser || true)"
    if [ -z "$CHROME" ]; then
      echo "未找到 Chrome/Chromium，改用 GTK 窗口"
      python3 "$HERE/desktop_gtk.py" "$START_URL"
    else
      CHROME_DESKTOP=one-note.desktop "$CHROME" --app="$START_URL" \
        --user-data-dir="$DATA_DIR/chrome-app-profile" \
        --class=chrome-127.0.0.1__onenote-Default --ozone-platform-hint=auto \
        --enable-features=UseOzonePlatform --no-first-run --no-default-browser-check
    fi
    ;;
esac
