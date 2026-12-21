/* ==========================================================================
   极度流畅 1:1 Obsidian 关系图谱引擎（零抽搐临界阻尼 Verlet + 随缩放点状背景）
   解决“一抽一抽”的四大核心工程优化：
   1. 严格 C1 光滑力场（柔和库仑斥力 + 二次平滑缓冲 + 柔和避线，彻底消灭硬碰撞反弹震荡）
   2. 帧率无关临界阻尼积分（velocityDecay = 0.85 + 最大速度限幅 + 平滑衰减至 0，丝滑如油）
   3. 固定下方文字锚点（取消上下跳动翻转，配合平滑防重叠透明度过渡，文字稳如磐石）
   4. 随相机平移缩放的 Obsidian 原生点阵 CanvasPattern 背景 + 空闲零消耗智能休眠
   ========================================================================== */

(function (global) {
  const FOLDER_PALETTE_LIGHT = ["#7F6DF2", "#3B7A9E", "#2F856B", "#C06C47", "#9C5A8C", "#A8842E"];
  const FOLDER_PALETTE_DARK = ["#A882FF", "#60A5FA", "#34D399", "#FB923C", "#F472B6", "#FBBF24"];

  class KnowledgeGraphView {
    constructor(canvas, tooltipEl, options = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d", { alpha: false });
      this.tooltip = tooltipEl;
      this.onNodeClick = options.onNodeClick || (() => {});
      this.onTagClick = options.onTagClick || (() => {});

      this.settings = Object.assign(
        {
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
        options.settings || {}
      );

      this.nodes = [];
      this.edges = [];
      this.activeDocId = null;
      this.lastTopologyKey = "";

      // 平滑相机（丝滑惯性缩放和平移）
      this.scale = 1;
      this.offsetX = 0;
      this.offsetY = 0;
      this.targetScale = 1;
      this.targetOffsetX = 0;
      this.targetOffsetY = 0;
      this.width = 0;
      this.height = 0;

      // 临界阻尼力学参数（极度顺滑、绝不抽搐）
      this.alpha = 0;
      this.alphaTarget = 0;
      this.alphaDecay = 0.032;

      this.hoveredNode = null;
      this.draggingNode = null;
      this.isPanning = false;
      this.panStart = { x: 0, y: 0 };
      this.pointerDownPos = { x: 0, y: 0 };
      this.movedDuringDrag = false;

      this.animFrame = null;
      this.dirty = true;
      this.lastTheme = "";
      this.dotPattern = null;
      this.timelapseTimer = null;
      this.timelapseCount = Infinity;

      this.bindInteractions();
      this.resize();
      window.addEventListener("resize", () => this.resize());
      if (typeof ResizeObserver !== "undefined" && this.canvas.parentElement) {
        this._ro = new ResizeObserver(() => this.resize());
        this._ro.observe(this.canvas.parentElement);
      }
      this.startLoop();
    }

    markDirty() {
      this.dirty = true;
      this.startLoop();
    }

    updateSettings(patch, reheat = false) {
      Object.assign(this.settings, patch);
      if (reheat) {
        this.alpha = Math.max(this.alpha, 0.52);
      }
      this.markDirty();
    }

    resize() {
      const parent = this.canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      // 强制至少 2x 超采样（高分屏按原生 DPR），彻底消灭 Canvas 模糊！
      const dpr = Math.max(2, window.devicePixelRatio || 1);
      const nextW = Math.floor(rect.width);
      const nextH = Math.floor(rect.height);
      const changed = Math.abs(nextW - this.width) > 1 || Math.abs(nextH - this.height) > 1 || this.dpr !== dpr;
      if (!changed && this.canvas.width === Math.round(nextW * dpr) && this.canvas.height === Math.round(nextH * dpr)) {
        return;
      }
      this.dpr = dpr;
      this.width = nextW;
      this.height = nextH;
      this.canvas.style.width = `${nextW}px`;
      this.canvas.style.height = `${nextH}px`;
      this.canvas.width = Math.round(nextW * dpr);
      this.canvas.height = Math.round(nextH * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (this.nodes.length > 0 && !this.draggingNode) {
        this.fitToView(false);
      }
      this.render();
      this.dirty = false;
    }

    computeTopologyKey(nodes, edges) {
      const nKey = nodes.map((n) => `${n.id}:${n.kind || "doc"}`).sort().join(",");
      const eKey = edges.map((e) => `${e.source}->${e.target}`).sort().join("|");
      return `${nKey}::${eKey}`;
    }

    setData(nodes, edges, activeDocId, opts = {}) {
      const topologyKey = this.computeTopologyKey(nodes, edges);
      const forceRelayout = Boolean(opts.forceRelayout);

      // 拓扑无变化：静默更新标题与高亮，绝对不动物理引擎
      if (!forceRelayout && topologyKey === this.lastTopologyKey && this.nodes.length === nodes.length) {
        this.activeDocId = activeDocId;
        const freshMap = new Map(nodes.map((n) => [n.id, n]));
        for (const existing of this.nodes) {
          const fresh = freshMap.get(existing.id);
          if (fresh) {
            existing.title = fresh.title;
            existing.folderName = fresh.folderName;
            existing.groupIndex = fresh.groupIndex || 0;
            existing.excerpt = fresh.excerpt;
            existing.degree = fresh.degree;
            existing.baseR = this.calcBaseRadius(fresh);
          }
        }
        this.markDirty();
        return;
      }

      const prevMap = forceRelayout ? new Map() : new Map(this.nodes.map((n) => [n.id, n]));
      this.lastTopologyKey = topologyKey;
      this.activeDocId = activeDocId;
      this.stopTimelapse();

      const degCount = new Map(nodes.map((n) => [n.id, 0]));
      for (const e of edges) {
        degCount.set(e.source, (degCount.get(e.source) || 0) + 1);
        degCount.set(e.target, (degCount.get(e.target) || 0) + 1);
      }

      const sorted = nodes.slice().sort((a, b) => {
        if (a.id === activeDocId) return -1;
        if (b.id === activeDocId) return 1;
        if (a.kind !== b.kind) return a.kind === "tag" ? 1 : -1;
        return (degCount.get(b.id) || 0) - (degCount.get(a.id) || 0);
      });
      const rankMap = new Map(sorted.map((n, i) => [n.id, i]));
      const goldenAngle = Math.PI * (3 - Math.sqrt(5));
      const isFresh = forceRelayout || prevMap.size === 0;

      this.nodes = nodes.map((n, order) => {
        const old = prevMap.get(n.id);
        const rank = rankMap.get(n.id) || 0;
        const spiralR = rank === 0 ? 0 : 62 * Math.sqrt(rank) * (n.kind === "tag" ? 1.24 : 1);
        const theta = rank * goldenAngle;

        return {
          ...n,
          order,
          simDeg: Math.max(1, degCount.get(n.id) || 1),
          x: old ? old.x : Math.cos(theta) * spiralR,
          y: old ? old.y : Math.sin(theta) * spiralR,
          vx: 0,
          vy: 0,
          fx: null,
          fy: null,
          baseR: this.calcBaseRadius(n),
          labelHalfW: this.measureLabelHalfWidth(n.title),
          labelAnchor: old ? old.labelAnchor : 0,
          labelOffX: old ? old.labelOffX : 0,
          labelOffY: old ? old.labelOffY : 12,
          labelInit: Boolean(old && old.labelInit),
          visAlpha: old ? old.visAlpha : 0.1,
          visGlow: old ? old.visGlow : (n.id === activeDocId ? 1 : 0),
          visHover: old ? old.visHover : 0
        };
      });

      this.edges = edges.map((e) => ({ ...e, visAlpha: 1, visHot: 0 }));

      // 预计算解开交叉，留一点柔和余韵优雅滑入定型（绝无抽搐）
      const warmSteps = isFresh ? 68 : 22;
      this.alpha = 0.88;
      for (let i = 0; i < warmSteps; i++) {
        this.stepPhysics(1);
        this.alpha *= 0.975;
      }

      this.alpha = isFresh ? 0.34 : 0.18;
      this.fitToView(!isFresh);
      this.markDirty();
    }

    calcBaseRadius(node) {
      if (node.kind === "tag") return 3.6;
      return Math.max(3.8, Math.min(8.4, 3.8 + Math.sqrt(Math.max(0, node.degree)) * 1.5));
    }

    measureLabelHalfWidth(title) {
      const text = String(title || "");
      const maxLen = this.width > 520 ? 15 : 10;
      const clipped = text.length > maxLen ? text.slice(0, maxLen) + "…" : text;
      const fontSize = this.width > 520 ? 12.5 : 11.5;
      this.ctx.font = `500 ${fontSize}px "Helvetica Neue", "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif`;
      return Math.max(24, this.ctx.measureText(clipped).width / 2 + 8);
    }

    fitToView(animate = true) {
      if (!this.nodes.length || !this.width || !this.height) return;
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const n of this.nodes) {
        if (n.x < minX) minX = n.x;
        if (n.x > maxX) maxX = n.x;
        if (n.y < minY) minY = n.y;
        if (n.y > maxY) maxY = n.y;
      }
      const padX = Math.min(84, this.width * 0.22);
      const padY = Math.min(76, this.height * 0.22);
      const spanX = Math.max(120, maxX - minX);
      const spanY = Math.max(120, maxY - minY);
      const availW = Math.max(80, this.width - padX * 2);
      const availH = Math.max(80, this.height - padY * 2);
      const nextScale = Math.max(0.45, Math.min(1.22, Math.min(availW / spanX, availH / spanY)));
      const midX = (minX + maxX) / 2;
      const midY = (minY + maxY) / 2;

      this.targetScale = nextScale;
      this.targetOffsetX = this.width / 2 - midX * nextScale;
      this.targetOffsetY = this.height / 2 - midY * nextScale;

      if (!animate) {
        this.scale = this.targetScale;
        this.offsetX = this.targetOffsetX;
        this.offsetY = this.targetOffsetY;
      }
      this.markDirty();
    }

    playTimelapse() {
      if (this.nodes.length <= 1) return;
      this.stopTimelapse();
      this.timelapseCount = 1;
      this.alpha = 0.45;
      this.markDirty();
      this.timelapseTimer = setInterval(() => {
        this.timelapseCount++;
        this.alpha = Math.max(this.alpha, 0.26);
        this.markDirty();
        if (this.timelapseCount >= this.nodes.length) {
          this.stopTimelapse();
          setTimeout(() => this.fitToView(true), 280);
        }
      }, 240);
    }

    stopTimelapse() {
      if (this.timelapseTimer) {
        clearInterval(this.timelapseTimer);
        this.timelapseTimer = null;
      }
      this.timelapseCount = Infinity;
    }

    /* ---------------- 帧率无关 60/120fps 顺滑主循环（自动休眠零卡顿） ---------------- */

    startLoop() {
      if (this.animFrame) return;
      let lastTs = performance.now();

      const tick = (now) => {
        const dt = Math.min(0.032, Math.max(0.001, (now - lastTs) / 1000));
        lastTs = now;
        const step = dt * 60; // 统一归一化到 60Hz 基准步长

        let keepGoing = false;

        if (this.width > 10 && this.height > 10 && this.canvas.offsetParent !== null) {
          // 1. 临界阻尼物理步进（丝滑衰减至 0，无任何突跳）
          if (this.alpha > 0.0012 || this.alphaTarget > 0) {
            const decayRate = 1 - Math.exp(-this.alphaDecay * 60 * dt);
            this.alpha += (this.alphaTarget - this.alpha) * decayRate;
            if (this.alpha < 0.0012 && this.alphaTarget === 0) {
              this.alpha = 0;
              for (const n of this.nodes) { n.vx = 0; n.vy = 0; }
            } else {
              this.stepPhysics(step);
              keepGoing = true;
            }
            this.dirty = true;
          }

          // 2. 帧率无关平滑相机缓动
          if (!this.isPanning) {
            const camK = 1 - Math.exp(-14 * dt);
            const ds = this.targetScale - this.scale;
            const dx = this.targetOffsetX - this.offsetX;
            const dy = this.targetOffsetY - this.offsetY;
            if (Math.abs(ds) > 0.0005 || Math.abs(dx) > 0.15 || Math.abs(dy) > 0.15) {
              this.scale += ds * camK;
              this.offsetX += dx * camK;
              this.offsetY += dy * camK;
              this.dirty = true;
              keepGoing = true;
            } else {
              this.scale = this.targetScale;
              this.offsetX = this.targetOffsetX;
              this.offsetY = this.targetOffsetY;
            }
          }

          // 3. 帧率无关液态聚光灯插值 & 顺滑标签避让插值
          const visMoving = this.stepVisualLerp(dt);
          const lblMoving = this.stepLabelPlacement(dt);
          if (visMoving || lblMoving) {
            this.dirty = true;
            keepGoing = true;
          }

          if (this.dirty) {
            this.render();
            this.dirty = false;
          }
        }

        if (keepGoing) {
          this.animFrame = requestAnimationFrame(tick);
        } else {
          this.animFrame = null;
        }
      };

      this.animFrame = requestAnimationFrame(tick);
    }

    stepVisualLerp(dt) {
      const hoverId = this.hoveredNode ? this.hoveredNode.id : null;
      const connected = new Set();
      if (hoverId) {
        connected.add(hoverId);
        for (const e of this.edges) {
          if (e.source === hoverId) connected.add(e.target);
          if (e.target === hoverId) connected.add(e.source);
        }
      }

      const k = 1 - Math.exp(-13 * dt);
      let moving = false;
      const ease = (cur, tgt) => {
        const diff = tgt - cur;
        if (Math.abs(diff) < 0.004) return tgt;
        moving = true;
        return cur + diff * k;
      };

      for (const n of this.nodes) {
        const visible = n.order < this.timelapseCount;
        const isHot = hoverId ? connected.has(n.id) : true;
        n.visAlpha = ease(n.visAlpha, !visible ? 0 : (hoverId && !isHot ? 0.14 : 1));
        n.visGlow = ease(n.visGlow, (n.id === this.activeDocId || hoverId === n.id) ? 1 : 0);
        n.visHover = ease(n.visHover, hoverId === n.id ? 1 : (hoverId && isHot ? 0.5 : 0));
      }

      for (const e of this.edges) {
        const isHot = hoverId
          ? (e.source === hoverId || e.target === hoverId)
          : (e.source === this.activeDocId || e.target === this.activeDocId);
        e.visAlpha = ease(e.visAlpha, hoverId && !isHot ? 0.09 : 1);
        e.visHot = ease(e.visHot, isHot ? 1 : 0);
      }

      return moving;
    }

    /* ---------------- 严格 C1 连续临界阻尼力场（零震荡、零抽搐） ---------------- */

    stepPhysics(step) {
      const nodes = this.nodes;
      const n = nodes.length;
      if (n === 0) return;

      const s = this.settings;
      const alpha = this.alpha;
      const nodeMap = new Map(nodes.map((node) => [node.id, node]));

      // 1. 柔和库仑斥力 + 各向异性文字矩形安全区斥力（物理层防止横向并排节点的文字打架）
      const baseCharge = 2200 + s.repelForce * 7800;
      const softMinDist = 92 + s.nodeSize * 20;

      for (let i = 0; i < n; i++) {
        const a = nodes[i];
        if (a.order >= this.timelapseCount) continue;
        for (let j = i + 1; j < n; j++) {
          const b = nodes[j];
          if (b.order >= this.timelapseCount) continue;
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          const distSq = dx * dx + dy * dy + 1800;
          const dist = Math.sqrt(distSq);
          const hubFactor = 1 + 0.14 * Math.min(5, a.simDeg + b.simDeg);

          let f = ((baseCharge * hubFactor) / distSq) * alpha * step;
          if (dist < softMinDist) {
            const u = 1 - dist / softMinDist;
            f += u * u * 5.2 * alpha * step;
          }

          const nx = dx / dist;
          const ny = dy / dist;
          a.vx -= nx * f;
          a.vy -= ny * f;
          b.vx += nx * f;
          b.vy += ny * f;

          // 文字矩形安全区平滑排斥（宽矩形包络，严格 C1 连续，零抽搐）
          const needX = (a.labelHalfW || 44) + (b.labelHalfW || 44) + 12;
          const needY = 36;
          const ex = dx / needX;
          const ey = dy / needY;
          const eDist = Math.sqrt(ex * ex + ey * ey) || 0.001;
          if (eDist < 1.0) {
            const u = 1 - eDist;
            const push = u * u * 3.8 * alpha * step;
            // 当两节点水平并排时，同时给予轻微垂直错开，避免把窄侧边栏横向撑爆
            const px = (ex / eDist) * push * 0.72;
            const py = ((ey / eDist) + (Math.abs(ey) < 0.15 ? (i % 2 === 0 ? 0.35 : -0.35) : 0)) * push * 0.95;
            a.vx -= px;
            a.vy -= py;
            b.vx += px;
            b.vy += py;
          }
        }
      }

      // 2. D3-Force 度数加权弹簧连线
      const idealLen = 96 + s.linkDistance * 145;
      const linkStrength = 0.042 + s.linkForce * 0.085;

      for (const edge of this.edges) {
        const a = nodeMap.get(edge.source);
        const b = nodeMap.get(edge.target);
        if (!a || !b || a.order >= this.timelapseCount || b.order >= this.timelapseCount) continue;

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 0.5;
        const targetDist = (a.kind === "tag" || b.kind === "tag") ? idealLen * 0.88 : idealLen;
        const k = ((dist - targetDist) / dist) * (1 / Math.min(a.simDeg, b.simDeg)) * linkStrength * alpha * step;
        const bias = a.simDeg / (a.simDeg + b.simDeg);

        b.vx -= dx * k * bias;
        b.vy -= dy * k * bias;
        a.vx += dx * k * (1 - bias);
        a.vy += dy * k * (1 - bias);
      }

      // 3. 光滑二次节点避线排斥（让线条清晰穿过空隙，绝不震荡）
      const clearR = 34 + s.linkDistance * 12;
      for (const edge of this.edges) {
        const a = nodeMap.get(edge.source);
        const b = nodeMap.get(edge.target);
        if (!a || !b || a.order >= this.timelapseCount || b.order >= this.timelapseCount) continue;
        const abx = b.x - a.x;
        const aby = b.y - a.y;
        const abLenSq = abx * abx + aby * aby;
        if (abLenSq < 100) continue;

        for (let i = 0; i < n; i++) {
          const p = nodes[i];
          if (p === a || p === b || p.order >= this.timelapseCount) continue;
          const t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / abLenSq;
          if (t <= 0.14 || t >= 0.86) continue;
          const qx = a.x + t * abx;
          const qy = a.y + t * aby;
          const dx = p.x - qx;
          const dy = p.y - qy;
          const d = Math.sqrt(dx * dx + dy * dy) || 0.1;
          if (d < clearR) {
            const u = 1 - d / clearR;
            const push = u * u * 1.35 * alpha * step;
            p.vx += (dx / d) * push;
            p.vy += (dy / d) * push;
          }
        }
      }

      // 4. 柔和向心力 + 临界阻尼速度积分 + 限速护栏
      const centerK = (0.012 + s.centerForce * 0.045) * alpha * step;
      const damp = Math.pow(0.84, step);
      const maxSpeed = 12;

      for (const node of nodes) {
        if (node.order >= this.timelapseCount) continue;
        if (node.fx !== null && node.fy !== null) {
          node.x = node.fx;
          node.y = node.fy;
          node.vx = 0;
          node.vy = 0;
          continue;
        }
        node.vx = (node.vx - node.x * centerK) * damp;
        node.vy = (node.vy - node.y * centerK) * damp;
        const sp = Math.hypot(node.vx, node.vy);
        if (sp > maxSpeed) {
          node.vx = (node.vx / sp) * maxSpeed;
          node.vy = (node.vy / sp) * maxSpeed;
        }
        node.x += node.vx * step;
        node.y += node.vy * step;
      }
    }

    /* ---------------- 交互（顺滑拖拽、平移与平滑缩放） ---------------- */

    screenToWorld(sx, sy) {
      return {
        x: (sx - this.offsetX) / this.scale,
        y: (sy - this.offsetY) / this.scale
      };
    }

    findNodeAt(sx, sy) {
      const pt = this.screenToWorld(sx, sy);
      const hitPad = 9 / Math.max(0.45, this.scale);
      for (let i = this.nodes.length - 1; i >= 0; i--) {
        const n = this.nodes[i];
        if (n.order >= this.timelapseCount) continue;
        const r = n.baseR * this.settings.nodeSize;
        const dx = pt.x - n.x;
        const dy = pt.y - n.y;
        if (dx * dx + dy * dy <= (r + hitPad) * (r + hitPad)) return n;
      }
      return null;
    }

    bindInteractions() {
      const getPos = (e) => {
        const rect = this.canvas.getBoundingClientRect();
        return { x: e.clientX - rect.left, y: e.clientY - rect.top };
      };

      this.canvas.addEventListener("mousedown", (e) => {
        const pos = getPos(e);
        this.pointerDownPos = pos;
        this.movedDuringDrag = false;
        const hit = this.findNodeAt(pos.x, pos.y);
        if (hit) {
          this.draggingNode = hit;
          const w = this.screenToWorld(pos.x, pos.y);
          hit.fx = w.x;
          hit.fy = w.y;
          this.alphaTarget = 0.25;
          this.alpha = Math.max(this.alpha, 0.3);
          this.canvas.style.cursor = "grabbing";
          this.markDirty();
        } else {
          this.isPanning = true;
          this.canvas.style.cursor = "grabbing";
          this.panStart = { x: pos.x - this.offsetX, y: pos.y - this.offsetY };
        }
      });

      this.canvas.addEventListener("mousemove", (e) => {
        const pos = getPos(e);
        if (Math.hypot(pos.x - this.pointerDownPos.x, pos.y - this.pointerDownPos.y) > 4) {
          this.movedDuringDrag = true;
        }

        if (this.draggingNode) {
          const w = this.screenToWorld(pos.x, pos.y);
          this.draggingNode.fx = w.x;
          this.draggingNode.fy = w.y;
          this.draggingNode.x = w.x;
          this.draggingNode.y = w.y;
          this.markDirty();
          this.updateTooltip(this.draggingNode, pos.x, pos.y);
          return;
        }

        if (this.isPanning) {
          this.offsetX = pos.x - this.panStart.x;
          this.offsetY = pos.y - this.panStart.y;
          this.targetOffsetX = this.offsetX;
          this.targetOffsetY = this.offsetY;
          this.markDirty();
          return;
        }

        const hit = this.findNodeAt(pos.x, pos.y);
        if (hit !== this.hoveredNode) {
          this.hoveredNode = hit;
          this.canvas.style.cursor = hit ? "pointer" : "grab";
          this.markDirty();
        }
        this.updateTooltip(hit, pos.x, pos.y);
      });

      const endPointer = () => {
        if (this.draggingNode) {
          const clicked = !this.movedDuringDrag ? this.draggingNode : null;
          this.draggingNode.fx = null;
          this.draggingNode.fy = null;
          this.draggingNode = null;
          this.alphaTarget = 0;
          this.markDirty();
          if (clicked) {
            if (clicked.kind === "tag") this.onTagClick(clicked.tagName);
            else this.onNodeClick(clicked.id);
          }
        }
        this.isPanning = false;
        this.canvas.style.cursor = this.hoveredNode ? "pointer" : "grab";
      };

      this.canvas.addEventListener("mouseup", endPointer);
      this.canvas.addEventListener("mouseleave", () => {
        if (this.draggingNode) {
          this.draggingNode.fx = null;
          this.draggingNode.fy = null;
          this.draggingNode = null;
          this.alphaTarget = 0;
        }
        this.isPanning = false;
        if (this.hoveredNode) {
          this.hoveredNode = null;
          this.markDirty();
        }
        if (this.tooltip) this.tooltip.hidden = true;
      });

      this.canvas.addEventListener("wheel", (e) => {
        e.preventDefault();
        const pos = getPos(e);
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        const nextScale = Math.max(0.32, Math.min(3.4, this.targetScale * factor));
        const wx = (pos.x - this.targetOffsetX) / this.targetScale;
        const wy = (pos.y - this.targetOffsetY) / this.targetScale;
        this.targetScale = nextScale;
        this.targetOffsetX = pos.x - wx * nextScale;
        this.targetOffsetY = pos.y - wy * nextScale;
        this.markDirty();
      }, { passive: false });
    }

    updateTooltip(node, x, y) {
      if (!this.tooltip) return;
      if (!node) {
        this.tooltip.hidden = true;
        return;
      }
      if (node.kind === "tag") {
        this.tooltip.innerHTML = `<strong>${this.escape(node.title)}</strong><span>文件夹路径标签 · 关联 ${node.degree} 篇笔记</span>`;
      } else {
        this.tooltip.innerHTML = `
          <strong>${this.escape(node.title)}</strong>
          <span>${this.escape(node.folderName || "笔记")} · ${node.degree} 条连接</span>
          ${node.excerpt ? `<span style="margin-top:3px;color:#d1d5db">${this.escape(node.excerpt)}</span>` : ""}
        `;
      }
      this.tooltip.hidden = false;
      const tw = this.tooltip.offsetWidth;
      const th = this.tooltip.offsetHeight;
      const left = Math.min(this.width - tw - 10, x + 14);
      const top = Math.max(10, Math.min(this.height - th - 10, y - 14));
      this.tooltip.style.left = `${Math.max(8, left)}px`;
      this.tooltip.style.top = `${top}px`;
    }

    escape(str) {
      return String(str || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }

    /* ---------------- 地图制图级 6 方位最优标签避让 + 滞回防抖 + 平滑缓动 ---------------- */

    stepLabelPlacement(dt) {
      if (!this.nodes.length || !this.width || !this.height) return false;

      const fontSize = this.width > 520 ? 12.5 : 11.5;
      const maxLen = this.width > 520 ? 15 : 10;
      const sizeScale = this.settings.nodeSize;
      const fadeStart = 0.22 + this.settings.textFade * 0.62;
      const nodeMap = new Map(this.nodes.map((n) => [n.id, n]));

      // 预计算每个节点的出射边角度（让标签优先避开连线，落到外侧干净空隙）
      const edgeAngles = new Map(this.nodes.map((n) => [n.id, []]));
      for (const e of this.edges) {
        const a = nodeMap.get(e.source);
        const b = nodeMap.get(e.target);
        if (!a || !b) continue;
        edgeAngles.get(a.id).push(Math.atan2(b.y - a.y, b.x - a.x));
        edgeAngles.get(b.id).push(Math.atan2(a.y - b.y, a.x - b.x));
      }

      // 屏幕坐标缓存
      const screenPos = new Map();
      for (const n of this.nodes) {
        screenPos.set(n.id, {
          x: n.x * this.scale + this.offsetX,
          y: n.y * this.scale + this.offsetY,
          r: (n.baseR + n.visHover * 1.7) * sizeScale * this.scale
        });
      }

      // 优先级排序：悬停 > 当前打开 > 邻域 > 高连接度
      const ordered = this.nodes.slice().sort((a, b) => {
        const pa =
          (this.hoveredNode && a.id === this.hoveredNode.id ? 1000 : 0) +
          (a.id === this.activeDocId ? 500 : 0) +
          a.visHover * 200 +
          a.degree * 10;
        const pb =
          (this.hoveredNode && b.id === this.hoveredNode.id ? 1000 : 0) +
          (b.id === this.activeDocId ? 500 : 0) +
          b.visHover * 200 +
          b.degree * 10;
        return pb - pa;
      });

      const placedRects = [];
      const padMarginX = 6;
      const padMarginTop = 42; // 避开左上/右上悬浮控件
      const padMarginBottom = 8;
      const k = 1 - Math.exp(-15 * dt);
      let anyMoving = false;

      const rectOverlapArea = (r1, r2) => {
        const ox = Math.max(0, Math.min(r1.x + r1.w, r2.x + r2.w) - Math.max(r1.x, r2.x));
        const oy = Math.max(0, Math.min(r1.y + r1.h, r2.y + r2.h) - Math.max(r1.y, r2.y));
        return ox * oy;
      };

      const angleDiff = (a, b) => {
        let d = Math.abs(a - b) % (Math.PI * 2);
        return d > Math.PI ? Math.PI * 2 - d : d;
      };

      for (const node of ordered) {
        if (node.visAlpha < 0.04) continue;
        const isPriority = node.id === this.activeDocId || node.visHover > 0.35;
        let textAlpha = node.visAlpha;
        if (!isPriority) {
          const zoomFactor = Math.max(0, Math.min(1, (this.scale - fadeStart + 0.38) / 0.45));
          textAlpha *= zoomFactor;
        }
        if (textAlpha < 0.05) continue;

        const sp = screenPos.get(node.id);
        const label = node.title.length > maxLen ? node.title.slice(0, maxLen) + "…" : node.title;
        this.ctx.font = `${isPriority ? "600 " : "500 "}${fontSize}px "Helvetica Neue", "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif`;
        const tw = this.ctx.measureText(label).width;
        const th = fontSize + 4;
        const gap = sp.r + 6;

        // 6 个优雅方位候选：正下、正上、左下、右下、左上、右上
        const candidates = [
          { idx: 0, ox: -tw / 2, oy: gap, dir: Math.PI / 2, baseCost: 0 },
          { idx: 1, ox: -tw / 2, oy: -gap - th, dir: -Math.PI / 2, baseCost: 8 },
          { idx: 2, ox: -tw + 8, oy: gap, dir: (3 * Math.PI) / 4, baseCost: 14 },
          { idx: 3, ox: -8, oy: gap, dir: Math.PI / 4, baseCost: 14 },
          { idx: 4, ox: -tw + 8, oy: -gap - th, dir: (-3 * Math.PI) / 4, baseCost: 22 },
          { idx: 5, ox: -8, oy: -gap - th, dir: -Math.PI / 4, baseCost: 22 }
        ];

        const angles = edgeAngles.get(node.id) || [];
        let best = candidates[0];
        let bestScore = Infinity;

        for (const c of candidates) {
          const box = { x: sp.x + c.ox - 3, y: sp.y + c.oy - 1, w: tw + 6, h: th + 2 };
          let score = c.baseCost;

          // 滞回奖励：维持当前方位优先，杜绝边界抖动翻转
          if (node.labelAnchor === c.idx) score -= 24;

          // 1. 与已放置标签的重叠惩罚（核心：坚决禁止文字互相遮挡！）
          for (const placed of placedRects) {
            const area = rectOverlapArea(box, placed);
            if (area > 0) score += 1200 + area * 6;
          }

          // 2. 与其他节点圆点的遮挡惩罚（文字绝不盖住别的圆点）
          for (const other of this.nodes) {
            if (other === node || other.visAlpha < 0.05) continue;
            const osp = screenPos.get(other.id);
            const dotBox = { x: osp.x - osp.r - 3, y: osp.y - osp.r - 3, w: (osp.r + 3) * 2, h: (osp.r + 3) * 2 };
            if (rectOverlapArea(box, dotBox) > 0) score += 500;
          }

          // 3. 画布边缘裁切惩罚（保证窄边栏左右边缘绝不切字）
          if (box.x < padMarginX) score += (padMarginX - box.x) * 45;
          if (box.x + box.w > this.width - padMarginX) score += (box.x + box.w - (this.width - padMarginX)) * 45;
          if (box.y < padMarginTop) score += (padMarginTop - box.y) * 35;
          if (box.y + box.h > this.height - padMarginBottom) score += (box.y + box.h - (this.height - padMarginBottom)) * 35;

          // 4. 连线方向避让（让标签自然落在外侧开阔区域）
          for (const ang of angles) {
            if (angleDiff(ang, c.dir) < 0.42) score += 28;
          }

          if (score < bestScore) {
            bestScore = score;
            best = c;
          }
        }

        node.labelAnchor = best.idx;
        let targetOx = best.ox;
        let targetOy = best.oy;

        // 兜底硬钳制：确保绝对不出左右边界，且若极端拥挤则沿 Y 轻推 1 个行高脱离重叠
        const clampedX = Math.max(padMarginX, Math.min(this.width - padMarginX - tw, sp.x + targetOx));
        targetOx = clampedX - sp.x;

        let finalBox = { x: sp.x + targetOx - 3, y: sp.y + targetOy - 1, w: tw + 6, h: th + 2 };
        for (let guard = 0; guard < 3; guard++) {
          const hit = placedRects.find((p) => rectOverlapArea(finalBox, p) > 0);
          if (!hit) break;
          const shiftDown = hit.y + hit.h + 2 - finalBox.y;
          const shiftUp = hit.y - (finalBox.y + finalBox.h) - 2;
          const deltaY = Math.abs(shiftUp) < Math.abs(shiftDown) && finalBox.y + shiftUp > padMarginTop ? shiftUp : shiftDown;
          targetOy += deltaY;
          finalBox.y += deltaY;
        }

        placedRects.push(finalBox);

        if (!node.labelInit) {
          node.labelOffX = targetOx;
          node.labelOffY = targetOy;
          node.labelInit = true;
        } else {
          const dx = targetOx - node.labelOffX;
          const dy = targetOy - node.labelOffY;
          if (Math.abs(dx) > 0.25 || Math.abs(dy) > 0.25) {
            node.labelOffX += dx * k;
            node.labelOffY += dy * k;
            anyMoving = true;
          } else {
            node.labelOffX = targetOx;
            node.labelOffY = targetOy;
          }
        }
      }

      return anyMoving;
    }

    /* ---------------- 矢量屏幕像素级锐利点状背景（任意缩放绝不模糊！） ---------------- */

    drawCrispDotGrid(ctx, bgFill, dotColor) {
      ctx.fillStyle = bgFill;
      ctx.fillRect(0, 0, this.width, this.height);

      let step = 22 * this.scale;
      while (step < 14) step *= 2;
      while (step > 44) step /= 2;

      const startX = ((this.offsetX % step) + step) % step;
      const startY = ((this.offsetY % step) + step) % step;

      ctx.fillStyle = dotColor;
      ctx.beginPath();
      for (let x = startX; x < this.width; x += step) {
        const rx = Math.round(x);
        for (let y = startY; y < this.height; y += step) {
          const ry = Math.round(y);
          ctx.rect(rx, ry, 1.5, 1.5);
        }
      }
      ctx.fill();
    }

    /* ---------------- 超清 Retina 锐利渲染 ---------------- */

    render() {
      const ctx = this.ctx;
      if (!ctx || !this.width || !this.height) return;

      const dpr = this.dpr || Math.max(2, window.devicePixelRatio || 1);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const theme = document.documentElement.getAttribute("data-theme") || "paper";
      const isDark = theme === "dark";
      const isSepia = theme === "sepia";

      const bgFill = isDark ? "#181B21" : isSepia ? "#F5F0E5" : "#FAFAFA";
      const pillBg = isDark ? "rgba(24, 27, 33, 0.84)" : isSepia ? "rgba(245, 240, 229, 0.86)" : "rgba(250, 250, 250, 0.86)";
      const dotColor = isDark ? "rgba(255, 255, 255, 0.09)" : isSepia ? "rgba(60, 45, 20, 0.12)" : "rgba(24, 24, 27, 0.11)";
      const obsidianViolet = isDark ? "#A882FF" : "#6D5BD0";
      const obsidianLav = isDark ? "#C4B5FD" : "#6B5CE7";
      const tagColor = isDark ? "#34D399" : "#16A34A";
      const nodeIdle = isDark ? "#8B95A5" : isSepia ? "#8C7D65" : "#71717A";
      const edgeIdle = isDark ? "rgba(255, 255, 255, 0.18)" : isSepia ? "rgba(60, 45, 20, 0.18)" : "rgba(24, 24, 27, 0.18)";
      const edgeHot = isDark ? "rgba(168, 130, 255, 0.90)" : "rgba(109, 91, 208, 0.88)";
      const labelIdle = isDark ? "#D4D4D8" : isSepia ? "#3F3322" : "#3F3F46";
      const labelHot = isDark ? "#FFFFFF" : isSepia ? "#1F1910" : "#111827";
      const palette = isDark ? FOLDER_PALETTE_DARK : FOLDER_PALETTE_LIGHT;

      // 1. 屏幕整数像素对齐的锐利点状背景（永不拉伸发虚）
      this.drawCrispDotGrid(ctx, bgFill, dotColor);

      ctx.save();
      ctx.translate(this.offsetX, this.offsetY);
      ctx.scale(this.scale, this.scale);

      const nodeMap = new Map(this.nodes.map((n) => [n.id, n]));
      const lineScale = this.settings.lineWidth;
      const sizeScale = this.settings.nodeSize;

      // 2. 清晰锐利连线
      for (const edge of this.edges) {
        const a = nodeMap.get(edge.source);
        const b = nodeMap.get(edge.target);
        if (!a || !b || a.visAlpha < 0.02 || b.visAlpha < 0.02) continue;

        const effAlpha = Math.min(edge.visAlpha, a.visAlpha, b.visAlpha);
        const hot = edge.visHot;
        ctx.globalAlpha = effAlpha;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = hot > 0.35 ? edgeHot : edgeIdle;
        ctx.lineWidth = ((0.95 + hot * 0.65) * lineScale) / Math.sqrt(this.scale);
        ctx.stroke();

        if (this.settings.showArrows && b.kind !== "tag") {
          const angle = Math.atan2(b.y - a.y, b.x - a.x);
          const br = b.baseR * sizeScale;
          const tipX = b.x - Math.cos(angle) * (br + 3.2);
          const tipY = b.y - Math.sin(angle) * (br + 3.2);
          const al = 4.8 / Math.sqrt(this.scale);
          ctx.beginPath();
          ctx.moveTo(tipX, tipY);
          ctx.lineTo(tipX - al * Math.cos(angle - 0.42), tipY - al * Math.sin(angle - 0.42));
          ctx.lineTo(tipX - al * Math.cos(angle + 0.42), tipY - al * Math.sin(angle + 0.42));
          ctx.closePath();
          ctx.fillStyle = hot > 0.35 ? edgeHot : edgeIdle;
          ctx.fill();
        }
      }

      // 3. 锐利高对比 Obsidian 节点
      for (const node of this.nodes) {
        if (node.visAlpha < 0.02) continue;
        const r = (node.baseR + node.visHover * 1.7) * sizeScale;
        ctx.globalAlpha = node.visAlpha;

        if (node.visGlow > 0.03) {
          const gr = r + 6.5 + node.visGlow * 4;
          const grad = ctx.createRadialGradient(node.x, node.y, r * 0.35, node.x, node.y, gr);
          grad.addColorStop(0, isDark ? "rgba(168, 130, 255, 0.34)" : "rgba(109, 91, 208, 0.24)");
          grad.addColorStop(1, "rgba(109, 91, 208, 0)");
          ctx.beginPath();
          ctx.arc(node.x, node.y, gr, 0, Math.PI * 2);
          ctx.fillStyle = grad;
          ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(node.x, node.y, r, 0, Math.PI * 2);

        if (node.kind === "tag") {
          ctx.fillStyle = bgFill;
          ctx.fill();
          ctx.lineWidth = 1.8 / Math.sqrt(this.scale);
          ctx.strokeStyle = node.visHover > 0.45 ? obsidianViolet : tagColor;
          ctx.stroke();
        } else {
          let fill = nodeIdle;
          if (node.visHover > 0.58 || node.id === this.activeDocId) {
            fill = obsidianViolet;
          } else if (this.settings.colorByGroup) {
            fill = palette[(node.groupIndex || 0) % palette.length];
          } else if (node.visHover > 0.22) {
            fill = obsidianLav;
          }
          ctx.fillStyle = fill;
          ctx.fill();

          if (node.id === this.activeDocId || node.visHover > 0.65) {
            ctx.lineWidth = 1.6 / Math.sqrt(this.scale);
            ctx.strokeStyle = bgFill;
            ctx.stroke();
          }
        }
      }

      ctx.restore();

      // 4. 整数像素对齐的超清思源黑体文字（告别 strokeText 糊字！）
      const fontSize = this.width > 520 ? 12.5 : 11.5;
      const maxLen = this.width > 520 ? 15 : 10;
      const fadeStart = 0.22 + this.settings.textFade * 0.62;
      const fontFamily = '"Helvetica Neue", "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';

      for (const node of this.nodes) {
        if (node.visAlpha < 0.04) continue;
        const isPriority = node.id === this.activeDocId || node.visHover > 0.35;
        let textAlpha = node.visAlpha;
        if (!isPriority) {
          const zoomFactor = Math.max(0, Math.min(1, (this.scale - fadeStart + 0.38) / 0.45));
          textAlpha *= zoomFactor;
        }
        if (textAlpha < 0.05) continue;

        const sx = node.x * this.scale + this.offsetX;
        const sy = node.y * this.scale + this.offsetY;
        const label = node.title.length > maxLen ? node.title.slice(0, maxLen) + "…" : node.title;

        ctx.globalAlpha = textAlpha;
        ctx.font = `${isPriority ? "600 " : "500 "}${fontSize}px ${fontFamily}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";

        const tw = ctx.measureText(label).width;
        const lx = Math.round(sx + (node.labelInit ? node.labelOffX : -tw / 2));
        const ly = Math.round(sy + (node.labelInit ? node.labelOffY : (node.baseR * sizeScale * this.scale + 6)));

        // 轻薄半透明背景底衬：只防线条压字，绝不糊掉汉字笔画
        ctx.fillStyle = pillBg;
        ctx.beginPath();
        ctx.roundRect(lx - 4, ly - 1, Math.ceil(tw) + 8, Math.ceil(fontSize) + 4, 4);
        ctx.fill();

        ctx.fillStyle = isPriority ? labelHot : labelIdle;
        ctx.fillText(label, lx, ly);
      }

      ctx.globalAlpha = 1;
    }
  }

  global.KnowledgeGraphView = KnowledgeGraphView;
})(window);
