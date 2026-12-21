"""SQLite WAL persistence & Markdown exporter for Study Infra Notes (stdlib only)."""
from __future__ import annotations

import hashlib
import html
import io
import json
import os
import re
import sqlite3
import threading
import time
import uuid
import zipfile
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

SCHEMA = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  parent_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
  sort_order INTEGER DEFAULT 0,
  is_open INTEGER DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '<p><br></p>',
  plain_text TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS links (
  source_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  snippet TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS kv (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_folders_parent ON folders(parent_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_notes_folder ON notes(folder_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_links_source ON links(source_id);
CREATE INDEX IF NOT EXISTS idx_links_target ON links(target_id);
"""

EXT_BY_MIME = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/webp": ".webp",
    "image/gif": ".gif",
    "image/svg+xml": ".svg",
}


def now_ms() -> int:
    return int(time.time() * 1000)


def default_data_dir() -> Path:
    env = os.environ.get("STUDY_NOTES_DATA_DIR")
    if env:
        return Path(env).expanduser()
    xdg = os.environ.get("XDG_DATA_HOME")
    base = Path(xdg).expanduser() if xdg else Path.home() / ".local" / "share"
    return base / "study-infra-notes"


class _LinkAndTextExtractor(HTMLParser):
    """Extract clean plain text and all inline `.k-link` references from note HTML."""

    BLOCK_TAGS = {"p", "h1", "h2", "h3", "h4", "li", "blockquote", "td", "th", "figcaption", "div"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.text_parts: list[str] = []
        self.links: list[dict[str, str]] = []
        self._block_buf: list[str] = []
        self._in_block = 0
        self._skip_depth = 0
        self._active_link: dict[str, str] | None = None
        self._block_links: list[dict[str, str]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag = tag.lower()
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        classes = attr_map.get("class", "").split()

        if self._skip_depth > 0:
            self._skip_depth += 1
            return

        if ("math-inline" in classes or "free-math-render" in classes) and tag in ("span", "div"):
            latex = attr_map.get("data-latex", "").strip()
            if latex:
                if self._in_block > 0:
                    self._block_buf.append(latex)
                else:
                    self.text_parts.append(latex)
            self._skip_depth = 1
            return

        if tag == "figure" and "free-math" in classes:
            latex = attr_map.get("data-latex", "").strip()
            if latex:
                self.text_parts.append(latex)

        if tag in self.BLOCK_TAGS:
            if self._in_block == 0:
                self._block_buf = []
                self._block_links = []
            self._in_block += 1
        if tag == "span":
            target_id = attr_map.get("data-target-id", "").strip()
            if "k-link" in classes and target_id:
                self._active_link = {"target_id": target_id, "label": "", "snippet": ""}

    def handle_endtag(self, tag: str) -> None:
        tag = tag.lower()
        if self._skip_depth > 0:
            self._skip_depth -= 1
            return
        if tag == "span" and self._active_link is not None:
            self._active_link["label"] = self._active_link["label"].strip()
            self._block_links.append(self._active_link)
            self._active_link = None
        if tag in self.BLOCK_TAGS and self._in_block > 0:
            self._in_block -= 1
            if self._in_block == 0:
                block_text = re.sub(r"\s+", " ", "".join(self._block_buf)).strip()
                snippet = block_text[:96] + ("…" if len(block_text) > 96 else "")
                for item in self._block_links:
                    item["snippet"] = snippet or item["label"]
                    self.links.append(item)
                if block_text:
                    self.text_parts.append(block_text)
                self._block_buf = []
                self._block_links = []

    def handle_data(self, data: str) -> None:
        if self._skip_depth > 0:
            return
        if self._in_block > 0:
            self._block_buf.append(data)
        else:
            s = data.strip()
            if s:
                self.text_parts.append(s)
        if self._active_link is not None:
            self._active_link["label"] += data


def parse_note_html(content: str, source_id: str) -> tuple[str, list[dict[str, str]]]:
    parser = _LinkAndTextExtractor()
    parser.feed(content or "")
    parser.close()
    plain = "\n".join(parser.text_parts).strip()
    links = [l for l in parser.links if l["target_id"] and l["target_id"] != source_id]
    return plain, links


def html_to_markdown(content: str, title_by_id: dict[str, str]) -> str:
    """Convert note HTML to clean portable Markdown (preserving [[WikiLinks]], tables, images)."""
    s = content or ""

    def repl_klink(m: re.Match[str]) -> str:
        tid = m.group(1)
        label = re.sub(r"<[^>]+>", "", m.group(2)).strip()
        target_title = title_by_id.get(tid, label)
        if not label or label == target_title:
            return f"[[{target_title}]]"
        return f"[[{target_title}|{label}]]"

    s = re.sub(
        r'<span[^>]*class="[^"]*\bk-link\b[^"]*"[^>]*data-target-id="([^"]+)"[^>]*>(.*?)</span>',
        repl_klink,
        s,
        flags=re.IGNORECASE | re.DOTALL,
    )

    def repl_block_math(m: re.Match[str]) -> str:
        block = m.group(0)
        latex_m = re.search(r'data-latex="([^"]*)"', block, re.IGNORECASE)
        cap_m = re.search(r"<figcaption[^>]*>(.*?)</figcaption>", block, re.IGNORECASE | re.DOTALL)
        latex = html.unescape(latex_m.group(1)).strip() if latex_m else ""
        cap = re.sub(r"<[^>]+>", "", cap_m.group(1)).strip() if cap_m else ""
        out = f"\n$$\n{latex}\n$$\n"
        if cap:
            out += f"*{cap}*\n"
        return out + "\n"

    s = re.sub(r'<figure[^>]*class="[^"]*\bfree-math\b[^"]*"[^>]*>.*?</figure>', repl_block_math, s, flags=re.IGNORECASE | re.DOTALL)

    def repl_inline_math(m: re.Match[str]) -> str:
        latex = html.unescape(m.group(1)).strip()
        return f"${latex}$"

    s = re.sub(
        r'<span[^>]*class="[^"]*\bmath-inline\b[^"]*"[^>]*data-latex="([^"]*)"[^>]*>.*?</span>',
        repl_inline_math,
        s,
        flags=re.IGNORECASE | re.DOTALL,
    )

    def repl_figure(m: re.Match[str]) -> str:
        block = m.group(0)
        src_m = re.search(r'<img[^>]*src="([^"]+)"', block, re.IGNORECASE)
        alt_m = re.search(r'<img[^>]*alt="([^"]*)"', block, re.IGNORECASE)
        cap_m = re.search(r"<figcaption[^>]*>(.*?)</figcaption>", block, re.IGNORECASE | re.DOTALL)
        src = src_m.group(1) if src_m else ""
        if src.startswith("/assets/"):
            src = "assets/" + src[len("/assets/") :]
        alt = (alt_m.group(1) if alt_m else "").strip()
        cap = re.sub(r"<[^>]+>", "", cap_m.group(1)).strip() if cap_m else ""
        out = f"\n![{alt}]({src})\n"
        if cap:
            out += f"*{cap}*\n"
        return out

    s = re.sub(r"<figure[^>]*>.*?</figure>", repl_figure, s, flags=re.IGNORECASE | re.DOTALL)

    def repl_table(m: re.Match[str]) -> str:
        tbl = m.group(0)
        rows = re.findall(r"<tr[^>]*>(.*?)</tr>", tbl, flags=re.IGNORECASE | re.DOTALL)
        md_rows: list[str] = []
        for idx, row in enumerate(rows):
            cells = re.findall(r"<(?:th|td)[^>]*>(.*?)</(?:th|td)>", row, flags=re.IGNORECASE | re.DOTALL)
            cleaned = [re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", c))).strip().replace("|", "\\|") for c in cells]
            if not cleaned:
                continue
            md_rows.append("| " + " | ".join(cleaned) + " |")
            if idx == 0:
                md_rows.append("| " + " | ".join(["---"] * len(cleaned)) + " |")
        return "\n" + "\n".join(md_rows) + "\n\n" if md_rows else ""

    s = re.sub(r"<table[^>]*>.*?</table>", repl_table, s, flags=re.IGNORECASE | re.DOTALL)
    s = re.sub(r"<h2[^>]*>(.*?)</h2>", lambda m: "\n## " + m.group(1).strip() + "\n\n", s, flags=re.IGNORECASE | re.DOTALL)
    s = re.sub(r"<h3[^>]*>(.*?)</h3>", lambda m: "\n### " + m.group(1).strip() + "\n\n", s, flags=re.IGNORECASE | re.DOTALL)
    s = re.sub(r"<blockquote[^>]*>(.*?)</blockquote>", lambda m: "\n> " + m.group(1).strip() + "\n\n", s, flags=re.IGNORECASE | re.DOTALL)
    s = re.sub(r"<li[^>]*>(.*?)</li>", lambda m: "- " + m.group(1).strip() + "\n", s, flags=re.IGNORECASE | re.DOTALL)
    s = re.sub(r"<(?:strong|b)[^>]*>(.*?)</(?:strong|b)>", r"**\1**", s, flags=re.IGNORECASE | re.DOTALL)
    s = re.sub(r"<(?:em|i)[^>]*>(.*?)</(?:em|i)>", r"*\1*", s, flags=re.IGNORECASE | re.DOTALL)
    s = re.sub(r"<mark[^>]*>(.*?)</mark>", r"==\1==", s, flags=re.IGNORECASE | re.DOTALL)
    s = re.sub(r"<br\s*/?>", "\n", s, flags=re.IGNORECASE)
    s = re.sub(r"</p>", "\n\n", s, flags=re.IGNORECASE)
    s = re.sub(r"<[^>]+>", "", s)
    s = html.unescape(s).replace("\u200b", "")
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip() + "\n"


def safe_filename(name: str) -> str:
    cleaned = re.sub(r'[\\/:*?"<>|]+', "_", (name or "未命名").strip())
    return cleaned[:80] or "未命名"


class NotesDatabase:
    def __init__(self, data_dir: Path | None = None) -> None:
        self.data_dir = (data_dir or default_data_dir()).expanduser().resolve()
        self.assets_dir = self.data_dir / "assets"
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.assets_dir.mkdir(parents=True, exist_ok=True)
        self.db_path = self.data_dir / "notes.db"
        self._lock = threading.RLock()
        self.conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        with self._lock:
            self.conn.execute("PRAGMA journal_mode = WAL;")
            self.conn.execute("PRAGMA synchronous = NORMAL;")
            self.conn.execute("PRAGMA foreign_keys = ON;")
            self.conn.executescript(SCHEMA)
            self.conn.commit()

    def close(self) -> None:
        with self._lock:
            self.conn.close()

    # ------------------------------------------------------------ serialization
    @staticmethod
    def _folder_dict(row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "name": row["name"],
            "parentId": row["parent_id"],
            "sortOrder": row["sort_order"],
            "open": bool(row["is_open"]),
            "createdAt": row["created_at"],
            "updatedAt": row["updated_at"],
        }

    @staticmethod
    def _note_dict(row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "folderId": row["folder_id"],
            "title": row["title"],
            "content": row["content"],
            "plainText": row["plain_text"],
            "createdAt": row["created_at"],
            "updatedAt": row["updated_at"],
        }

    def _sync_note_links(self, note_id: str, content: str) -> tuple[str, list[dict[str, str]]]:
        plain, links = parse_note_html(content, note_id)
        self.conn.execute("DELETE FROM links WHERE source_id = ?", (note_id,))
        if links:
            self.conn.executemany(
                "INSERT INTO links (source_id, target_id, label, snippet) VALUES (?, ?, ?, ?)",
                [(note_id, l["target_id"], l["label"], l["snippet"]) for l in links],
            )
        return plain, links

    # ------------------------------------------------------------ bootstrap / seed
    def bootstrap(self) -> dict[str, Any]:
        with self._lock:
            folders = [
                self._folder_dict(r)
                for r in self.conn.execute(
                    "SELECT * FROM folders ORDER BY sort_order ASC, created_at ASC"
                ).fetchall()
            ]
            notes = [
                self._note_dict(r)
                for r in self.conn.execute(
                    "SELECT * FROM notes ORDER BY updated_at DESC, created_at ASC"
                ).fetchall()
            ]
            settings = self.get_settings()
            return {
                "folders": folders,
                "notes": notes,
                "settings": settings,
                "dataDir": str(self.data_dir),
            }

    def seed_replace(self, folders: list[dict[str, Any]], notes: list[dict[str, Any]], settings: dict[str, Any] | None = None) -> dict[str, Any]:
        ts = now_ms()
        with self._lock:
            self.conn.execute("DELETE FROM links")
            self.conn.execute("DELETE FROM notes")
            self.conn.execute("DELETE FROM folders")

            # Insert parent folders before children to satisfy foreign keys
            remaining = list(folders)
            inserted: set[str] = set()
            order = 0
            while remaining:
                progressed = False
                next_rem = []
                for f in remaining:
                    pid = f.get("parentId")
                    if pid is None or pid in inserted:
                        self.conn.execute(
                            "INSERT INTO folders (id, name, parent_id, sort_order, is_open, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                            (
                                f["id"],
                                str(f.get("name") or "未命名文件夹").strip(),
                                pid,
                                int(f.get("sortOrder", order)),
                                1 if f.get("open", True) else 0,
                                int(f.get("createdAt") or ts),
                                int(f.get("updatedAt") or ts),
                            ),
                        )
                        inserted.add(f["id"])
                        order += 1
                        progressed = True
                    else:
                        next_rem.append(f)
                if not progressed:
                    for f in next_rem:
                        self.conn.execute(
                            "INSERT INTO folders (id, name, parent_id, sort_order, is_open, created_at, updated_at) VALUES (?, ?, NULL, ?, ?, ?, ?)",
                            (f["id"], str(f.get("name") or "未命名文件夹"), order, 1, ts, ts),
                        )
                        inserted.add(f["id"])
                        order += 1
                    break
                remaining = next_rem

            for n in notes:
                nid = n["id"]
                content = str(n.get("content") or "<p><br></p>")
                plain, _ = parse_note_html(content, nid)
                fid = n.get("folderId")
                if fid not in inserted:
                    fid = next(iter(inserted), None)
                self.conn.execute(
                    "INSERT INTO notes (id, folder_id, title, content, plain_text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    (
                        nid,
                        fid,
                        str(n.get("title") or "无标题笔记"),
                        content,
                        plain,
                        int(n.get("createdAt") or ts),
                        int(n.get("updatedAt") or ts),
                    ),
                )
                self._sync_note_links(nid, content)

            if settings is not None:
                self.conn.execute("DELETE FROM kv")
                for k, v in settings.items():
                    self.conn.execute(
                        "INSERT OR REPLACE INTO kv (key, value_json) VALUES (?, ?)",
                        (str(k), json.dumps(v, ensure_ascii=False)),
                    )

            self.conn.commit()
            return self.bootstrap()

    # ------------------------------------------------------------ settings
    def get_settings(self) -> dict[str, Any]:
        with self._lock:
            out: dict[str, Any] = {}
            for row in self.conn.execute("SELECT key, value_json FROM kv").fetchall():
                try:
                    out[row["key"]] = json.loads(row["value_json"])
                except json.JSONDecodeError:
                    out[row["key"]] = row["value_json"]
            return out

    def patch_settings(self, patch: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            for k, v in patch.items():
                self.conn.execute(
                    "INSERT OR REPLACE INTO kv (key, value_json) VALUES (?, ?)",
                    (str(k), json.dumps(v, ensure_ascii=False)),
                )
            self.conn.commit()
            return self.get_settings()

    # ------------------------------------------------------------ folders CRUD
    def create_folder(self, name: str, parent_id: str | None = None, folder_id: str | None = None) -> dict[str, Any]:
        ts = now_ms()
        fid = folder_id or f"f-{uuid.uuid4().hex[:10]}"
        clean_name = (name or "新文件夹").strip() or "新文件夹"
        with self._lock:
            if parent_id:
                parent = self.conn.execute("SELECT id FROM folders WHERE id = ?", (parent_id,)).fetchone()
                if not parent:
                    parent_id = None
                else:
                    self.conn.execute("UPDATE folders SET is_open = 1 WHERE id = ?", (parent_id,))
            max_ord = self.conn.execute("SELECT COALESCE(MAX(sort_order), -1) FROM folders").fetchone()[0]
            self.conn.execute(
                "INSERT INTO folders (id, name, parent_id, sort_order, is_open, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)",
                (fid, clean_name, parent_id, max_ord + 1, ts, ts),
            )
            self.conn.commit()
            row = self.conn.execute("SELECT * FROM folders WHERE id = ?", (fid,)).fetchone()
            return self._folder_dict(row)

    def update_folder(self, folder_id: str, patch: dict[str, Any]) -> dict[str, Any] | None:
        ts = now_ms()
        with self._lock:
            row = self.conn.execute("SELECT * FROM folders WHERE id = ?", (folder_id,)).fetchone()
            if not row:
                return None
            name = str(patch["name"]).strip() if "name" in patch and str(patch["name"]).strip() else row["name"]
            is_open = (1 if patch["open"] else 0) if "open" in patch else row["is_open"]
            parent_id = row["parent_id"]
            if "parentId" in patch:
                cand = patch["parentId"]
                if cand != folder_id and (cand is None or self.conn.execute("SELECT 1 FROM folders WHERE id = ?", (cand,)).fetchone()):
                    parent_id = cand
            self.conn.execute(
                "UPDATE folders SET name = ?, parent_id = ?, is_open = ?, updated_at = ? WHERE id = ?",
                (name, parent_id, is_open, ts, folder_id),
            )
            self.conn.commit()
            updated = self.conn.execute("SELECT * FROM folders WHERE id = ?", (folder_id,)).fetchone()
            return self._folder_dict(updated)

    def delete_folder(self, folder_id: str) -> dict[str, Any] | None:
        with self._lock:
            all_rows = self.conn.execute("SELECT id, parent_id FROM folders").fetchall()
            if not any(r["id"] == folder_id for r in all_rows):
                return None
            # Find all descendant folder IDs
            desc: set[str] = {folder_id}
            changed = True
            while changed:
                changed = False
                for r in all_rows:
                    if r["parent_id"] in desc and r["id"] not in desc:
                        desc.add(r["id"])
                        changed = True
            remaining = [r["id"] for r in all_rows if r["id"] not in desc]
            fallback_id = remaining[0] if remaining else None
            placeholders = ",".join("?" for _ in desc)
            self.conn.execute(
                f"UPDATE notes SET folder_id = ?, updated_at = ? WHERE folder_id IN ({placeholders})",
                [fallback_id, now_ms(), *desc],
            )
            self.conn.execute(
                f"DELETE FROM folders WHERE id IN ({placeholders})",
                list(desc),
            )
            self.conn.commit()
            return {"deleted": list(desc), "fallbackFolderId": fallback_id}

    # ------------------------------------------------------------ notes CRUD
    def create_note(self, title: str, folder_id: str | None = None, content: str = "<p><br></p>", note_id: str | None = None) -> dict[str, Any]:
        ts = now_ms()
        nid = note_id or f"n-{uuid.uuid4().hex[:10]}"
        clean_title = (title or "无标题笔记").strip() or "无标题笔记"
        with self._lock:
            fid = folder_id
            if not fid or not self.conn.execute("SELECT 1 FROM folders WHERE id = ?", (fid,)).fetchone():
                first = self.conn.execute("SELECT id FROM folders ORDER BY sort_order ASC LIMIT 1").fetchone()
                fid = first["id"] if first else self.create_folder("默认笔记")["id"]
            plain, _ = parse_note_html(content, nid)
            self.conn.execute(
                "INSERT INTO notes (id, folder_id, title, content, plain_text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (nid, fid, clean_title, content, plain, ts, ts),
            )
            self._sync_note_links(nid, content)
            self.conn.commit()
            row = self.conn.execute("SELECT * FROM notes WHERE id = ?", (nid,)).fetchone()
            return self._note_dict(row)

    def update_note(self, note_id: str, patch: dict[str, Any]) -> dict[str, Any] | None:
        ts = now_ms()
        with self._lock:
            row = self.conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
            if not row:
                # Upsert safely if PATCH races ahead of POST on a newly created note
                if "title" in patch or "content" in patch:
                    return self.create_note(
                        title=str(patch.get("title") or "无标题笔记"),
                        folder_id=patch.get("folderId"),
                        content=str(patch.get("content") or "<p><br></p>"),
                        note_id=note_id,
                    )
                return None
            title = str(patch["title"]) if "title" in patch else row["title"]
            folder_id = row["folder_id"]
            if "folderId" in patch and patch["folderId"]:
                if self.conn.execute("SELECT 1 FROM folders WHERE id = ?", (patch["folderId"],)).fetchone():
                    folder_id = patch["folderId"]
            content = str(patch["content"]) if "content" in patch else row["content"]
            plain = row["plain_text"]
            if "content" in patch:
                plain, _ = self._sync_note_links(note_id, content)
            self.conn.execute(
                "UPDATE notes SET folder_id = ?, title = ?, content = ?, plain_text = ?, updated_at = ? WHERE id = ?",
                (folder_id, title, content, plain, ts, note_id),
            )
            self.conn.commit()
            updated = self.conn.execute("SELECT * FROM notes WHERE id = ?", (note_id,)).fetchone()
            return self._note_dict(updated)

    def delete_note(self, note_id: str) -> bool:
        with self._lock:
            cur = self.conn.execute("DELETE FROM notes WHERE id = ?", (note_id,))
            self.conn.execute("DELETE FROM links WHERE target_id = ?", (note_id,))
            self.conn.commit()
            return cur.rowcount > 0

    # ------------------------------------------------------------ graph / links API
    def get_graph(self) -> dict[str, Any]:
        with self._lock:
            notes = self.conn.execute("SELECT id, folder_id, title FROM notes").fetchall()
            note_ids = {r["id"] for r in notes}
            links = self.conn.execute("SELECT source_id, target_id, label, snippet FROM links").fetchall()
            edges: list[dict[str, str]] = []
            seen: set[tuple[str, str]] = set()
            for l in links:
                if l["target_id"] not in note_ids:
                    continue
                pair = (l["source_id"], l["target_id"])
                if pair not in seen:
                    seen.add(pair)
                    edges.append({"source": l["source_id"], "target": l["target_id"]})
            return {
                "nodes": [{"id": r["id"], "folderId": r["folder_id"], "title": r["title"]} for r in notes],
                "edges": edges,
            }

    # ------------------------------------------------------------ assets
    def save_asset(self, raw: bytes, mime: str, original_name: str = "") -> dict[str, Any]:
        if not raw:
            raise ValueError("empty asset")
        ext = EXT_BY_MIME.get((mime or "").lower().split(";")[0].strip())
        if not ext and original_name:
            cand = Path(original_name).suffix.lower()
            if cand in EXT_BY_MIME.values():
                ext = cand
        if not ext:
            ext = ".png"
        digest = hashlib.sha256(raw).hexdigest()[:16]
        filename = f"{digest}{ext}"
        dest = self.assets_dir / filename
        if not dest.exists():
            dest.write_bytes(raw)
        return {"filename": filename, "url": f"/assets/{filename}", "size": len(raw)}

    def asset_path(self, filename: str) -> Path | None:
        if not filename or "/" in filename or "\\" in filename or ".." in filename:
            return None
        p = (self.assets_dir / filename).resolve()
        if p.parent != self.assets_dir or not p.is_file():
            return None
        return p

    # ------------------------------------------------------------ exports
    def export_json_payload(self) -> dict[str, Any]:
        data = self.bootstrap()
        return {
            "schema": "study-infra.notes.v2",
            "exportedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "folders": data["folders"],
            "documents": data["notes"],
            "settings": data["settings"],
        }

    def export_markdown_zip(self) -> bytes:
        data = self.bootstrap()
        folders_by_id = {f["id"]: f for f in data["folders"]}
        title_by_id = {n["id"]: n["title"] for n in data["notes"]}

        def folder_rel_parts(fid: str | None) -> list[str]:
            parts: list[str] = []
            seen: set[str] = set()
            cur = folders_by_id.get(fid) if fid else None
            while cur and cur["id"] not in seen:
                seen.add(cur["id"])
                parts.insert(0, safe_filename(cur["name"]))
                cur = folders_by_id.get(cur["parentId"]) if cur.get("parentId") else None
            return parts

        buf = io.BytesIO()
        used_paths: set[str] = set()
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for note in data["notes"]:
                parts = folder_rel_parts(note.get("folderId"))
                base = safe_filename(note.get("title") or "无标题笔记")
                rel = "/".join([*parts, f"{base}.md"])
                idx = 2
                while rel in used_paths:
                    rel = "/".join([*parts, f"{base}_{idx}.md"])
                    idx += 1
                used_paths.add(rel)

                tags = [f"#{p}" for p in parts]
                header = f"# {note.get('title') or '无标题笔记'}\n\n"
                if tags:
                    header += f"{' '.join(tags)}\n\n"
                md_body = html_to_markdown(note.get("content") or "", title_by_id)
                zf.writestr(rel, header + md_body)

            if self.assets_dir.is_dir():
                for asset_file in sorted(self.assets_dir.iterdir()):
                    if asset_file.is_file():
                        zf.write(asset_file, f"assets/{asset_file.name}")

        return buf.getvalue()
