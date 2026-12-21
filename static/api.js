/* ==========================================================================
   Study Infra Notes 本地 REST API 客户端
   - 连接本地 Python + SQLite WAL 后端（~/.local/share/study-infra-notes/）
   - 若直接双击 file:// 打开，自动降级为只用 localStorage，不报错
   ========================================================================== */

(function (global) {
  const isHttp = window.location.protocol === "http:" || window.location.protocol === "https:";

  async function req(method, path, body, extraOpts) {
    const opts = { method, headers: {}, ...(extraOpts || {}) };
    if (body !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(path, opts);
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        const j = await res.json();
        if (j && j.error) msg = j.error;
      } catch {}
      throw new Error(msg);
    }
    const ct = res.headers.get("Content-Type") || "";
    return ct.includes("application/json") ? res.json() : res;
  }

  const api = {
    enabled: false,

    async detect() {
      if (!isHttp) return false;
      try {
        const res = await req("GET", "/api/health");
        this.enabled = Boolean(res && res.ok);
      } catch {
        this.enabled = false;
      }
      return this.enabled;
    },

    bootstrap() {
      return req("GET", "/api/bootstrap");
    },

    seed(folders, notes, settings) {
      return req("POST", "/api/seed", { folders, notes, settings });
    },

    patchSettings(patch) {
      return req("PATCH", "/api/settings", patch);
    },

    createFolder(folder) {
      return req("POST", "/api/folders", folder);
    },

    updateFolder(id, patch) {
      return req("PATCH", `/api/folders/${encodeURIComponent(id)}`, patch);
    },

    deleteFolder(id) {
      return req("DELETE", `/api/folders/${encodeURIComponent(id)}`);
    },

    createNote(note) {
      return req("POST", "/api/notes", note);
    },

    updateNote(id, patch, extraOpts) {
      return req("PATCH", `/api/notes/${encodeURIComponent(id)}`, patch, extraOpts);
    },

    deleteNote(id) {
      return req("DELETE", `/api/notes/${encodeURIComponent(id)}`);
    },

    async uploadAssetFile(file) {
      const res = await fetch("/api/assets", {
        method: "POST",
        headers: {
          "Content-Type": file.type || "application/octet-stream",
          "X-Filename": encodeURIComponent(file.name || "image.png")
        },
        body: file
      });
      if (!res.ok) throw new Error(`Upload failed (${res.status})`);
      return res.json();
    }
  };

  global.NOTES_API = api;
})(window);
