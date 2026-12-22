<div align="center">

<img src="static/favicon.svg" width="76" height="76" alt="One Note Logo" />

# One Note

**Keep Obsidian's knowledge graph & bidirectional links — ditch the raw Markdown syntax.**

*Local-first, zero-dependency WYSIWYG knowledge writing app built with pure Python stdlib + SQLite WAL + vanilla JS (~15 MB RAM, zero Electron, zero npm).*

[![Live Demo](https://img.shields.io/badge/▶_Try_Live_Demo-GitHub_Pages-2563EB?style=for-the-badge)](https://brian-macro.github.io/One-Note/)
[![Release](https://img.shields.io/github/v/release/Brian-macro/One-Note?style=for-the-badge&color=16A34A)](https://github.com/Brian-macro/One-Note/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-F59E0B?style=for-the-badge)](LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/Brian-macro/One-Note/ci.yml?style=for-the-badge&label=Tests)](https://github.com/Brian-macro/One-Note/actions)

**English** · [简体中文](README_CN.md) · [Online Demo (No Install)](https://brian-macro.github.io/One-Note/)

</div>

---

![One Note Main Interface](docs/preview-main.png)

## Why One Note?

Many people love Obsidian's **networked thinking and force-directed knowledge graph**, yet hate writing prose as if it were source code: `[[Note Title|alias]]`, `![[img.png|300]]`, hand-typing ASCII table pipes `| --- |`, and staring at raw syntax tokens that break natural writing flow.

**One Note** gives you the **connected-thought power of Obsidian** inside a **calm, distraction-free, zero-syntax paper editor** — backed by a real local **SQLite WAL** database, offline **KaTeX** math, and a **15 MB** Python stdlib server with zero external dependencies.

| Feature | **One Note** | Obsidian | Notion | Logseq |
| :--- | :---: | :---: | :---: | :---: |
| **Zero-syntax natural prose (no raw `[[` / `\|` clutter)** | ✅ | ❌ Markdown source | ✅ Block-based | ❌ Outliner blocks |
| **Bidirectional links + multi-level hover penetration** | ✅ | ✅ | ⚠️ Basic | ✅ |
| **2× Retina force-directed graph (zero-twitch + anti-overlap labels)** | ✅ | ✅ | ❌ | ✅ |
| **Visual live-preview KaTeX math composer (inline + block)** | ✅ Offline | ⚠️ Raw LaTeX | ⚠️ Raw LaTeX | ⚠️ Raw LaTeX |
| **Drag-to-resize images & visual tables (no syntax)** | ✅ | ❌ Syntax width | ✅ | ❌ |
| **100% Local-first SQLite + Lossless Markdown `.zip` export** | ✅ | ✅ Local `.md` | ❌ Cloud | ✅ Local `.md` |
| **Runtime footprint** | **~15 MB (Zero deps)** | ~300+ MB (Electron) | Browser / Electron | ~300+ MB (Electron) |

---

## Key Highlights

- **Pure Natural-Language WYSIWYG Writing**: Paragraph hierarchy, inline & global font sizing, 6 typography presets, vivid study-note highlighter & pen colors (fluorescent yellow, annotation red, note blue, green, purple, orange), and wavy/double underlines.
- **Bidirectional Links & Multi-Level Hover Penetration**: Type `@`, press `Ctrl+K`, or select any phrase to link (or create a stub note on the fly). Hover a link to inspect the linked note in place — and keep clicking links *inside* the preview card with breadcrumb history. Clicking through shows a minimal top-left `← Back` navigation stack.
- **Dual-Mode Offline KaTeX Math Equations**:
  - **Inline math** inside paragraphs (type `$E=mc^2$` for instant in-place conversion, or `Ctrl+M`);
  - **Standalone block equations** between paragraphs (type `$$` or `Ctrl+Shift+M`) with captions & alignment capsule;
  - **Visual live-preview Math Composer** with 4 categorized symbol/template palettes (*Common*, *Calculus & Physics*, *Greek*, *Operators & Chemistry*), smart selection wrapping, bracket auto-pairing, and `Tab` jump-out.
- **Free Resizable Images & Visual Tables**: Paste (`Ctrl+V`), drag-and-drop, or pick local images (SHA-256 deduplicated into local `assets/`), drag handles to resize freely, toggle wrap alignment, and build tables with a visual grid picker + floating row/column controls.
- **Nested Folders with Auto-Derived Path Tags + Drag & Drop**: No manual tagging clutter — moving a note into `Chemistry / Atoms & Bonding` automatically assigns `#Chemistry / #Atoms & Bonding`, synced everywhere. Drag notes across folders, reorder inline, or nest folders directly in the sidebar.
- **4 Page Layouts & 3 Paper Themes**: Switch instantaneously between **Book**, **Wide**, **Symmetric Split View**, and **Focus** mode, across **Paper**, **Sepia**, and **Dark** themes.
- **2× Retina Zero-Twitch Knowledge Graph**:
  - Critically damped Verlet physics + strict topology-fingerprint diffing (typing never disturbs the graph);
  - 2-stage cartographic anti-overlap label placement (anisotropic label-footprint repulsion + 6-direction energy solver with hysteresis);
  - Zoom-aware vector dot-grid backdrop, live `⚙` force/display sliders, `#tag` nodes, and `▶` Timelapse growth replay.

<p align="center">
  <img src="docs/preview-math.png" alt="Live KaTeX Math Composer & Equations" width="49%" />
  <img src="docs/preview-split.png" alt="Symmetric Split View" width="49%" />
</p>

---

## 3-Second Quick Start (Zero Dependencies)

Only **Python 3.9+** is required — no `pip install`, no `npm`, no Electron build:

```bash
git clone https://github.com/Brian-macro/One-Note.git
cd One-Note
```

### Linux Desktop App (Recommended)

```bash
./launch.sh                  # Frameless desktop window (Chrome --app, Wayland/X11 native)
./launch.sh --gtk            # Pure native GTK3 + WebKit2 window (no Chrome needed)
./launch.sh --browser        # Open in default browser
./install_desktop_entry.sh   # Install app icon, launcher & systemd --user background service
```

### macOS / Windows / Cross-Platform

```bash
python3 backend/server.py --port 18766
# Open http://127.0.0.1:18766/ in your browser
```

> Or try the zero-install browser edition right now: **[https://brian-macro.github.io/One-Note/](https://brian-macro.github.io/One-Note/)** (stores data in browser `localStorage`; install locally for SQLite WAL + local `assets/` + Markdown `.zip` export).

---

## Local Data Sovereignty & Portable Export

All data lives cleanly on your own disk at `~/.local/share/study-infra-notes/` (override via `STUDY_NOTES_DATA_DIR`):

- `notes.db` — SQLite WAL database (nested folders, rich notes, auto-extracted bidirectional link index, settings)
- `assets/` — SHA-256 content-deduplicated local images

Export your entire vault at any time from the top-right **`Aa`** menu:
- **Export Markdown Folder (`.zip`)** — Real nested directories with standard `.md`, `[[WikiLinks]]`, `$...$` / `$$...$$` math, tables, and `assets/`
- **Export Full Backup (`.json`)**

---

## Architecture & REST API

```text
├── launch.sh                  # Linux desktop launcher (auto-reuses systemd/local backend)
├── desktop_gtk.py             # Native GTK3 + WebKit2 4.1 shell
├── install_desktop_entry.sh   # Installs icon, .desktop entry & systemd --user service
├── backend/
│   ├── db.py                  # SQLite WAL store, auto link indexer, Markdown Zip exporter
│   └── server.py              # Zero-dependency Python stdlib HTTP REST API
├── static/
│   ├── index.html / styles.css
│   ├── api.js                 # Local REST client with graceful localStorage fallback
│   ├── math_engine.js         # Offline KaTeX renderer & live-preview visual Math Composer
│   ├── editor_engine.js       # Zero-syntax WYSIWYG, free images, tables & math triggers
│   ├── graph_engine.js        # 2× Retina zero-twitch physics graph & anti-overlap labels
│   ├── app.js                 # State, drag-and-drop tree, bespoke in-app dialogs
│   └── vendor/katex/          # Bundled offline KaTeX 0.16.11 + fonts
└── tests/
    └── test_backend.py        # Full lifecycle unit & HTTP tests
```

Run the test suite:

```bash
python3 -m unittest discover -s tests -v
```

---

## License

Released under the [MIT License](LICENSE). Contributions, ideas, and PRs are welcome!
