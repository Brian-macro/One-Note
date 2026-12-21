/* ==========================================================================
   无语法所见即所得编辑引擎
   - 流畅自然语言输入（中文 IME 友好，零源码噪点）
   - 划词深色磨砂胶囊 + @ / Ctrl+K 建双链
   - 图片自由拖拽缩放、对齐、文字环绕、粘贴/拖入、图注
   - 表格可视化插入与行列自由增删
   ========================================================================== */

(function (global) {
  class NotesEditor {
    constructor(options) {
      this.el = options.editorEl;
      this.onChange = options.onChange || (() => {});
      this.onOpenLinkPicker = options.onOpenLinkPicker || (() => {});
      this.onLinkClick = options.onLinkClick || (() => {});
      this.onLinkHoverEnter = options.onLinkHoverEnter || (() => {});
      this.onLinkHoverLeave = options.onLinkHoverLeave || (() => {});
      this.onUploadImageFile = options.onUploadImageFile || null;

      this.selectionBubble = document.getElementById("selection-bubble");
      this.imageToolbar = document.getElementById("image-toolbar");
      this.tableToolbar = document.getElementById("table-toolbar");
      this.mathToolbar = document.getElementById("math-toolbar");
      this.blockTypeLabel = document.getElementById("block-type-label");

      this.selectedFigure = null;
      this.selectedMathBlock = null;
      this.activeCell = null;
      this.savedRange = null;
      this.atTriggerRange = null;
      this.isComposing = false;
      this.resizingState = null;
      this.onOpenMathComposer = options.onOpenMathComposer || (() => {});

      this.bindEvents();
      this.bindToolbars();
    }

    setHtml(html) {
      this.clearSelectionOverlays();
      this.el.innerHTML = html || "<p><br></p>";
      this.ensureFiguresReady();
      if (global.MathEngine) global.MathEngine.renderAllIn(this.el);
    }

    getHtml() {
      const clone = this.el.cloneNode(true);
      clone.querySelectorAll(".free-figure.selected, .free-figure.resizing, .free-math.selected").forEach((el) => {
        el.classList.remove("selected", "resizing");
      });
      return clone.innerHTML;
    }

    ensureFiguresReady() {
      this.el.querySelectorAll("figure.free-figure").forEach((fig) => {
        fig.setAttribute("contenteditable", "false");
        const cap = fig.querySelector("figcaption");
        if (cap) cap.setAttribute("contenteditable", "true");
      });
    }

    saveCurrentRange() {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const r = sel.getRangeAt(0);
        if (this.el.contains(r.commonAncestorContainer)) {
          this.savedRange = r.cloneRange();
          return this.savedRange;
        }
      }
      return null;
    }

    restoreRange(range) {
      const target = range || this.savedRange;
      if (!target) {
        this.el.focus();
        return false;
      }
      this.el.focus();
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(target);
      return true;
    }

    bindEvents() {
      this.el.addEventListener("compositionstart", () => {
        this.isComposing = true;
      });
      this.el.addEventListener("compositionend", () => {
        this.isComposing = false;
        this.emitChange();
      });

      this.el.addEventListener("input", () => {
        if (this.isComposing) return;
        this.checkAtTrigger();
        this.checkMathShortcut();
        this.emitChange();
      });

      this.el.addEventListener("paste", (e) => {
        const items = e.clipboardData && e.clipboardData.items;
        if (!items) return;
        for (const item of items) {
          if (item.type && item.type.startsWith("image/")) {
            e.preventDefault();
            const file = item.getAsFile();
            if (file) this.readAndInsertImageFile(file);
            return;
          }
        }
      });

      this.el.addEventListener("dragover", (e) => {
        if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
          e.preventDefault();
        }
      });
      this.el.addEventListener("drop", (e) => {
        const files = e.dataTransfer && e.dataTransfer.files;
        if (!files || !files.length) return;
        const imgFile = Array.from(files).find((f) => f.type.startsWith("image/"));
        if (imgFile) {
          e.preventDefault();
          this.readAndInsertImageFile(imgFile);
        }
      });

      this.el.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
          e.preventDefault();
          this.triggerLinkPickerFromSelection();
          return;
        }

        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "m") {
          e.preventDefault();
          this.openMathComposerAtSelection(e.shiftKey ? "block" : "inline");
          return;
        }

        if (e.key === "Tab") {
          const cell = this.findClosestCell();
          if (cell) {
            e.preventDefault();
            this.focusAdjacentCell(cell, e.shiftKey ? -1 : 1);
            return;
          }
        }

        if ((e.key === "Backspace" || e.key === "Delete") && this.selectedFigure) {
          const activeEl = document.activeElement;
          if (!activeEl || !activeEl.classList.contains("free-figcaption")) {
            e.preventDefault();
            this.removeSelectedFigure();
          }
          return;
        }

        if ((e.key === "Backspace" || e.key === "Delete") && this.selectedMathBlock) {
          const activeEl = document.activeElement;
          if (!activeEl || !activeEl.classList.contains("free-math-caption")) {
            e.preventDefault();
            this.removeSelectedMathBlock();
          }
        }
      });

      this.el.addEventListener("mousedown", (e) => {
        const handle = e.target.closest(".resize-handle");
        if (handle) {
          e.preventDefault();
          e.stopPropagation();
          this.startResizeFigure(handle.closest(".free-figure"), handle.dataset.dir, e);
        }
      });

      this.el.addEventListener("click", (e) => {
        const link = e.target.closest(".k-link");
        if (link) {
          e.preventDefault();
          e.stopPropagation();
          this.selectFigure(null);
          this.selectMathBlock(null);
          this.hideSelectionBubble();
          this.onLinkClick(link, e);
          return;
        }

        const inlineMath = e.target.closest(".math-inline");
        if (inlineMath) {
          e.preventDefault();
          e.stopPropagation();
          this.selectFigure(null);
          this.selectMathBlock(null);
          this.hideSelectionBubble();
          this.editExistingMathNode(inlineMath, "inline");
          return;
        }

        const mathBlock = e.target.closest("figure.free-math");
        if (mathBlock) {
          if (!e.target.closest(".free-math-caption")) e.stopPropagation();
          this.selectFigure(null);
          this.setActiveCell(null);
          this.hideSelectionBubble();
          this.selectMathBlock(mathBlock);
          return;
        }

        const figure = e.target.closest(".free-figure");
        if (figure) {
          if (!e.target.closest(".free-figcaption")) e.stopPropagation();
          this.selectMathBlock(null);
          this.selectFigure(figure);
          this.setActiveCell(null);
          this.hideSelectionBubble();
          return;
        }

        this.selectFigure(null);
        this.selectMathBlock(null);

        const cell = e.target.closest("td, th");
        if (cell && this.el.contains(cell)) {
          this.setActiveCell(cell);
        } else {
          this.setActiveCell(null);
        }
      });

      this.el.addEventListener("dblclick", (e) => {
        const mathBlock = e.target.closest("figure.free-math");
        if (mathBlock && !e.target.closest(".free-math-caption")) {
          e.preventDefault();
          e.stopPropagation();
          this.editExistingMathNode(mathBlock, "block");
        }
      });

      this.el.addEventListener("mouseover", (e) => {
        const link = e.target.closest(".k-link");
        if (link) this.onLinkHoverEnter(link);
      });
      this.el.addEventListener("mouseout", (e) => {
        const link = e.target.closest(".k-link");
        if (link && !link.contains(e.relatedTarget)) this.onLinkHoverLeave(link);
      });

      document.addEventListener("selectionchange", () => {
        this.syncBlockLabel();
        this.updateSelectionBubble();
        const cell = this.findClosestCell();
        if (cell) this.setActiveCell(cell);
      });

      window.addEventListener("mousemove", (e) => this.onResizeMove(e));
      window.addEventListener("mouseup", () => this.endResizeFigure());

      const pane = document.getElementById("primary-pane");
      if (pane) {
        pane.addEventListener("scroll", () => {
          if (this.selectedFigure) this.positionImageToolbar(this.selectedFigure);
          if (this.selectedMathBlock) this.positionMathToolbar(this.selectedMathBlock);
          if (this.activeCell) this.positionTableToolbar(this.activeCell);
          this.hideSelectionBubble();
        });
      }
    }

    bindToolbars() {
      document.querySelectorAll(".fb-btn[data-cmd]").forEach((btn) => {
        btn.addEventListener("mousedown", (e) => e.preventDefault());
        btn.addEventListener("click", () => this.execInlineCommand(btn.dataset.cmd));
      });

      document.querySelectorAll("[data-block-tag]").forEach((btn) => {
        btn.addEventListener("mousedown", (e) => e.preventDefault());
        btn.addEventListener("click", () => {
          this.restoreRange();
          document.execCommand("formatBlock", false, `<${btn.dataset.blockTag}>`);
          document.getElementById("block-popover").hidden = true;
          this.syncBlockLabel();
          this.emitChange();
        });
      });

      this.selectionBubble.addEventListener("mousedown", (e) => e.preventDefault());
      this.selectionBubble.querySelectorAll("button[data-bubble-cmd]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const cmd = btn.dataset.bubbleCmd;
          if (cmd === "link") {
            this.triggerLinkPickerFromSelection();
          } else if (cmd === "math") {
            this.openMathComposerAtSelection("inline");
          } else if (cmd === "wavy") {
            this.applyLineStyle("wavy-red");
            this.hideSelectionBubble();
          } else if (cmd === "quote") {
            this.restoreRange();
            document.execCommand("formatBlock", false, "<blockquote>");
            this.hideSelectionBubble();
            this.emitChange();
          } else {
            this.execInlineCommand(cmd);
            this.hideSelectionBubble();
          }
        });
      });

      this.selectionBubble.querySelectorAll("button[data-bubble-color]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.applyTextColor(btn.dataset.bubbleColor);
          this.hideSelectionBubble();
        });
      });

      this.selectionBubble.querySelectorAll("button[data-bubble-size]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.stepSelectionFontSize(Number(btn.dataset.bubbleSize));
        });
      });

      this.imageToolbar.addEventListener("mousedown", (e) => e.preventDefault());
      this.imageToolbar.querySelectorAll("button[data-img-align]").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (!this.selectedFigure) return;
          const align = btn.dataset.imgAlign;
          this.selectedFigure.setAttribute("data-align", align);
          if ((align === "float-left" || align === "float-right") && parseFloat(this.selectedFigure.style.width || "100") > 56) {
            this.setFigureWidth(this.selectedFigure, 44);
          }
          this.positionImageToolbar(this.selectedFigure);
          this.syncImageToolbarState();
          this.emitChange();
        });
      });

      this.imageToolbar.querySelectorAll("button[data-img-size]").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (!this.selectedFigure) return;
          this.setFigureWidth(this.selectedFigure, Number(btn.dataset.imgSize));
          this.positionImageToolbar(this.selectedFigure);
          this.emitChange();
        });
      });

      this.imageToolbar.querySelector("[data-img-action='delete']").addEventListener("click", () => {
        this.removeSelectedFigure();
      });

      this.tableToolbar.addEventListener("mousedown", (e) => e.preventDefault());
      this.tableToolbar.querySelectorAll("button[data-tbl-action]").forEach((btn) => {
        btn.addEventListener("click", () => this.handleTableAction(btn.dataset.tblAction));
      });

      if (this.mathToolbar) {
        this.mathToolbar.addEventListener("mousedown", (e) => e.preventDefault());
        this.mathToolbar.querySelectorAll("button[data-math-align]").forEach((btn) => {
          btn.addEventListener("click", () => {
            if (!this.selectedMathBlock) return;
            this.selectedMathBlock.setAttribute("data-align", btn.dataset.mathAlign);
            this.syncMathToolbarState();
            this.emitChange();
          });
        });
        this.mathToolbar.querySelectorAll("button[data-math-act]").forEach((btn) => {
          btn.addEventListener("click", () => {
            if (!this.selectedMathBlock) return;
            const act = btn.dataset.mathAct;
            if (act === "edit") {
              this.editExistingMathNode(this.selectedMathBlock, "block");
            } else if (act === "copy") {
              const latex = this.selectedMathBlock.getAttribute("data-latex") || "";
              if (navigator.clipboard) navigator.clipboard.writeText(latex).catch(() => {});
            } else if (act === "delete") {
              this.removeSelectedMathBlock();
            }
          });
        });
      }
    }

    execInlineCommand(cmd) {
      this.el.focus();
      if (cmd === "bold") document.execCommand("bold");
      else if (cmd === "italic") document.execCommand("italic");
      else if (cmd === "ul") document.execCommand("insertUnorderedList");
      else if (cmd === "ol") document.execCommand("insertOrderedList");
      else if (cmd === "highlight") this.toggleHighlight();
      this.emitChange();
    }

    toggleHighlight(bgColor) {
      this.restoreRange();
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
      const range = sel.getRangeAt(0);
      const ancestor = range.commonAncestorContainer;
      const existingMark = ancestor.nodeType === 1
        ? ancestor.closest("mark")
        : ancestor.parentElement && ancestor.parentElement.closest("mark");

      if (!bgColor && existingMark && this.el.contains(existingMark)) {
        existingMark.replaceWith(document.createTextNode(existingMark.textContent));
      } else if (bgColor === "clear") {
        if (existingMark && this.el.contains(existingMark)) {
          existingMark.replaceWith(document.createTextNode(existingMark.textContent));
        } else {
          document.execCommand("hiliteColor", false, "transparent");
        }
      } else {
        const mark = document.createElement("mark");
        if (bgColor) mark.style.background = bgColor;
        try {
          range.surroundContents(mark);
        } catch {
          mark.appendChild(range.extractContents());
          range.insertNode(mark);
        }
      }
      this.emitChange();
    }

    applyTextColor(hex) {
      this.restoreRange();
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return false;
      if (!hex || hex === "default") {
        document.execCommand("removeFormat");
      } else {
        document.execCommand("styleWithCSS", false, true);
        document.execCommand("foreColor", false, hex);
      }
      this.emitChange();
      return true;
    }

    applyInlineFont(cssFont) {
      if (!this.savedRange || this.savedRange.collapsed) return false;
      this.restoreRange();
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return false;
      const range = sel.getRangeAt(0);
      if (!this.el.contains(range.commonAncestorContainer)) return false;
      const span = document.createElement("span");
      span.style.fontFamily = cssFont;
      try {
        range.surroundContents(span);
      } catch {
        span.appendChild(range.extractContents());
        range.insertNode(span);
      }
      this.emitChange();
      return true;
    }

    applyInlineFontSize(pxOrReset) {
      if (!this.savedRange || this.savedRange.collapsed) return false;
      this.restoreRange();
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return false;
      const range = sel.getRangeAt(0);
      if (!this.el.contains(range.commonAncestorContainer)) return false;

      const ancestor = range.commonAncestorContainer;
      const existing = ancestor.nodeType === 1
        ? ancestor.closest(".inline-fs")
        : ancestor.parentElement && ancestor.parentElement.closest(".inline-fs");

      if (pxOrReset === "reset") {
        if (existing && this.el.contains(existing)) {
          existing.replaceWith(document.createTextNode(existing.textContent));
          this.emitChange();
        }
        return true;
      }

      const px = Math.max(11, Math.min(40, Number(pxOrReset)));
      if (existing && this.el.contains(existing) && existing.textContent.trim() === range.toString().trim()) {
        existing.style.fontSize = `${px}px`;
      } else {
        const span = document.createElement("span");
        span.className = "inline-fs";
        span.style.fontSize = `${px}px`;
        span.style.lineHeight = "1.65";
        try {
          range.surroundContents(span);
        } catch {
          const frag = range.extractContents();
          frag.querySelectorAll(".inline-fs").forEach((inner) => {
            inner.style.fontSize = "";
          });
          span.appendChild(frag);
          range.insertNode(span);
        }
        const nextRange = document.createRange();
        nextRange.selectNodeContents(span);
        sel.removeAllRanges();
        sel.addRange(nextRange);
        this.savedRange = nextRange.cloneRange();
      }
      const sizeLbl = document.getElementById("font-size-label");
      if (sizeLbl) sizeLbl.textContent = `${px}px`;
      this.emitChange();
      return true;
    }

    stepSelectionFontSize(delta) {
      this.restoreRange();
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
      let node = sel.anchorNode;
      if (node.nodeType === 3) node = node.parentElement;
      const curPx = Math.round(parseFloat(window.getComputedStyle(node).fontSize || "16"));
      const nextPx = Math.max(12, Math.min(36, curPx + delta));
      this.applyInlineFontSize(nextPx);
    }

    applyLineStyle(styleKey) {
      this.restoreRange();
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return false;
      const range = sel.getRangeAt(0);
      if (!this.el.contains(range.commonAncestorContainer)) return false;

      const ancestor = range.commonAncestorContainer;
      const existing = ancestor.nodeType === 1
        ? ancestor.closest(".u-line")
        : ancestor.parentElement && ancestor.parentElement.closest(".u-line");

      if (styleKey === "none") {
        if (existing && this.el.contains(existing)) {
          existing.replaceWith(document.createTextNode(existing.textContent));
          this.emitChange();
        }
        return true;
      }

      const cls = `u-line u-${styleKey}`;
      if (existing && this.el.contains(existing)) {
        existing.className = cls;
      } else {
        const span = document.createElement("span");
        span.className = cls;
        try {
          range.surroundContents(span);
        } catch {
          span.appendChild(range.extractContents());
          range.insertNode(span);
        }
      }
      this.emitChange();
      return true;
    }

    syncBlockLabel() {
      if (!this.blockTypeLabel) return;
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      let node = sel.anchorNode;
      if (!node || !this.el.contains(node)) return;
      if (node.nodeType === 3) node = node.parentElement;
      const block = node.closest("h2, h3, blockquote, p");
      const map = { h2: "一级标题", h3: "二级标题", blockquote: "引述", p: "正文" };
      this.blockTypeLabel.textContent = block ? map[block.tagName.toLowerCase()] || "正文" : "正文";

      const sizeLbl = document.getElementById("font-size-label");
      if (sizeLbl && node) {
        const px = Math.round(parseFloat(window.getComputedStyle(node).fontSize || "16"));
        if (!Number.isNaN(px) && px >= 10 && px <= 48) {
          sizeLbl.textContent = `${px}px`;
        }
      }
    }

    updateSelectionBubble() {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
        this.savedRange = null;
        this.hideSelectionBubble();
        return;
      }
      const range = sel.getRangeAt(0);
      if (!this.el.contains(range.commonAncestorContainer)) {
        this.savedRange = null;
        this.hideSelectionBubble();
        return;
      }
      const startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
      if (startEl && startEl.closest(".free-figure, .free-math")) {
        this.hideSelectionBubble();
        return;
      }
      if (!sel.toString().trim()) {
        this.hideSelectionBubble();
        return;
      }
      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;

      this.savedRange = range.cloneRange();
      this.selectionBubble.hidden = false;
      const bw = this.selectionBubble.offsetWidth;
      const bh = this.selectionBubble.offsetHeight;
      const left = Math.max(12, Math.min(window.innerWidth - bw - 12, rect.left + rect.width / 2 - bw / 2));
      const top = Math.max(12, rect.top - bh - 10);
      this.selectionBubble.style.left = `${left}px`;
      this.selectionBubble.style.top = `${top}px`;
    }

    hideSelectionBubble() {
      this.selectionBubble.hidden = true;
    }

    checkAtTrigger() {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return;
      const range = sel.getRangeAt(0);
      if (range.startContainer.nodeType !== 3) return;
      const textNode = range.startContainer;
      if (textNode.parentElement && textNode.parentElement.closest(".k-link, .free-figcaption")) return;

      const offset = range.startOffset;
      const textBefore = textNode.textContent.slice(0, offset);
      if (textBefore.endsWith("@") || textBefore.endsWith("＠")) {
        const triggerRange = document.createRange();
        triggerRange.setStart(textNode, offset - 1);
        triggerRange.setEnd(textNode, offset);
        this.atTriggerRange = triggerRange;
        this.savedRange = triggerRange.cloneRange();
        this.onOpenLinkPicker({
          rect: range.getBoundingClientRect(),
          initialQuery: "",
          selectedText: "",
          fromAt: true
        });
      }
    }

    triggerLinkPickerFromSelection() {
      const sel = window.getSelection();
      let range = this.savedRange;
      if (sel && sel.rangeCount > 0 && this.el.contains(sel.getRangeAt(0).commonAncestorContainer)) {
        range = sel.getRangeAt(0).cloneRange();
        this.savedRange = range;
      }
      this.atTriggerRange = null;
      const selectedText = range ? range.toString().trim() : "";
      let rect = range ? range.getBoundingClientRect() : null;
      if (!rect || (rect.left === 0 && rect.top === 0)) {
        const er = this.el.getBoundingClientRect();
        rect = { left: er.left + 80, bottom: er.top + 80, top: er.top + 60 };
      }
      this.hideSelectionBubble();
      this.onOpenLinkPicker({ rect, initialQuery: selectedText, selectedText, fromAt: false });
    }

    insertKnowledgeLink(targetId, label) {
      const targetRange = this.atTriggerRange || this.savedRange;
      this.restoreRange(targetRange);
      const sel = window.getSelection();
      let range;
      if (sel && sel.rangeCount > 0 && this.el.contains(sel.getRangeAt(0).commonAncestorContainer)) {
        range = sel.getRangeAt(0);
      } else {
        range = document.createRange();
        range.selectNodeContents(this.el);
        range.collapse(false);
      }

      range.deleteContents();
      const span = document.createElement("span");
      span.className = "k-link";
      span.setAttribute("data-target-id", targetId);
      span.setAttribute("contenteditable", "false");
      span.textContent = label;

      const zwsp = document.createTextNode("\u200B");
      range.insertNode(zwsp);
      range.insertNode(span);

      const afterRange = document.createRange();
      afterRange.setStartAfter(zwsp);
      afterRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(afterRange);

      this.atTriggerRange = null;
      this.savedRange = afterRange.cloneRange();
      this.emitChange();
    }

    /* ---------------- 自由调节图片 ---------------- */

    async readAndInsertImageFile(file) {
      const name = file.name ? file.name.replace(/\.[^.]+$/, "") : "插图";
      if (this.onUploadImageFile) {
        try {
          const url = await this.onUploadImageFile(file);
          if (url) {
            this.insertFreeImage(url, name, "");
            return;
          }
        } catch (err) {
          console.warn("Asset upload fallback to dataUrl:", err);
        }
      }
      const reader = new FileReader();
      reader.onload = (ev) => {
        this.insertFreeImage(ev.target.result, name, "");
      };
      reader.readAsDataURL(file);
    }

    insertFreeImage(url, alt = "插图", caption = "") {
      const figure = document.createElement("figure");
      figure.className = "free-figure";
      figure.setAttribute("data-align", "center");
      figure.setAttribute("contenteditable", "false");
      figure.style.width = "70%";
      figure.innerHTML = `
        <div class="free-figure-frame">
          <img src="${url}" alt="${this.escapeAttr(alt)}" />
          <span class="resize-handle handle-w" data-dir="w"></span>
          <span class="resize-handle handle-e" data-dir="e"></span>
          <span class="resize-handle handle-se" data-dir="se"></span>
          <span class="size-badge">70%</span>
        </div>
        <figcaption class="free-figcaption" contenteditable="true">${this.escapeHtml(caption)}</figcaption>
      `;

      this.insertBlockNode(figure);
      this.selectFigure(figure);
      this.emitChange();
    }

    selectFigure(figure) {
      if (this.selectedFigure && this.selectedFigure !== figure) {
        this.selectedFigure.classList.remove("selected");
      }
      this.selectedFigure = figure;
      if (figure) {
        figure.classList.add("selected");
        this.positionImageToolbar(figure);
        this.syncImageToolbarState();
      } else {
        this.imageToolbar.hidden = true;
      }
    }

    positionImageToolbar(figure) {
      const rect = figure.getBoundingClientRect();
      this.imageToolbar.hidden = false;
      const tw = this.imageToolbar.offsetWidth;
      const th = this.imageToolbar.offsetHeight;
      const left = Math.max(12, Math.min(window.innerWidth - tw - 12, rect.left + rect.width / 2 - tw / 2));
      const top = Math.max(92, rect.top - th - 10);
      this.imageToolbar.style.left = `${left}px`;
      this.imageToolbar.style.top = `${top}px`;
    }

    syncImageToolbarState() {
      if (!this.selectedFigure) return;
      const align = this.selectedFigure.getAttribute("data-align") || "center";
      this.imageToolbar.querySelectorAll("button[data-img-align]").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.imgAlign === align);
      });
    }

    setFigureWidth(figure, percent) {
      const clamped = Math.max(20, Math.min(100, Math.round(percent)));
      figure.style.width = `${clamped}%`;
      const badge = figure.querySelector(".size-badge");
      if (badge) badge.textContent = `${clamped}%`;
    }

    startResizeFigure(figure, dir, e) {
      this.selectFigure(figure);
      const containerWidth = this.el.clientWidth || 700;
      const startWidthPx = figure.getBoundingClientRect().width;
      figure.classList.add("resizing");
      this.resizingState = { figure, dir, startX: e.clientX, startWidthPx, containerWidth };
    }

    onResizeMove(e) {
      if (!this.resizingState) return;
      const { figure, dir, startX, startWidthPx, containerWidth } = this.resizingState;
      const dx = e.clientX - startX;
      const align = figure.getAttribute("data-align") || "center";
      let delta = dir === "w" ? -dx : dx;
      if (align === "center" && dir !== "se") delta *= 1.6;
      const nextPx = Math.max(110, Math.min(containerWidth, startWidthPx + delta));
      this.setFigureWidth(figure, (nextPx / containerWidth) * 100);
      this.positionImageToolbar(figure);
    }

    endResizeFigure() {
      if (!this.resizingState) return;
      this.resizingState.figure.classList.remove("resizing");
      this.resizingState = null;
      this.emitChange();
    }

    removeSelectedFigure() {
      if (!this.selectedFigure) return;
      const fig = this.selectedFigure;
      this.selectFigure(null);
      fig.remove();
      this.emitChange();
    }

    /* ---------------- 自由表格 ---------------- */

    insertTable(rows, cols) {
      const wrap = document.createElement("div");
      wrap.className = "free-table-wrap";
      const table = document.createElement("table");
      table.className = "free-table";

      const thead = document.createElement("thead");
      const headTr = document.createElement("tr");
      for (let c = 0; c < cols; c++) {
        const th = document.createElement("th");
        th.textContent = `列 ${c + 1}`;
        headTr.appendChild(th);
      }
      thead.appendChild(headTr);
      table.appendChild(thead);

      const tbody = document.createElement("tbody");
      for (let r = 0; r < Math.max(1, rows - 1); r++) {
        const tr = document.createElement("tr");
        for (let c = 0; c < cols; c++) {
          const td = document.createElement("td");
          td.innerHTML = "<br>";
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      wrap.appendChild(table);

      this.insertBlockNode(wrap);
      const firstCell = table.querySelector("th");
      if (firstCell) {
        this.focusCell(firstCell);
        this.setActiveCell(firstCell);
      }
      this.emitChange();
    }

    findClosestCell() {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return null;
      let node = sel.anchorNode;
      if (!node || !this.el.contains(node)) return null;
      if (node.nodeType === 3) node = node.parentElement;
      return node.closest("td, th");
    }

    setActiveCell(cell) {
      this.activeCell = cell;
      if (cell) {
        this.positionTableToolbar(cell);
      } else {
        this.tableToolbar.hidden = true;
      }
    }

    positionTableToolbar(cell) {
      const table = cell.closest("table");
      if (!table) return;
      const rect = table.getBoundingClientRect();
      this.tableToolbar.hidden = false;
      const tw = this.tableToolbar.offsetWidth;
      const th = this.tableToolbar.offsetHeight;
      const left = Math.max(12, Math.min(window.innerWidth - tw - 12, rect.left));
      const top = Math.max(92, rect.top - th - 8);
      this.tableToolbar.style.left = `${left}px`;
      this.tableToolbar.style.top = `${top}px`;
    }

    focusCell(cell) {
      const range = document.createRange();
      range.selectNodeContents(cell);
      range.collapse(false);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      cell.focus();
    }

    focusAdjacentCell(cell, delta) {
      const table = cell.closest("table");
      if (!table) return;
      const cells = Array.from(table.querySelectorAll("th, td"));
      const next = cells[cells.indexOf(cell) + delta];
      if (next) {
        this.focusCell(next);
        this.setActiveCell(next);
      }
    }

    handleTableAction(action) {
      if (!this.activeCell) return;
      const cell = this.activeCell;
      const tr = cell.closest("tr");
      const table = cell.closest("table");
      if (!tr || !table) return;
      const colIdx = Array.from(tr.children).indexOf(cell);

      if (action === "del-table") {
        (table.closest(".free-table-wrap") || table).remove();
        this.setActiveCell(null);
        this.emitChange();
        return;
      }

      if (action === "add-row-above" || action === "add-row-below") {
        const newTr = document.createElement("tr");
        for (let i = 0; i < tr.children.length; i++) {
          const td = document.createElement("td");
          td.innerHTML = "<br>";
          newTr.appendChild(td);
        }
        if (tr.parentElement.tagName === "THEAD") {
          const tbody = table.querySelector("tbody") || table.appendChild(document.createElement("tbody"));
          tbody.insertBefore(newTr, tbody.firstChild);
        } else if (action === "add-row-above") {
          tr.parentElement.insertBefore(newTr, tr);
        } else {
          tr.parentElement.insertBefore(newTr, tr.nextSibling);
        }
        const targetCell = newTr.children[colIdx] || newTr.children[0];
        this.focusCell(targetCell);
        this.setActiveCell(targetCell);
      } else if (action === "add-col-left" || action === "add-col-right") {
        const insertAt = action === "add-col-left" ? colIdx : colIdx + 1;
        table.querySelectorAll("tr").forEach((row) => {
          const isHead = row.parentElement.tagName === "THEAD";
          const newCell = document.createElement(isHead ? "th" : "td");
          newCell.innerHTML = isHead ? "新列" : "<br>";
          row.insertBefore(newCell, row.children[insertAt] || null);
        });
      } else if (action === "del-row") {
        if (table.querySelectorAll("tr").length <= 1) {
          (table.closest(".free-table-wrap") || table).remove();
          this.setActiveCell(null);
        } else {
          tr.remove();
          this.setActiveCell(table.querySelector("td, th") || null);
        }
      } else if (action === "del-col") {
        if (tr.children.length <= 1) {
          (table.closest(".free-table-wrap") || table).remove();
          this.setActiveCell(null);
        } else {
          table.querySelectorAll("tr").forEach((row) => {
            if (row.children[colIdx]) row.children[colIdx].remove();
          });
          this.setActiveCell(table.querySelector("td, th") || null);
        }
      }

      if (this.activeCell) this.positionTableToolbar(this.activeCell);
      this.emitChange();
    }

    insertBlockNode(blockEl) {
      let anchorBlock = null;
      const range = this.savedRange;
      if (range && this.el.contains(range.commonAncestorContainer)) {
        let node = range.endContainer;
        if (node.nodeType === 3) node = node.parentElement;
        while (node && node.parentElement !== this.el) node = node.parentElement;
        if (node && node.parentElement === this.el) anchorBlock = node;
      }

      const p = document.createElement("p");
      p.innerHTML = "<br>";
      if (anchorBlock) {
        anchorBlock.insertAdjacentElement("afterend", blockEl);
        blockEl.insertAdjacentElement("afterend", p);
      } else {
        this.el.appendChild(blockEl);
        this.el.appendChild(p);
      }
    }

    /* ---------------- 数学公式（行内 + 独立公式块 + $...$/$$ 瞬转） ---------------- */

    checkMathShortcut() {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return;
      const range = sel.getRangeAt(0);
      if (range.startContainer.nodeType !== 3) return;
      const textNode = range.startContainer;
      if (textNode.parentElement && textNode.parentElement.closest(".k-link, .math-inline, .free-figure, .free-math")) return;

      const offset = range.startOffset;
      const before = textNode.textContent.slice(0, offset);

      // 输入 $$ 直接唤起独立公式块编辑器（并删掉 $$，不留源码）
      if (before.trim() === "$$" && before.endsWith("$$")) {
        const delRange = document.createRange();
        delRange.setStart(textNode, offset - 2);
        delRange.setEnd(textNode, offset);
        const rect = delRange.getBoundingClientRect();
        delRange.deleteContents();
        this.savedRange = sel.getRangeAt(0).cloneRange();
        this.openMathComposerAtSelection("block", "", rect);
        return;
      }

      // 输入 $表达式$ 自动原地渲染成干净的行内公式（例如 $E=mc^2$）
      const m = before.match(/(?:^|[^\\$])\$([^$\n]+)\$$/);
      if (m && m[1].trim()) {
        const fullMatch = m[0];
        const latex = m[1].trim();
        const dollarSpanLen = latex.length + 2;
        const startPos = offset - dollarSpanLen;
        if (startPos >= 0 && textNode.textContent.slice(startPos, offset) === `$${latex}$`) {
          const repRange = document.createRange();
          repRange.setStart(textNode, startPos);
          repRange.setEnd(textNode, offset);
          this.savedRange = repRange.cloneRange();
          this.insertInlineMath(latex);
        }
      }
    }

    openMathComposerAtSelection(defaultMode = "inline", presetLatex = null, customRect = null) {
      const sel = window.getSelection();
      let range = this.savedRange;
      if (sel && sel.rangeCount > 0 && this.el.contains(sel.getRangeAt(0).commonAncestorContainer)) {
        range = sel.getRangeAt(0).cloneRange();
        this.savedRange = range;
      }
      const selectedText = range && !range.collapsed ? range.toString().trim() : "";
      let rect = customRect || (range ? range.getBoundingClientRect() : null);
      if (!rect || (rect.left === 0 && rect.top === 0)) {
        const er = this.el.getBoundingClientRect();
        rect = { left: er.left + 80, top: er.top + 80, bottom: er.top + 100 };
      }
      this.hideSelectionBubble();
      this.onOpenMathComposer({
        mode: defaultMode,
        latex: presetLatex !== null ? presetLatex : selectedText,
        rect,
        isEditing: false,
        onCommit: (latex, chosenMode) => {
          if (!latex) return;
          if (chosenMode === "block") {
            if (this.savedRange && !this.savedRange.collapsed) {
              this.restoreRange(this.savedRange);
              const s = window.getSelection();
              if (s && s.rangeCount > 0) s.getRangeAt(0).deleteContents();
            }
            this.insertBlockMath(latex);
          } else {
            this.insertInlineMath(latex);
          }
        }
      });
    }

    editExistingMathNode(node, currentMode) {
      const rect = node.getBoundingClientRect();
      const currentLatex = node.getAttribute("data-latex") || "";
      const captionText = currentMode === "block"
        ? (node.querySelector(".free-math-caption") ? node.querySelector(".free-math-caption").textContent : "")
        : "";
      this.selectMathBlock(null);
      this.onOpenMathComposer({
        mode: currentMode,
        latex: currentLatex,
        rect,
        isEditing: true,
        onCommit: (nextLatex, nextMode) => {
          if (!nextLatex) {
            node.remove();
            this.emitChange();
            return;
          }
          if (nextMode === currentMode) {
            node.setAttribute("data-latex", nextLatex);
            if (currentMode === "inline") {
              global.MathEngine.renderLatexToElement(nextLatex, node, false);
            } else {
              const stage = node.querySelector(".free-math-render");
              if (stage) global.MathEngine.renderLatexToElement(nextLatex, stage, true);
            }
            this.emitChange();
          } else if (nextMode === "block") {
            const block = this.createBlockMathElement(nextLatex, captionText);
            const hostP = node.closest("p, li, blockquote");
            node.remove();
            if (hostP && hostP.parentElement === this.el) {
              hostP.insertAdjacentElement("afterend", block);
              if (!hostP.textContent.trim() && !hostP.querySelector("img, .k-link, .math-inline")) {
                hostP.remove();
              }
            } else {
              this.el.appendChild(block);
            }
            this.selectMathBlock(block);
            this.emitChange();
          } else {
            const p = document.createElement("p");
            const span = this.createInlineMathElement(nextLatex);
            p.appendChild(span);
            p.appendChild(document.createTextNode("\u200B"));
            node.replaceWith(p);
            this.emitChange();
          }
        },
        onDelete: () => {
          node.remove();
          this.emitChange();
        }
      });
    }

    createInlineMathElement(latex) {
      const span = document.createElement("span");
      span.className = "math-inline";
      span.setAttribute("data-latex", latex);
      span.setAttribute("contenteditable", "false");
      if (global.MathEngine) {
        global.MathEngine.renderLatexToElement(latex, span, false);
      } else {
        span.textContent = latex;
      }
      return span;
    }

    createBlockMathElement(latex, caption = "") {
      const fig = document.createElement("figure");
      fig.className = "free-math";
      fig.setAttribute("data-latex", latex);
      fig.setAttribute("data-align", "center");
      fig.setAttribute("contenteditable", "false");
      fig.innerHTML = `
        <div class="free-math-render"></div>
        <figcaption class="free-math-caption" contenteditable="true">${this.escapeHtml(caption)}</figcaption>
      `;
      if (global.MathEngine) {
        global.MathEngine.renderLatexToElement(latex, fig.querySelector(".free-math-render"), true);
      }
      return fig;
    }

    insertInlineMath(latex) {
      this.restoreRange(this.savedRange);
      const sel = window.getSelection();
      let range;
      if (sel && sel.rangeCount > 0 && this.el.contains(sel.getRangeAt(0).commonAncestorContainer)) {
        range = sel.getRangeAt(0);
      } else {
        range = document.createRange();
        range.selectNodeContents(this.el);
        range.collapse(false);
      }
      range.deleteContents();
      const span = this.createInlineMathElement(latex);
      const zwsp = document.createTextNode("\u200B");
      range.insertNode(zwsp);
      range.insertNode(span);

      const afterRange = document.createRange();
      afterRange.setStartAfter(zwsp);
      afterRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(afterRange);
      this.savedRange = afterRange.cloneRange();
      this.emitChange();
    }

    insertBlockMath(latex, caption = "") {
      const fig = this.createBlockMathElement(latex, caption);
      this.insertBlockNode(fig);
      this.selectMathBlock(fig);
      this.emitChange();
    }

    selectMathBlock(block) {
      if (this.selectedMathBlock && this.selectedMathBlock !== block) {
        this.selectedMathBlock.classList.remove("selected");
      }
      this.selectedMathBlock = block;
      if (block && this.mathToolbar) {
        block.classList.add("selected");
        this.positionMathToolbar(block);
        this.syncMathToolbarState();
      } else if (this.mathToolbar) {
        this.mathToolbar.hidden = true;
      }
    }

    positionMathToolbar(block) {
      if (!this.mathToolbar) return;
      const rect = block.getBoundingClientRect();
      this.mathToolbar.hidden = false;
      const tw = this.mathToolbar.offsetWidth;
      const th = this.mathToolbar.offsetHeight;
      const left = Math.max(12, Math.min(window.innerWidth - tw - 12, rect.left + rect.width / 2 - tw / 2));
      const top = Math.max(96, rect.top - th - 10);
      this.mathToolbar.style.left = `${left}px`;
      this.mathToolbar.style.top = `${top}px`;
    }

    syncMathToolbarState() {
      if (!this.selectedMathBlock || !this.mathToolbar) return;
      const align = this.selectedMathBlock.getAttribute("data-align") || "center";
      this.mathToolbar.querySelectorAll("button[data-math-align]").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.mathAlign === align);
      });
    }

    removeSelectedMathBlock() {
      if (!this.selectedMathBlock) return;
      const node = this.selectedMathBlock;
      this.selectMathBlock(null);
      node.remove();
      this.emitChange();
    }

    clearSelectionOverlays() {
      this.selectFigure(null);
      this.selectMathBlock(null);
      this.setActiveCell(null);
      this.hideSelectionBubble();
    }

    emitChange() {
      this.onChange(this.getHtml());
    }

    escapeHtml(str) {
      return String(str || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }

    escapeAttr(str) {
      return this.escapeHtml(str).replace(/"/g, "&quot;");
    }
  }

  global.NotesEditor = NotesEditor;
})(window);
