<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Check, Copy, ExternalLink, Heart, ShieldCheck, Trash2 } from 'lucide-vue-next'
import appIconUrl from '@/assets/app-icon.png'
import { platformBridge } from '@/utils/platformBridge'
import { useI18n } from '@/i18n'
import { useUiStore } from '@/stores/uiStore'
import type { AppRuntimeInfo } from '@/types/domain'

const { t, isEn } = useI18n()
const ui = useUiStore()
const info = ref<AppRuntimeInfo>({
  appName: '素魔 (SuMo)',
  version: '1.11.0',
  platform: 'linux',
  isElectron: false
})
const copiedUninstall = ref(false)

const LINUX_UNINSTALL_CMD =
  'pkill -x sumo-cube 2>/dev/null; sudo apt purge -y sumo-cube && sudo apt autoremove -y && (sudo update-alternatives --remove-all sumo-cube 2>/dev/null || true) && rm -rf ~/.config/sumo-cube ~/.config/SuMo-Cube ~/.cache/sumo-cube ~/.cache/SuMo-Cube ~/.local/share/sumo-cube'

const WIN_CLEANUP_CMD =
  'Stop-Process -Name "SuMo-Cube" -ErrorAction SilentlyContinue; Remove-Item -Recurse -Force "$env:APPDATA\\SuMo-Cube","$env:APPDATA\\sumo-cube","$env:LOCALAPPDATA\\SuMo-Cube","$env:LOCALAPPDATA\\sumo-cube-updater" -ErrorAction SilentlyContinue'

const isWindows = computed(() => info.value.platform === 'win32')
const isAndroid = computed(() => info.value.platform === 'android')
const activeUninstallCmd = computed(() => (isWindows.value ? WIN_CLEANUP_CMD : LINUX_UNINSTALL_CMD))

onMounted(async () => {
  info.value = await platformBridge.getAppInfo()
})

async function openLink(url: string) {
  const res = await platformBridge.openExternalUrl(url)
  if (!res.ok) {
    ui.notify(res.error || '无法打开链接', 'warning')
  }
}

async function copyUninstallCmd() {
  const confirmed = await ui.confirm({
    title: isEn.value ? 'Uninstall Notice' : '卸载提示',
    message: isEn.value
      ? 'Uninstalling with this command will NOT keep any data — all algorithm libraries, progress, timer solves, and local settings will be permanently deleted.\n\nCopy the uninstall command?'
      : '卸载将不保留任何数据（所有魔方公式库、掌握进度、计时成绩与本地配置都会被彻底清除，无残留且不可恢复）。\n\n确认复制卸载命令吗？',
    confirmText: isEn.value ? 'Copy Command' : '确认复制',
    cancelText: isEn.value ? 'Cancel' : '取消',
    danger: true
  })
  if (!confirmed) return

  try {
    await navigator.clipboard.writeText(activeUninstallCmd.value)
    copiedUninstall.value = true
    ui.notify(
      isEn.value
        ? 'Uninstall command copied (reminder: no data will be kept).'
        : '已复制卸载命令（提示：执行后将不保留任何数据）',
      'warning',
      3200
    )
    setTimeout(() => {
      copiedUninstall.value = false
    }, 2000)
  } catch {
    ui.notify(isEn.value ? 'Please select and copy the command manually' : '请手动选中命令复制', 'warning')
  }
}
</script>

<template>
  <div class="cb-scroll h-full flex-1 overflow-y-auto p-6">
    <div class="mx-auto max-w-3xl space-y-6">
      <div class="cb-pref-group flex items-center gap-4 p-6">
        <div
          class="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border shadow-md"
          style="background: #ffffff; border-color: var(--border-subtle)"
        >
          <img
            :src="appIconUrl"
            :alt="info.appName"
            class="h-full w-full object-cover"
          />
        </div>
        <div>
          <h1 class="text-xl font-bold">{{ info.appName }}</h1>
          <p class="mt-1 text-xs" style="color: var(--text-muted)">
            版本 v{{ info.version }} · 运行环境：{{ info.platform }}{{ info.electronVersion ? ` (Electron ${info.electronVersion})` : '' }} · MIT License
          </p>
        </div>
      </div>

      <!-- Platform-Adaptive Zero-Residual Uninstall (Linux / Windows / Android) -->
      <section data-testid="uninstall-guide" class="cb-pref-group p-5">
        <div class="flex items-center gap-2 text-sm font-semibold">
          <Trash2 class="h-4 w-4 text-red-500" />
          <span>{{
            isAndroid
              ? isEn
                ? 'Android Complete Uninstall'
                : 'Android 彻底卸载'
              : isWindows
                ? isEn
                  ? 'Windows Complete Uninstall'
                  : 'Windows 彻底卸载'
                : t('about.uninstallTitle')
          }}</span>
        </div>
        <p class="mt-2 text-xs leading-relaxed" style="color: var(--text-secondary)">
          <template v-if="isAndroid">
            <template v-if="isEn">
              Long-press the <strong>SuMo (素魔)</strong> icon on your home screen or open Android <strong>Settings → Apps → SuMo</strong> and tap <strong>Uninstall</strong>. All offline databases and local preferences are removed automatically with zero residue.
            </template>
            <template v-else>
              长按桌面 <strong>素魔 (SuMo)</strong> 图标，或进入系统 <strong>「设置 → 应用管理 → 素魔 SuMo」</strong> 点击 <strong>卸载</strong> 即可彻底清除所有本地公式库与计时数据，无任何残留（卸载前可在设置页导出 JSON 备份）。
            </template>
          </template>
          <template v-else-if="isWindows">
            <template v-if="isEn">
              Uninstall <strong>SuMo (素魔)</strong> in Windows <strong>Settings → Apps → Installed apps</strong> (or delete the Portable exe), then run the PowerShell command below to clear local app data:
            </template>
            <template v-else>
              先在 Windows <strong>「设置 → 应用 → 安装的应用」</strong>卸载 <strong>素魔 (SuMo)</strong>（便携版直接删除 `.exe`），如需连同本地缓存与数据一起清除，打开 PowerShell 运行下方命令：
            </template>
          </template>
          <template v-else-if="isEn">
            Press <kbd class="rounded border px-1 font-mono">Ctrl + Alt + T</kbd> to open a terminal, then copy and run the command below:
          </template>
          <template v-else>
            按 <kbd class="rounded border px-1 font-mono">Ctrl + Alt + T</kbd> 打开终端，复制下方命令粘贴回车即可一键彻底卸载：
          </template>
        </p>

        <div v-if="!isAndroid" class="cb-glass-pill mt-3 flex items-center justify-between gap-2 rounded-lg px-3 py-2">
          <code
            data-testid="uninstall-command"
            class="select-all overflow-x-auto whitespace-nowrap font-mono text-xs"
            style="color: var(--text-primary)"
          >{{ activeUninstallCmd }}</code>
          <button
            type="button"
            data-testid="copy-uninstall-btn"
            class="cb-btn-ghost inline-flex shrink-0 items-center gap-1 rounded px-2.5 py-1 text-[11px]"
            @click="copyUninstallCmd"
          >
            <Check v-if="copiedUninstall" class="h-3.5 w-3.5 text-emerald-500" />
            <Copy v-else class="h-3.5 w-3.5" />
            <span>{{ copiedUninstall ? (isEn ? 'Copied' : '已复制') : (isEn ? 'Copy' : '复制') }}</span>
          </button>
        </div>
      </section>

      <!-- Upstream Attribution -->
      <section class="cb-pref-group p-5">
        <div class="flex items-center gap-2 text-sm font-semibold">
          <Heart class="h-4 w-4 text-rose-500" />
          <span>{{ t('about.attributionTitle') }}</span>
        </div>
        <p class="mt-3 text-sm leading-relaxed" style="color: var(--text-secondary)">
          <template v-if="isEn">
            Inspired by the open-source Android project <strong style="color: var(--text-primary)">Kidd-ing / CubeBase</strong> for its 4-level algorithm hierarchy and vector move notation graphics.
          </template>
          <template v-else>
            本项目在产品定位、四级公式库模型（阶数 → 模块 → 状态集 → 共享状态 → 多公式与图形映射）以及 2×2 / 3×3 / 4×4 动作 SVG 图例素材方面，深受开源 Android 项目
            <strong style="color: var(--text-primary)">Kidd-ing / CubeBase（魔小库）</strong> 的启发与帮助。
          </template>
        </p>
        <p class="mt-2 text-sm leading-relaxed" style="color: var(--text-secondary)">
          <template v-if="isEn">
            Built for Linux desktops with a flagship MagLev 3D interactive cube player (Florian rounding, ball-core, opposing dual MagLev rings & X-Ray view), complete 2×2 (24) + 3×3 (Beginner 7-step LBL 29 + CFOP + Roux + ZB/ZBLS/ZBLL + COLL 40 + WV, 302) + 4×4 (18) built-in presets (344 cases total), 1.0s hold-to-start WCA timer, CubeBridge multi-brand BLE smart cube studio with 360° quaternion tracking, streaming AI Solve Coach, and interactive SuMo Tiger-Hat AI pet.
          </template>
          <template v-else>
            面向 Linux 桌面环境，我们打造了高帧率原生清爽界面、真实旗舰磁悬浮（MagLev）结构 3D 魔方引擎（Florian 大圆角、原色球轴、双斥力磁环与透视内核模式）、覆盖二阶（24 态）、三阶（新手七步层先法 29 态 + CFOP + 桥式 + ZB 体系 ZBLS/ZBLL + COLL 40 全集 + WV 冬季变体共 302 态）与四阶（18 态）的 344 态完整公式库、1 秒长按起表 WCA 计时器、支持 360° 四元数追踪的 CubeBridge 多品牌智能魔方工作台、流式 AI 复盘教练以及可互动老虎帽魔方少女 AI 萌宠。
          </template>
        </p>
        <div class="mt-4 flex flex-wrap gap-2.5">
          <button
            type="button"
            class="cb-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
            @click="openLink('https://github.com/Kidd-ing/CubeBase')"
          >
            <ExternalLink class="h-3.5 w-3.5" />访问上游仓库 Kidd-ing/CubeBase
          </button>
          <button
            type="button"
            class="cb-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
            @click="openLink('https://github.com/bazingamc/cubebridge')"
          >
            <ExternalLink class="h-3.5 w-3.5" />智能魔方网关参考 CubeBridge
          </button>
          <button
            type="button"
            class="cb-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
            @click="openLink('https://opensource.org/licenses/MIT')"
          >
            <ExternalLink class="h-3.5 w-3.5" />查看 MIT 开源协议
          </button>
        </div>
      </section>

      <section class="cb-surface rounded-xl p-5">
        <div class="flex items-center gap-2 text-sm font-semibold">
          <ShieldCheck class="h-4 w-4 text-emerald-500" />
          <span>纯离线与隐私安全声明</span>
        </div>
        <ul class="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed" style="color: var(--text-secondary)">
          <li>纯本地离线运行，无需登录，不收集任何统计遥测或个人使用数据。</li>
          <li>启用 Electron 严格沙箱隔离、上下文隔离与纯离线内容安全策略（CSP）。</li>
          <li>所有导入的 SVG 图例与备份数据均经过白名单 DOM 净化，杜绝脚本注入风险。</li>
          <li>全仓库代码与打包配置均遵循开源透明与零个人敏感信息规范。</li>
        </ul>
      </section>
    </div>
  </div>
</template>
