# CubeBase Linux

面向 Linux 桌面用户的纯离线、全开源魔方公式库桌面应用（MIT 协议）。

本项目在设计理念与图形素材上致敬并参考了开源 Android 应用 **[Kidd-ing/CubeBase](https://github.com/Kidd-ing/CubeBase)**（MIT License），面向 Linux 宽屏桌面重新构建现代三栏工作台界面、增强 SVG 安全净化、预置完整三阶 CFOP 119 态魔方社区主流公式，并提供标准 Linux `amd64` `.deb` 安装包构建能力。

## 核心特性

- **纯离线本地持久化**：基于 Electron + Vue 3 + TypeScript + Tailwind CSS + Dexie（IndexedDB），零联网依赖、零遥测、零账号登录。
- **四级清晰数据架构**：`阶数模式 (2×2 / 3×3 / 4×4) → 模块 → 状态集 → 唯一共享状态实体 → 多条公式`，支持跨状态集共享、“移出当前集”与“彻底删除”分离语义。
- **开箱即用 140 态官方公式库**：内置新手官方七步**层先法（LBL，21 态）**与完整 3×3 **CFOP（41 F2L + 57 OLL + 21 PLL）**社区主流公式、形态分组与数学校验高清矢量图例。
- **实时 3D 魔方动画演练**：选中任意公式即可在交互式 3D 魔方上逐帧平滑旋转演示，支持 360° 鼠标拖拽观察、播放速度调节（`0.25x`–`2.5x`）、3D 模型与舞台尺寸缩放、单步前进/回退与时间轴跳转。
- **双模式公式展示与输入**：字母公式实时校验/格式化（含 4×4 无空格歧义检测），自动映射为 2×2/3×3/4×4 动作 SVG 图形序列，支持键盘直接输入与可视化按键面板。
- **桌面工作台体验**：三栏宽屏布局、浅色（Paper Light）/深色（Graphite Dark）与 4 套强调色主题、`Ctrl+K` 全局搜索、交互式 SVG 图例填色器、拖拽排序、批量多选、本地快照与 JSON 导入导出（兼容旧版 CubeBase 备份）。
- **安全与隐私优先**：Electron 沙箱隔离与严格离线 CSP、白名单 SVG 净化防护 XSS、自动化隐私防泄漏扫描门禁。

## 快速开始

```bash
# 安装依赖
pnpm install

# 开发模式（Vite + Electron）
pnpm run dev

# 运行全部校验门禁（隐私扫描 + 119 态预设数学校验 + 类型检查 + 单元测试）
pnpm run check:privacy
pnpm run validate:presets
pnpm run typecheck
pnpm test

# 构建 Linux amd64 .deb 安装包（输出至 release/）
pnpm run build:deb

# 安装生成的 .deb 包（Debian / Ubuntu）
sudo apt install ./release/cubebase-linux_*_amd64.deb

# 一键彻底卸载（清除软件及全部本地数据与缓存，无残留）
pkill -x cubebase-linux 2>/dev/null; sudo apt purge -y cubebase-linux && sudo apt autoremove -y && (sudo update-alternatives --remove-all cubebase-linux 2>/dev/null || true) && rm -rf ~/.config/cubebase-linux ~/.config/CubeBase-Linux ~/.cache/cubebase-linux ~/.cache/CubeBase-Linux ~/.local/share/cubebase-linux
```

## 文档

- 架构与二次开发指南：[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- 第三方与上游致谢声明：[NOTICE.md](NOTICE.md)

## 开源致谢

- 特别致谢 **[Kidd-ing/CubeBase](https://github.com/Kidd-ing/CubeBase)**（MIT License）提供优秀的魔方公式库产品理念与 2×2/3×3/4×4 动作 SVG 素材，完整声明见 [NOTICE.md](NOTICE.md)。
- 本项目基于 [MIT License](LICENSE) 全开源。
