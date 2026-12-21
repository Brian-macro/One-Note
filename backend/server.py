"""Study Infra Notes local HTTP server (stdlib only).

Run:  python3 notes_studio/backend/server.py --port 18766
"""
from __future__ import annotations

import argparse
import base64
import json
import mimetypes
import os
import re
import sys
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from backend.db import NotesDatabase  # type: ignore
else:
    from .db import NotesDatabase

STATIC_DIR = Path(__file__).resolve().parents[1] / "static"
MAX_BODY = 40 * 1024 * 1024

mimetypes.add_type("application/javascript; charset=utf-8", ".js")
mimetypes.add_type("text/css; charset=utf-8", ".css")
mimetypes.add_type("text/html; charset=utf-8", ".html")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("image/webp", ".webp")

DATA_URL_RE = re.compile(r"^data:([^;,]+);base64,(.+)$", re.DOTALL)


class NotesHandler(BaseHTTPRequestHandler):
    server_version = "StudyInfraNotes/1.0"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt: str, *args) -> None:
        if os.environ.get("NOTES_DEBUG"):
            super().log_message(fmt, *args)

    @property
    def db(self) -> NotesDatabase:
        return self.server.db  # type: ignore[attr-defined]

    def _send_bytes(self, data: bytes, content_type: str, status: int = 200, extra_headers: dict[str, str] | None = None) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def _send_json(self, obj, status: int = 200) -> None:
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self._send_bytes(body, "application/json; charset=utf-8", status=status)

    def _err(self, status: int, msg: str) -> None:
        self._send_json({"error": msg}, status=status)

    def _read_body(self, limit: int = MAX_BODY) -> bytes:
        n = int(self.headers.get("Content-Length") or 0)
        if n > limit:
            raise ValueError("request body too large")
        return self.rfile.read(n) if n > 0 else b""

    def _read_json(self) -> dict:
        raw = self._read_body()
        return json.loads(raw.decode("utf-8")) if raw else {}

    def do_HEAD(self) -> None:
        self._dispatch("GET")

    def do_GET(self) -> None:
        self._dispatch("GET")

    def do_POST(self) -> None:
        self._dispatch("POST")

    def do_PATCH(self) -> None:
        self._dispatch("PATCH")

    def do_DELETE(self) -> None:
        self._dispatch("DELETE")

    def _dispatch(self, method: str) -> None:
        try:
            parsed = urllib.parse.urlparse(self.path)
            path = urllib.parse.unquote(parsed.path)

            if path == "/api/health" and method == "GET":
                return self._send_json({"ok": True, "service": "one-note", "dataDir": str(self.db.data_dir)})

            if path == "/api/bootstrap" and method == "GET":
                return self._send_json(self.db.bootstrap())

            if path == "/api/seed" and method == "POST":
                body = self._read_json()
                return self._send_json(
                    self.db.seed_replace(
                        body.get("folders") or [],
                        body.get("notes") or body.get("documents") or [],
                        body.get("settings"),
                    )
                )

            if path == "/api/settings" and method == "PATCH":
                return self._send_json(self.db.patch_settings(self._read_json()))

            if path == "/api/graph" and method == "GET":
                return self._send_json(self.db.get_graph())

            # Folders
            if path == "/api/folders" and method == "POST":
                body = self._read_json()
                folder = self.db.create_folder(
                    body.get("name") or "新文件夹",
                    body.get("parentId"),
                    body.get("id"),
                )
                return self._send_json(folder, status=201)

            m = re.fullmatch(r"/api/folders/([^/]+)", path)
            if m:
                fid = m.group(1)
                if method == "PATCH":
                    updated = self.db.update_folder(fid, self._read_json())
                    return self._send_json(updated) if updated else self._err(404, "folder not found")
                if method == "DELETE":
                    res = self.db.delete_folder(fid)
                    return self._send_json(res) if res else self._err(404, "folder not found")

            # Notes
            if path == "/api/notes" and method == "POST":
                body = self._read_json()
                note = self.db.create_note(
                    body.get("title") or "无标题笔记",
                    body.get("folderId"),
                    body.get("content") or "<p><br></p>",
                    body.get("id"),
                )
                return self._send_json(note, status=201)

            m = re.fullmatch(r"/api/notes/([^/]+)", path)
            if m:
                nid = m.group(1)
                if method == "PATCH":
                    updated = self.db.update_note(nid, self._read_json())
                    return self._send_json(updated) if updated else self._err(404, "note not found")
                if method == "DELETE":
                    ok = self.db.delete_note(nid)
                    return self._send_json({"ok": True}) if ok else self._err(404, "note not found")

            # Local image assets
            if path == "/api/assets" and method == "POST":
                ctype = self.headers.get("Content-Type", "")
                if "application/json" in ctype:
                    body = self._read_json()
                    data_url = str(body.get("dataUrl") or "")
                    dm = DATA_URL_RE.match(data_url)
                    if not dm:
                        return self._err(400, "invalid dataUrl")
                    raw = base64.b64decode(dm.group(2))
                    saved = self.db.save_asset(raw, dm.group(1), str(body.get("filename") or ""))
                    return self._send_json(saved, status=201)
                raw = self._read_body()
                filename = urllib.parse.unquote(self.headers.get("X-Filename", ""))
                saved = self.db.save_asset(raw, ctype, filename)
                return self._send_json(saved, status=201)

            m = re.fullmatch(r"/assets/([^/]+)", path)
            if m and method == "GET":
                asset = self.db.asset_path(m.group(1))
                if not asset:
                    return self._err(404, "asset not found")
                mime = mimetypes.guess_type(asset.name)[0] or "application/octet-stream"
                return self._send_bytes(
                    asset.read_bytes(),
                    mime,
                    extra_headers={"Cache-Control": "public, max-age=31536000, immutable"},
                )

            # Exports
            if path == "/api/export/json" and method == "GET":
                payload = json.dumps(self.db.export_json_payload(), ensure_ascii=False, indent=2).encode("utf-8")
                return self._send_bytes(
                    payload,
                    "application/json; charset=utf-8",
                    extra_headers={"Content-Disposition": 'attachment; filename="study-infra-notes.json"'},
                )

            if path == "/api/export/markdown.zip" and method == "GET":
                zbytes = self.db.export_markdown_zip()
                return self._send_bytes(
                    zbytes,
                    "application/zip",
                    extra_headers={"Content-Disposition": 'attachment; filename="study-infra-notes-markdown.zip"'},
                )

            # Static UI files
            if method == "GET":
                rel = "index.html" if path in ("", "/", "/onenote") else path.lstrip("/")
                target = (STATIC_DIR / rel).resolve()
                if STATIC_DIR.resolve() not in target.parents and target != STATIC_DIR.resolve():
                    return self._err(403, "forbidden")
                if target.is_file():
                    mime = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
                    return self._send_bytes(target.read_bytes(), mime)

            return self._err(404, "not found")
        except ValueError as exc:
            return self._err(400, str(exc))
        except Exception as exc:
            return self._err(500, f"internal error: {exc}")


def create_server(port: int = 18766, host: str = "127.0.0.1", data_dir: Path | None = None) -> ThreadingHTTPServer:
    db = NotesDatabase(data_dir=data_dir)
    srv = ThreadingHTTPServer((host, port), NotesHandler)
    srv.daemon_threads = True
    srv.db = db  # type: ignore[attr-defined]
    return srv


def main() -> None:
    parser = argparse.ArgumentParser(description="Study Infra Notes local backend server")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=18766)
    parser.add_argument("--data-dir", default=None)
    args = parser.parse_args()

    data_dir = Path(args.data_dir) if args.data_dir else None
    srv = create_server(port=args.port, host=args.host, data_dir=data_dir)
    actual_port = srv.server_address[1]
    print(f"READY http://{args.host}:{actual_port}", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()
        srv.db.close()  # type: ignore[attr-defined]


if __name__ == "__main__":
    main()
