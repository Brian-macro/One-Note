/* ==========================================================================
   通用笔记工作区示例数据（支持多级嵌套文件夹，标签自动由文件夹路径派生）
   ========================================================================== */

(function (global) {
  function svgToDataUri(svg) {
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg.trim());
  }

  const PRESET_IMAGES = [
    {
      id: "img-pes",
      title: "曲线与极值示意图",
      caption: "示例图：点击图片可拖拽边缘自由缩放，或通过上方悬浮条切换对齐与文字环绕。",
      url: svgToDataUri(`
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 320">
          <rect width="720" height="320" rx="10" fill="#f7f7f5"/>
          <line x1="70" y1="268" x2="660" y2="268" stroke="#9ca3af" stroke-width="1.4"/>
          <line x1="70" y1="44" x2="70" y2="268" stroke="#9ca3af" stroke-width="1.4"/>
          <path d="M 105 178 C 180 178, 225 178, 275 124 C 315 80, 358 68, 396 98 C 446 138, 488 228, 562 228 L 625 228" fill="none" stroke="#4F6D9A" stroke-width="2.8" stroke-linecap="round"/>
          <line x1="168" y1="178" x2="540" y2="178" stroke="#9ca3af" stroke-dasharray="4 4" stroke-width="1.2"/>
          <line x1="358" y1="80" x2="358" y2="178" stroke="#B86B43" stroke-width="1.6" stroke-dasharray="4 3"/>
          <line x1="518" y1="178" x2="518" y2="228" stroke="#4F6D9A" stroke-width="1.8"/>
          <circle cx="168" cy="178" r="5" fill="#4F6D9A"/>
          <circle cx="358" cy="80" r="5" fill="#B86B43"/>
          <circle cx="562" cy="228" r="5" fill="#4F6D9A"/>
          <text x="168" y="160" text-anchor="middle" font-family="sans-serif" font-size="12.5" fill="#374151">初态（局部极小）</text>
          <text x="358" y="60" text-anchor="middle" font-family="sans-serif" font-size="12.5" fill="#B86B43">势垒峰值</text>
          <text x="372" y="132" font-family="sans-serif" font-size="12" fill="#B86B43">过渡能垒 Ea</text>
          <text x="530" y="208" font-family="sans-serif" font-size="12" fill="#4F6D9A">净变化 ΔG &lt; 0</text>
          <text x="568" y="252" text-anchor="middle" font-family="sans-serif" font-size="12.5" fill="#374151">终态（更低能量）</text>
        </svg>
      `)
    },
    {
      id: "img-flow",
      title: "系统反馈回路图",
      caption: "示例图：简洁矢量架构图，可随时调整尺寸或切换环绕排布。",
      url: svgToDataUri(`
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 270">
          <rect width="720" height="270" rx="10" fill="#f7f7f5"/>
          <g font-family="sans-serif" text-anchor="middle">
            <rect x="64" y="96" width="150" height="72" rx="10" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.4"/>
            <text x="139" y="128" font-size="13.5" font-weight="600" fill="#111827">输入与观察</text>
            <text x="139" y="149" font-size="11.5" fill="#6b7280">阅读 · 摘录 · 现象</text>
            <rect x="285" y="96" width="150" height="72" rx="10" fill="#ffffff" stroke="#4F6D9A" stroke-width="1.6"/>
            <text x="360" y="128" font-size="13.5" font-weight="600" fill="#111827">建立知识连接</text>
            <text x="360" y="149" font-size="11.5" fill="#4F6D9A">双向穿透 · 自动成网</text>
            <rect x="506" y="96" width="150" height="72" rx="10" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.4"/>
            <text x="581" y="128" font-size="13.5" font-weight="600" fill="#111827">长文输出</text>
            <text x="581" y="149" font-size="11.5" fill="#6b7280">文章 · 教材 · 方案</text>
            <line x1="214" y1="132" x2="281" y2="132" stroke="#64748b" stroke-width="1.6"/>
            <line x1="435" y1="132" x2="502" y2="132" stroke="#64748b" stroke-width="1.6"/>
            <path d="M 581 168 L 581 214 L 139 214 L 139 172" fill="none" stroke="#94a3b8" stroke-width="1.4" stroke-dasharray="4 4"/>
            <text x="360" y="234" font-size="11.5" fill="#6b7280">反向引用与持续迭代</text>
          </g>
        </svg>
      `)
    }
  ];

  // 支持任意深度的多级嵌套文件夹（parentId = null 表示顶层文件夹）
  const SEED_FOLDERS = [
    { id: "f-chem", name: "化学", parentId: null, open: true },
    { id: "f-chem-atom", name: "原子与成键", parentId: "f-chem", open: true },
    { id: "f-phys", name: "物理", parentId: null, open: true },
    { id: "f-phys-thermo", name: "热力学", parentId: "f-phys", open: true },
    { id: "f-math", name: "数学", parentId: null, open: true },
    { id: "f-cs", name: "信息与计算", parentId: null, open: true }
  ];

  function klink(targetId, label) {
    return `<span class="k-link" data-target-id="${targetId}" contenteditable="false">${label}</span>`;
  }

  function imath(latex) {
    return `<span class="math-inline" data-latex="${latex.replace(/"/g, "&quot;")}" contenteditable="false">${latex}</span>`;
  }

  function bmath(latex, caption = "") {
    return `<figure class="free-math" data-latex="${latex.replace(/"/g, "&quot;")}" data-align="center" contenteditable="false"><div class="free-math-render"></div><figcaption class="free-math-caption" contenteditable="true">${caption}</figcaption></figure>`;
  }

  const SEED_DOCUMENTS = [
    {
      id: "n-first-principles",
      folderId: "f-chem-atom",
      title: "从物理范式推导化学键与反应方向",
      updatedAt: Date.now() - 1000 * 60 * 5,
      content: `
        <p>传统教材习惯把化学拆成一堆彼此孤立的反应方程式去死记硬背。但如果我们站在${klink("n-pes", "势能面与热力学自由能")}的底层视角俯瞰，物质的成键方式、键极性乃至几乎所有化学反应的自发方向，其实都可以顺理成章地推导出来。</p>
        <h2>一、化学键的本质是势能谷底</h2>
        <p>当两个中性原子彼此靠近时，原子核与电子之间的静电吸引，以及电子之间、原子核之间的排斥同时发生。借助${klink("n-gradient", "梯度与极值的几何直觉")}，只要总能量在某一核间距处出现局部极小值，两个原子就会稳定地停留在这口“能量深井”里——这便是共价键的物理实质。</p>
        <figure class="free-figure" data-align="center" style="width: 74%;" contenteditable="false">
          <div class="free-figure-frame">
            <img src="${PRESET_IMAGES[0].url}" alt="${PRESET_IMAGES[0].title}" />
            <span class="resize-handle handle-w" data-dir="w"></span>
            <span class="resize-handle handle-e" data-dir="e"></span>
            <span class="resize-handle handle-se" data-dir="se"></span>
            <span class="size-badge">74%</span>
          </div>
          <figcaption class="free-figcaption" contenteditable="true">${PRESET_IMAGES[0].caption}</figcaption>
        </figure>
        <h2>二、反应能否自发进行</h2>
        <p>动态化学反应归结为两个清晰的问题：终态是否更低，以及途中的山峰是否太高。前者由${klink("n-pes", "吉布斯自由能")}判据 ${imath("\\Delta G < 0")} 决定，它把能量趋低（焓变 ${imath("\\Delta H")}）与${klink("n-entropy", "熵增趋势")}统一在一张热力学账单里；后者由过渡态活化能垒 ${imath("E_a")} 决定。</p>
        ${bmath("\\Delta G = \\Delta H - T\\Delta S", "式 (1)：吉布斯自由能判据——点击公式可随时编辑或切换对齐方式")}
        <div class="free-table-wrap">
          <table class="free-table">
            <thead>
              <tr>
                <th>化学概念</th>
                <th>对应的底层物理范式</th>
                <th>可直接推出的直觉</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>共价键与键能</td>
                <td>静电吸引与量子动能平衡下的势能极小值</td>
                <td>势阱越深，分子越稳定、越难断裂</td>
              </tr>
              <tr>
                <td>电负性与键极性</td>
                <td>有效核电荷差异导致的电子云密度偏移</td>
                <td>直接判断亲核与亲电反应的进攻位点</td>
              </tr>
              <tr>
                <td>催化剂</td>
                <td>降低势能面鞍点高度，不改初末态能量差</td>
                <td>只加快抵达平衡，不改变热力学终点</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p>进一步延伸，还可以观察${klink("n-electron-cloud", "电子云分布与轨道极化")}如何决定分子间作用力与宏观物态。</p>
      `
    },
    {
      id: "n-electron-cloud",
      folderId: "f-chem-atom",
      title: "电子云分布与分子极性",
      updatedAt: Date.now() - 1000 * 60 * 14,
      content: `
        <p>电子并非绕核旋转的小球，而是弥散在原子核周围的概率云。在两个不同原子成键时，有效核电荷更强的一端会把共享电子云拉向自己，从而形成局部电荷不均。</p>
        <p>这一微观偏移直接解释了${klink("n-first-principles", "化学键极性与反应活性位点")}，并由底层的${klink("n-pes", "库仑势与量子约束")}所支配。</p>
      `
    },
    {
      id: "n-pes",
      folderId: "f-phys-thermo",
      title: "势能面与自由能范式",
      updatedAt: Date.now() - 1000 * 60 * 32,
      content: `
        <p>在零温力学图景中，系统沿着${klink("n-gradient", "势能面的负梯度")} ${imath("-\\nabla V(\\mathbf{r})")} 滑向能量极小值；而在温度 ${imath("T > 0")} 的真实世界里，粒子热运动推动体系探索更多微观状态，因此演化方向由自由能决定：</p>
        ${bmath("G = H - TS, \\qquad S = k_B \\ln \\Omega", "自由能与玻尔兹曼熵关系")}
        <p>这套范式直接支撑了${klink("n-first-principles", "化学键与反应自发性的推导")}，并与计算科学里的${klink("n-entropy", "香农信息熵")}共享同一套对数统计结构。</p>
      `
    },
    {
      id: "n-gradient",
      folderId: "f-math",
      title: "梯度与极值的几何直觉",
      updatedAt: Date.now() - 1000 * 60 * 48,
      content: `
        <p>把多元函数想象成一片起伏的山丘：某一点的负梯度指向最陡峭的下坡方向，而导数为零的谷底就是局部稳定平衡点。</p>
        <p>这一几何图像反复出现在${klink("n-pes", "物理势阱")}、${klink("n-first-principles", "分子成键谷底")}以及优化算法中，是复用率极高的思维锚点。</p>
      `
    },
    {
      id: "n-entropy",
      folderId: "f-cs",
      title: "熵与不确定性的度量",
      updatedAt: Date.now() - 1000 * 60 * 70,
      content: `
        <p>热力学熵度量宏观态对应的微观状态数，香农信息熵度量信源的不确定性期望。两者在数学形式上高度同构，把物理演化与信息压缩紧密联系在一起。</p>
        <p>延伸阅读：${klink("n-pes", "自由能与热力学第二定律")}、${klink("n-first-principles", "化学反应方向")}。</p>
      `
    }
  ];

  global.NOTES_SEED = {
    PRESET_IMAGES,
    SEED_FOLDERS,
    SEED_DOCUMENTS
  };
})(window);
