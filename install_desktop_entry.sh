#!/usr/bin/env bash
# Install a GNOME / Linux desktop launcher entry for One Note (user-level, no sudo).
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
APPS="$DATA_HOME/applications"
ICONS="$DATA_HOME/icons/hicolor/scalable/apps"
mkdir -p "$APPS" "$ICONS"
chmod +x "$HERE/launch.sh" "$HERE/desktop_gtk.py"

if [ -f "$HERE/static/favicon.svg" ]; then
  cp -f "$HERE/static/favicon.svg" "$ICONS/one-note.svg"
fi

cat > "$APPS/one-note.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=One Note
Name[zh_CN]=One Note · 本地笔记与知识图谱
Comment=Local-first WYSIWYG notes with bidirectional links and Obsidian-style graph
Exec=$HERE/launch.sh
Icon=one-note
Terminal=false
Categories=Office;Education;Utility;
StartupWMClass=chrome-127.0.0.1__onenote-Default
EOF
rm -f "$APPS/study-infra-notes.desktop"
command -v update-desktop-database >/dev/null && update-desktop-database "$APPS" || true
command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -f -t "$DATA_HOME/icons/hicolor" >/dev/null 2>&1 || true

# Install user-level systemd service so local SQLite backend stays reliably alive
if command -v systemctl >/dev/null 2>&1 && systemctl --user status >/dev/null 2>&1; then
  SYSTEMD_USER="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
  mkdir -p "$SYSTEMD_USER"
  PY_BIN="$(command -v python3)"
  cat > "$SYSTEMD_USER/one-note.service" <<EOF
[Unit]
Description=One Note Local SQLite Backend
After=default.target

[Service]
Type=simple
ExecStart=$PY_BIN $HERE/backend/server.py --host 127.0.0.1 --port 18766
Restart=on-failure
RestartSec=1

[Install]
WantedBy=default.target
EOF
  systemctl --user daemon-reload || true
  systemctl --user enable --now one-note.service || true
  echo "已启用后台本地数据服务：one-note.service (127.0.0.1:18766)"
fi

echo "已安装桌面启动器与图标：$APPS/one-note.desktop"
