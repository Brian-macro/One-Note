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
echo "已安装桌面启动器与图标：$APPS/one-note.desktop"
