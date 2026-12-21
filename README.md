# One Note

> **保留 Obsidian 的知识穿透与动态关系图谱，告别反人类的 Markdown 源码语法。**
>
> A local-first, zero-dependency WYSIWYG knowledge writing app with bidirectional links, multi-level hover penetration, freely resizable images & visual tables, and a crisp 2× Retina force-directed knowledge graph.

![Study Infra Notes 主界面预览](docs/preview-main.png)

---

## 为什么做这个工具？

很多人喜欢 Obsidian 的**网状知识连接与关系图谱**，却受不了写文章像在写代码：`[[文件名|别名]]`、`![[img.png|300]]`、手敲 Markdown 表格竖线、满屏源码符号打断自然语言写作的心流。

**One Note** 采用**本地优先 + 零依赖**架构（纯 Python 标准库 + SQLite WAL + 原生前端），把核心体验收拢到最纯粹的写作与思考本身：

- **纯粹无语法自然语言写作**：所见即所得，支持段落层级、局部/全局字号、经典高辨识度笔记色（荧光黄 / 批注红 / 笔记蓝 / 重点绿 / 亮紫 / 亮橙）、波浪重点线与 6 套中文字体。
- **荧光黄双向知识链接 & 多级悬浮穿透**：正文输入 `@`、`Ctrl+K` 或划词即可一键建链（也可输入新标题直接建占位笔记）；悬停链接原地弹出预览浮窗，并支持在浮窗内继续向下穿透与面包屑回溯；点击跳转后自动提供左上角 `← 返回` 导航栈。
- **自由调节图片、可视化表格 & 数学公式（v1.0.1）**：本地选图、`Ctrl+V` 粘贴或拖入图片直接落盘至本地 `assets/` 目录；表格支持网格选行列插入及悬浮增删行列；内置离线 **KaTeX** 数学排版引擎，支持**行内公式**（`$…$` / `Ctrl+M`）与段落间**独立公式块**（`$$` / `Ctrl+Shift+M`），配有实时预览双窗公式编辑器与 4 类可视化符号模板（常用结构 / 微积分与物理 / 希腊字母 / 运算与化学）。
- **多级文件夹自动派生标签**：取消繁琐的手动打标签，笔记标签由其所在的嵌套文件夹层级自动生成（例如 `化学 / 原子与成键` 自动生成 `#化学 / #原子与成键`），移动目录或重命名文件夹时全库同步更新。
- **4 种自由页面布局**：顶部一键切换 **居中稿纸 / 宽幅画布 / 对称双栏对照 / 沉浸专注**，以及 **纸白 / 暖纸 / 深色** 三套主题。
- **2× Retina 零抽搐关系图谱**：
  - 临界阻尼光滑力学 + 拓扑指纹防抖（打字、改样式绝不惊动图谱）；
  - 两阶段防遮挡标注算法（各向异性文字矩形安全区斥力 + 6 方位制图能量最优求解与滞回缓动），杜绝文字互挡与边缘切字；
  - 随相机缩放平移的矢量点状背景，支持 `⚙` 实时调节显示与物理力参数、`#标签` 节点显示与 `▶` 图谱生长回放（Timelapse）。

![对称双栏对照模式预览](docs/preview-split.png)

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
./install_desktop_entry.sh   # 安装到系统应用菜单（Study Infra 笔记与知识图谱）
```

### macOS / Windows / 通用跨平台

```bash
python3 backend/server.py --port 18766
# 然后在浏览器打开 http://127.0.0.1:18766/
```

---

## 本地存储与数据主权

数据默认存储在 `~/.local/share/study-infra-notes/`（可通过环境变量 `STUDY_NOTES_DATA_DIR` 自定义）：

- `notes.db`：SQLite WAL 本地数据库（多级文件夹树、笔记正文、双向链接索引与界面偏好）；
- `assets/`：插入的图片按 SHA-256 哈希去重保存为真实本地文件，彻底摆脱浏览器存储容量上限。

在右上角 **`Aa`** 菜单中随时可无损迁出全部数据：
- **导出 Markdown 文件夹 (.zip)**：按真实多级文件夹结构导出标准 `.md`（自动转换 `[[WikiLinks]]`、表格与 `assets/` 图片）；
- **导出完整备份 (JSON)**。

---

## 项目结构与 REST API

```text
├── launch.sh                  # Linux 独立桌面应用启动器
├── desktop_gtk.py             # GTK3 + WebKit2 4.1 原生桌面壳
├── install_desktop_entry.sh   # 安装 GNOME / XDG 桌面图标
├── backend/
│   ├── db.py                  # SQLite WAL 持久化、双链自动索引与 Markdown Zip 导出
│   └── server.py              # 零依赖 Python HTTP REST API 与静态资源服务
├── static/
│   ├── index.html             # 应用骨架
│   ├── styles.css             # 纸白 / 暖纸 / 深色三套主题与多布局样式
│   ├── api.js                 # 本地 REST API 客户端
│   ├── editor_engine.js       # 无语法富文本、自由调图与可视化表格引擎
│   ├── graph_engine.js        # 2× Retina 零抽搐力学图谱与 6 方位防遮挡标注引擎
│   ├── app.js                 # 状态管理、嵌套文件夹树与穿透交互控制
│   └── seed_data.js           # 首次启动默认示例笔记与矢量插图
└── tests/
    └── test_backend.py        # 后端全流程单元测试
```

### 主要 REST API（方便与其他本地学习工具无缝拼接）

| 方法与路径 | 说明 |
| :--- | :--- |
| `GET /api/bootstrap` | 获取完整文件夹树、笔记列表与界面偏好 |
| `POST / PATCH / DELETE /api/folders(/:id)` | 多级嵌套文件夹增删改 |
| `POST / PATCH / DELETE /api/notes(/:id)` | 笔记增删改（保存时自动提取并索引双向链接） |
| `POST /api/assets` · `GET /assets/:file` | 本地图片哈希去重上传与读取 |
| `GET /api/graph` | 获取服务端索引的知识图谱节点与边 |
| `GET /api/export/markdown.zip` | 导出标准嵌套文件夹 Markdown 压缩包 |
| `GET /api/export/json` | 导出完整 JSON 备份 |

---

## 运行测试

```bash
python3 -m unittest discover -s tests -v
```

## 开源协议

基于 [MIT License](LICENSE) 开源，欢迎自由使用、修改与二次集成。
