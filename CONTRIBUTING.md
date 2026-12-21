# Contributing to Study Infra Notes

感谢你对 **Study Infra Notes** 的关注与贡献！本项目坚持 **零外部依赖、本地优先、无语法负担、视觉克制锐利** 的工程哲学。

## 开发环境

只需要 **Python 3.9+**（无需 `pip install`，无需 `npm install`）：

```bash
# 运行本地服务（默认 http://127.0.0.1:18766）
python3 backend/server.py --port 18766

# 运行后端单元测试
python3 -m unittest discover -s tests -v
```

## 提交建议

1. 保持后端零第三方依赖（仅使用 Python 标准库）与前端零构建步骤（原生 HTML/CSS/JS），确保任何人 `git clone` 后 3 秒即可运行。
2. 修改 `backend/db.py` 或 `backend/server.py` 时，请在 `tests/test_backend.py` 中补充对应回归用例。
3. 改动编辑器、多布局或知识图谱渲染时，请在亮色（纸白）、暖纸与深色三套主题下确认对比度与清晰度。
4. 欢迎提交 Issue 讨论新想法（如本地目录 `.md` 双向镜像、公式输入、多端同步协议或插件接口）。
