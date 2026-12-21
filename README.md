<div align="center">

# Windows 文件资源管理器 · macOS 版

**在 Mac 上获得 Windows 11 文件资源管理器的原生体验**

[![Electron](https://img.shields.io/badge/Electron-33-0476B4?logo=electron&logoColor=white)](https://www.electronjs.org/)
[![Platform](https://img.shields.io/badge/Platform-macOS%20(Apple%20Silicon)-blue?logo=apple&logoColor=white)](https://www.apple.com/macos/)
[![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Version](https://img.shields.io/badge/Version-1.3.0-orange)](CHANGELOG.md)

[English](#english) · [简体中文](#简体中文)

</div>

---

## 简体中文

这是一个从零构建的 **Windows 11 风格文件资源管理器**，专为 macOS 打造。它用 Electron + 原生 HTML/CSS/JavaScript 实现，不依赖任何 UI 框架，界面与交互高度还原 Windows 11 资源管理器，同时针对 macOS 做了适配。

> 灵感来自开源项目 [qixiaoyu27/Mac-Explorer](https://github.com/qixiaoyu27/mac-explorer)，但本项目为独立从零实现的代码，未复制其源码。

### ✨ 功能特性

**界面**
- 自定义标题栏 + 多标签页（新建 / 切换 / 关闭）
- Windows 11 命令栏：新建、剪切、复制、粘贴、重命名、删除、排序、查看
- 面包屑地址栏，可直接点击跳转或输入路径
- 左侧导航窗格：主页、图库、快捷访问、此电脑、网络
- 五种视图：详细信息、大图标、列表、平铺、图库
- 详细信息视图的列标题可**拖拽左右重排**，**拖动列头右边缘可调整列宽**（自动记住宽度），点击排序
- 预览窗格、状态栏、浅色/深色主题
- 精细的 Fluent 风格窗口控制按钮：最小化、最大化/还原、全屏、关闭

**文件操作**
- 浏览、前进/后退/向上、刷新、递归搜索
- 新建文件夹/文件、重命名、删除到废纸篓、在系统默认程序打开、在访达中显示、属性
- **复制/剪切进度对话框**：实时显示已传输大小、总大小、速度、剩余时间，支持**随时取消**
- 多选（Ctrl/⌘、Shift、全选）、键盘快捷键

**Windows 风格右键菜单**
- 文件/文件夹：打开、在新标签页中打开、在终端中打开、剪切、复制、**复制为路径名**、粘贴、重命名、删除、**固定到快速访问**、**压缩为 ZIP**、在访达中显示、属性
- 空白处：新建文件夹/文档、粘贴、在终端中打开、复制文件夹路径、全选、刷新、属性
- 「用其他应用打开…」会从本机已安装的应用中任选一个打开
- 固定的文件夹会置顶显示在主页「快捷访问」中，可随时取消固定

**外接存储**
- 「此电脑」实时枚举已挂载卷：U 盘 / 移动硬盘插入或拔出自动刷新，无需重启
- 显示设备名称、总容量与可用空间，支持一键推出
- 外置盘可正常浏览、复制、剪切、粘贴、删除、新建

**真正的网络功能**
- 网卡信息（IP / 子网掩码 / MAC）
- 已挂载网络共享的浏览与断开
- 局域网设备发现：ARP 缓存 + 主动 ping 扫描（带实时进度）
- 连接到 SMB / AFP / NFS 服务器
- **FTP 客户端**：地址栏输入 `ftp://主机` 或点击「连接到 FTP」；支持 FTPS、列目录、进入子目录、新建/重命名/删除，以及本地↔FTP 上传下载（复制/剪切粘贴，带进度）

### 📸 界面预览

![主界面](docs/screenshots/main.jpg)

![网络功能](docs/screenshots/network.jpg)

![复制进度](docs/screenshots/progress.jpg)

应用图标（矢量源文件 [`icon.svg`](icon.svg)）：

<img src="icon.svg" width="96" height="96" alt="应用图标" />

### 🚀 快速开始

**环境要求**
- macOS（Apple Silicon / Intel 均可）
- Node.js 18+
- npm

```bash
# 1. 克隆仓库
git clone https://github.com/Sendg001/windows-explorer-mac.git
cd windows-explorer-mac

# 2. 安装依赖
npm install

# 3. 启动应用
npm start
```

### 📦 打包为 DMG

```bash
npm run build

# 产物位于 dist/ 目录，例如：
# dist/文件资源管理器-1.3.0-arm64.dmg
```

> ⚠️ 应用未做 Apple 开发者签名。首次打开时 macOS 可能提示"无法验证开发者"，请在「系统设置 → 隐私与安全性」点击"仍要打开"，或右键应用选择"打开"。

### ⌨️ 键盘快捷键

| 快捷键 | 功能 |
| --- | --- |
| `⌘/Ctrl + T` | 新建标签页 |
| `⌘/Ctrl + W` | 关闭标签页 |
| `⌘/Ctrl + C` / `X` / `V` | 复制 / 剪切 / 粘贴 |
| `⌥ + ⌘ + C` | 复制选中项路径到剪贴板 |
| `⌘/Ctrl + A` | 全选 |
| `⌘/Ctrl + F` | 搜索 |
| `⌘/Ctrl + Shift + N` | 新建文件夹 |
| `F2` | 重命名 |
| `F5` | 刷新 |
| `Delete` | 删除到废纸篓 |
| `Enter` | 打开选中项 |
| `↑` / `↓` | 上下选择 |
| `Alt + ←` / `→` / `↑` | 后退 / 前进 / 向上 |

### 🗂️ 项目结构

```
windows-explorer-mac/
├── main.js              # Electron 主进程：文件系统 IPC、网络功能、窗口控制
├── preload.js           # contextBridge 安全 API 桥接
├── renderer.js          # 渲染进程：UI 逻辑、交互、进度对话框、网络页
├── index.html           # 界面结构
├── styles.css           # Fluent 设计样式（浅色/深色主题）
├── icon.svg             # 应用图标矢量源文件
├── icon.png             # 应用图标 PNG (1024×1024)
├── icon.icns            # macOS 应用图标
├── gen-icon.js          # 从 SVG 生成图标的一次性脚本
├── docs/
│   └── screenshots/     # 界面截图 (JPG)
├── .github/             # Issue 与 PR 模板
├── CHANGELOG.md         # 版本变更记录
├── CONTRIBUTING.md      # 贡献指南
├── LICENSE              # MIT 许可证
└── package.json
```

### 🛠️ 技术栈

- **Electron 33** — 跨平台桌面应用框架
- **Node.js** — 主进程文件系统与网络操作
- **原生 HTML / CSS / JavaScript** — 零 UI 框架依赖
- **electron-builder** — DMG 打包

### ⚠️ 已知限制

- 网络扫描依赖本机网络权限与 `arp` / `ping` 命令；在某些受限环境下 ARP 缓存可能为空，此时可使用"扫描局域网"主动发现。
- 从某些沙箱化终端启动 Electron 时可能需要 `--no-sandbox` 参数；正常从 Finder 打开应用不受影响。
- 未签名应用首次打开需手动允许（见上文）。

### 📄 许可证

本项目基于 [MIT License](LICENSE) 开源。

---

## English

A **Windows 11-style File Explorer** built from scratch for macOS. Powered by Electron with vanilla HTML/CSS/JavaScript — no UI framework required.

**Features:** tabs, command bar, breadcrumb address bar, navigation pane, 5 view modes, draggable/reorderable columns with resizable widths (persisted), Windows-style context menus (copy as path, open in terminal, compress to ZIP, pin to Quick Access, open with), preview pane, copy/move progress with speed and cancel, real network discovery (SMB/AFP connect, LAN scan), keyboard shortcuts, light/dark themes.

```bash
git clone https://github.com/Sendg001/windows-explorer-mac.git
cd windows-explorer-mac
npm install
npm start
```

Build the DMG with `npm run build`. Output goes to `dist/`.

Licensed under [MIT](LICENSE).
