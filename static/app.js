/* ==========================================================================
   Study Infra Notes 主控制器
   - 纯净文本编辑器（无手绘画笔）
   - 多级嵌套文件夹树，笔记标签完全由文件夹层级自动派生（如 化学 / 原子与成键 → #化学 #原子与成键）
   - 局部/全局字号与 Aa 字体切换、文字颜色、文字划线、自由图片与表格
   - 拓扑防抖知识图谱同步
   ========================================================================== */

(function () {
  const STORAGE_KEY = "study_infra_notes_v2";
  const { PRESET_IMAGES, SEED_FOLDERS, SEED_DOCUMENTS } = window.NOTES_SEED;
  const api = window.NOTES_API;

  const THEMES = [
    { id: "paper", label: "纸白" },
    { id: "sepia", label: "暖纸" },
    { id: "dark", label: "深色" }
  ];

  const FONT_CHOICES = {
    sans: { label: "知乎黑体", css: '"Helvetica Neue", "PingFang SC", "Noto Sans CJK SC", "Source Han Sans SC", "Microsoft YaHei", sans-serif' },
    serif: { label: "思源宋体", css: '"Noto Serif CJK SC", "Source Han Serif SC", "Noto Serif SC", "Songti SC", Georgia, serif' },
    light: { label: "轻盈细黑", css: '"Noto Sans CJK SC DemiLight", "Noto Sans CJK SC Light", "PingFang SC", "Noto Sans CJK SC", sans-serif' },
    kai: { label: "手写楷体", css: '"Kaiti SC", "STKaiti", "KaiTi", "AR PL UKai CN", "Noto Serif CJK SC", serif' },
    ming: { label: "经典明体", css: '"AR PL UMing CN", "STFangsong", "FangSong", "Noto Serif CJK SC", serif' },
    mono: { label: "思源等宽", css: '"JetBrains Mono", "Noto Sans Mono CJK SC", "Noto Mono", ui-monospace, monospace' }
  };

  const TEXT_COLORS = [
    { name: "默认墨色", hex: "default", swatch: "transparent" },
    { name: "批注红", hex: "#E11D48", swatch: "#E11D48" },
    { name: "笔记蓝", hex: "#2563EB", swatch: "#2563EB" },
    { name: "重点绿", hex: "#16A34A", swatch: "#16A34A" },
    { name: "亮紫笔", hex: "#7C3AED", swatch: "#7C3AED" },
    { name: "亮橙笔", hex: "#EA580C", swatch: "#EA580C" }
  ];

  const BG_HIGHLIGHTS = [
    { name: "清除高亮", val: "clear", swatch: "transparent" },
    { name: "荧光黄（默认）", val: "#FFF066", swatch: "#FFF066" },
    { name: "荧光绿", val: "#B9F6CA", swatch: "#B9F6CA" },
    { name: "荧光粉", val: "#FFB8D9", swatch: "#FFB8D9" },
    { name: "荧光蓝", val: "#B3E5FC", swatch: "#B3E5FC" },
    { name: "荧光橙", val: "#FFD180", swatch: "#FFD180" }
  ];

  const state = {
    folders: [],
    docs: [],
    activeDocId: null,
    navHistory: [],
    refDocId: null,
    layout: "book",
    theme: "paper",
    font: "sans",
    size: "comfortable",
    customBaseSize: null,
    graphScope: "local",
    fullGraphFolderFilter: "all",
    graphSettings: {
      showTags: true,
      showArrows: false,
      colorByGroup: false,
      nodeSize: 1.0,
      lineWidth: 1.0,
      textFade: 0.45,
      centerForce: 0.42,
      repelForce: 0.65,
      linkForce: 0.55,
      linkDistance: 0.56
    },
    searchQuery: "",
    activeLinkEl: null,
    linkPickerContext: null,
    linkPickerActiveIdx: 0,
    previewStack: [],
    previewHoverTimer: null,
    previewCloseTimer: null,
    lastLinkSig: ""
  };

  let editor = null;
  let mathComposer = null;
  let miniGraph = null;
  let fullGraph = null;
  let saveTimer = null;
  let saveRetryTimer = null;
  let settingsTimer = null;
  let toastTimer = null;
  let pendingNoteSaveId = null;
  let dirtyNoteIds = new Set();
  const pendingCreates = new Map();
  let dragState = null;
  let dragAutoOpenTimer = null;
  let activeDialogCleanup = null;

  /* ---------------- 应用内精致弹窗系统（零浏览器原生弹窗） ---------------- */

  const DIALOG_ICONS = {
    folder: `<svg class="ti" viewBox="0 0 24 24"><path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/></svg>`,
    edit: `<svg class="ti" viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`,
    move: `<svg class="ti" viewBox="0 0 24 24"><path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M10 13h6M13.5 10.5L16 13l-2.5 2.5"/></svg>`,
    trash: `<svg class="ti" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>`,
    reset: `<svg class="ti" viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/></svg>`
  };

  function closeActiveDialog() {
    if (activeDialogCleanup) {
      const fn = activeDialogCleanup;
      activeDialogCleanup = null;
      fn(null);
    }
  }

  function isAppDialogOpen() {
    const bd = document.getElementById("app-dialog-backdrop");
    return Boolean(bd && !bd.hidden);
  }

  function openConfirmDialog({ title, desc = "", icon = "trash", confirmText = "确定", cancelText = "取消", danger = false }) {
    closeActiveDialog();
    return new Promise((resolve) => {
      const backdrop = document.getElementById("app-dialog-backdrop");
      const iconEl = document.getElementById("dlg-icon");
      const titleEl = document.getElementById("dlg-title");
      const descEl = document.getElementById("dlg-desc");
      const bodyEl = document.getElementById("dlg-body");
      const btnCancel = document.getElementById("dlg-cancel");
      const btnConfirm = document.getElementById("dlg-confirm");
      const btnClose = document.getElementById("dlg-close");

      iconEl.innerHTML = DIALOG_ICONS[icon] || DIALOG_ICONS.trash;
      iconEl.className = `dlg-icon${danger ? " danger" : ""}`;
      titleEl.textContent = title;
      descEl.textContent = desc;
      descEl.hidden = !desc;
      bodyEl.innerHTML = "";
      bodyEl.hidden = true;
      btnCancel.textContent = cancelText;
      btnConfirm.textContent = confirmText;
      btnConfirm.className = `dlg-btn ${danger ? "danger" : "primary"}`;
      btnConfirm.hidden = false;

      const finish = (val) => {
        backdrop.hidden = true;
        btnCancel.onclick = null;
        btnConfirm.onclick = null;
        btnClose.onclick = null;
        backdrop.onmousedown = null;
        document.removeEventListener("keydown", onKey, true);
        activeDialogCleanup = null;
        resolve(Boolean(val));
      };

      const onKey = (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          finish(false);
        } else if (e.key === "Enter" && !e.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          finish(true);
        }
      };

      activeDialogCleanup = () => finish(false);
      btnCancel.onclick = () => finish(false);
      btnClose.onclick = () => finish(false);
      btnConfirm.onclick = () => finish(true);
      backdrop.onmousedown = (e) => {
        if (e.target === backdrop) finish(false);
      };
      document.addEventListener("keydown", onKey, true);
      backdrop.hidden = false;
      setTimeout(() => btnConfirm.focus(), 10);
    });
  }

  function openInputDialog({ title, desc = "", icon = "folder", value = "", placeholder = "", confirmText = "确定", cancelText = "取消" }) {
    closeActiveDialog();
    return new Promise((resolve) => {
      const backdrop = document.getElementById("app-dialog-backdrop");
      const iconEl = document.getElementById("dlg-icon");
      const titleEl = document.getElementById("dlg-title");
      const descEl = document.getElementById("dlg-desc");
      const bodyEl = document.getElementById("dlg-body");
      const btnCancel = document.getElementById("dlg-cancel");
      const btnConfirm = document.getElementById("dlg-confirm");
      const btnClose = document.getElementById("dlg-close");

      iconEl.innerHTML = DIALOG_ICONS[icon] || DIALOG_ICONS.folder;
      iconEl.className = "dlg-icon";
      titleEl.textContent = title;
      descEl.textContent = desc;
      descEl.hidden = !desc;
      bodyEl.innerHTML = `<input id="dlg-input" class="dlg-input" type="text" autocomplete="off" />`;
      bodyEl.hidden = false;
      const input = document.getElementById("dlg-input");
      input.value = value || "";
      input.placeholder = placeholder || "";
      btnCancel.textContent = cancelText;
      btnConfirm.textContent = confirmText;
      btnConfirm.className = "dlg-btn primary";
      btnConfirm.hidden = false;

      const finish = (val) => {
        backdrop.hidden = true;
        btnCancel.onclick = null;
        btnConfirm.onclick = null;
        btnClose.onclick = null;
        backdrop.onmousedown = null;
        document.removeEventListener("keydown", onKey, true);
        activeDialogCleanup = null;
        resolve(val);
      };

      const submit = () => {
        const trimmed = input.value.trim();
        if (!trimmed) {
          input.focus();
          return;
        }
        finish(trimmed);
      };

      const onKey = (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          finish(null);
        } else if (e.key === "Enter" && !e.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          submit();
        }
      };

      activeDialogCleanup = () => finish(null);
      btnCancel.onclick = () => finish(null);
      btnClose.onclick = () => finish(null);
      btnConfirm.onclick = submit;
      backdrop.onmousedown = (e) => {
        if (e.target === backdrop) finish(null);
      };
      document.addEventListener("keydown", onKey, true);
      backdrop.hidden = false;
      setTimeout(() => {
        input.focus();
        input.select();
      }, 15);
    });
  }

  function openFolderPickerDialog({ title, desc = "", currentFolderId = null }) {
    closeActiveDialog();
    return new Promise((resolve) => {
      const backdrop = document.getElementById("app-dialog-backdrop");
      const iconEl = document.getElementById("dlg-icon");
      const titleEl = document.getElementById("dlg-title");
      const descEl = document.getElementById("dlg-desc");
      const bodyEl = document.getElementById("dlg-body");
      const btnCancel = document.getElementById("dlg-cancel");
      const btnConfirm = document.getElementById("dlg-confirm");
      const btnClose = document.getElementById("dlg-close");

      iconEl.innerHTML = DIALOG_ICONS.move;
      iconEl.className = "dlg-icon";
      titleEl.textContent = title;
      descEl.textContent = desc;
      descEl.hidden = !desc;

      // Flatten nested folders in tree order with depth
      const flat = [];
      const walk = (parentId, depth) => {
        for (const f of state.folders.filter((x) => (x.parentId || null) === parentId)) {
          flat.push({ folder: f, depth });
          walk(f.id, depth + 1);
        }
      };
      walk(null, 0);

      let selectedId = currentFolderId || (flat[0] ? flat[0].folder.id : null);
      bodyEl.innerHTML = `<div class="dlg-folder-list">${
        flat
          .map(({ folder, depth }) => {
            const isCur = folder.id === currentFolderId;
            const isSel = folder.id === selectedId;
            return `
              <button type="button" class="dlg-folder-item ${isSel ? "selected" : ""}" data-pick-folder="${folder.id}" style="padding-left:${10 + depth * 18}px">
                <svg class="ti xs" viewBox="0 0 24 24"><path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/></svg>
                <span class="dlg-folder-item-name">${escapeHtml(folder.name)}</span>
                ${isCur ? `<span class="dlg-folder-badge">当前</span>` : ""}
              </button>
            `;
          })
          .join("") || `<div class="empty-note">暂无可用文件夹</div>`
      }</div>`;
      bodyEl.hidden = false;
      btnCancel.textContent = "取消";
      btnConfirm.textContent = "移动到这里";
      btnConfirm.className = "dlg-btn primary";
      btnConfirm.hidden = flat.length === 0;

      const finish = (val) => {
        backdrop.hidden = true;
        btnCancel.onclick = null;
        btnConfirm.onclick = null;
        btnClose.onclick = null;
        backdrop.onmousedown = null;
        document.removeEventListener("keydown", onKey, true);
        activeDialogCleanup = null;
        resolve(val);
      };

      const onKey = (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          finish(null);
        } else if (e.key === "Enter" && !e.isComposing && selectedId) {
          e.preventDefault();
          e.stopPropagation();
          finish(selectedId);
        }
      };

      bodyEl.querySelectorAll("[data-pick-folder]").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedId = btn.dataset.pickFolder;
          bodyEl.querySelectorAll("[data-pick-folder]").forEach((b) => b.classList.toggle("selected", b === btn));
        });
        btn.addEventListener("dblclick", () => finish(btn.dataset.pickFolder));
      });

      activeDialogCleanup = () => finish(null);
      btnCancel.onclick = () => finish(null);
      btnClose.onclick = () => finish(null);
      btnConfirm.onclick = () => finish(selectedId);
      backdrop.onmousedown = (e) => {
        if (e.target === backdrop) finish(null);
      };
      document.addEventListener("keydown", onKey, true);
      backdrop.hidden = false;
    });
  }

  /* ---------------- 文件夹层级路径与自动标签派生 ---------------- */

  function getFolderPath(folderId) {
    const byId = new Map(state.folders.map((f) => [f.id, f]));
    const path = [];
    const seen = new Set();
    let cur = byId.get(folderId);
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      path.unshift(cur);
      cur = cur.parentId ? byId.get(cur.parentId) : null;
    }
    return path;
  }

  function getDocDerivedTags(doc) {
    return getFolderPath(doc.folderId).map((f) => f.name);
  }

  function getRootFolder(folderId) {
    const path = getFolderPath(folderId);
    return path[0] || state.folders[0] || null;
  }

  function getDescendantFolderIds(rootId) {
    const result = new Set([rootId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const f of state.folders) {
        if (f.parentId && result.has(f.parentId) && !result.has(f.id)) {
          result.add(f.id);
          changed = true;
        }
      }
    }
    return result;
  }

  /* ---------------- 本地 SQLite + localStorage 持久化 ---------------- */

  function currentSettingsSnapshot() {
    return {
      initialized: true,
      activeDocId: state.activeDocId,
      refDocId: state.refDocId,
      layout: state.layout,
      theme: state.theme,
      font: state.font,
      size: state.size,
      customBaseSize: state.customBaseSize || null
    };
  }

  function applySettingsFromObj(s) {
    if (!s || typeof s !== "object") return;
    if (s.activeDocId) state.activeDocId = s.activeDocId;
    if (s.refDocId) state.refDocId = s.refDocId;
    if (s.layout) state.layout = s.layout;
    if (s.theme) state.theme = s.theme;
    if (s.font) state.font = s.font;
    if (s.size) state.size = s.size;
    state.customBaseSize = s.customBaseSize || null;
  }

  async function loadState() {
    const hasBackend = await api.detect();
    if (hasBackend) {
      try {
        let data = await api.bootstrap();
        const isFreshDb =
          (!data.folders || data.folders.length === 0) &&
          (!data.notes || data.notes.length === 0) &&
          !(data.settings && data.settings.initialized);
        if (isFreshDb) {
          const defaultSettings = {
            initialized: true,
            activeDocId: SEED_DOCUMENTS[0].id,
            refDocId: SEED_DOCUMENTS[2] ? SEED_DOCUMENTS[2].id : SEED_DOCUMENTS[0].id,
            layout: "book",
            theme: "paper",
            font: "sans",
            size: "comfortable",
            customBaseSize: null
          };
          data = await api.seed(SEED_FOLDERS, SEED_DOCUMENTS, defaultSettings);
        }
        state.folders = data.folders || [];
        state.docs = data.notes || [];
        applySettingsFromObj(data.settings);
        if (state.docs.length > 0 && !state.docs.some((d) => d.id === state.activeDocId)) {
          state.activeDocId = state.docs[0].id;
        } else if (state.docs.length === 0) {
          state.activeDocId = null;
        }
        if (!(data.settings && data.settings.initialized)) {
          api.patchSettings({ initialized: true }).catch(() => {});
        }
        const ind = document.getElementById("save-indicator");
        if (ind) ind.title = `SQLite 本地库：${data.dataDir}`;
        return;
      } catch (err) {
        console.warn("SQLite bootstrap failed, falling back to localStorage:", err);
        api.enabled = false;
      }
    }

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.docs) && Array.isArray(parsed.folders) && (parsed.docs.length > 0 || parsed.initialized)) {
          state.folders = parsed.folders;
          state.docs = parsed.docs;
          applySettingsFromObj(parsed);
          if (state.docs.length === 0) state.activeDocId = null;
          return;
        }
      }
    } catch (err) {
      console.warn("State restore warning:", err);
    }
    state.folders = JSON.parse(JSON.stringify(SEED_FOLDERS));
    state.docs = JSON.parse(JSON.stringify(SEED_DOCUMENTS));
    state.activeDocId = state.docs[0].id;
    state.refDocId = state.docs[2] ? state.docs[2].id : state.docs[0].id;
    const ind = document.getElementById("save-indicator");
    if (ind) {
      ind.textContent = "在线体验版";
      ind.title = "浏览器本地缓存模式 · 下载本地版可启用 SQLite WAL 与 Markdown Zip 导出";
    }
  }

  function persistLocalMirror(forceBackup = false) {
    if (api.enabled && !forceBackup) return;
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          folders: state.folders,
          docs: state.docs,
          ...currentSettingsSnapshot()
        })
      );
    } catch (err) {
      console.warn("Storage quota warning:", err);
    }
  }

  function persistState() {
    persistLocalMirror();
    if (api.enabled) {
      clearTimeout(settingsTimer);
      settingsTimer = setTimeout(() => {
        api.patchSettings(currentSettingsSnapshot()).catch((e) => console.warn("Settings sync error:", e));
      }, 150);
    }
  }

  function flushPendingNoteSave() {
    if (!pendingNoteSaveId && dirtyNoteIds.size === 0) return;
    clearTimeout(saveTimer);
    clearTimeout(saveRetryTimer);
    if (pendingNoteSaveId) dirtyNoteIds.add(pendingNoteSaveId);
    pendingNoteSaveId = null;
    const ids = Array.from(dirtyNoteIds);
    dirtyNoteIds.clear();
    for (const id of ids) {
      const doc = state.docs.find((d) => d.id === id);
      if (!doc) continue;
      if (api.enabled) {
        api
          .updateNote(doc.id, { title: doc.title, content: doc.content, folderId: doc.folderId }, { keepalive: true })
          .catch((e) => {
            console.warn("Note flush error:", e);
            dirtyNoteIds.add(doc.id);
            persistLocalMirror(true);
          });
      } else {
        persistLocalMirror();
      }
    }
  }

  async function saveDirtyNotesNow(retryCount = 0) {
    const ind = document.getElementById("save-indicator");
    const ids = Array.from(dirtyNoteIds);
    if (ids.length === 0) {
      if (ind) ind.textContent = "已保存";
      return;
    }
    let failed = false;
    for (const id of ids) {
      const doc = state.docs.find((d) => d.id === id);
      if (!doc) {
        dirtyNoteIds.delete(id);
        continue;
      }
      if (api.enabled) {
        try {
          if (pendingCreates.has(id)) {
            await pendingCreates.get(id).catch(() => {});
          }
          await api.updateNote(doc.id, { title: doc.title, content: doc.content, folderId: doc.folderId });
          dirtyNoteIds.delete(id);
        } catch (err) {
          console.warn("SQLite save error:", err);
          failed = true;
          persistLocalMirror(true);
        }
      } else {
        persistLocalMirror();
        dirtyNoteIds.delete(id);
      }
    }
    if (failed) {
      if (ind) {
        ind.textContent = "本地服务断开，正在重连…";
        ind.title = "草稿已暂存在浏览器缓存，恢复连接后自动写入 SQLite";
      }
      clearTimeout(saveRetryTimer);
      const delay = Math.min(5000, 1000 * Math.pow(1.6, retryCount));
      saveRetryTimer = setTimeout(() => saveDirtyNotesNow(retryCount + 1), delay);
    } else if (ind) {
      ind.textContent = "已保存";
    }
  }

  function scheduleSave(docId) {
    const ind = document.getElementById("save-indicator");
    if (ind) ind.textContent = "保存中…";
    const targetId = docId || state.activeDocId;
    if (!targetId) return;
    pendingNoteSaveId = targetId;
    dirtyNoteIds.add(targetId);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      pendingNoteSaveId = null;
      saveDirtyNotesNow(0);
    }, 260);
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2000);
  }

  /* ---------------- 知识图谱解析 ---------------- */

  function stripHtml(html) {
    const div = document.createElement("div");
    div.innerHTML = html || "";
    return (div.textContent || "").replace(/\s+/g, " ").trim();
  }

  function extractOutgoingLinks(doc) {
    const div = document.createElement("div");
    div.innerHTML = doc.content || "";
    const links = [];
    div.querySelectorAll(".k-link[data-target-id]").forEach((el) => {
      const targetId = el.getAttribute("data-target-id");
      if (!targetId || targetId === doc.id) return;
      const block = el.closest("p, li, blockquote, td, th, h2, h3") || el.parentElement;
      const snippet = block ? (block.textContent || "").replace(/\s+/g, " ").trim() : el.textContent;
      links.push({
        targetId,
        label: el.textContent.trim(),
        snippet: snippet.length > 92 ? snippet.slice(0, 92) + "…" : snippet
      });
    });
    return links;
  }

  function buildGraphData() {
    const rootFolders = state.folders.filter((f) => !f.parentId);
    const rootIdxMap = new Map(rootFolders.map((f, i) => [f.id, i]));
    const docById = new Map(state.docs.map((d) => [d.id, d]));
    const edges = [];
    const edgeSet = new Set();
    const degreeMap = new Map(state.docs.map((d) => [d.id, 0]));
    const backlinksByDoc = new Map(state.docs.map((d) => [d.id, []]));
    const outlinksByDoc = new Map(state.docs.map((d) => [d.id, []]));

    for (const doc of state.docs) {
      const outs = extractOutgoingLinks(doc);
      outlinksByDoc.set(doc.id, outs);
      for (const link of outs) {
        if (!docById.has(link.targetId)) continue;
        backlinksByDoc.get(link.targetId).push({
          sourceId: doc.id,
          label: link.label,
          snippet: link.snippet
        });
        const key = `${doc.id}->${link.targetId}`;
        if (!edgeSet.has(key)) {
          edgeSet.add(key);
          edges.push({ source: doc.id, target: link.targetId });
          degreeMap.set(doc.id, (degreeMap.get(doc.id) || 0) + 1);
          degreeMap.set(link.targetId, (degreeMap.get(link.targetId) || 0) + 1);
        }
      }
    }

    const nodes = state.docs.map((doc) => {
      const path = getFolderPath(doc.folderId);
      const root = path[0];
      const plain = stripHtml(doc.content);
      return {
        id: doc.id,
        kind: "doc",
        title: doc.title || "无标题笔记",
        folderId: doc.folderId,
        rootFolderId: root ? root.id : null,
        folderName: path.map((f) => f.name).join(" / ") || "未分类",
        groupIndex: root ? (rootIdxMap.get(root.id) || 0) : 0,
        degree: degreeMap.get(doc.id) || 0,
        excerpt: plain.length > 56 ? plain.slice(0, 56) + "…" : plain
      };
    });

    // 开启“显示 #标签节点”时，将文件夹派生标签（如 #化学、#原子与成键）作为标签节点接入图谱
    if (state.graphSettings.showTags) {
      const tagMap = new Map();
      for (const doc of state.docs) {
        for (const tag of getDocDerivedTags(doc)) {
          if (!tagMap.has(tag)) tagMap.set(tag, []);
          tagMap.get(tag).push(doc.id);
        }
      }
      for (const [tag, docIds] of tagMap.entries()) {
        const tagNodeId = `tag:${tag}`;
        nodes.push({
          id: tagNodeId,
          kind: "tag",
          tagName: tag,
          title: `#${tag}`,
          folderId: null,
          rootFolderId: null,
          folderName: "路径标签",
          degree: docIds.length,
          excerpt: ""
        });
        for (const docId of docIds) {
          edges.push({ source: docId, target: tagNodeId });
        }
      }
    }

    return { nodes, edges, backlinksByDoc, outlinksByDoc };
  }

  function getActiveDoc() {
    return state.docs.find((d) => d.id === state.activeDocId) || state.docs[0];
  }

  /* ---------------- 左侧多级嵌套文件夹 + 笔记树 ---------------- */

  function countDocsInFolderTree(folderId) {
    const ids = getDescendantFolderIds(folderId);
    return state.docs.filter((d) => ids.has(d.folderId)).length;
  }

  function renderFolderBranch(parentId, q) {
    const childrenFolders = state.folders.filter((f) => (f.parentId || null) === parentId);
    let html = "";

    for (const folder of childrenFolders) {
      const subFoldersHtml = renderFolderBranch(folder.id, q);
      const directDocs = state.docs.filter((doc) => {
        if (doc.folderId !== folder.id) return false;
        if (!q) return true;
        const derivedTags = getDocDerivedTags(doc);
        return (
          (doc.title || "").toLowerCase().includes(q) ||
          derivedTags.some((t) => t.toLowerCase().includes(q)) ||
          stripHtml(doc.content).toLowerCase().includes(q)
        );
      });

      if (q && directDocs.length === 0 && !subFoldersHtml) continue;

      const notesHtml = directDocs
        .map((doc) => {
          const active = doc.id === state.activeDocId ? "active" : "";
          return `
            <div class="note-row ${active}" data-doc-id="${doc.id}" draggable="true">
              <svg class="ti xs note-row-ico" viewBox="0 0 24 24"><path d="M6 4h8l4 4v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/><polyline points="14 4 14 8 18 8"/></svg>
              <span class="note-row-title">${escapeHtml(doc.title || "无标题笔记")}</span>
              <span class="row-actions">
                <button class="micro-btn" data-move-doc="${doc.id}" title="移动到其他文件夹（自动更新路径标签）">↦</button>
                <button class="micro-btn" data-open-split="${doc.id}" title="在右侧分栏对照">◫</button>
                <button class="micro-btn danger" data-del-doc="${doc.id}" title="删除笔记">✕</button>
              </span>
            </div>
          `;
        })
        .join("");

      const totalCount = countDocsInFolderTree(folder.id);
      const isOpen = folder.open || Boolean(q);
      html += `
        <div class="folder-block ${isOpen ? "" : "closed"}" data-folder-id="${folder.id}">
          <div class="folder-row" data-toggle-folder="${folder.id}" draggable="true">
            <svg class="ti folder-chev" viewBox="0 0 24 24"><polyline points="7 10 12 15 17 10"/></svg>
            <span class="folder-name">${escapeHtml(folder.name)}</span>
            <span class="folder-count">${totalCount}</span>
            <span class="row-actions">
              <button class="micro-btn" data-add-in-folder="${folder.id}" title="在此文件夹新建笔记">+</button>
              <button class="micro-btn" data-add-subfolder="${folder.id}" title="新建子文件夹">
                <svg class="ti xs" viewBox="0 0 24 24"><path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/></svg>
              </button>
              <button class="micro-btn" data-rename-folder="${folder.id}" title="重命名文件夹">✎</button>
              <button class="micro-btn danger" data-del-folder="${folder.id}" title="删除文件夹">✕</button>
            </span>
          </div>
          <div class="folder-children">
            ${subFoldersHtml}
            ${notesHtml || (!subFoldersHtml ? `<div class="empty-note" style="padding:5px 8px;text-align:left">空文件夹</div>` : "")}
          </div>
        </div>
      `;
    }
    return html;
  }

  function renderFileTree() {
    const treeEl = document.getElementById("file-tree");
    const q = state.searchQuery.trim().toLowerCase();
    const graphData = buildGraphData();
    const treeHtml = renderFolderBranch(null, q);
    const folderIds = new Set(state.folders.map((f) => f.id));
    const orphanDocs = state.docs.filter((doc) => {
      if (doc.folderId && folderIds.has(doc.folderId)) return false;
      if (!q) return true;
      return (doc.title || "").toLowerCase().includes(q) || stripHtml(doc.content).toLowerCase().includes(q);
    });
    const orphanHtml = orphanDocs
      .map((doc) => {
        const active = doc.id === state.activeDocId ? "active" : "";
        return `
          <div class="note-row ${active}" data-doc-id="${doc.id}" draggable="true">
            <svg class="ti xs note-row-ico" viewBox="0 0 24 24"><path d="M6 4h8l4 4v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/><polyline points="14 4 14 8 18 8"/></svg>
            <span class="note-row-title">${escapeHtml(doc.title || "无标题笔记")}</span>
            <span class="row-actions">
              <button class="micro-btn" data-move-doc="${doc.id}" title="移动到其他文件夹（自动更新路径标签）">↦</button>
              <button class="micro-btn" data-open-split="${doc.id}" title="在右侧分栏对照">◫</button>
              <button class="micro-btn danger" data-del-doc="${doc.id}" title="删除笔记">✕</button>
            </span>
          </div>
        `;
      })
      .join("");

    const rootDropHtml = `<div id="tree-root-dropzone" class="tree-root-dropzone" hidden>↑ 拖放到此处移至顶层目录</div>`;
    const combined = treeHtml + orphanHtml;
    treeEl.innerHTML = combined ? `${rootDropHtml}${combined}` : `<div class="empty-note">${q ? "未找到匹配的笔记" : "暂无文件夹，点击上方新建"}</div>`;
    document.getElementById("stats-summary").textContent = `${state.docs.length} 笔记 · ${graphData.edges.length} 连接`;

    treeEl.querySelectorAll("[data-toggle-folder]").forEach((row) => {
      row.addEventListener("click", (e) => {
        const addBtn = e.target.closest("[data-add-in-folder]");
        if (addBtn) {
          e.stopPropagation();
          createDocument("无标题笔记", addBtn.dataset.addInFolder, true);
          return;
        }
        const subBtn = e.target.closest("[data-add-subfolder]");
        if (subBtn) {
          e.stopPropagation();
          createFolder(subBtn.dataset.addSubfolder);
          return;
        }
        const renameBtn = e.target.closest("[data-rename-folder]");
        if (renameBtn) {
          e.stopPropagation();
          renameFolder(renameBtn.dataset.renameFolder);
          return;
        }
        const delBtn = e.target.closest("[data-del-folder]");
        if (delBtn) {
          e.stopPropagation();
          deleteFolder(delBtn.dataset.delFolder);
          return;
        }
        const f = state.folders.find((x) => x.id === row.dataset.toggleFolder);
        if (f) {
          f.open = !f.open;
          if (api.enabled) api.updateFolder(f.id, { open: f.open }).catch(() => {});
          else persistLocalMirror();
          renderFileTree();
        }
      });
    });

    treeEl.querySelectorAll(".note-row").forEach((row) => {
      row.addEventListener("click", (e) => {
        const moveBtn = e.target.closest("[data-move-doc]");
        if (moveBtn) {
          e.stopPropagation();
          moveDocumentDialog(moveBtn.dataset.moveDoc);
          return;
        }
        const splitBtn = e.target.closest("[data-open-split]");
        if (splitBtn) {
          e.stopPropagation();
          openInSplitView(splitBtn.dataset.openSplit);
          return;
        }
        const delBtn = e.target.closest("[data-del-doc]");
        if (delBtn) {
          e.stopPropagation();
          deleteDocument(delBtn.dataset.delDoc);
          return;
        }
        openDocument(row.dataset.docId, { clearHistory: true });
      });
    });

    bindFileTreeDragAndDrop(treeEl);
  }

  function clearTreeDragVisuals(treeEl) {
    clearTimeout(dragAutoOpenTimer);
    dragAutoOpenTimer = null;
    if (!treeEl) return;
    treeEl.querySelectorAll(".drop-target, .drop-into, .drop-before, .drop-after, .dragging").forEach((el) => {
      el.classList.remove("drop-target", "drop-into", "drop-before", "drop-after", "dragging");
    });
    const rootDz = treeEl.querySelector("#tree-root-dropzone");
    if (rootDz) {
      rootDz.classList.remove("active");
      rootDz.hidden = true;
    }
  }

  function moveDocToFolderAndPosition(docId, targetFolderId, anchorDocId = null, insertAfter = false) {
    const docIdx = state.docs.findIndex((d) => d.id === docId);
    if (docIdx === -1) return;
    const doc = state.docs[docIdx];
    const folderChanged = doc.folderId !== targetFolderId;
    doc.folderId = targetFolderId;

    if (anchorDocId && anchorDocId !== docId) {
      const [moved] = state.docs.splice(docIdx, 1);
      let targetIdx = state.docs.findIndex((d) => d.id === anchorDocId);
      if (targetIdx !== -1) {
        if (insertAfter) targetIdx += 1;
        state.docs.splice(targetIdx, 0, moved);
      } else {
        state.docs.push(moved);
      }
    }

    if (targetFolderId) {
      getFolderPath(targetFolderId).forEach((f) => {
        f.open = true;
        if (api.enabled) api.updateFolder(f.id, { open: true }).catch(() => {});
      });
    }

    if (api.enabled) {
      api.updateNote(doc.id, { folderId: doc.folderId }).catch((e) => console.warn("Drag move note error:", e));
    } else {
      persistLocalMirror();
    }

    if (folderChanged) {
      const pathText = getFolderPath(targetFolderId).map((x) => x.name).join(" / ") || "未分类";
      renderActiveDocument();
      showToast(`已移至「${pathText}」`);
    } else {
      renderFileTree();
    }
  }

  function moveFolderToParent(folderId, newParentId) {
    const folder = state.folders.find((f) => f.id === folderId);
    if (!folder) return;
    const targetParent = newParentId || null;
    if ((folder.parentId || null) === targetParent) return;
    if (targetParent && getDescendantFolderIds(folderId).has(targetParent)) return;

    folder.parentId = targetParent;
    if (targetParent) {
      getFolderPath(targetParent).forEach((f) => {
        f.open = true;
        if (api.enabled) api.updateFolder(f.id, { open: true }).catch(() => {});
      });
    }

    if (api.enabled) {
      api.updateFolder(folder.id, { parentId: targetParent }).catch((e) => console.warn("Drag move folder error:", e));
    } else {
      persistLocalMirror();
    }
    renderActiveDocument();
    const destName = targetParent ? getFolderPath(targetParent).map((x) => x.name).join(" / ") : "顶层目录";
    showToast(`文件夹「${folder.name}」已移至「${destName}」`);
  }

  function bindFileTreeDragAndDrop(treeEl) {
    const rootDz = treeEl.querySelector("#tree-root-dropzone");

    // 拖拽笔记
    treeEl.querySelectorAll(".note-row[draggable='true']").forEach((row) => {
      row.addEventListener("dragstart", (e) => {
        if (e.target.closest("button")) {
          e.preventDefault();
          return;
        }
        const docId = row.dataset.docId;
        dragState = { type: "doc", id: docId };
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", `doc:${docId}`);
        requestAnimationFrame(() => row.classList.add("dragging"));
      });

      row.addEventListener("dragend", () => {
        dragState = null;
        clearTreeDragVisuals(treeEl);
      });

      row.addEventListener("dragover", (e) => {
        if (!dragState || dragState.type !== "doc") return;
        if (dragState.id === row.dataset.docId) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "move";

        treeEl.querySelectorAll(".drop-before, .drop-after, .drop-target, .drop-into").forEach((el) => {
          el.classList.remove("drop-before", "drop-after", "drop-target", "drop-into");
        });
        const rect = row.getBoundingClientRect();
        const isAfter = e.clientY > rect.top + rect.height / 2;
        row.classList.add(isAfter ? "drop-after" : "drop-before");
        const block = row.closest(".folder-block");
        if (block) {
          block.classList.add("drop-into");
          const fRow = block.querySelector(":scope > .folder-row");
          if (fRow) fRow.classList.add("drop-target");
        }
      });

      row.addEventListener("drop", (e) => {
        if (!dragState || dragState.type !== "doc") return;
        const targetDocId = row.dataset.docId;
        if (dragState.id === targetDocId) return;
        e.preventDefault();
        e.stopPropagation();
        const rect = row.getBoundingClientRect();
        const isAfter = e.clientY > rect.top + rect.height / 2;
        const targetDoc = state.docs.find((d) => d.id === targetDocId);
        const draggedId = dragState.id;
        dragState = null;
        clearTreeDragVisuals(treeEl);
        if (targetDoc) {
          moveDocToFolderAndPosition(draggedId, targetDoc.folderId, targetDocId, isAfter);
        }
      });
    });

    // 拖拽文件夹 & 文件夹作为放置目标（同时接收笔记和子文件夹）
    treeEl.querySelectorAll(".folder-block").forEach((block) => {
      const folderId = block.dataset.folderId;
      const folderRow = block.querySelector(":scope > .folder-row");
      if (!folderRow) return;

      folderRow.addEventListener("dragstart", (e) => {
        if (e.target.closest("button")) {
          e.preventDefault();
          return;
        }
        dragState = { type: "folder", id: folderId };
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", `folder:${folderId}`);
        requestAnimationFrame(() => block.classList.add("dragging"));
        const draggedFolder = state.folders.find((f) => f.id === folderId);
        if (rootDz && draggedFolder && draggedFolder.parentId) {
          rootDz.hidden = false;
        }
      });

      folderRow.addEventListener("dragend", () => {
        dragState = null;
        clearTreeDragVisuals(treeEl);
      });

      const canDropHere = () => {
        if (!dragState) return false;
        if (dragState.type === "doc") return true;
        if (dragState.type === "folder") {
          return !getDescendantFolderIds(dragState.id).has(folderId);
        }
        return false;
      };

      const onFolderDragOver = (e) => {
        if (!canDropHere()) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "move";
        treeEl.querySelectorAll(".drop-before, .drop-after, .drop-target, .drop-into").forEach((el) => {
          if (el !== folderRow && el !== block) {
            el.classList.remove("drop-before", "drop-after", "drop-target", "drop-into");
          }
        });
        folderRow.classList.add("drop-target");
        block.classList.add("drop-into");

        // 悬停折叠文件夹 420ms 自动展开，方便继续拖进子文件夹
        const fObj = state.folders.find((x) => x.id === folderId);
        if (fObj && !fObj.open && !dragAutoOpenTimer) {
          dragAutoOpenTimer = setTimeout(() => {
            dragAutoOpenTimer = null;
            fObj.open = true;
            block.classList.remove("closed");
            if (api.enabled) api.updateFolder(fObj.id, { open: true }).catch(() => {});
          }, 420);
        }
      };

      const onFolderDragLeave = (e) => {
        if (!block.contains(e.relatedTarget)) {
          folderRow.classList.remove("drop-target");
          block.classList.remove("drop-into");
          clearTimeout(dragAutoOpenTimer);
          dragAutoOpenTimer = null;
        }
      };

      const onFolderDrop = (e) => {
        if (!canDropHere()) return;
        e.preventDefault();
        e.stopPropagation();
        const payload = dragState;
        dragState = null;
        clearTreeDragVisuals(treeEl);
        if (payload.type === "doc") {
          moveDocToFolderAndPosition(payload.id, folderId);
        } else if (payload.type === "folder") {
          moveFolderToParent(payload.id, folderId);
        }
      };

      folderRow.addEventListener("dragover", onFolderDragOver);
      folderRow.addEventListener("dragleave", onFolderDragLeave);
      folderRow.addEventListener("drop", onFolderDrop);

      const childrenBox = block.querySelector(":scope > .folder-children");
      if (childrenBox) {
        childrenBox.addEventListener("dragover", (e) => {
          if (e.target.closest(".folder-block") !== block) return;
          onFolderDragOver(e);
        });
        childrenBox.addEventListener("dragleave", onFolderDragLeave);
        childrenBox.addEventListener("drop", (e) => {
          if (e.target.closest(".folder-block") !== block) return;
          onFolderDrop(e);
        });
      }
    });

    // 顶层根目录放置区（用于把子文件夹拖回顶层）
    if (rootDz) {
      rootDz.addEventListener("dragover", (e) => {
        if (!dragState || dragState.type !== "folder") return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "move";
        rootDz.classList.add("active");
      });
      rootDz.addEventListener("dragleave", () => rootDz.classList.remove("active"));
      rootDz.addEventListener("drop", (e) => {
        if (!dragState || dragState.type !== "folder") return;
        e.preventDefault();
        e.stopPropagation();
        const id = dragState.id;
        dragState = null;
        clearTreeDragVisuals(treeEl);
        moveFolderToParent(id, null);
      });
    }
  }

  /* ---------------- 自动由文件夹路径派生的标签栏 ---------------- */

  function renderPathTags(doc) {
    const container = document.getElementById("doc-path-tags");
    const path = getFolderPath(doc.folderId);
    if (path.length === 0) {
      container.innerHTML = `<span class="path-tag">#未分类</span>`;
      return;
    }
    container.innerHTML = path
      .map(
        (folder, idx) =>
          `${idx > 0 ? `<span class="path-tag-sep">/</span>` : ""}<span class="path-tag" data-filter-tag="${escapeHtml(folder.name)}" title="由文件夹层级自动生成 · 点击筛选">#${escapeHtml(folder.name)}</span>`
      )
      .join("");

    container.querySelectorAll("[data-filter-tag]").forEach((chip) => {
      chip.addEventListener("click", () => {
        const tag = chip.dataset.filterTag;
        state.searchQuery = state.searchQuery === tag ? "" : tag;
        document.getElementById("doc-search-input").value = state.searchQuery;
        renderFileTree();
        showToast(state.searchQuery ? `已按路径标签 #${tag} 筛选` : "已清除筛选");
      });
    });
  }

  function updateTopBreadcrumb(doc) {
    const path = getFolderPath(doc.folderId);
    document.getElementById("crumb-folder").textContent = path.map((f) => f.name).join(" / ") || "工作区";
    document.getElementById("crumb-doc").textContent = doc.title || "无标题笔记";
  }

  function updateNavBackButton() {
    const btn = document.getElementById("btn-nav-back");
    const lbl = document.getElementById("nav-back-label");
    if (!btn) return;
    // 过滤掉已删除的文档
    state.navHistory = state.navHistory.filter((id) => state.docs.some((d) => d.id === id) && id !== state.activeDocId);
    if (state.navHistory.length === 0) {
      btn.hidden = true;
      return;
    }
    const prevId = state.navHistory[state.navHistory.length - 1];
    const prevDoc = state.docs.find((d) => d.id === prevId);
    btn.hidden = false;
    btn.title = prevDoc ? `返回「${prevDoc.title}」` : "返回上一篇";
    if (lbl) lbl.textContent = prevDoc ? `返回 · ${prevDoc.title.slice(0, 10)}${prevDoc.title.length > 10 ? "…" : ""}` : "返回";
  }

  function autoSizeTitleInput() {
    const el = document.getElementById("doc-title-input");
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }

  function renderActiveDocument() {
    const doc = getActiveDoc();
    const sheet = document.getElementById("doc-sheet");
    const emptyWs = document.getElementById("empty-workspace");
    const formatBar = document.querySelector(".format-bar");
    if (!doc) {
      if (sheet) sheet.hidden = true;
      if (emptyWs) emptyWs.hidden = false;
      if (formatBar) formatBar.hidden = true;
      updateNavBackButton();
      document.getElementById("crumb-folder").textContent = "工作区";
      document.getElementById("crumb-doc").textContent = "暂无笔记";
      renderReferencePane();
      refreshKnowledgeViews(false);
      return;
    }
    if (sheet) sheet.hidden = false;
    if (emptyWs) emptyWs.hidden = true;
    if (formatBar) formatBar.hidden = false;
    updateNavBackButton();
    updateTopBreadcrumb(doc);
    renderPathTags(doc);
    document.getElementById("doc-title-input").value = doc.title || "";
    autoSizeTitleInput();
    editor.setHtml(doc.content);
    renderReferencePane();
    refreshKnowledgeViews(false);
  }

  /* ---------------- 知识图谱与反链刷新 ---------------- */

  function refreshKnowledgeViews(forceGraphRelayout = false) {
    const graphData = buildGraphData();
    const doc = getActiveDoc();
    const docId = doc ? doc.id : null;

    renderFileTree();
    renderLinksPanel(docId, graphData);
    renderMiniGraph(docId, graphData, forceGraphRelayout);

    if (!document.getElementById("full-graph-modal").hidden) {
      renderFullGraph(graphData, forceGraphRelayout);
    }
  }

  function renderMiniGraph(activeDocId, graphData, forceRelayout = false) {
    if (!miniGraph) return;
    let nodes = graphData.nodes;
    let edges = graphData.edges;

    if (state.graphScope === "local") {
      if (!activeDocId) {
        nodes = [];
        edges = [];
      } else {
        const keepIds = new Set([activeDocId]);
        for (const e of graphData.edges) {
          if (e.source === activeDocId) keepIds.add(e.target);
          if (e.target === activeDocId) keepIds.add(e.source);
        }
        nodes = graphData.nodes.filter((n) => keepIds.has(n.id));
        edges = graphData.edges.filter((e) => keepIds.has(e.source) && keepIds.has(e.target));
      }
    }

    miniGraph.setData(nodes, edges, activeDocId, { forceRelayout });
    document.getElementById("graph-meta-info").textContent =
      `${state.graphScope === "local" ? "局部" : "全局"} · ${nodes.length} 节点 · ${edges.length} 连线`;
  }

  function renderFullGraph(graphData, forceRelayout = false) {
    if (!fullGraph) return;
    let nodes = graphData.nodes;
    let edges = graphData.edges;
    if (state.fullGraphFolderFilter !== "all") {
      const subIds = getDescendantFolderIds(state.fullGraphFolderFilter);
      const keepDocs = new Set(nodes.filter((n) => n.kind === "doc" && subIds.has(n.folderId)).map((n) => n.id));
      const keepAll = new Set(keepDocs);
      for (const e of graphData.edges) {
        if (keepDocs.has(e.source) && e.target.startsWith("tag:")) keepAll.add(e.target);
      }
      nodes = nodes.filter((n) => keepAll.has(n.id));
      edges = edges.filter((e) => keepAll.has(e.source) && keepAll.has(e.target));
    }
    document.getElementById("full-graph-stats").textContent = `${nodes.length} 节点 · ${edges.length} 连线`;
    fullGraph.resize();
    fullGraph.setData(nodes, edges, state.activeDocId, { forceRelayout });
  }

  function renderFullGraphFilters() {
    const el = document.getElementById("full-graph-filters");
    const roots = state.folders.filter((f) => !f.parentId);
    const items = [{ id: "all", name: "全部" }, ...roots.map((f) => ({ id: f.id, name: f.name }))];
    el.innerHTML = items
      .map(
        (item) =>
          `<button class="gm-chip ${state.fullGraphFolderFilter === item.id ? "active" : ""}" data-ff="${item.id}">${escapeHtml(item.name)}</button>`
      )
      .join("");
    el.querySelectorAll(".gm-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.fullGraphFolderFilter = btn.dataset.ff;
        renderFullGraphFilters();
        renderFullGraph(buildGraphData(), true);
      });
    });
  }

  function renderLinksPanel(activeDocId, graphData) {
    const docById = new Map(state.docs.map((d) => [d.id, d]));
    const backlinks = (activeDocId && graphData.backlinksByDoc.get(activeDocId)) || [];
    const outlinks = ((activeDocId && graphData.outlinksByDoc.get(activeDocId)) || []).filter((l) => docById.has(l.targetId));

    const total = backlinks.length + outlinks.length;
    const badge = document.getElementById("link-count-badge");
    badge.textContent = total;
    badge.classList.toggle("zero", total === 0);
    document.getElementById("backlink-count").textContent = backlinks.length;
    document.getElementById("outlink-count").textContent = outlinks.length;

    const backEl = document.getElementById("backlinks-list");
    backEl.innerHTML = backlinks.length
      ? backlinks
          .map((item) => {
            const src = docById.get(item.sourceId);
            return `
              <div class="link-card" data-jump-doc="${src.id}">
                <div class="link-card-title">${escapeHtml(src.title)}</div>
                <div class="link-card-snip">${escapeHtml(item.snippet)}</div>
              </div>
            `;
          })
          .join("")
      : `<div class="empty-note">暂无其他笔记引用当前篇</div>`;

    const seen = new Set();
    const uniqOuts = outlinks.filter((l) => {
      if (seen.has(l.targetId)) return false;
      seen.add(l.targetId);
      return true;
    });

    const outEl = document.getElementById("outlinks-list");
    outEl.innerHTML = uniqOuts.length
      ? uniqOuts
          .map((item) => {
            const tgt = docById.get(item.targetId);
            return `
              <div class="link-card" data-jump-doc="${tgt.id}">
                <div class="link-card-title">${escapeHtml(tgt.title)}</div>
                <div class="link-card-snip">文中显示为：${escapeHtml(item.label)}</div>
              </div>
            `;
          })
          .join("")
      : `<div class="empty-note">当前篇暂未引用其他笔记</div>`;

    [backEl, outEl].forEach((container) => {
      container.querySelectorAll(".link-card").forEach((card) => {
        card.addEventListener("click", () => openDocument(card.dataset.jumpDoc, { pushHistory: true }));
      });
    });
  }

  /* ---------------- 双栏对照 ---------------- */

  function renderReferencePane() {
    const pane = document.getElementById("reference-pane");
    const isSplit = state.layout === "split" && state.docs.length > 0;
    pane.hidden = !isSplit;
    if (!isSplit) return;

    let refDoc = state.docs.find((d) => d.id === state.refDocId);
    if (!refDoc || refDoc.id === state.activeDocId) {
      refDoc = state.docs.find((d) => d.id !== state.activeDocId) || state.docs[0];
      state.refDocId = refDoc ? refDoc.id : null;
    }
    if (!refDoc) return;

    const pathEl = document.getElementById("ref-path-tags");
    if (pathEl) {
      const path = getFolderPath(refDoc.folderId);
      pathEl.innerHTML = path
        .map((f, i) => `${i > 0 ? `<span class="path-tag-sep">/</span>` : ""}<span class="path-tag">#${escapeHtml(f.name)}</span>`)
        .join("");
    }
    document.getElementById("ref-title").textContent = refDoc.title || "无标题笔记";
    const refBody = document.getElementById("ref-body");
    refBody.innerHTML = refDoc.content;
    refBody.querySelectorAll(".resize-handle, .size-badge").forEach((n) => n.remove());
    refBody.querySelectorAll("[contenteditable]").forEach((n) => n.setAttribute("contenteditable", "false"));
    if (window.MathEngine) window.MathEngine.renderAllIn(refBody);
    refBody.querySelectorAll(".k-link").forEach((el) => {
      el.addEventListener("click", () => {
        const tid = el.getAttribute("data-target-id");
        if (tid && state.docs.some((d) => d.id === tid)) {
          state.refDocId = tid;
          renderReferencePane();
        }
      });
    });
  }

  function openInSplitView(docId) {
    state.refDocId = docId;
    setLayout("split");
    renderReferencePane();
  }

  /* ---------------- 悬停多级穿透预览 ---------------- */

  function scheduleShowHoverPreview(linkEl) {
    clearTimeout(state.previewCloseTimer);
    clearTimeout(state.previewHoverTimer);
    const targetId = linkEl.getAttribute("data-target-id");
    if (!targetId) return;

    state.previewHoverTimer = setTimeout(() => {
      const rect = linkEl.getBoundingClientRect();
      state.previewStack = [targetId];
      showHoverPreviewAt(rect);
    }, 240);
  }

  function scheduleHideHoverPreview() {
    clearTimeout(state.previewHoverTimer);
    clearTimeout(state.previewCloseTimer);
    state.previewCloseTimer = setTimeout(() => {
      document.getElementById("hover-preview").hidden = true;
    }, 220);
  }

  function showHoverPreviewAt(anchorRect) {
    const card = document.getElementById("hover-preview");
    const docId = state.previewStack[state.previewStack.length - 1];
    const doc = state.docs.find((d) => d.id === docId);
    if (!doc) return;

    renderHoverPreviewContent(doc);
    card.hidden = false;

    if (anchorRect) {
      const cw = card.offsetWidth;
      const ch = card.offsetHeight;
      const left = Math.max(14, Math.min(window.innerWidth - cw - 14, anchorRect.left));
      const top =
        anchorRect.bottom + ch + 14 > window.innerHeight
          ? Math.max(14, anchorRect.top - ch - 10)
          : anchorRect.bottom + 10;
      card.style.left = `${left}px`;
      card.style.top = `${top}px`;
    }
  }

  function renderHoverPreviewContent(doc) {
    const crumbsEl = document.getElementById("preview-breadcrumbs");
    crumbsEl.innerHTML = state.previewStack
      .map((id, idx) => {
        const d = state.docs.find((x) => x.id === id);
        const label = d ? (d.title.length > 10 ? d.title.slice(0, 10) + "…" : d.title) : "未知";
        return `${idx > 0 ? "<span>›</span>" : ""}<button class="crumb-btn" data-crumb-idx="${idx}">${escapeHtml(label)}</button>`;
      })
      .join("");
    crumbsEl.querySelectorAll(".crumb-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.previewStack = state.previewStack.slice(0, Number(btn.dataset.crumbIdx) + 1);
        const nextDoc = state.docs.find((d) => d.id === state.previewStack[state.previewStack.length - 1]);
        if (nextDoc) renderHoverPreviewContent(nextDoc);
      });
    });

    document.getElementById("preview-title").textContent = doc.title;
    const bodyEl = document.getElementById("preview-body");
    bodyEl.innerHTML = doc.content;
    bodyEl.querySelectorAll(".resize-handle, .size-badge").forEach((n) => n.remove());
    bodyEl.querySelectorAll("[contenteditable]").forEach((n) => n.setAttribute("contenteditable", "false"));
    if (window.MathEngine) window.MathEngine.renderAllIn(bodyEl);
    bodyEl.querySelectorAll(".k-link").forEach((innerLink) => {
      innerLink.addEventListener("click", (e) => {
        e.preventDefault();
        const nextId = innerLink.getAttribute("data-target-id");
        const nextDoc = state.docs.find((d) => d.id === nextId);
        if (nextDoc) {
          state.previewStack.push(nextId);
          renderHoverPreviewContent(nextDoc);
        }
      });
    });
  }

  /* ---------------- @ / Ctrl+K 双链选择器 ---------------- */

  function openLinkPicker(ctx) {
    state.linkPickerContext = ctx;
    state.linkPickerActiveIdx = 0;
    const picker = document.getElementById("link-picker");
    const input = document.getElementById("link-picker-input");
    input.value = ctx.initialQuery || "";
    picker.hidden = false;

    const pw = picker.offsetWidth;
    const ph = 290;
    const left = Math.max(12, Math.min(window.innerWidth - pw - 12, ctx.rect.left));
    const top = ctx.rect.bottom + ph > window.innerHeight ? Math.max(12, ctx.rect.top - ph - 8) : ctx.rect.bottom + 8;
    picker.style.left = `${left}px`;
    picker.style.top = `${top}px`;

    renderLinkPickerItems();
    setTimeout(() => input.focus(), 10);
  }

  function closeLinkPicker() {
    document.getElementById("link-picker").hidden = true;
    state.linkPickerContext = null;
  }

  function renderLinkPickerItems() {
    const input = document.getElementById("link-picker-input");
    const listEl = document.getElementById("link-picker-list");
    const query = input.value.trim();
    const q = query.toLowerCase();

    const items = state.docs
      .filter((d) => d.id !== state.activeDocId)
      .filter((d) => !q || (d.title || "").toLowerCase().includes(q))
      .map((d) => ({
        type: "existing",
        doc: d,
        folder: getFolderPath(d.folderId).map((f) => f.name).join(" / ")
      }));

    if (query.length > 0 && !state.docs.some((d) => d.title.trim() === query)) {
      items.push({ type: "create", title: query });
    }

    if (state.linkPickerActiveIdx >= items.length) state.linkPickerActiveIdx = 0;

    listEl.innerHTML =
      items
        .map((item, idx) => {
          const active = idx === state.linkPickerActiveIdx ? "active" : "";
          if (item.type === "existing") {
            return `
              <button class="picker-item ${active}" data-pidx="${idx}">
                <span class="picker-item-title">${escapeHtml(item.doc.title)}</span>
                <span class="picker-item-sub">${escapeHtml(item.folder)}</span>
              </button>
            `;
          }
          return `
            <button class="picker-item create ${active}" data-pidx="${idx}">
              <span class="picker-item-title">+ 新建「${escapeHtml(item.title)}」并链接</span>
              <span class="picker-item-sub">新笔记</span>
            </button>
          `;
        })
        .join("") || `<div class="empty-note">输入新标题即可直接创建并连接</div>`;

    listEl._items = items;
    listEl.querySelectorAll(".picker-item").forEach((btn) => {
      btn.addEventListener("mousedown", (e) => e.preventDefault());
      btn.addEventListener("click", () => applyLinkPickerChoice(items[Number(btn.dataset.pidx)]));
    });
  }

  function applyLinkPickerChoice(choice) {
    if (!choice) return;
    const ctx = state.linkPickerContext || {};
    let targetDoc = null;
    if (choice.type === "existing") {
      targetDoc = choice.doc;
    } else if (choice.type === "create") {
      const cur = getActiveDoc();
      targetDoc = createDocument(choice.title, cur ? cur.folderId : state.folders[0].id, false);
    }
    if (!targetDoc) return;
    const label = ctx.selectedText || targetDoc.title;
    closeLinkPicker();
    editor.insertKnowledgeLink(targetDoc.id, label);
    refreshKnowledgeViews(false);
  }

  /* ---------------- 点击已有链接操作胶囊 ---------------- */

  function openLinkActionBar(linkEl) {
    clearTimeout(state.previewHoverTimer);
    document.getElementById("hover-preview").hidden = true;
    state.activeLinkEl = linkEl;
    const targetId = linkEl.getAttribute("data-target-id");
    const targetDoc = state.docs.find((d) => d.id === targetId);
    const bar = document.getElementById("link-action-bar");
    document.getElementById("link-action-target").textContent = targetDoc ? targetDoc.title : "目标不存在";
    bar.hidden = false;

    const rect = linkEl.getBoundingClientRect();
    const bw = bar.offsetWidth;
    bar.style.left = `${Math.max(12, Math.min(window.innerWidth - bw - 12, rect.left))}px`;
    bar.style.top = `${Math.max(92, rect.bottom + 8)}px`;
  }

  function closeLinkActionBar() {
    document.getElementById("link-action-bar").hidden = true;
    state.activeLinkEl = null;
  }

  /* ---------------- 多级文件夹与笔记 CRUD ---------------- */

  function openDocument(docId, opts = {}) {
    if (!state.docs.some((d) => d.id === docId)) return;
    flushPendingNoteSave();
    closeLinkActionBar();
    document.getElementById("hover-preview").hidden = true;

    if (opts.pushHistory && state.activeDocId && state.activeDocId !== docId) {
      state.navHistory.push(state.activeDocId);
    } else if (opts.clearHistory) {
      state.navHistory = [];
    }

    state.activeDocId = docId;
    persistState();
    renderActiveDocument();
  }

  function navigateBack() {
    while (state.navHistory.length > 0) {
      const prevId = state.navHistory.pop();
      if (state.docs.some((d) => d.id === prevId) && prevId !== state.activeDocId) {
        openDocument(prevId, { pushHistory: false, clearHistory: false });
        return;
      }
    }
    updateNavBackButton();
  }

  function createDocument(title, folderId, switchNow = true) {
    flushPendingNoteSave();
    const id = "n-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6);
    let fId = folderId || (state.folders[0] ? state.folders[0].id : null);
    if (!fId) {
      const defFolder = { id: "f-" + Date.now(), name: "默认笔记", parentId: null, open: true };
      state.folders.push(defFolder);
      if (api.enabled) api.createFolder(defFolder).catch((e) => console.warn("Create default folder error:", e));
      fId = defFolder.id;
    }
    getFolderPath(fId).forEach((f) => {
      f.open = true;
      if (api.enabled) api.updateFolder(f.id, { open: true }).catch(() => {});
    });

    const newDoc = {
      id,
      folderId: fId,
      title: (title || "无标题笔记").trim(),
      updatedAt: Date.now(),
      content: "<p><br></p>"
    };
    state.docs.push(newDoc);
    if (api.enabled) {
      const p = api
        .createNote(newDoc)
        .catch((e) => console.warn("Create note error:", e))
        .finally(() => pendingCreates.delete(id));
      pendingCreates.set(id, p);
    } else {
      persistLocalMirror();
    }
    if (switchNow) {
      openDocument(id);
      setTimeout(() => {
        const titleInput = document.getElementById("doc-title-input");
        titleInput.focus();
        titleInput.select();
      }, 20);
    } else {
      refreshKnowledgeViews(false);
    }
    return newDoc;
  }

  async function moveDocumentDialog(docId) {
    const doc = state.docs.find((d) => d.id === docId);
    if (!doc) return;
    const targetFolderId = await openFolderPickerDialog({
      title: "移动笔记",
      desc: `为「${doc.title || "无标题笔记"}」选择目标文件夹（路径标签将自动同步，也可直接拖拽笔记移动）`,
      currentFolderId: doc.folderId
    });
    if (!targetFolderId || targetFolderId === doc.folderId) return;
    moveDocToFolderAndPosition(doc.id, targetFolderId);
  }

  async function deleteDocument(docId) {
    const doc = state.docs.find((d) => d.id === docId);
    if (!doc) return;
    const ok = await openConfirmDialog({
      title: "删除笔记",
      desc: `确定永久删除笔记「${doc.title || "无标题笔记"}」吗？此操作无法撤销。`,
      icon: "trash",
      confirmText: "删除笔记",
      danger: true
    });
    if (!ok) return;
    if (pendingNoteSaveId === docId) {
      clearTimeout(saveTimer);
      pendingNoteSaveId = null;
    }
    dirtyNoteIds.delete(docId);
    state.docs = state.docs.filter((d) => d.id !== docId);
    state.navHistory = state.navHistory.filter((id) => id !== docId);
    if (state.activeDocId === docId) {
      state.activeDocId = state.docs[0] ? state.docs[0].id : null;
    }
    if (state.refDocId === docId) {
      state.refDocId = null;
    }
    if (api.enabled) {
      api.deleteNote(docId).catch((e) => console.warn("Delete note error:", e));
    }
    persistState();
    renderActiveDocument();
    showToast(`已删除「${doc.title || "无标题笔记"}」`);
  }

  async function createFolder(parentId = null) {
    const parent = parentId ? state.folders.find((f) => f.id === parentId) : null;
    const parentPath = parent ? getFolderPath(parent.id).map((x) => x.name).join(" / ") : "";
    const name = await openInputDialog({
      title: parent ? "新建子文件夹" : "新建文件夹",
      desc: parent ? `将创建在「${parentPath}」下，其内笔记自动继承多级路径标签` : "文件夹层级会自动生成对应笔记的 #路径标签",
      icon: "folder",
      value: "",
      placeholder: "输入文件夹名称，例如：有机化学、力学…",
      confirmText: "创建"
    });
    if (!name) return;
    if (parent) parent.open = true;
    const folder = { id: "f-" + Date.now(), name, parentId: parent ? parent.id : null, open: true };
    state.folders.push(folder);
    if (api.enabled) {
      api.createFolder(folder).catch((e) => console.warn("Create folder error:", e));
    } else {
      persistLocalMirror();
    }
    renderFileTree();
    showToast(`已创建文件夹「${name}」`);
  }

  async function renameFolder(folderId) {
    const f = state.folders.find((x) => x.id === folderId);
    if (!f) return;
    const next = await openInputDialog({
      title: "重命名文件夹",
      desc: "该目录下所有笔记的 #路径标签 与知识图谱会同步更新",
      icon: "edit",
      value: f.name,
      placeholder: "输入新的文件夹名称",
      confirmText: "保存名称"
    });
    if (!next || next === f.name) return;
    f.name = next;
    if (api.enabled) {
      api.updateFolder(folderId, { name: f.name }).catch((e) => console.warn("Rename folder error:", e));
    } else {
      persistLocalMirror();
    }
    renderActiveDocument();
    showToast(`已重命名为「${f.name}」`);
  }

  async function deleteFolder(folderId) {
    const desc = getDescendantFolderIds(folderId);
    const remaining = state.folders.filter((f) => !desc.has(f.id));
    const f = state.folders.find((x) => x.id === folderId);
    if (!f) return;
    const hasDocsInside = state.docs.some((d) => desc.has(d.folderId));
    const hasChildren = desc.size > 1;
    const detail = remaining.length > 0
      ? (hasDocsInside ? `其下笔记将安全移至「${remaining[0].name}」，不会丢失内容。` : (hasChildren ? "该文件夹及其空子文件夹将被移除。" : "确定移除这个空文件夹吗？"))
      : (hasDocsInside ? "这是最后一个文件夹，其下笔记将保留为未分类。" : "确定移除这个空文件夹吗？");
    const ok = await openConfirmDialog({
      title: `删除文件夹「${f.name}」`,
      desc: detail,
      icon: "trash",
      confirmText: "删除文件夹",
      danger: true
    });
    if (!ok) return;
    const fallbackId = remaining.length > 0 ? remaining[0].id : null;
    state.docs.forEach((d) => {
      if (desc.has(d.folderId)) d.folderId = fallbackId;
    });
    state.folders = remaining;
    if (api.enabled) {
      api.deleteFolder(folderId).catch((e) => console.warn("Delete folder error:", e));
    } else {
      persistLocalMirror();
    }
    renderActiveDocument();
    showToast(`已删除文件夹「${f.name}」`);
  }

  /* ---------------- 布局与外观 ---------------- */

  function setLayout(layout) {
    state.layout = layout;
    if (editor) editor.clearSelectionOverlays();
    closeLinkActionBar();
    document.documentElement.setAttribute("data-layout", layout);
    document.querySelectorAll(".layout-btn").forEach((btn) => {
      btn.classList.toggle("on", btn.dataset.layout === layout);
    });
    renderReferencePane();
    autoSizeTitleInput();
    persistState();
    setTimeout(() => {
      autoSizeTitleInput();
      if (miniGraph) miniGraph.resize();
    }, 240);
  }

  function applyAppearance() {
    const root = document.documentElement;
    root.setAttribute("data-theme", state.theme);
    root.setAttribute("data-font", state.font);
    root.setAttribute("data-size", state.size);

    const themeObj = THEMES.find((t) => t.id === state.theme) || THEMES[0];
    document.getElementById("theme-label").textContent = themeObj.label;

    const sizePxMap = { compact: 14.5, comfortable: 16, relaxed: 18 };
    const docSizePx = state.customBaseSize || sizePxMap[state.size] || 16;
    root.style.setProperty("--editor-size", `${docSizePx}px`);
    const sizeLbl = document.getElementById("font-size-label");
    if (sizeLbl) sizeLbl.textContent = `${Math.round(docSizePx)}px`;

    document.querySelectorAll("#appearance-popover [data-theme]").forEach((b) => b.classList.toggle("active", b.dataset.theme === state.theme));
    document.querySelectorAll("#appearance-popover [data-font-choice]").forEach((b) => b.classList.toggle("active", b.dataset.fontChoice === state.font));
    document.querySelectorAll("#appearance-popover [data-size]").forEach((b) => b.classList.toggle("active", !state.customBaseSize && b.dataset.size === state.size));

    if (miniGraph) miniGraph.markDirty();
    if (fullGraph) fullGraph.markDirty();
  }

  /* ---------------- 颜色、字体、字号、图片与表格选择器 ---------------- */

  function initColorAndFontPopovers() {
    const textSwatches = document.getElementById("text-color-swatches");
    const bgSwatches = document.getElementById("bg-color-swatches");
    const bar = document.getElementById("text-color-bar");

    textSwatches.innerHTML = TEXT_COLORS.map(
      (c) =>
        `<button class="swatch-btn" data-text-color="${c.hex}" title="${c.name}" style="background:${c.swatch}">${c.hex === "default" ? "↺" : ""}</button>`
    ).join("");
    textSwatches.querySelectorAll("[data-text-color]").forEach((btn) => {
      btn.addEventListener("mousedown", (e) => e.preventDefault());
      btn.addEventListener("click", () => {
        const hex = btn.dataset.textColor;
        editor.applyTextColor(hex);
        if (bar) bar.style.background = hex === "default" ? "var(--ink)" : hex;
        document.getElementById("color-popover").hidden = true;
      });
    });

    bgSwatches.innerHTML = BG_HIGHLIGHTS.map(
      (c) =>
        `<button class="swatch-btn" data-bg-hl="${c.val}" title="${c.name}" style="background:${c.swatch}">${c.val === "clear" ? "×" : ""}</button>`
    ).join("");
    bgSwatches.querySelectorAll("[data-bg-hl]").forEach((btn) => {
      btn.addEventListener("mousedown", (e) => e.preventDefault());
      btn.addEventListener("click", () => {
        editor.toggleHighlight(btn.dataset.bgHl);
        document.getElementById("color-popover").hidden = true;
      });
    });

    document.querySelectorAll("[data-font-choice]").forEach((btn) => {
      btn.addEventListener("mousedown", (e) => e.preventDefault());
      btn.addEventListener("click", () => {
        const key = btn.dataset.fontChoice;
        const choice = FONT_CHOICES[key];
        if (!choice) return;
        const appliedInline = editor.applyInlineFont(choice.css);
        if (!appliedInline) {
          state.font = key;
          applyAppearance();
          persistState();
          showToast(`整篇字体已切换为「${choice.label}」`);
        }
        document.getElementById("appearance-popover").hidden = true;
      });
    });

    document.querySelectorAll("[data-size-px]").forEach((btn) => {
      btn.addEventListener("mousedown", (e) => e.preventDefault());
      btn.addEventListener("click", () => {
        const val = btn.dataset.sizePx;
        const appliedInline = editor.applyInlineFontSize(val);
        if (!appliedInline) {
          if (val === "reset") {
            state.customBaseSize = null;
            state.size = "comfortable";
            showToast("已恢复整篇默认字号 (16px)");
          } else {
            state.customBaseSize = Number(val);
            showToast(`整篇字号已设为 ${val}px`);
          }
          applyAppearance();
          persistState();
        }
        document.getElementById("size-popover").hidden = true;
      });
    });

    document.querySelectorAll("[data-line-style]").forEach((btn) => {
      btn.addEventListener("mousedown", (e) => e.preventDefault());
      btn.addEventListener("click", () => {
        editor.applyLineStyle(btn.dataset.lineStyle);
        document.getElementById("line-popover").hidden = true;
      });
    });
  }

  function initGraphSettingsBindings() {
    const panel = document.getElementById("graph-settings-panel");
    document.getElementById("btn-graph-settings").addEventListener("click", (e) => {
      e.stopPropagation();
      panel.hidden = !panel.hidden;
    });

    panel.querySelectorAll("[data-gs]").forEach((input) => {
      const key = input.dataset.gs;
      const reheat = input.dataset.reheat === "1";
      const handler = () => {
        const val = input.type === "checkbox" ? input.checked : Number(input.value);
        state.graphSettings[key] = val;
        if (key === "showTags") {
          refreshKnowledgeViews(true);
          return;
        }
        if (miniGraph) miniGraph.updateSettings({ [key]: val }, reheat);
        if (fullGraph) fullGraph.updateSettings({ [key]: val }, reheat);
      };
      input.addEventListener("input", handler);
      input.addEventListener("change", handler);
    });

    document.getElementById("btn-graph-play").addEventListener("click", () => miniGraph && miniGraph.playTimelapse());
    document.getElementById("btn-full-play").addEventListener("click", () => fullGraph && fullGraph.playTimelapse());
  }

  function initImagePopover() {
    const list = document.getElementById("preset-image-list");
    list.innerHTML = PRESET_IMAGES.map(
      (img) => `
        <button class="preset-card" data-preset-img="${img.id}">
          <img src="${img.url}" alt="${escapeHtml(img.title)}" />
          <span>${escapeHtml(img.title)}</span>
        </button>
      `
    ).join("");

    list.querySelectorAll(".preset-card").forEach((btn) => {
      btn.addEventListener("click", () => {
        const img = PRESET_IMAGES.find((p) => p.id === btn.dataset.presetImg);
        if (img) editor.insertFreeImage(img.url, img.title, img.caption);
        document.getElementById("image-popover").hidden = true;
      });
    });

    const fileInput = document.getElementById("local-image-input");
    document.getElementById("btn-upload-local-img").addEventListener("click", () => {
      fileInput.value = "";
      fileInput.click();
    });
    fileInput.addEventListener("change", () => {
      const file = fileInput.files && fileInput.files[0];
      if (file) {
        editor.readAndInsertImageFile(file);
        document.getElementById("image-popover").hidden = true;
      }
    });
  }

  function initTableGridPicker() {
    const grid = document.getElementById("table-grid-picker");
    const label = document.getElementById("table-grid-label");
    let html = "";
    for (let r = 1; r <= 6; r++) {
      for (let c = 1; c <= 6; c++) html += `<div class="grid-cell" data-r="${r}" data-c="${c}"></div>`;
    }
    grid.innerHTML = html;

    const highlight = (rows, cols) => {
      label.textContent = `${rows} × ${cols}`;
      grid.querySelectorAll(".grid-cell").forEach((cell) => {
        cell.classList.toggle("active", Number(cell.dataset.r) <= rows && Number(cell.dataset.c) <= cols);
      });
    };
    highlight(3, 3);

    grid.addEventListener("mouseover", (e) => {
      const cell = e.target.closest(".grid-cell");
      if (cell) highlight(Number(cell.dataset.r), Number(cell.dataset.c));
    });
    grid.addEventListener("click", (e) => {
      const cell = e.target.closest(".grid-cell");
      if (!cell) return;
      editor.insertTable(Number(cell.dataset.r), Number(cell.dataset.c));
      document.getElementById("table-popover").hidden = true;
    });
  }

  /* ---------------- 全局事件绑定 ---------------- */

  function closeAllPopovers() {
    document.querySelectorAll(".pop-card").forEach((el) => { el.hidden = true; });
  }

  function bindGlobalEvents() {
    const leftBtn = document.getElementById("btn-toggle-left");
    const rightBtn = document.getElementById("btn-toggle-right");
    leftBtn.addEventListener("click", () => {
      const collapsed = document.getElementById("left-panel").classList.toggle("collapsed");
      leftBtn.classList.toggle("on", !collapsed);
    });
    rightBtn.addEventListener("click", () => {
      const collapsed = document.getElementById("right-panel").classList.toggle("collapsed");
      rightBtn.classList.toggle("on", !collapsed);
      setTimeout(() => miniGraph && miniGraph.resize(), 240);
    });

    document.querySelectorAll(".layout-btn").forEach((btn) => {
      btn.addEventListener("click", () => setLayout(btn.dataset.layout));
    });
    document.getElementById("btn-exit-focus").addEventListener("click", () => setLayout("book"));
    document.getElementById("btn-close-split").addEventListener("click", () => setLayout("book"));
    document.getElementById("btn-nav-back").addEventListener("click", navigateBack);

    document.getElementById("btn-theme-cycle").addEventListener("click", () => {
      const idx = THEMES.findIndex((t) => t.id === state.theme);
      state.theme = THEMES[(idx + 1) % THEMES.length].id;
      applyAppearance();
      persistState();
    });

    document.getElementById("btn-new-doc").addEventListener("click", () => {
      const cur = getActiveDoc();
      createDocument("无标题笔记", cur ? cur.folderId : (state.folders[0] ? state.folders[0].id : null), true);
    });
    const emptyNewBtn = document.getElementById("btn-empty-new-doc");
    if (emptyNewBtn) {
      emptyNewBtn.addEventListener("click", () => {
        createDocument("无标题笔记", state.folders[0] ? state.folders[0].id : null, true);
      });
    }
    document.getElementById("btn-new-folder").addEventListener("click", () => createFolder(null));
    document.getElementById("doc-search-input").addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      renderFileTree();
    });

    document.getElementById("doc-title-input").addEventListener("focus", () => {
      if (editor) {
        editor.savedRange = null;
        editor.hideSelectionBubble();
      }
    });
    document.getElementById("doc-title-input").addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        document.getElementById("editor-body").focus();
      }
    });
    document.getElementById("doc-title-input").addEventListener("input", (e) => {
      const doc = getActiveDoc();
      if (!doc) return;
      doc.title = e.target.value.replace(/\n/g, "");
      doc.updatedAt = Date.now();
      autoSizeTitleInput();
      updateTopBreadcrumb(doc);
      scheduleSave();
      refreshKnowledgeViews(false);
    });
    window.addEventListener("resize", autoSizeTitleInput);

    const togglePop = (btnId, popId) => {
      document.getElementById(btnId).addEventListener("mousedown", (e) => {
        e.preventDefault();
        editor.saveCurrentRange();
      });
      document.getElementById(btnId).addEventListener("click", (e) => {
        e.stopPropagation();
        const pop = document.getElementById(popId);
        const wasHidden = pop.hidden;
        closeAllPopovers();
        if (wasHidden) pop.hidden = false;
      });
    };
    togglePop("btn-block-type", "block-popover");
    togglePop("btn-font-size", "size-popover");
    togglePop("btn-text-line", "line-popover");
    togglePop("btn-text-color", "color-popover");
    togglePop("btn-insert-image", "image-popover");
    togglePop("btn-insert-table", "table-popover");
    togglePop("btn-insert-math", "math-popover");
    togglePop("btn-appearance", "appearance-popover");

    document.querySelectorAll("[data-insert-math]").forEach((btn) => {
      btn.addEventListener("mousedown", (e) => e.preventDefault());
      btn.addEventListener("click", () => {
        const mode = btn.dataset.insertMath;
        closeAllPopovers();
        editor.openMathComposerAtSelection(mode);
      });
    });

    document.getElementById("btn-insert-link").addEventListener("mousedown", (e) => e.preventDefault());
    document.getElementById("btn-insert-link").addEventListener("click", () => {
      closeAllPopovers();
      editor.triggerLinkPickerFromSelection();
    });

    document.querySelectorAll("#appearance-popover [data-theme]").forEach((b) => {
      b.addEventListener("click", () => { state.theme = b.dataset.theme; applyAppearance(); persistState(); });
    });
    document.querySelectorAll("#appearance-popover [data-size]").forEach((b) => {
      b.addEventListener("click", () => {
        state.customBaseSize = null;
        state.size = b.dataset.size;
        applyAppearance();
        persistState();
      });
    });

    document.getElementById("btn-export-md").addEventListener("click", () => {
      closeAllPopovers();
      if (api.enabled) {
        flushPendingNoteSave();
        const a = document.createElement("a");
        a.href = "/api/export/markdown.zip";
        a.download = "study-infra-notes-markdown.zip";
        a.click();
        showToast("正在导出 Markdown 文件夹 (.zip)");
      } else {
        showToast("请在本地应用模式中导出 Markdown Zip");
      }
    });

    document.getElementById("btn-export-json").addEventListener("click", () => {
      closeAllPopovers();
      if (api.enabled) {
        flushPendingNoteSave();
        const a = document.createElement("a");
        a.href = "/api/export/json";
        a.download = "study-infra-notes.json";
        a.click();
        showToast("正在导出完整 JSON 备份");
        return;
      }
      const payload = { schema: "study-infra.notes.v2", exportedAt: new Date().toISOString(), folders: state.folders, documents: state.docs };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "study-infra-notes.json";
      a.click();
      URL.revokeObjectURL(url);
      showToast("已导出 JSON");
    });

    document.getElementById("btn-reset-demo").addEventListener("click", async () => {
      closeAllPopovers();
      const ok = await openConfirmDialog({
        title: "重置为默认示例笔记",
        desc: "这会用内置示例替换当前所有本地笔记和文件夹，建议先导出备份。",
        icon: "reset",
        confirmText: "确认重置",
        danger: true
      });
      if (!ok) return;
      localStorage.removeItem(STORAGE_KEY);
      state.folders = JSON.parse(JSON.stringify(SEED_FOLDERS));
      state.docs = JSON.parse(JSON.stringify(SEED_DOCUMENTS));
      state.activeDocId = state.docs[0].id;
      state.refDocId = state.docs[2] ? state.docs[2].id : state.docs[0].id;
      state.navHistory = [];
      state.font = "sans";
      state.layout = "book";
      state.theme = "paper";
      state.size = "comfortable";
      state.customBaseSize = null;
      if (api.enabled) {
        try {
          const data = await api.seed(state.folders, state.docs, currentSettingsSnapshot());
          state.folders = data.folders;
          state.docs = data.notes;
        } catch (err) {
          console.warn("SQLite reset error:", err);
        }
      }
      applyAppearance();
      setLayout("book");
      persistState();
      renderActiveDocument();
      if (miniGraph) miniGraph.fitToView(true);
      closeAllPopovers();
      showToast("已恢复默认示例");
    });

    document.querySelectorAll("[data-rtab]").forEach((tab) => {
      tab.addEventListener("click", () => {
        document.querySelectorAll("[data-rtab]").forEach((t) => t.classList.toggle("active", t === tab));
        const showGraph = tab.dataset.rtab === "graph";
        document.getElementById("right-graph-view").hidden = !showGraph;
        document.getElementById("right-links-view").hidden = showGraph;
        if (showGraph && miniGraph) setTimeout(() => miniGraph.resize(), 30);
      });
    });

    document.querySelectorAll("[data-graph-scope]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.graphScope = btn.dataset.graphScope;
        document.querySelectorAll("[data-graph-scope]").forEach((b) => b.classList.toggle("active", b === btn));
        renderMiniGraph(state.activeDocId, buildGraphData(), true);
      });
    });

    document.getElementById("btn-graph-recenter").addEventListener("click", () => miniGraph && miniGraph.fitToView(true));
    document.getElementById("btn-full-recenter").addEventListener("click", () => fullGraph && fullGraph.fitToView(true));

    const openFullGraph = () => {
      if (editor) editor.clearSelectionOverlays();
      document.getElementById("full-graph-modal").hidden = false;
      renderFullGraphFilters();
      renderFullGraph(buildGraphData(), true);
    };
    document.getElementById("btn-open-full-graph").addEventListener("click", openFullGraph);
    document.getElementById("btn-expand-graph").addEventListener("click", openFullGraph);
    document.getElementById("btn-close-full-graph").addEventListener("click", () => {
      document.getElementById("full-graph-modal").hidden = true;
    });

    const pickerInput = document.getElementById("link-picker-input");
    pickerInput.addEventListener("input", () => {
      state.linkPickerActiveIdx = 0;
      renderLinkPickerItems();
    });
    pickerInput.addEventListener("keydown", (e) => {
      const items = document.getElementById("link-picker-list")._items || [];
      if (e.key === "ArrowDown") {
        e.preventDefault();
        state.linkPickerActiveIdx = (state.linkPickerActiveIdx + 1) % Math.max(1, items.length);
        renderLinkPickerItems();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        state.linkPickerActiveIdx = (state.linkPickerActiveIdx - 1 + Math.max(1, items.length)) % Math.max(1, items.length);
        renderLinkPickerItems();
      } else if (e.key === "Enter") {
        e.preventDefault();
        applyLinkPickerChoice(items[state.linkPickerActiveIdx]);
      } else if (e.key === "Escape") {
        closeLinkPicker();
      }
    });

    document.getElementById("btn-link-open").addEventListener("click", () => {
      const tid = state.activeLinkEl && state.activeLinkEl.getAttribute("data-target-id");
      closeLinkActionBar();
      if (tid) openDocument(tid, { pushHistory: true });
    });
    document.getElementById("btn-link-split").addEventListener("click", () => {
      const tid = state.activeLinkEl && state.activeLinkEl.getAttribute("data-target-id");
      closeLinkActionBar();
      if (tid) openInSplitView(tid);
    });
    document.getElementById("btn-link-rename").addEventListener("click", async () => {
      const targetLinkEl = state.activeLinkEl;
      if (!targetLinkEl) return;
      closeLinkActionBar();
      const next = await openInputDialog({
        title: "修改链接显示文字",
        desc: "仅改变当前句子中的显示文本，不影响目标笔记标题",
        icon: "edit",
        value: targetLinkEl.textContent,
        placeholder: "输入显示文字",
        confirmText: "应用"
      });
      if (next) {
        targetLinkEl.textContent = next;
        editor.emitChange();
      }
    });
    document.getElementById("btn-link-unlink").addEventListener("click", () => {
      if (!state.activeLinkEl) return;
      state.activeLinkEl.replaceWith(document.createTextNode(state.activeLinkEl.textContent));
      closeLinkActionBar();
      editor.emitChange();
    });

    const previewCard = document.getElementById("hover-preview");
    previewCard.addEventListener("mouseenter", () => clearTimeout(state.previewCloseTimer));
    previewCard.addEventListener("mouseleave", () => scheduleHideHoverPreview());
    document.getElementById("btn-preview-goto").addEventListener("click", () => {
      const id = state.previewStack[state.previewStack.length - 1];
      previewCard.hidden = true;
      if (id) openDocument(id, { pushHistory: true });
    });
    document.getElementById("btn-preview-split").addEventListener("click", () => {
      const id = state.previewStack[state.previewStack.length - 1];
      previewCard.hidden = true;
      if (id) openInSplitView(id);
    });

    document.addEventListener("click", (e) => {
      if (!e.target.closest(".popover-anchor")) closeAllPopovers();
      if (!e.target.closest("#graph-settings-panel") && !e.target.closest("#btn-graph-settings")) {
        document.getElementById("graph-settings-panel").hidden = true;
      }
      if (!e.target.closest("#link-picker") && !e.target.closest("#btn-insert-link") && !e.target.closest(".cap-accent")) {
        closeLinkPicker();
      }
      if (!e.target.closest("#link-action-bar") && !e.target.closest(".k-link")) {
        closeLinkActionBar();
      }
      if (!e.target.closest("#editor-body") && !e.target.closest("#image-toolbar") && !e.target.closest("#table-toolbar") && !e.target.closest("#math-toolbar") && !e.target.closest("#math-composer")) {
        if (editor) editor.clearSelectionOverlays();
      }
      if (mathComposer && mathComposer.isOpen() && !e.target.closest("#math-composer") && !e.target.closest(".math-inline") && !e.target.closest("figure.free-math") && !e.target.closest("#math-toolbar") && !e.target.closest("#math-popover") && !e.target.closest("[data-bubble-cmd='math']")) {
        mathComposer.close(true);
      }
    });

    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "g") {
        e.preventDefault();
        openFullGraph();
      } else if (e.key === "Escape") {
        closeAllPopovers();
        closeLinkPicker();
        closeLinkActionBar();
        if (mathComposer && mathComposer.isOpen()) mathComposer.close(true);
        document.getElementById("graph-settings-panel").hidden = true;
        document.getElementById("full-graph-modal").hidden = true;
        if (state.layout === "focus") setLayout("book");
      }
    });
  }

  function escapeHtml(str) {
    return String(str || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  /* ---------------- 启动 ---------------- */

  async function bootstrap() {
    await loadState();
    initImagePopover();
    initTableGridPicker();
    initColorAndFontPopovers();
    initGraphSettingsBindings();
    mathComposer = new window.MathEngine.MathComposer();

    editor = new window.NotesEditor({
      editorEl: document.getElementById("editor-body"),
      onChange: (html) => {
        const doc = getActiveDoc();
        if (!doc) return;
        doc.content = html;
        doc.updatedAt = Date.now();
        scheduleSave(doc.id);

        const sig = Array.from(document.getElementById("editor-body").querySelectorAll(".k-link"))
          .map((el) => `${el.getAttribute("data-target-id")}:${el.textContent}`)
          .join("|");
        if (sig !== state.lastLinkSig) {
          state.lastLinkSig = sig;
          refreshKnowledgeViews(false);
        }
      },
      onUploadImageFile: async (file) => {
        if (!api.enabled) return null;
        const saved = await api.uploadAssetFile(file);
        return saved && saved.url ? saved.url : null;
      },
      onOpenMathComposer: (opts) => mathComposer && mathComposer.open(opts),
      onOpenLinkPicker: (ctx) => openLinkPicker(ctx),
      onLinkClick: (linkEl) => openLinkActionBar(linkEl),
      onLinkHoverEnter: (linkEl) => scheduleShowHoverPreview(linkEl),
      onLinkHoverLeave: () => scheduleHideHoverPreview()
    });

    window.addEventListener("beforeunload", flushPendingNoteSave);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushPendingNoteSave();
    });

    miniGraph = new window.KnowledgeGraphView(
      document.getElementById("mini-graph-canvas"),
      document.getElementById("mini-graph-tooltip"),
      {
        settings: state.graphSettings,
        onNodeClick: (docId) => openDocument(docId, { pushHistory: true }),
        onTagClick: (tag) => {
          state.searchQuery = tag;
          document.getElementById("doc-search-input").value = tag;
          renderFileTree();
          showToast(`已筛选路径标签 #${tag}`);
        }
      }
    );

    fullGraph = new window.KnowledgeGraphView(
      document.getElementById("full-graph-canvas"),
      document.getElementById("full-graph-tooltip"),
      {
        settings: state.graphSettings,
        onNodeClick: (docId) => {
          document.getElementById("full-graph-modal").hidden = true;
          openDocument(docId, { pushHistory: true });
        },
        onTagClick: (tag) => {
          document.getElementById("full-graph-modal").hidden = true;
          state.searchQuery = tag;
          document.getElementById("doc-search-input").value = tag;
          renderFileTree();
          showToast(`已筛选路径标签 #${tag}`);
        }
      }
    );

    bindGlobalEvents();
    applyAppearance();
    setLayout(state.layout);
    renderActiveDocument();
    state.lastLinkSig = Array.from(document.getElementById("editor-body").querySelectorAll(".k-link"))
      .map((el) => `${el.getAttribute("data-target-id")}:${el.textContent}`)
      .join("|");
  }

  document.addEventListener("DOMContentLoaded", bootstrap);
})();
