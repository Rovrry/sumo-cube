<div align="center">
  <img src="public/app-icon.png" alt="素魔 (SuMo) Logo" width="96" height="96" />

  <h1>素魔 (SuMo)</h1>

  <p>
    <strong>跨平台、离线优先、全开源的魔方公式库与智能训练工作台</strong><br />
    支持 <strong>Linux 桌面 (.deb)</strong> 与 <strong>Android 原生 (.apk)</strong> · 基于 Vue 3 · TypeScript · Electron · Capacitor · WebGL2
  </p>

  <p>
    <img src="https://img.shields.io/badge/version-1.11.0-10B981?style=flat-square" alt="Version 1.11.0" />
    <img src="https://img.shields.io/badge/license-MIT-3B82F6?style=flat-square" alt="MIT License" />
    <img src="https://img.shields.io/badge/Linux-amd64_.deb-F59E0B?style=flat-square&logo=linux&logoColor=white" alt="Linux amd64 deb" />
    <img src="https://img.shields.io/badge/Android-Capacitor_APK-3DDC84?style=flat-square&logo=android&logoColor=white" alt="Android APK" />
    <img src="https://img.shields.io/badge/Presets-344_Cases-8B5CF6?style=flat-square" alt="344 Presets" />
  </p>
</div>

---

## 项目简介

**素魔 (SuMo)** 是一款面向魔方玩家与速拧练习者的纯离线开源应用，集 **344 态全阶公式库**、**磁悬浮 3D 魔方演练**、**WCA 计时器与多维统计**、**蓝牙智能魔方工作台**、**多渠道 AI 魔方助手** 与 **WebGL2 液态玻璃交互界面** 于一体。

- **零账号 · 零遥测 · 纯离线优先**：全部公式、进度、成绩与快照均通过 Dexie（IndexedDB）持久化存储在本地设备；AI 大模型能力完全由用户自主配置接口端点与密钥，不经过任何第三方中转。
- **双端统一体验**：同一套代码原生适配 Linux 桌面宽屏工作台（Electron）与 Android 触控端（Capacitor 7），包含平台专属的交互细节与智能魔方连接引导。

---

## 核心特性

### 1. 344 态全阶公式库（2×2 / 3×3 / 4×4）
- **开箱即用的社区主流公式集**：
  - **二阶（2×2，24 态）**：Ortega、CLL 常用公式。
  - **三阶（3×3，302 态）**：新手七步层先法（LBL 29 态）、CFOP（F2L / OLL / PLL）、桥式（Roux）、ZBLS / ZBLL、COLL 40 全集、WV 冬季变体。
  - **四阶（4×4，18 态）**：降阶法（Yau / 中心与拼棱）与四阶特殊情况（Parity）。
- **清晰四级数据模型**：`阶数模式 → 公式体系 → 状态分组 → 唯一共享状态实体 → 多条公式`，支持自定义新建/重命名/删除（内置与自定义均自由可管）、拖拽排序、掌握进度标记，以及一键派生**逆公式（Setup）**与**左右手镜像公式**。
- **配色与图例自由定制**：支持 WCA **24 种底面/正面配色**实时全局联动（同步覆盖 2D 图例、阶段描述色词与 3D 模型）、阶段灰块聚焦遮罩，以及内置交互式 SVG 图例填色编辑器。

### 2. 按需旗舰磁悬浮 3D 魔方演练
- **按需展开，轻量流畅**：打开公式详情弹窗默认直达公式列表，零多余 WebGL 首帧开销；点击「显示 3D」、卡片「3D 演示」或任意动作步骤即可即时展开演练。
- **高拟真视觉与操控**：支持 Florian 大圆角块体、球轴与双斥力磁环、透视内核模式、360° 无死角拖拽旋转、双指缩放、参考面固定与视角锁定、多倍速播放、单步进退与步骤时间轴同步联动。

### 3. WCA 训练计时器与统计概览
- **专业计时交互**：长按蓄力起表 / 抬手即刻计时，支持 WCA 标准随机打乱、自定义起表快捷键、成绩 `+2` / `DNF` / 备注标记与实时 `Best` / `Mean` / `Ao5` / `Ao12` 计算。
- **多维可视化统计概览**：整合二级弹窗式成绩记录列表、**星尘训练活跃热力图（Stardust Heatmap）**、**各阶数 3D 环形统计图**以及灵活的时间区间与阶数筛选。

### 4. 蓝牙智能魔方工作台
- **多品牌 BLE 协议接入**：支持主流蓝牙智能魔方实时姿态同步与还原追踪，自动完成步骤拆解、停顿分析与单次复原计时记录。
- **离线高清视频导出**：支持将智能魔方复原过程离线渲染导出为标准 **MP4** 视频。
- **分平台连接引导**：Linux 与 Android 各自提供独立的二级弹窗蓝牙连接教程。

### 5. 多渠道 AI 魔方教练与对话助手
- **悬浮指令胶囊交互**：底部灵动命令胶囊支持向上展开对话流、实时展示模型思考与执行阶段耗时、内置历史会话管理与 **512k 默认上下文窗口**使用量监控及超限自动压缩。
- **多渠道与深度思考**：支持配置 DeepSeek 及任意自定义兼容端点，支持同一端点多 API Key 备注管理、跨端（Linux + Android）在线拉取网关模型列表，并自动适配 **7 档思考深度**（`Off` / `Minimal` / `Low` / `Medium` / `High` / `XHigh` / `Max`）。
- **按需技能架构（On-Demand Skills）**：日常魔方问答不注入任何冗余公式库协议提示词；仅在用户提出增、删、改公式库指令时按需加载对应技能，自动完成 WCA 符号校验、规范编号命名、生成彩色 3D 图例 SVG 并写入本地数据库。
- **智能复盘与萌宠陪伴**：支持 L1–L3 分级 AI 复盘分析，内置可互动的老虎帽魔方少女 AI 萌宠。

### 6. WebGL2 液态玻璃交互体系
- **真实折射液态玻璃**：基于 WebGL2 构建透明中心折射滑块（`GlassLens`，支持原生 Retina 高清渲染与多行折行精确定位）和触发点锚定粘性桥接液态玻璃二级弹窗（`LiquidGlassDialog`）。
- **细腻主题与动画**：支持浅色 / 深色主题波浪转场、自由调节字体强调色、纯净玻璃 / 主题流光边缘光效、中英双语平滑切换与开屏启动动画音效，静止自动休眠零 GPU 占用。

### 7. 安全、隐私与数据备份
- **完备备份与保护**：支持 JSON 全量导出与导入（兼容旧版 CubeBase 备份）、一键本地快照、按特定阶数或全部阶数弹窗安全重置（重置前自动创建保护快照）。
- **工程安全防线**：Electron 沙箱隔离与离线 CSP 策略、白名单 SVG XSS 净化、自动化个人敏感信息防泄漏扫描门禁（`check:privacy`）与 344 态预设数学可解性校验（`validate:presets`）。

---

## 技术栈

| 领域 | 技术方案 |
| :--- | :--- |
| 前端框架 | Vue 3 (`<script setup>`) · TypeScript · Pinia · Vue Router |
| 样式与图标 | Tailwind CSS · Lucide Icons · WebGL2 Liquid Glass |
| 本地存储 | Dexie.js (IndexedDB) |
| 桌面端封装 | Electron 33 · esbuild · electron-builder (Linux `amd64` `.deb`) |
| 移动端封装 | Capacitor 7 (`@capacitor/android`, Haptics, Filesystem, Share, StatusBar) |
| 质量保障 | Vitest · `@vue/test-utils` · `vue-tsc` · 隐私与预设校验脚本 |

---

## 快速开始

### 环境要求
- **Node.js** `>= 20` 与 **pnpm**
- 构建 Android APK 需本地配置 **JDK 21** 与 **Android SDK**

### 安装与开发运行

```bash
# 1. 克隆仓库并安装依赖
git clone https://github.com/Rovrry/sumo-cube.git
cd sumo-cube
pnpm install

# 2. 启动桌面开发模式（Vite + Electron）
pnpm run dev

# 或仅启动 Web 前端开发服务器
pnpm run dev:vite
```

### 运行完整校验门禁

```bash
# 隐私防泄漏扫描
pnpm run check:privacy

# 344 态公式预设数学合法性与 3D 可解性校验
pnpm run validate:presets

# TypeScript 严格类型检查
pnpm run typecheck

# 全量单元测试
pnpm test
```

### 构建安装包

#### Linux 桌面端（`.deb`）

```bash
# 构建 amd64 .deb 安装包（产物输出至 release/）
pnpm run build:deb

# 安装（Debian / Ubuntu）
sudo apt install ./release/sumo-cube_*_amd64.deb
```

如需彻底卸载（清除程序及全部本地配置、缓存与数据库）：

```bash
pkill -x sumo-cube 2>/dev/null
sudo apt purge -y sumo-cube && sudo apt autoremove -y
rm -rf ~/.config/sumo-cube ~/.config/SuMo-Cube ~/.cache/sumo-cube ~/.cache/SuMo-Cube ~/.local/share/sumo-cube
```

#### Android 端（Debug APK）

```bash
# 构建 Android Debug APK（产物输出至 release/ 与 android/app/build/outputs/apk/debug/）
pnpm run build:android:debug

# 通过 ADB 安装到已连接的手机
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

---

## 目录结构

```text
├── src/
│   ├── components/
│   │   ├── ai/            # AI 悬浮指令胶囊、多渠道模型配置与萌宠组件
│   │   ├── common/        # WebGL2 液态玻璃滑块/弹窗、底色条、启动动画等
│   │   ├── cube3d/        # 磁悬浮 3D 魔方演示引擎与控制器
│   │   ├── formula/       # 公式卡片、编辑器与图形动作映射
│   │   ├── layout/        # 桌面三栏/移动端公式库与详情面板
│   │   ├── legend/        # 安全 SVG 渲染器与交互式图例填色器
│   │   └── timer/         # 计时面板、热力图、3D 环形图与统计概览
│   ├── core/              # 公式校验、WCA 配色、阶段遮罩、AI 技能与命名引擎
│   ├── data/              # 2×2 / 3×3 / 4×4 344 态官方与社区公式预设
│   ├── db/                # Dexie 本地数据库定义与预设初始化/恢复
│   ├── lib/liquid-glass/  # WebGL2 液态玻璃渲染管线与 DOM 快照模块
│   ├── stores/            # Pinia 状态管理（公式库 / 计时 / 智能魔方 / AI / 设置）
│   └── views/             # 公式库、计时器、智能魔方、设置与关于页面
├── electron/              # Electron 主进程、预加载桥接与安全配置
├── android/               # Capacitor Android 原生工程
├── scripts/               # 隐私扫描、预设校验与 Android 构建脚本
└── tests/                 # 单元测试、预设校验与 UI 冒烟测试
```

---

## 开源致谢与许可证

- **公式库理念与矢量动作素材**：致敬并参考开源项目 **[Kidd-ing/CubeBase](https://github.com/Kidd-ing/CubeBase)**（MIT License），完整第三方版权与归属声明见 [NOTICE.md](NOTICE.md)。
- **液态玻璃着色器架构**：参考开源项目 **[bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass)**（MIT License）的 WebGL2 光学液态玻璃理念并深度定制移植为 Vue 3 组件体系。
- 本项目基于 **[MIT License](LICENSE)** 全开源，欢迎 Star、Issue 与 Pull Request。
