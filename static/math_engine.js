/* ==========================================================================
   One Note 数学公式引擎（KaTeX 离线渲染 + 可视化双窗实时公式编辑器）
   - 支持两种公式形态：
     1. 行内公式（span.math-inline）：自然嵌入段落文字中
     2. 独立公式块（figure.free-math）：像图片/表格一样独立放在段落之间，支持居中/居左、编号与悬浮操作条
   - 极致输入体验：
     * 实时 KaTeX 预览（语法未输完时不报错不闪烁，平滑保留上一次有效渲染）
     * 4 类可视化符号与结构模板，点击即插入并自动定位光标到占位括号（选中文本时自动包裹！）
     * 自动配对括号 `{}` `()` `[]`，按 Tab 快速跳出右括号 `}`
     * 支持一键在「行内公式 ↔ 独立公式块」之间互转
   ========================================================================== */

(function (global) {
  const SYMBOL_GROUPS = [
    {
      id: "struct",
      name: "常用结构",
      items: [
        { label: "a/b", title: "分式", tpl: "\\frac{|}{|}", preview: "\\frac{a}{b}" },
        { label: "x²", title: "上标 / 幂", tpl: "^{|}", preview: "x^2" },
        { label: "xᵢ", title: "下标", tpl: "_{|}", preview: "x_i" },
        { label: "√x", title: "平方根", tpl: "\\sqrt{|}", preview: "\\sqrt{x}" },
        { label: "ⁿ√x", title: "n 次方根", tpl: "\\sqrt[n]{|}", preview: "\\sqrt[n]{x}" },
        { label: "( )", title: "自适应括号", tpl: "\\left( | \\right)", preview: "\\left(x\\right)" },
        { label: "矩阵", title: "2×2 矩阵", tpl: "\\begin{pmatrix}\n  | & b \\\\\n  c & d\n\\end{pmatrix}", preview: "" },
        { label: "方程组", title: "大括号方程组 / 分段函数", tpl: "\\begin{cases}\n  | \\\\\n  \n\\end{cases}", preview: "" },
        { label: "多行推导", title: "等号对齐多行推导", tpl: "\\begin{aligned}\n  | &=  \\\\\n  &= \n\\end{aligned}", preview: "" }
      ]
    },
    {
      id: "calc",
      name: "微积分与物理",
      items: [
        { label: "∫", title: "不定积分", tpl: "\\int | \\,dx" },
        { label: "∫ₐᵇ", title: "定积分", tpl: "\\int_{a}^{b} | \\,dx" },
        { label: "∑", title: "求和", tpl: "\\sum_{i=1}^{n} |" },
        { label: "∏", title: "连乘", tpl: "\\prod_{i=1}^{n} |" },
        { label: "∂/∂x", title: "偏导数", tpl: "\\frac{\\partial |}{\\partial x}" },
        { label: "d/dx", title: "导数", tpl: "\\frac{d|}{dx}" },
        { label: "∇", title: "梯度算子", tpl: "\\nabla " },
        { label: "lim", title: "极限", tpl: "\\lim_{x \\to 0} |" },
        { label: "向量", title: "向量 \\vec{v}", tpl: "\\vec{|}" },
        { label: "均值", title: "平均值 \\bar{x}", tpl: "\\bar{|}" },
        { label: "∞", title: "无穷大", tpl: "\\infty " },
        { label: "ℏ", title: "约化普朗克常数", tpl: "\\hbar " }
      ]
    },
    {
      id: "greek",
      name: "希腊字母",
      items: [
        { label: "α", title: "alpha", tpl: "\\alpha " },
        { label: "β", title: "beta", tpl: "\\beta " },
        { label: "γ", title: "gamma", tpl: "\\gamma " },
        { label: "δ", title: "delta", tpl: "\\delta " },
        { label: "Δ", title: "Delta（变化量）", tpl: "\\Delta " },
        { label: "ε", title: "epsilon", tpl: "\\varepsilon " },
        { label: "θ", title: "theta", tpl: "\\theta " },
        { label: "λ", title: "lambda", tpl: "\\lambda " },
        { label: "μ", title: "mu", tpl: "\\mu " },
        { label: "π", title: "pi", tpl: "\\pi " },
        { label: "ρ", title: "rho", tpl: "\\rho " },
        { label: "σ", title: "sigma", tpl: "\\sigma " },
        { label: "φ", title: "phi", tpl: "\\varphi " },
        { label: "ψ", title: "psi（波函数）", tpl: "\\psi " },
        { label: "ω", title: "omega", tpl: "\\omega " },
        { label: "Ω", title: "Omega（微观态数）", tpl: "\\Omega " }
      ]
    },
    {
      id: "rel",
      name: "运算与化学",
      items: [
        { label: "±", title: "正负号", tpl: "\\pm " },
        { label: "×", title: "乘号", tpl: "\\times " },
        { label: "·", title: "点乘", tpl: "\\cdot " },
        { label: "≈", title: "约等于", tpl: "\\approx " },
        { label: "≠", title: "不等于", tpl: "\\neq " },
        { label: "≤", title: "小于等于", tpl: "\\le " },
        { label: "≥", title: "大于等于", tpl: "\\ge " },
        { label: "∝", title: "正比于", tpl: "\\propto " },
        { label: "→", title: "趋向 / 反应箭头", tpl: "\\to " },
        { label: "⇌", title: "化学可逆反应", tpl: "\\rightleftharpoons " },
        { label: "⇒", title: "推出", tpl: "\\Rightarrow " },
        { label: "⇔", title: "等价于", tpl: "\\Leftrightarrow " },
        { label: "∈", title: "属于", tpl: "\\in " },
        { label: "∀", title: "任意", tpl: "\\forall " }
      ]
    }
  ];

  function renderLatexToElement(latex, targetEl, displayMode) {
    const clean = String(latex || "").trim();
    if (!clean) {
      targetEl.innerHTML = `<span class="math-empty">${displayMode ? "点击输入公式…" : "公式"}</span>`;
      return true;
    }
    if (!global.katex) {
      targetEl.textContent = clean;
      return true;
    }
    try {
      global.katex.render(clean, targetEl, {
        displayMode: Boolean(displayMode),
        throwOnError: true,
        strict: "ignore",
        trust: false
      });
      return true;
    } catch {
      return false;
    }
  }

  function renderAllIn(container) {
    if (!container) return;
    container.querySelectorAll(".math-inline[data-latex]").forEach((el) => {
      el.setAttribute("contenteditable", "false");
      const ok = renderLatexToElement(el.getAttribute("data-latex"), el, false);
      if (!ok) el.textContent = el.getAttribute("data-latex") || "";
    });
    container.querySelectorAll("figure.free-math[data-latex]").forEach((fig) => {
      fig.setAttribute("contenteditable", "false");
      const stage = fig.querySelector(".free-math-render");
      if (stage) {
        const ok = renderLatexToElement(fig.getAttribute("data-latex"), stage, true);
        if (!ok) stage.textContent = fig.getAttribute("data-latex") || "";
      }
      const cap = fig.querySelector(".free-math-caption");
      if (cap) cap.setAttribute("contenteditable", "true");
    });
  }

  class MathComposer {
    constructor() {
      this.el = document.getElementById("math-composer");
      this.previewEl = document.getElementById("math-preview-stage");
      this.statusEl = document.getElementById("math-preview-status");
      this.inputEl = document.getElementById("math-latex-input");
      this.tabsEl = document.getElementById("math-sym-tabs");
      this.gridEl = document.getElementById("math-sym-grid");
      this.hintEl = document.getElementById("math-shortcut-hint");
      this.deleteBtn = document.getElementById("btn-math-delete");

      this.mode = "inline"; // inline | block
      this.activeGroup = "struct";
      this.callbacks = null;
      this.lastValidHtml = "";

      this.renderTabs();
      this.renderSymbols();
      this.bindEvents();
    }

    isOpen() {
      return this.el && !this.el.hidden;
    }

    open(options) {
      // options: { mode, latex, rect, isEditing, onCommit(latex, mode), onDelete(), onCancel() }
      this.callbacks = options;
      this.mode = options.mode === "block" ? "block" : "inline";
      this.inputEl.value = options.latex || "";
      this.lastValidHtml = "";
      this.deleteBtn.hidden = !options.isEditing;
      this.syncModeUI();
      this.updatePreview();

      this.el.hidden = false;
      this.positionNear(options.rect);
      setTimeout(() => {
        this.inputEl.focus();
        if (options.isEditing) {
          this.inputEl.select();
        } else {
          const len = this.inputEl.value.length;
          this.inputEl.setSelectionRange(len, len);
        }
      }, 15);
    }

    close(triggerCancel = false) {
      if (!this.el || this.el.hidden) return;
      const cb = this.callbacks;
      this.el.hidden = true;
      this.callbacks = null;
      if (triggerCancel && cb && cb.onCancel) cb.onCancel();
    }

    positionNear(rect) {
      const cw = this.el.offsetWidth || 460;
      const ch = this.el.offsetHeight || 340;
      const r = rect || { left: window.innerWidth / 2 - cw / 2, top: 150, bottom: 180 };
      const left = Math.max(14, Math.min(window.innerWidth - cw - 14, r.left));
      let top = r.bottom + 10;
      if (top + ch > window.innerHeight - 14) {
        top = Math.max(58, r.top - ch - 10);
      }
      this.el.style.left = `${left}px`;
      this.el.style.top = `${top}px`;
    }

    syncModeUI() {
      this.el.querySelectorAll("[data-math-mode]").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.mathMode === this.mode);
      });
      this.inputEl.rows = this.mode === "block" ? 3 : 2;
      this.hintEl.textContent =
        this.mode === "block"
          ? "Ctrl+Enter 完成 · Enter 换行 · Tab 跳出括号"
          : "Enter 完成 · Shift+Enter 换行 · Tab 跳出括号";
      this.updatePreview();
    }

    updatePreview() {
      const raw = this.inputEl.value.trim();
      if (!raw) {
        this.previewEl.innerHTML = `<span class="math-placeholder-preview">${
          this.mode === "block" ? "在此实时预览独立公式，点击下方符号模板快速输入" : "实时预览行内公式，例如 ΔG = ΔH − TΔS"
        }</span>`;
        this.previewEl.classList.remove("is-typing-incomplete");
        this.statusEl.textContent = "";
        return;
      }
      const temp = document.createElement("div");
      const ok = renderLatexToElement(raw, temp, this.mode === "block");
      if (ok) {
        this.lastValidHtml = temp.innerHTML;
        this.previewEl.innerHTML = temp.innerHTML;
        this.previewEl.classList.remove("is-typing-incomplete");
        this.statusEl.textContent = "";
      } else {
        // 语法尚未输完时温柔保留上一次有效预览，不报丑红错、不闪烁
        if (this.lastValidHtml) {
          this.previewEl.innerHTML = this.lastValidHtml;
          this.previewEl.classList.add("is-typing-incomplete");
        }
        this.statusEl.textContent = "输入中…";
      }
    }

    renderTabs() {
      this.tabsEl.innerHTML = SYMBOL_GROUPS.map(
        (g) => `<button class="ms-tab ${g.id === this.activeGroup ? "active" : ""}" data-sg="${g.id}">${g.name}</button>`
      ).join("");
      this.tabsEl.querySelectorAll(".ms-tab").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.activeGroup = btn.dataset.sg;
          this.renderTabs();
          this.renderSymbols();
          this.inputEl.focus();
        });
      });
    }

    renderSymbols() {
      const group = SYMBOL_GROUPS.find((g) => g.id === this.activeGroup) || SYMBOL_GROUPS[0];
      this.gridEl.innerHTML = group.items
        .map(
          (item, idx) =>
            `<button class="ms-btn" data-si="${idx}" title="${item.title}">${item.label}</button>`
        )
        .join("");
      this.gridEl.querySelectorAll(".ms-btn").forEach((btn) => {
        btn.addEventListener("mousedown", (e) => e.preventDefault());
        btn.addEventListener("click", () => {
          const item = group.items[Number(btn.dataset.si)];
          if (item) this.insertTemplate(item.tpl);
        });
      });
    }

    insertTemplate(tpl) {
      const el = this.inputEl;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const selected = el.value.slice(start, end);
      const before = el.value.slice(0, start);
      const after = el.value.slice(end);

      let inserted = tpl;
      let cursorOffset = inserted.length;

      const firstBar = inserted.indexOf("|");
      if (firstBar !== -1) {
        if (selected) {
          // 选中内容自动填入第一个槽位，并把光标移到第二个槽位（如选中分子点分式直接填分子并跳到分母！）
          inserted = inserted.slice(0, firstBar) + selected + inserted.slice(firstBar + 1);
          const secondBar = inserted.indexOf("|");
          if (secondBar !== -1) {
            inserted = inserted.slice(0, secondBar) + inserted.slice(secondBar + 1);
            cursorOffset = secondBar;
          } else {
            cursorOffset = firstBar + selected.length;
          }
        } else {
          inserted = inserted.replace(/\|/g, "");
          cursorOffset = firstBar;
        }
      }

      el.value = before + inserted + after;
      const nextPos = start + cursorOffset;
      el.focus();
      el.setSelectionRange(nextPos, nextPos);
      this.updatePreview();
    }

    commit() {
      const cb = this.callbacks;
      const latex = this.inputEl.value.trim();
      const mode = this.mode;
      this.close(false);
      if (cb && cb.onCommit) cb.onCommit(latex, mode);
    }

    bindEvents() {
      this.el.querySelectorAll("[data-math-mode]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.mode = btn.dataset.mathMode;
          this.syncModeUI();
          this.inputEl.focus();
        });
      });

      this.inputEl.addEventListener("input", () => this.updatePreview());

      this.inputEl.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          this.close(true);
          return;
        }

        // 确认快捷键：行内公式 Enter 确认，独立块公式 Ctrl+Enter 确认
        if (e.key === "Enter") {
          if (this.mode === "inline" && !e.shiftKey) {
            e.preventDefault();
            this.commit();
            return;
          }
          if (this.mode === "block" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            this.commit();
            return;
          }
        }

        // Tab 快速跳出最近的右括号 `}` / `)` / `]`
        if (e.key === "Tab") {
          const val = this.inputEl.value;
          const pos = this.inputEl.selectionEnd;
          const nextClose = val.slice(pos).search(/[}\)\]]/);
          if (nextClose !== -1) {
            e.preventDefault();
            const jump = pos + nextClose + 1;
            this.inputEl.setSelectionRange(jump, jump);
          }
          return;
        }

        // 智能括号自动配对
        const pairs = { "{": "}", "(": ")", "[": "]" };
        if (pairs[e.key] && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const start = this.inputEl.selectionStart;
          const end = this.inputEl.selectionEnd;
          const sel = this.inputEl.value.slice(start, end);
          e.preventDefault();
          const close = pairs[e.key];
          this.inputEl.value =
            this.inputEl.value.slice(0, start) + e.key + sel + close + this.inputEl.value.slice(end);
          this.inputEl.setSelectionRange(start + 1, start + 1 + sel.length);
          this.updatePreview();
        }
      });

      document.getElementById("btn-math-confirm").addEventListener("click", () => this.commit());
      document.getElementById("btn-math-cancel").addEventListener("click", () => this.close(true));
      document.getElementById("btn-math-close").addEventListener("click", () => this.close(true));
      this.deleteBtn.addEventListener("click", () => {
        const cb = this.callbacks;
        this.close(false);
        if (cb && cb.onDelete) cb.onDelete();
      });
    }
  }

  global.MathEngine = {
    renderLatexToElement,
    renderAllIn,
    MathComposer
  };
})(window);
