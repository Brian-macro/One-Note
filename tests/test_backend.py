"""Unit & HTTP API tests for Study Infra Notes local-first SQLite backend."""
from __future__ import annotations

import io
import json
import tempfile
import threading
import unittest
import urllib.request
import zipfile
from pathlib import Path

from backend.db import NotesDatabase
from backend.server import create_server


class TestNotesBackend(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.data_dir = Path(self.tmp.name)
        self.server = create_server(port=0, host="127.0.0.1", data_dir=self.data_dir)
        self.port = self.server.server_address[1]
        self.base = f"http://127.0.0.1:{self.port}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.server.db.close()
        self.tmp.cleanup()

    def _req(self, method: str, path: str, body=None, content_type: str | None = None):
        data = None
        headers = {}
        if body is not None:
            if isinstance(body, (bytes, bytearray)):
                data = bytes(body)
                headers["Content-Type"] = content_type or "application/octet-stream"
            else:
                data = json.dumps(body).encode("utf-8")
                headers["Content-Type"] = "application/json"
        req = urllib.request.Request(self.base + path, data=data, headers=headers, method=method)
        with urllib.request.urlopen(req) as resp:
            raw = resp.read()
            ct = resp.headers.get("Content-Type", "")
            return resp.status, (json.loads(raw.decode("utf-8")) if "application/json" in ct else raw)

    def test_full_lifecycle_folders_notes_links_assets_and_exports(self) -> None:
        # 1. Health & empty bootstrap
        status, health = self._req("GET", "/api/health")
        self.assertEqual(status, 200)
        self.assertTrue(health["ok"])

        # 2. Nested folders CRUD
        _, root = self._req("POST", "/api/folders", {"name": "化学"})
        _, child = self._req("POST", "/api/folders", {"name": "原子", "parentId": root["id"]})
        self.assertEqual(child["parentId"], root["id"])

        # 3. Notes CRUD + automatic link extraction
        _, n2 = self._req("POST", "/api/notes", {"title": "势能面", "folderId": root["id"], "content": "<p>物理基础</p>"})
        link_html = f'<p>推导自<span class="k-link" data-target-id="{n2["id"]}">势能面</span>。</p>'
        _, n1 = self._req("POST", "/api/notes", {"title": "共价键", "folderId": child["id"], "content": link_html})

        _, graph = self._req("GET", "/api/graph")
        self.assertEqual(len(graph["nodes"]), 2)
        self.assertEqual(graph["edges"], [{"source": n1["id"], "target": n2["id"]}])

        # 4. Local image asset upload & retrieval (deduplicated by content hash)
        png_stub = b"\x89PNG\r\n\x1a\nFAKEPNGDATA12345"
        status, asset1 = self._req("POST", "/api/assets", body=png_stub, content_type="image/png")
        self.assertEqual(status, 201)
        status, asset2 = self._req("POST", "/api/assets", body=png_stub, content_type="image/png")
        self.assertEqual(asset1["filename"], asset2["filename"])
        status, fetched = self._req("GET", asset1["url"])
        self.assertEqual(status, 200)
        self.assertEqual(fetched, png_stub)

        # Attach asset + inline math + block math to note & update
        updated_html = (
            link_html
            + '<p>能量判据 <span class="math-inline" data-latex="\\Delta G &lt; 0">ΔG&lt;0</span>。</p>'
            + '<figure class="free-math" data-latex="G = H - TS"><div class="free-math-render"></div><figcaption class="free-math-caption">自由能公式</figcaption></figure>'
            + f'<figure class="free-figure"><img src="{asset1["url"]}" alt="图1"/><figcaption>图注</figcaption></figure>'
        )
        _, updated = self._req("PATCH", f"/api/notes/{n1['id']}", {"content": updated_html})
        self.assertIn(asset1["url"], updated["content"])

        # 5. Settings persistence
        _, saved_settings = self._req("PATCH", "/api/settings", {"theme": "dark", "layout": "split", "customBaseSize": 18})
        self.assertEqual(saved_settings["theme"], "dark")
        self.assertEqual(saved_settings["customBaseSize"], 18)

        # 6. Export Markdown Zip preserves nested folders, [[WikiLinks]], inline/block math, and assets/
        status, zbytes = self._req("GET", "/api/export/markdown.zip")
        self.assertEqual(status, 200)
        with zipfile.ZipFile(io.BytesIO(zbytes), "r") as zf:
            names = set(zf.namelist())
            self.assertIn("化学/原子/共价键.md", names)
            self.assertIn("化学/势能面.md", names)
            self.assertIn(f"assets/{asset1['filename']}", names)
            md = zf.read("化学/原子/共价键.md").decode("utf-8")
            self.assertIn("#化学 #原子", md)
            self.assertIn("[[势能面]]", md)
            self.assertIn("$\\Delta G < 0$", md)
            self.assertIn("$$\nG = H - TS\n$$", md)
            self.assertIn(f"assets/{asset1['filename']}", md)

        # 7. Export JSON
        status, exported = self._req("GET", "/api/export/json")
        self.assertEqual(status, 200)
        self.assertEqual(exported["schema"], "study-infra.notes.v2")
        self.assertEqual(len(exported["documents"]), 2)

        # 8. Delete folder moves its notes to fallback folder cleanly
        status, del_res = self._req("DELETE", f"/api/folders/{child['id']}")
        self.assertEqual(status, 200)
        self.assertEqual(del_res["fallbackFolderId"], root["id"])
        _, boot = self._req("GET", "/api/bootstrap")
        moved_n1 = [d for d in boot["notes"] if d["id"] == n1["id"]][0]
        self.assertEqual(moved_n1["folderId"], root["id"])

        # 9. Deleting all notes (including the very last note) and last folder succeeds cleanly
        status, _ = self._req("DELETE", f"/api/notes/{n1['id']}")
        self.assertEqual(status, 200)
        status, _ = self._req("DELETE", f"/api/notes/{n2['id']}")
        self.assertEqual(status, 200)
        status, del_root = self._req("DELETE", f"/api/folders/{root['id']}")
        self.assertEqual(status, 200)
        self.assertIsNone(del_root["fallbackFolderId"])
        _, boot_empty = self._req("GET", "/api/bootstrap")
        self.assertEqual(boot_empty["notes"], [])
        self.assertEqual(boot_empty["folders"], [])


if __name__ == "__main__":
    unittest.main()
