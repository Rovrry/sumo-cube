# 素魔 (SuMo)

面向 Linux 桌面用户的纯离线、全开源魔方公式库与训练工作台桌面应用（MIT 协议）。

本项目在设计理念与图形素材上致敬并参考了开源 Android 应用 **[Kidd-ing/CubeBase](https://github.com/Kidd-ing/CubeBase)**（MIT License），面向 Linux 宽屏桌面重新构建现代三栏工作台界面、真实旗舰磁悬浮（MagLev）3D 魔方引擎、344 态二/三/四阶主流公式库、WCA 长按计时器、多品牌蓝牙智能魔方工作台、流式 AI 复盘教练与液态玻璃主题波浪转场，并提供标准 Linux `amd64` `.deb` 安装包构建能力。

## 核心特性

- **纯离线本地持久化**：基于 Electron + Vue 3 + TypeScript + Tailwind CSS + Dexie（IndexedDB），零联网依赖、零遥测、零账号登录。
- **四级清晰数据架构**：`阶数模式 (2×2 / 3×3 / 4×4) → 模块 → 状态集 → 唯一共享状态实体 → 多条公式`，支持跨状态集共享、“移出当前集”与“彻底删除”分离语义。
- **开箱即用 344 态全阶公式库**：内置二阶（24 态）、三阶（新手七步层先法 29 态 + CFOP + 桥式 Roux + ZB 体系 ZBLS/ZBLL + COLL 40 全集 + WV 冬季变体，共 302 态）与四阶（18 态）社区主流公式；支持 WCA 24 种自由换底色与阶段灰块聚焦遮罩。
- **旗舰磁悬浮 3D 魔方演练**：Florian 大圆角、原色球轴、双斥力磁环与透视内核模式，支持 360° 无死角四元数旋转、变速演示、单步前进/回退与时间轴跳转。
- **训练计时、智能魔方与 AI 复盘**：1.0 秒长按起表液态玻璃 WCA 计时器（配备 3D 柱面液态日期滚轮与实时状态光效）、CubeBridge 多品牌 BLE 智能魔方体态同步与离线高清复原视频导出、可配置外部大模型流式 L1–L3 AI 复盘教练，以及可互动老虎帽魔方少女 AI 萌宠。
- **桌面工作台体验**：三栏宽屏布局（双向逐层抽屉侧边栏）、浅色/深色与 5 套强调色主题、全站透明中心液态玻璃组件（纯净玻璃 / 主题流光 / 魔方六色三套边缘光效与可打断 WebGL2 液态波浪转场，静止零 GPU 开销）、中英双语切换、`Ctrl+K` 全局搜索、交互式 SVG 图例填色器、本地快照与 JSON 导入导出（兼容旧版 CubeBase 备份）。
- **安全与隐私优先**：Electron 沙箱隔离与严格离线 CSP、白名单 SVG 净化防护 XSS、自动化隐私防泄漏扫描门禁。

## 快速开始

```bash
# 安装依赖
pnpm install

# 开发模式（Vite + Electron）
pnpm run dev

# 运行全部校验门禁（隐私扫描 + 预设数学校验 + 类型检查 + 单元测试）
pnpm run check:privacy
pnpm run validate:presets
pnpm run typecheck
pnpm test

# 构建 Linux amd64 .deb 安装包（输出至 release/）
pnpm run build:deb

# 安装生成的 .deb 包（Debian / Ubuntu）
sudo apt install ./release/sumo-cube_*_amd64.deb

# 一键彻底卸载（清除软件及全部本地数据与缓存，无残留）
pkill -x sumo-cube 2>/dev/null; sudo apt purge -y sumo-cube && sudo apt autoremove -y && (sudo update-alternatives --remove-all sumo-cube 2>/dev/null || true) && rm -rf ~/.config/sumo-cube ~/.config/SuMo-Cube ~/.cache/sumo-cube ~/.cache/SuMo-Cube ~/.local/share/sumo-cube
```

## 声明与开源致谢

- 第三方与上游致谢声明：[NOTICE.md](NOTICE.md)
- 特别致谢 **[Kidd-ing/CubeBase](https://github.com/Kidd-ing/CubeBase)**（MIT License）提供优秀的魔方公式库产品理念与 2×2/3×3/4×4 动作 SVG 素材，完整声明见 [NOTICE.md](NOTICE.md)。
- 本项目基于 [MIT License](LICENSE) 全开源。
