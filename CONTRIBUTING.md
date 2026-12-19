# 贡献指南

感谢你对本项目的关注！欢迎通过 Issue、Pull Request 或文档改进参与贡献。

## 开始之前

- 请先搜索现有 [Issue](https://github.com/Sendg001/windows-explorer-mac/issues)，避免重复提交。
- 对于重大改动，建议先开一个 Issue 讨论方案，以免浪费你的时间。

## 开发环境

```bash
git clone https://github.com/Sendg001/windows-explorer-mac.git
cd windows-explorer-mac
npm install
npm run icons    # 首次需要生成图标
npm start
```

代码结构：
- `main.js` — 主进程，所有文件系统与网络 IPC 处理
- `preload.js` — contextBridge 安全 API
- `renderer.js` — 渲染进程 UI 逻辑
- `index.html` / `styles.css` — 界面与样式

## 提交 Pull Request

1. Fork 本仓库并创建分支：`git checkout -b feature/your-feature`
2. 进行修改，保持代码风格一致（原生 JS，2 空格缩进）
3. 运行语法检查：`node --check main.js && node --check preload.js && node --check renderer.js`
4. 提交并推送：`git commit -m "feat: add your feature"` → `git push origin feature/your-feature`
5. 在 GitHub 上创建 Pull Request，说明改动内容与动机

## 提交规范

推荐使用 [Conventional Commits](https://www.conventionalcommits.org/zh-hans/)：
- `feat:` 新功能
- `fix:` 修复缺陷
- `docs:` 文档改动
- `refactor:` 重构
- `chore:` 构建/工具配置

## 行为准则

请保持友善、尊重的沟通氛围。禁止任何形式的骚扰、歧视或人身攻击。

## 许可证

提交贡献即表示你同意将贡献内容以 MIT 许可证发布。
