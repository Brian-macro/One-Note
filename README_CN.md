<div align="center">

<img src="static/favicon.svg" width="76" height="76" alt="One Note Logo" />

# One Note

**保留 Obsidian 的知识穿透与动态关系图谱，告别反人类的 Markdown 源码语法。**

*本地优先、零依赖的所见即所得知识写作软件（纯 Python 标准库 + SQLite WAL + 原生前端，内存仅 ~15 MB，告别 Electron）。*

[![在线试玩](https://img.shields.io/badge/▶_3秒在线试玩-GitHub_Pages-2563EB?style=for-the-badge)](https://brian-macro.github.io/One-Note/)
[![Release](https://img.shields.io/github/v/release/Brian-macro/One-Note?style=for-the-badge&color=16A34A)](https://github.com/Brian-macro/One-Note/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-F59E0B?style=for-the-badge)](LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/Brian-macro/One-Note/ci.yml?style=for-the-badge&label=Tests)](https://github.com/Brian-macro/One-Note/actions)

[English](README.md) · **简体中文** · [免安装在线体验](https://brian-macro.github.io/One-Note/)

</div>

---

![One Note 主界面预览](docs/preview-main.png)

## 为什么做 One Note？

很多人喜欢 Obsidian 的**网状知识连接与关系图谱**，却受不了写文章像在写代码：`[[文件名|别名]]`、`![[img.png|300]]`、手敲 Markdown 表格竖线 `| --- |`、满屏源码符号打断自然语言写作的心流。

**One Note** 用**本地优先 + 零依赖**的轻量架构（纯 Python 标准库 + SQLite WAL + 原生前端），把核心体验收拢到最纯粹的写作与思考本身：

| 维度 | **One Note** | Obsidian | Notion | Logseq |
| :--- | :---: | :---: | :---: | :---: |
| **无语法自然语言写作（彻底告别 `[[` / `\|` 源码符号）** | ✅ | ❌ Markdown 源码 | ✅ 块级编辑 | ❌ 大纲块 |
| **双向知识链接 + 多级悬浮穿透预览** | ✅ | ✅ | ⚠️ 基础 | ✅ |
| **2× Retina 零抽搐关系图谱 + 6 方位防遮挡标注** | ✅ | ✅ | ❌ | ✅ |
| **离线 KaTeX 数学公式 + 可视化实时预览输入器** | ✅ | ⚠️ 手写源码 | ⚠️ 手写源码 | ⚠️ 手写源码 |
| **图片自由拖拽缩放 & 网格可视化表格** | ✅ | ❌ 手写尺寸语法 | ✅ | ❌ |
| **100% 本地 SQLite + 一键导出标准 Markdown `.zip`** | ✅ | ✅ 本地 `.md` | ❌ 云端 | ✅ 本地 `.md` |
| **运行开销** | **~15 MB（零依赖）** | ~300+ MB (Electron) | 浏览器 / Electron | ~300+ MB (Electron) |

---

## 核心特性

- **纯粹无语法自然语言写作**：所见即所得，支持段落层级、局部/全局字号、经典高辨识度笔记色（荧光黄 / 批注红 / 笔记蓝 / 重点绿 / 亮紫 / 亮橙）、波浪重点线与 6 套中文字体（含知乎风格黑体、思源宋体等）。
- **荧光黄双向知识链接 & 多级悬浮穿透**：正文输入 `@`、`Ctrl+K` 或划词即可一键建链（也可输入新标题直接建占位笔记）；悬停链接原地弹出预览浮窗，并支持在浮窗内继续向下穿透与面包屑回溯；点击跳转后自动提供左上角 `← 返回` 导航栈。
- **双模式离线数学公式（KaTeX）**：
  - **行内公式**：正文顺手输入 `` `$E=mc^2$` `` 松手即刻原地渲染，或 `Ctrl+M` / 划词一键转公式；
  - **独立公式块**：段落间输入 `` `$$` `` 或 `Ctrl+Shift+M` 插入，支持说明文字编辑与悬浮对齐胶囊；
  - **可视化实时预览输入器**：输入未闭合语法时不闪红报错，内置 4 类高频符号与结构模板（常用结构 / 微积分与物理 / 希腊字母 / 运算与化学），支持选区自动包裹、括号自动配对与 `Tab` 跳出。
- **自由调节图片与可视化表格**：本地选图、`Ctrl+V` 粘贴或拖入图片直接按哈希去重落盘至本地 `assets/`；拖拽边缘自由缩放与切换环绕；网格选行列插入表格并悬浮增删行列。
- **嵌套文件夹自动派生标签 + 拖拽整理**：取消手动打标签，笔记标签由所在嵌套文件夹层级自动生成（如 `化学 / 原子与成键` → `#化学 / #原子与成键`）；支持左侧直接拖拽笔记跨目录移动、排序以及文件夹嵌套整理；全应用自研精致弹窗，告别原生浏览器提示框。
- **4 种页面布局 & 3 套主题**：一键切换 **居中稿纸 / 宽幅画布 / 对称双栏对照 / 沉浸专注**，支持 **纸白 / 暖纸 / 深色** 三套主题。
- **2× Retina 零抽搐关系图谱**：
  - 临界阻尼光滑力学 + 拓扑指纹防抖（打字、改样式绝不惊动图谱）；
  - 两阶段防遮挡标注算法（各向异性文字矩形斥力 + 6 方位制图能量最优求解与滞回缓动），杜绝文字互挡；
  - 随相机缩放平移的矢量点状背景，支持 `⚙` 实时调节显示与物理力参数、`#标签` 节点显示与 `▶` 图谱生长回放（Timelapse）。

<p align="center">
  <img src="docs/preview-math.png" alt="数学公式实时预览输入器" width="49%" />
  <img src="docs/preview-split.png" alt="对称双栏对照模式" width="49%" />
</p>

---

## 3 秒快速开始（零依赖）

只需要 **Python 3.9+**，无需 `pip` 或 `npm`：

```bash
git clone https://github.com/Brian-macro/One-Note.git
cd One-Note
```

### Linux 独立桌面应用（推荐）

```bash
./launch.sh                  # 无边框独立桌面窗口（默认 Chrome --app，Wayland/X11 原生）
./launch.sh --gtk            # 纯原生 GTK3 + WebKit2 窗口（无需 Chrome）
./launch.sh --browser        # 在默认浏览器中打开
./install_desktop_entry.sh   # 安装桌面图标、启动器与 systemd --user 常驻本地服务
```

### macOS / Windows / 通用跨平台

```bash
python3 backend/server.py --port 18766
# 然后在浏览器打开 http://127.0.0.1:18766/
```

> 也可以零安装直接在线试玩：**[https://brian-macro.github.io/One-Note/](https://brian-macro.github.io/One-Note/)**（在线版使用浏览器 `localStorage` 存储；本地运行解锁完整 SQLite WAL、本地图片去重存储与 Markdown `.zip` 导出）。

---

## 本地存储与数据主权

数据默认存储在 `~/.local/share/study-infra-notes/`（可通过环境变量 `STUDY_NOTES_DATA_DIR` 自定义）：

- `notes.db`：SQLite WAL 本地数据库（多级文件夹树、笔记正文、双向链接索引与界面偏好）；
- `assets/`：插入的图片按 SHA-256 哈希去重保存为真实本地文件，彻底摆脱浏览器存储容量上限。

在右上角 **`Aa`** 菜单中随时可无损迁出全部数据：
- **导出 Markdown 文件夹 (`.zip`)**：按真实多级文件夹结构导出标准 `.md`（自动转换 `[[WikiLinks]]`、行内/块级公式、表格与 `assets/` 图片）；
- **导出完整备份 (`.json`)**。

---

## 运行测试 & 开源协议

```bash
python3 -m unittest discover -s tests -v
```

基于 [MIT License](LICENSE) 开源，欢迎 Star、提 Issue 与 PR！
