#!/usr/bin/env bash
# Install a GNOME / Linux desktop launcher entry for Study Infra Notes (user-level, no sudo).
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APPS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$APPS"
chmod +x "$HERE/launch.sh" "$HERE/desktop_gtk.py"
cat > "$APPS/one-note.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=One Note
Name[zh_CN]=One Note · 本地笔记与知识图谱
Comment=Local-first WYSIWYG notes with bidirectional links and Obsidian-style graph
Exec=$HERE/launch.sh
Icon=accessories-text-editor
Terminal=false
Categories=Office;Education;Utility;
StartupWMClass=OneNoteLocal
EOF
rm -f "$APPS/study-infra-notes.desktop"
command -v update-desktop-database >/dev/null && update-desktop-database "$APPS" || true
echo "已安装桌面启动器：$APPS/one-note.desktop"
