# CubeBase Linux — 开源魔方公式库桌面端基础架构设计文档

> **项目定位**：面向 Linux 桌面用户的纯离线、全开源魔方公式库（MIT 协议），致敬并借鉴开源 Android 项目 [Kidd-ing/CubeBase](https://github.com/Kidd-ing/CubeBase) 的核心数据与交互理念，面向 Linux 宽屏桌面重新打造现代 UI、预置魔方社区热门完整公式，并提供标准 `.deb` 安装包构建能力。

---

## 1. 意图与背景

魔方进阶学习者（尤其是 CFOP 等竞速体系）通常在电脑前对照练习、整理顺手公式、标记掌握进度与自定义分类。上游开源项目 `CubeBase`（魔小库）设计了非常清晰优雅的“阶数 → 模块 → 状态集 → 共享状态实体 → 多条公式 + 图形映射”离线数据模型，但它面向 Android 移动端竖屏，且初始为空库（未预置社区公式）。

本项目旨在为 Linux 桌面端构建一个**结构清晰、基础扎实、界面美观、隐私干净、开箱即用**的开源魔方公式库工程骨架与基础可用版本，后续可持续迭代更多阶数公式包、交互练习与社区扩展能力。

---

## 2. 目标、非目标与反目标

### 2.1 本期目标（基础框架与核心闭环）
1. **清晰的工程骨架**：基于 Electron + Vue 3 + Vite + TypeScript + Tailwind CSS + Pinia + Dexie，明确分层（桌面主进程/安全桥接、领域引擎、本地持久化、社区公式数据层、桌面 UI 组件层、打包与校验脚本）。
2. **承接并升级核心模型**：保留 `CubeMode (2x2 / 3x3 / 4x4) → Module → StateSet → 唯一共享 State（多对多关联） → Formulas` 设计，支持内置/自定义模块与状态集、移除 vs 删除语义、掌握度标记、起手方式、打乱公式区分、拖拽排序、本地备份与 JSON 导入导出。
3. **Linux 桌面宽屏 UI 美化适配**：摒弃移动端底部 Tab 与单列跳转，采用现代桌面三栏工作台布局（侧边导航栏 + 状态卡片/列表工作区 + 详情/公式面板），内置浅色/深色与精选主题、全局公式搜索、快捷键与原生文件保存/打开对话框。
4. **预置魔方社区热门完整公式**：首批完整收录 **3x3 CFOP 标准 119 态**（41 F2L + 57 OLL + 21 PLL），含社区主流主公式/备选公式、按特征归类的默认状态集（如 OLL 十字/一字/点/L形等、PLL 棱换/角换/邻角/对角等）、以及程序化生成的高清标准顶面/立体 SVG 图例；同时预留 2x2 / 4x4 扩展结构并复用 MIT 许可的字母动作 SVG 图形映射素材。
5. **安全与隐私底座**：
   - 彻底消除原项目的 `v-html` SVG XSS 风险，采用严格白名单 SVG 净化与受控渲染。
   - Electron 严格安全基线（`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、纯离线 CSP、禁止外部导航与零遥测）。
   - **零个人敏感信息**：全仓库源码、配置、文档、打包元数据及 Git 记录中严禁包含本机用户名、绝对路径、个人邮箱/QQ/社交账号、收款码等敏感内容，并提供自动化隐私检查脚本作为构建门禁。
6. **标准 `.deb` 打包流水线**：集成 `electron-builder` 输出标准 Linux `amd64` `.deb` 安装包（含 `.desktop` 桌面入口、应用图标、合规开源元信息）。
7. **合规开源致谢**：采用 MIT 协议，在 `LICENSE`、`NOTICE.md`、`README.md` 及应用内“关于”页完整致谢上游 `Kidd-ing/CubeBase`（MIT）与魔方社区公式标准。

### 2.2 非目标（不在本期基础框架范围内）
- 账号体系、云端同步或在线社区后端。
- Windows / macOS / Android 打包配置。
- 3D WebGL 实时魔方动画回放、WCA 计时器或蓝牙智能魔方连接（保留扩展槽位，不在本期实现）。
- 首批即手写完整 2x2 CLL/EG 或 4x4 全套公式数据（本期先完整交付 3x3 CFOP 119 态，2x2/4x4 先具备完整模式配置、字母键盘、动作 SVG 素材与可扩展数据入口）。

### 2.3 反目标（绝对避免的失败形态）
- 工程文件或打包产物中泄露任何本地路径（如 `/home/...`）、个人邮箱、QQ、主机名或打赏二维码。
- 仅把移动端界面直接套壳放进桌面窗口（粗糙拉伸、无桌面快捷键、无搜索过滤）。
- 直接使用未经净化的 `v-html` 渲染导入的 SVG 数据。
- 交付空公式库，导致用户装完 `.deb` 后看不到任何可用公式。

---

## 3. 技术方案对比与选定

| 维度 | 方案 A：Electron + Vue 3 + Vite + Tailwind（**已选定**） | 方案 B：Tauri 2 + Vue 3 | 方案 C：Python (PySide6 / GTK4) |
| :--- | :--- | :--- | :--- |
| **本机工具链就绪度** | 当前环境已具备 Node 24、pnpm、`dpkg-deb`，可直接开发并产出 `.deb` | 需安装 Rust/Cargo 及 `libwebkit2gtk` 等系统开发包 | 需重构全套 GUI 与 SVG 渲染体系 |
| **UI 美化与 SVG 生态** | 极佳，无缝承接 Vue 3 + Tailwind + SVG 图形映射与交互填色 | 良好，但不同 Linux 发行版 WebKitGTK 渲染存在细微差异 | 中等，自定义现代动效与复杂公式排版成本高 |
| **`.deb` 打包成熟度** | `electron-builder` 原生稳定输出标准 `.deb` | `tauri-bundler` 体积小（~15MB）但构建依赖较多 | 需额外封装 PyInstaller/dh-virtualenv |
| **主要权衡** | 安装包体积约 80–110 MB，内存占用高于原生 WebView | 体积轻量，但环境搭建与跨发行版 WebKit 适配成本高 | 开发效率低，难以复用前端公式工具生态 |

**选定结论**：采用 **方案 A（Electron + Vue 3 + Vite + TypeScript + Tailwind CSS + Pinia + Dexie + `electron-builder`）**，优先确保工程基础扎实、视觉体验精致、本机可直接验证与产出 `.deb`。

---

## 4. 工程目录骨架设计

```text
cubebase-linux/
├── build/                          # 打包资源（应用图标、Linux .desktop/deb 钩子配置）
│   └── icons/                      # 多尺寸 PNG/SVG 图标（自绘开源魔方几何图标）
├── docs/
│   ├── ARCHITECTURE.md             # 架构与二次开发指南
│   └── superpowers/specs/          # 设计文档归档
├── electron/                       # Electron 桌面主进程与安全桥接（TypeScript）
│   ├── main.ts                     # 窗口生命周期、单实例锁、CSP、IPC、原生文件对话框
│   └── preload.ts                  # contextBridge 最小权限 API 暴露
├── scripts/                        # 工程治理与校验脚本
│   ├── check-privacy.mjs           # 零个人敏感信息扫描门禁（路径/邮箱/QQ/密钥等）
│   └── validate-presets.mjs        # 社区公式数据完整性与语法校验脚本
├── src/
│   ├── assets/
│   │   └── cube-moves/             # 按 2x2 / 3x3 / 4x4 分类的动作字母 SVG（源自 CubeBase MIT，已审计）
│   ├── components/
│   │   ├── layout/                 # DesktopShell、Sidebar、Titlebar/Header
│   │   ├── formula/                # FormulaCard、FormulaGraphic、FormulaEditorModal、MoveKeyboard
│   │   ├── legend/                 # SafeSvgViewer、LegendPainterModal（交互填色）
│   │   └── common/                 # ConfirmDialog、ToastContainer、SearchModal、EmptyState
│   ├── config/
│   │   └── cubeModes.ts            # 2x2/3x3/4x4 阶数配置、字母表、别名映射、键盘布局
│   ├── core/
│   │   ├── formulaValidator.ts     # 公式分词、歧义检测、格式化与合法性校验（纯函数）
│   │   ├── svgSanitizer.ts         # SVG 白名单净化器（彻底杜绝 XSS）
│   │   └── cfopSvgGenerator.ts     # 标准 3x3 OLL 顶面 / PLL 顶面含箭头 / F2L 立体 SVG 确定性生成器
│   ├── data/
│   │   └── presets/
│   │       ├── index.ts            # 预设包注册与非破坏性导入器
│   │       └── cfop3x3/            # 三阶完整 CFOP 119 态（f2l.ts / oll.ts / pll.ts）
│   ├── db/
│   │   ├── index.ts                # Dexie Schema 定义（兼容升级与索引）
│   │   └── seed.ts                 # 首次启动初始化 + 预设公式包注入 + 关联修复
│   ├── stores/                     # Pinia 状态管理（cubeMode / module / set / state / formula / setting / ui）
│   ├── styles/                     # Tailwind 入口、CSS Design Tokens、浅色/深色/多色主题变量
│   ├── types/                      # 完整 TypeScript 领域类型定义
│   ├── utils/                      # JSON 备份导入导出（兼容桌面原生文件框与浏览器回退）、图片压缩
│   ├── views/                      # WorkspaceView（主三栏工作台）、SettingsView、AboutView
│   ├── App.vue
│   └── main.ts
├── tests/                          # Vitest 单元测试（公式校验、SVG 净化、CFOP 119 态全量验证）
├── electron-builder.yml            # Linux .deb 打包配置（无个人敏感字段）
├── LICENSE                         # MIT License
├── NOTICE.md                       # 第三方与上游项目致谢声明（Kidd-ing/CubeBase 等）
├── README.md                       # 开源项目说明、功能概览、开发与 .deb 构建指南
├── package.json
├── tsconfig.json
├── vite.config.ts
└── vitest.config.ts
```

---

## 5. 核心模块详细设计

### 5.1 Electron 安全与原生能力（`electron/`）
- **BrowserWindow 安全配置**：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、`webSecurity: true`。
- **纯离线与防跳转**：通过 `session.defaultSession.webRequest` 或 CSP 限制仅加载本地资源（`default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'`）；拦截 `will-navigate` 与 `setWindowOpenHandler`，仅允许受控的开源仓库外链经由系统默认浏览器打开（需显式白名单或用户点击确认）。
- **IPC 桥接（`window.cubebaseAPI`）**：
  - `exportJsonFile(suggestedName, content)` → 弹出系统保存文件对话框并写入磁盘。
  - `importJsonFile()` → 弹出系统选择 JSON 对话框并读取内容返回渲染进程。
  - `getAppInfo()` → 返回应用版本号、运行平台与 Electron/Node 版本。
  - `openExternalUrl(url)` → 仅允许 `https://github.com/...` 等白名单开源致谢链接。
  - 同时保留 Web 浏览器回退实现（`vite dev` 直接在浏览器预览时也能正常导出/导入 JSON）。

### 5.2 数据模型与本地存储（`src/db/`）
使用 Dexie.js（IndexedDB）实现纯本地持久化（Electron 自动隔离存储于用户 `$XDG_CONFIG_HOME/cubebase-linux` 目录，完全无需外部数据库服务）：

- `modules`: `++id, name, desc, type('builtIn'|'custom'), sort, cubeMode, iconSvg, color, createTime`
- `sets`: `++id, moduleId, name, desc, type('builtIn'|'custom'), sort, cubeMode, [moduleId+name], createTime`
- `states`: `++id, code, name, desc, image, imageType, cubeMode, presetKey, createTime`（状态实体全局唯一，跨状态集共享）
- `stateSetRel`: `++id, stateId, setId, sort, cubeMode, [setId+stateId]`（多对多关联，各状态集独立排序）
- `formulas`: `++id, stateId, content, formatted, hand('top'|'middle'|'bottom'|''), remark, mastered, isScramble, sort, cubeMode, createTime`
- `letterImages`: `key(mode_letter), mode, letter, image, imageType, updateTime`
- `backups`: `++id, name, note, dataJson, createdAt`
- `settings`: `key, value`（主题、暗色模式、字体缩放、侧栏状态、已加载预设包版本）

**关键语义继承与边界约定**：
- **内置实体的可变性**：内置模块（`F2L`/`OLL`/`PLL`）与各模块下的内置 `全部状态` 集允许编辑名称/描述、不可删除；预设创建的分类状态集（如“十字O”“邻角换”等）视为普通自定义集合，用户可自由重命名、重排或删除。
- **移除 vs 删除**：在自定义状态集中支持“移出当前集”（仅删 `stateSetRel`）与“彻底删除”（删 `states` + 所有 `stateSetRel` + 关联 `formulas`）；在内置“全部状态”集中仅允许彻底删除。
- **掌握度聚合规则（沿用 CubeBase 语义）**：状态实体本身不单独存 `mastered` 布尔值，只要某状态下**任意一条非打乱公式（`!isScramble`）标记为 `mastered: true`**，该状态即判定为“已掌握”（卡片显示绿标，计入“已掌握”筛选与模块进度条 `已掌握状态数 / 模块总状态数`）。多选批量操作一期支持“添加到其他状态集”与“移出/删除”。
- **预设非破坏性导入规则**：首次启动且 `3x3` 模块为空时自动灌入完整 CFOP 119 态；设置页提供“补充缺失的官方预设”（按 `presetKey` 幂等补齐缺失状态，跳过已存在项、绝不覆盖用户手动修改）以及独立的“重置当前阶数数据”（自动快照 + 二次确认后全量还原）。
- **备份与迁移安全（一期覆盖模式）**：JSON 导出包含版本头（`schemaVersion: 1`）。一期导入采用**事务性覆盖恢复**（不实现复杂的合并冲突消解），导入前自动创建一份本地安全快照，并对数据结构校验 + 所有 SVG 字段经 `svgSanitizer` 清洗；若检测到导入文件缺少 `schemaVersion`（如上游 Android CubeBase 导出的备份），通过兼容适配层尽力转换后清洗入库。

### 5.3 公式引擎与安全 SVG 系统（`src/core/`）
1. **公式校验与格式化（`formulaValidator.ts`）**：
   - 完整对齐上游 `Kidd-ing/CubeBase`（commit `00ea304`）的配置驱动语法：`2x2` 仅允许基础面转与整体旋转（拒绝 `M/E/S` 与宽转）；`3x3` 支持小写宽转 `r/l/u/d/f/b` 并将 `m/e/s` 自动归一化为 `M/E/S`；`4x4` 支持 `Rw/MR/3Rw` 及等价别名 `2R↔MR`（保留用户输入写法）。
   - 保留旧格式归一化（`R'2 → R2'`）、括号与空格规范化；当出现无空格数字边界歧义（如 4x4 下 `U2R` 无法区分 `U2 R` 与 `U 2R`）时**直接校验报错**并提示用户补充空格消歧。
   - 括号保留在 `formatted` 文本公式中；图形版 `FormulaGraphic` 忽略括号，按 `MODE_LETTER_ALIASES` 回退解析标准动作键（如 `2R → MR`）查找对应 SVG，若缺失素材则优雅降级为等宽徽章标签。
   - 提供纯函数 API：`validateFormula(input, mode)`、`formatFormula(input, mode)`、`tokenizeFormula(input, mode)`。
2. **安全 SVG 净化器（`svgSanitizer.ts`）**：
   - 使用浏览器原生 `DOMParser('image/svg+xml')` 解析，仅保留白名单标签（`svg`, `g`, `path`, `rect`, `polygon`, `polyline`, `circle`, `line`, `defs`, `marker`）与白名单几何/样式属性（`viewBox`, `width`, `height`, `d`, `points`, `x`, `y`, `rx`, `ry`, `cx`, `cy`, `r`, `x1`, `y1`, `x2`, `y2`, `fill`, `stroke`, `stroke-width`, `stroke-linecap`, `stroke-linejoin`, `opacity`, `transform`, `data-cell`）。
   - 彻底剔除 `<script>`、`<foreignObject>`、所有 `on*` 事件、`javascript:` 协议与外链 `href`/`xlink:href`。
   - 所有状态图例预览优先通过受控序列化后的安全 SVG 或 `data:image/svg+xml` 展示；内置 SVG 填色编辑器直接操作经净化的受控 DOM 节点。
3. **图例编辑器与 CFOP 标准 SVG 生成器（`cfopSvgGenerator.ts` & `LegendPainterModal`）**：
   - `cfopSvgGenerator.ts` 通过纯数据描述（OLL 21 贴纸朝向掩码、PLL 顶面色块与交换箭头矢量、F2L 等轴测 3D 贴纸编码）确定性生成 119 态标准矢量图例。
   - `LegendPainterModal` 一期聚焦于“在内置 `2x2`/`3x3`/`4x4` 顶视/立体模板上点击 `data-cell` 快捷填色 + 上传自定义图片（PNG/JPG/WebP/SVG 经压缩或净化后存储）”，**不包含**交互式手绘矢量箭头工具。
   - 设置页提供“字母动作图示管理”入口：默认读取随包审计过的 228 个动作 SVG（按 `mode_letter` 键匹配），同时支持针对单个字母上传自定义图片覆盖或一键恢复默认。

### 5.4 社区热门完整公式预置架构（`src/data/presets/cfop3x3/`）
首批内置完整、经魔方社区广泛验证的标准 **3x3 CFOP 公式库（共 119 个状态）**：
- **F2L（41 态）**：覆盖全部 41 个标准非标/标态（基本入槽、角块在顶层/底层、棱块在槽内、标态拆分等），按学习分组建立默认状态集（如“基础入槽”“顶层分离”“连体拆分”“槽内还原”），每态提供主流顺手主公式 + 常用镜像/备选公式与简短观察提示。
- **OLL（57 态）**：覆盖 OLL 1–57 全量标准编号，按形态自动归入常用状态集（点 O、十字 O、一字 O、L 形、小鱼/大鱼、T/C/P/W/S/Z/田字等），每态附标准顶面黄块 SVG 图例、主流速拧公式与经典备选公式。
- **PLL（21 态）**：覆盖全部 21 个标准 PLL（Ua, Ub, H, Z, Aa, Ab, E, T, Jb, Ja, Ra, Rb, F, V, Y, Na, Nb, Ga, Gb, Gc, Gd），按形态归类（棱块三循环/对换、角块三循环/对换、邻角换、对角换、G 顺逆），每态附带标准顶面交换箭头 SVG 图例与主流高速公式。
- **质量保障**：编写自动化校验脚本与单元测试，确保全部 119 态的编号唯一、状态集映射完整、**每一条预置公式均通过 `formulaValidator` 语法校验**且对应图例 SVG 可合法渲染。

### 5.5 Linux 桌面 UI 美化与交互体系
- **视觉定位**：清透精密的“桌面工具工作台”风格（Precision Desktop Workbench）——干净的留白、柔和表面层次、清晰等宽公式排版、无广告/无冗余装饰。
- **布局结构（适配 ≥1024×700 桌面窗口）**：
  - **左侧导航栏（240px，可折叠）**：顶部魔方阶数切换胶囊（`2×2` / `3×3` / `4×4`）、快捷搜索入口（`Ctrl+K`）、模块列表（F2L/OLL/PLL 及自定义模块，带颜色标识与掌握进度条）、当前模块下的状态集列表（含“全部状态”与分类集）、底部“设置”与“关于/致谢”入口。
  - **中部状态工作区**：顶部面包屑 + 筛选条（全部 / 已掌握 / 未掌握 / 关键词过滤）+ 视图切换（网格卡片 / 紧凑列表）+ 多选批量操作栏 + 拖拽排序；每张状态卡片展示高清 SVG 图例、编号与名称、公式条数、掌握状态角标。
  - **右侧详情面板（或宽屏分栏抽屉）**：展示大图例（支持一键打开“交互填色编辑器”修改图例）、状态名称/描述编辑、所属状态集标签管理，以及下方**公式列表**——每条公式支持“字母版（大号等宽字体 + 一键复制）”与“图形版（自动映射动作 SVG 序列）”自由切换/同屏对照、起手标记、掌握开关与备注。
- **主题与字体**：
  - 内置浅色（Paper Light）与深色（Graphite Dark）两套基础表面，搭配多组克制的高对比强调色（海盐青、钴蓝、靛紫、琥珀等），全部通过 CSS Variables 实现无闪烁切换。
  - 全部使用 Linux 本地无衬线与等宽字体栈（`Noto Sans CJK SC`, `Inter`, `Ubuntu`, `JetBrains Mono`, `Fira Code`, `monospace`），**零外部字体 CDN 请求**。
- **桌面快捷交互**：`Ctrl+K` 全局搜状态/公式、点击公式一键复制、公式编辑器同时支持物理键盘直接输入与可视化按键面板点击输入。

### 5.6 隐私清理门禁与 `.deb` 打包规范
1. **隐私防泄漏门禁（`scripts/check-privacy.mjs`）**：
   - 在 `npm run check:privacy` 及 `build:deb` 前自动执行，扫描所有受控文件（排除 `node_modules/`、`dist/`、`release/`）。
   - 检测规则：禁止绝对用户家目录路径（`/home/[a-zA-Z0-9_-]+`、`C:\\Users\\`）、真实个人邮箱模式、QQ/微信/收款码相关文件名或字段、常见 Token/私钥前缀；允许清单中仅明确放行通用开源协议与文档示例占位符（如 `noreply@` / `example.invalid` / 上游开源仓库 URL `https://github.com/Kidd-ing/CubeBase`）。
2. **`.deb` 打包配置（`electron-builder.yml`）**：
   - `appId: io.github.cubebase-linux.app`
   - `productName: CubeBase Linux`
   - `linux.target: ["deb"]`、`arch: ["x64"]`、`category: "Education;Utility"`
   - `maintainer: "CubeBase Linux Contributors <maintainers@cubebase-linux.invalid>"`（零个人真实邮箱）
   - `homepage: "https://github.com/Kidd-ing/CubeBase"`（或用户未来自有开源仓库地址，预留注释说明便于替换）
   - 输出目录 `release/`（加入 `.gitignore`，避免污染 Git 仓库）。

---

## 6. 已确定的工程默认决策（供复核）

以下技术细节已在设计中默认拍板，如有异议可直接调整：
1. **语言选择**：主进程、核心引擎、数据预设与 Vue 组件全面使用 **TypeScript**，确保 119 态预设数据、Dexie 表结构与 IPC 通信的类型安全。
2. **组件库策略**：采用 **Tailwind CSS + Lucide 图标 + 轻量自研桌面基础组件**（不引入偏重后台表单风格的 Element Plus），使桌面暗色/浅色主题、三栏工作台与动效视觉更统一轻量。
3. **上游资产复用范围与来源**：从本次已克隆并完成安全审计的 MIT 仓库 `Kidd-ing/CubeBase`（commit `00ea304`）精选 228 个干净的 `2x2 / 3x3 / 4x4` 动作 SVG 素材及 `2x2 / 4x4` 图例模板直接复制到本仓库 `src/assets/`；**彻底剔除** Android 工程、Capacitor 依赖、`HomePageV7.html` 原型及收款码图片，并在 `NOTICE.md` 中完整保留 MIT 版权与致谢。
4. **交付节奏**：先完整落地上述基础工程骨架、安全底座、核心三栏桌面 UI、完整 3x3 CFOP 119 态预设、单元测试、隐私门禁与可构建的 `.deb` 打包配置并实测跑通。
