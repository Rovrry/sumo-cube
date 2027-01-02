<div align="center">
  <img src="public/app-icon.png" alt="素魔 (SuMo)" width="88" height="88" />
  <h1>素魔 (SuMo)</h1>
  <p>开源魔方公式库与训练工具，支持 Linux 桌面（.deb）与 Android（APK）。</p>
</div>

## 功能一览

- **全阶公式库（344 态）**：内置二阶（Ortega / CLL）、三阶（层先法 / CFOP / 桥式 Roux / ZBLS / ZBLL / COLL / WV）与四阶（降阶 / 特殊情况），支持自由增删改、排序、逆公式与镜像派生、24 种 WCA 底色切换及自定义图例填色。
- **3D 魔方演示**：支持按需打开 3D 魔方、360° 旋转缩放、变速播放、单步跳转与阶段灰块遮罩。
- **训练计时与统计**：长按起表、WCA 随机打乱、`+2 / DNF` 标记、Ao5 / Ao12 统计，以及成绩记录、训练活跃热力图与各阶数环形图。
- **蓝牙智能魔方**：支持主流蓝牙魔方实时连接同步、复原拆解、AI 复盘分析与离线导出 MP4 视频。
- **AI 魔方助手**：支持配置 DeepSeek 或自定义兼容大模型端点（多渠道、多 Key、多档思考深度），可用于日常魔方问答，也可通过对话添加、删除或重命名公式库内容。
- **数据备份**：本地 IndexedDB 存储，支持 JSON 导入导出（兼容 CubeBase 备份）、本地快照与按阶数重置。

## 本地运行与构建

需要 Node.js >= 20 与 pnpm（构建 Android APK 需配置 JDK 21 与 Android SDK）。

```bash
# 安装依赖
pnpm install

# 启动桌面开发模式（Vite + Electron）
pnpm run dev

# 类型检查与测试
pnpm run typecheck
pnpm test

# 构建 Linux amd64 .deb 安装包（输出至 release/）
pnpm run build:deb
sudo apt install ./release/sumo-cube_*_amd64.deb

# 构建 Android Debug APK
pnpm run build:android:debug
```

### Linux 彻底卸载

```bash
pkill -x sumo-cube 2>/dev/null
sudo apt purge -y sumo-cube && sudo apt autoremove -y
rm -rf ~/.config/sumo-cube ~/.config/SuMo-Cube ~/.cache/sumo-cube ~/.cache/SuMo-Cube ~/.local/share/sumo-cube
```

## 致谢与协议

- 公式库思路与 2×2 / 3×3 / 4×4 动作图示素材参考自 [Kidd-ing/CubeBase](https://github.com/Kidd-ing/CubeBase)（MIT），完整声明见 [NOTICE.md](NOTICE.md)。
- 液态玻璃组件参考自 [bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass)（MIT）。
- 本项目使用 [MIT License](LICENSE) 开源。
