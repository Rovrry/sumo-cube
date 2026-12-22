<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Check, Copy, ExternalLink, Heart, ShieldCheck, Trash2 } from 'lucide-vue-next'
import appIconUrl from '@/assets/app-icon.png'
import TopographicContourCanvas from '@/components/common/TopographicContourCanvas.vue'
import { platformBridge } from '@/utils/platformBridge'
import { useI18n } from '@/i18n'
import { useUiStore } from '@/stores/uiStore'
import type { AppRuntimeInfo } from '@/types/domain'

const props = withDefaults(
  defineProps<{
    compact?: boolean
    obsidian?: boolean
    hideHero?: boolean
  }>(),
  {
    compact: false,
    obsidian: false,
    hideHero: false
  }
)

const { t, isEn } = useI18n()
const ui = useUiStore()
const info = ref<AppRuntimeInfo>({
  appName: '素魔 (SuMo)',
  version: '1.11.0',
  platform: 'linux',
  isElectron: false
})
const copiedUninstall = ref(false)
const heroRef = ref<HTMLElement | null>(null)
const heroPointerX = ref(0.55)
const heroPointerY = ref(0.45)
const heroPointerActive = ref(false)

const LINUX_UNINSTALL_CMD =
  'pkill -x sumo-cube 2>/dev/null; sudo apt purge -y sumo-cube && sudo apt autoremove -y && (sudo update-alternatives --remove-all sumo-cube 2>/dev/null || true) && rm -rf ~/.config/sumo-cube ~/.config/SuMo-Cube ~/.cache/sumo-cube ~/.cache/SuMo-Cube ~/.local/share/sumo-cube'

const WIN_CLEANUP_CMD =
  'Stop-Process -Name "SuMo-Cube" -ErrorAction SilentlyContinue; Remove-Item -Recurse -Force "$env:APPDATA\\SuMo-Cube","$env:APPDATA\\sumo-cube","$env:LOCALAPPDATA\\SuMo-Cube","$env:LOCALAPPDATA\\sumo-cube-updater" -ErrorAction SilentlyContinue'

const isWindows = computed(() => info.value.platform === 'win32')
const isAndroid = computed(() => info.value.platform === 'android')
const activeUninstallCmd = computed(() => (isWindows.value ? WIN_CLEANUP_CMD : LINUX_UNINSTALL_CMD))

const cardClass = computed(() =>
  props.obsidian ? 'rounded-2xl border p-4' : 'cb-pref-group p-5'
)
const cardStyle = computed(() =>
  props.obsidian
    ? { background: 'rgba(255, 255, 255, 0.035)', borderColor: 'rgba(255, 255, 255, 0.09)' }
    : undefined
)
const subBoxStyle = computed(() =>
  props.obsidian
    ? { background: 'rgba(255, 255, 255, 0.03)', borderColor: 'rgba(255, 255, 255, 0.075)' }
    : { background: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)' }
)
const primaryTextStyle = computed(() =>
  props.obsidian ? { color: 'rgba(248, 250, 252, 0.94)' } : { color: 'var(--text-primary)' }
)
const secondaryTextStyle = computed(() =>
  props.obsidian ? { color: 'rgba(203, 213, 225, 0.74)' } : { color: 'var(--text-secondary)' }
)
const linkBtnStyle = computed(() =>
  props.obsidian
    ? {
        background: 'rgba(255, 255, 255, 0.05)',
        borderColor: 'rgba(255, 255, 255, 0.12)',
        color: 'rgba(226, 232, 240, 0.9)'
      }
    : undefined
)

function updateHeroPointer(clientX: number, clientY: number) {
  const el = heroRef.value
  if (!el) return
  const r = el.getBoundingClientRect()
  if (r.width < 2 || r.height < 2) return
  heroPointerX.value = Math.max(0, Math.min(1, (clientX - r.left) / r.width))
  heroPointerY.value = Math.max(0, Math.min(1, (clientY - r.top) / r.height))
  heroPointerActive.value = true
}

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
  <div :class="compact ? 'space-y-3.5' : 'space-y-5'">
    <!-- Standalone Interactive Obsidian Topographic Hero Card (shown on /about route) -->
    <div
      v-if="!hideHero"
      ref="heroRef"
      class="relative select-none overflow-hidden rounded-[24px] border px-6 pb-6 pt-5 shadow-xl"
      style="min-height: 196px; background: #0c0b10; border-color: rgba(255, 255, 255, 0.12)"
      @pointermove="updateHeroPointer($event.clientX, $event.clientY)"
      @pointerleave="heroPointerActive = false"
    >
      <TopographicContourCanvas
        :pointer-x="heroPointerX"
        :pointer-y="heroPointerY"
        :pointer-active="heroPointerActive"
        :intensity="1.05"
      />
      <div class="relative z-10 flex min-h-[152px] flex-col justify-between">
        <div
          class="flex h-11 w-11 items-center justify-center overflow-hidden rounded-full border shadow-lg"
          style="background: rgba(255, 255, 255, 0.92); border-color: rgba(255, 255, 255, 0.28)"
        >
          <img :src="appIconUrl" :alt="info.appName" class="h-full w-full object-cover" />
        </div>
        <div class="pt-7">
          <div class="flex items-baseline gap-2.5">
            <h1 class="text-[30px] font-semibold tracking-tight text-white/95" style="line-height: 1.08">
              {{ info.appName }}
            </h1>
            <span class="font-mono text-xs font-medium tracking-wider text-white/50">
              v{{ info.version }}
            </span>
          </div>
          <p class="mt-1.5 font-mono text-[11px] tracking-widest text-white/45">
            {{ info.platform.toUpperCase() }}{{ info.electronVersion ? ` · ELECTRON ${info.electronVersion}` : '' }} · MIT LICENSE
          </p>
        </div>
      </div>
    </div>

    <!-- Desktop-Only Complete Uninstall Guide (Android uninstall tutorial intentionally omitted) -->
    <section v-if="!isAndroid" data-testid="uninstall-guide" :class="cardClass" :style="cardStyle">
      <div class="flex items-center gap-2 text-sm font-semibold" :style="primaryTextStyle">
        <Trash2 class="h-4 w-4 text-rose-400" />
        <span>{{ isWindows ? (isEn ? 'Windows Complete Uninstall' : 'Windows 彻底卸载') : t('about.uninstallTitle') }}</span>
      </div>
      <p class="mt-2 text-xs leading-relaxed" :style="secondaryTextStyle">
        <template v-if="isWindows">
          <template v-if="isEn">
            Uninstall <strong :style="primaryTextStyle">SuMo (素魔)</strong> in Windows <strong :style="primaryTextStyle">Settings → Apps → Installed apps</strong> (or delete the Portable exe), then run the PowerShell command below to clear local app data:
          </template>
          <template v-else>
            先在 Windows <strong :style="primaryTextStyle">「设置 → 应用 → 安装的应用」</strong>卸载 <strong :style="primaryTextStyle">素魔 (SuMo)</strong>（便携版直接删除 `.exe`），如需连同本地缓存与数据一起清除，打开 PowerShell 运行下方命令：
          </template>
        </template>
        <template v-else-if="isEn">
          Press <kbd class="rounded border px-1 font-mono" :style="subBoxStyle">Ctrl + Alt + T</kbd> to open a terminal, then copy and run the command below:
        </template>
        <template v-else>
          按 <kbd class="rounded border px-1 font-mono" :style="subBoxStyle">Ctrl + Alt + T</kbd> 打开终端，复制下方命令粘贴回车即可一键彻底卸载：
        </template>
      </p>

      <div
        class="mt-3 flex items-center justify-between gap-2 rounded-xl border px-3 py-2"
        :style="subBoxStyle"
      >
        <code
          data-testid="uninstall-command"
          class="select-all overflow-x-auto whitespace-nowrap font-mono text-xs"
          :style="primaryTextStyle"
        >{{ activeUninstallCmd }}</code>
        <button
          type="button"
          data-testid="copy-uninstall-btn"
          class="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors"
          :class="obsidian ? 'hover:bg-white/10' : 'cb-btn-ghost'"
          :style="linkBtnStyle"
          @click="copyUninstallCmd"
        >
          <Check v-if="copiedUninstall" class="h-3.5 w-3.5 text-emerald-400" />
          <Copy v-else class="h-3.5 w-3.5" />
          <span>{{ copiedUninstall ? (isEn ? 'Copied' : '已复制') : (isEn ? 'Copy' : '复制') }}</span>
        </button>
      </div>
    </section>

    <!-- Open-Source Acknowledgments & License Statement -->
    <section data-testid="about-attribution" :class="cardClass" :style="cardStyle">
      <div class="flex items-center gap-2 text-sm font-semibold" :style="primaryTextStyle">
        <Heart class="h-4 w-4 text-rose-400" />
        <span>{{ t('about.attributionTitle') }}</span>
      </div>

      <div class="mt-3 space-y-2.5 text-xs leading-relaxed sm:text-[13px]" :style="secondaryTextStyle">
        <div class="rounded-xl border p-3" :style="subBoxStyle">
          <div class="font-semibold" :style="primaryTextStyle">
            {{ isEn ? 'Open-Source Inspiration & References' : '开源项目致谢与参考' }}
          </div>
          <ul class="mt-1.5 list-disc space-y-1 pl-4">
            <li>
              <strong :style="primaryTextStyle">Kidd-ing / CubeBase（魔小库）</strong>：
              {{ isEn ? 'Inspiration for the 4-level cube algorithm hierarchy and vector move notation.' : '四级魔方公式库数据模型与动作图示设计参考。' }}
            </li>
            <li>
              <strong :style="primaryTextStyle">bazingamc / CubeBridge</strong>：
              {{ isEn ? 'Multi-brand Bluetooth smart cube protocol reference.' : '多品牌蓝牙智能魔方通信协议参考。' }}
            </li>
            <li>
              <strong :style="primaryTextStyle">bilalgursen / liquid-glass (MIT)</strong>：
              {{ isEn ? 'Optical refraction lens and WebGL2 transition inspiration.' : 'WebGL2 液态玻璃折射透镜与光幕转场渲染参考。' }}
            </li>
          </ul>
        </div>

        <div class="rounded-xl border p-3" :style="subBoxStyle">
          <div class="font-semibold" :style="primaryTextStyle">
            {{ isEn ? 'Core Stack & Bundled SIL-OFL Fonts' : '底层开源框架与离线字体许可' }}
          </div>
          <p class="mt-1.5">
            {{
              isEn
                ? 'Built with Vue 3, Vite, Pinia, Tailwind CSS, Dexie.js, Lucide Icons, Electron, and Capacitor. Offline bundled fonts are licensed under SIL OFL 1.1: LXGW WenKai (Kaiti), Long Cang (Cursive), Noto Serif SC (Songti), Noto Sans SC, and Inter.'
                : '基于 Vue 3、Vite、Pinia、Tailwind CSS、Dexie.js、Lucide Icons、Electron 与 Capacitor 构建。内置离线字体均遵循 SIL OFL 1.1 开源协议：霞鹜文楷（楷书）、龙藏草书（草书）、思源宋体（宋体）、思源黑体及 Inter。'
            }}
          </p>
        </div>

        <div class="rounded-xl border p-3" :style="subBoxStyle">
          <div class="font-semibold" :style="primaryTextStyle">
            {{ isEn ? 'MIT License Notice' : 'MIT 开源许可声明' }}
          </div>
          <p class="mt-1.5">
            {{
              isEn
                ? 'SuMo (素魔) is released under the MIT License. You are free to use, study, modify, and redistribute the source code with attribution and copyright notice preserved. Provided "as is" without warranty.'
                : '素魔 (SuMo) 采用 MIT License 开源发布。在保留原版权与许可声明的前提下，允许自由使用、学习、修改与再分发；软件按“现状”提供，不附带任何明示或默示担保。'
            }}
          </p>
        </div>
      </div>

      <div class="mt-3.5 flex flex-wrap gap-2">
        <button
          type="button"
          class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors"
          :class="obsidian ? 'hover:bg-white/10' : 'cb-btn-ghost'"
          :style="linkBtnStyle"
          @click="openLink('https://github.com/Kidd-ing/CubeBase')"
        >
          <ExternalLink class="h-3.5 w-3.5" />CubeBase
        </button>
        <button
          type="button"
          class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors"
          :class="obsidian ? 'hover:bg-white/10' : 'cb-btn-ghost'"
          :style="linkBtnStyle"
          @click="openLink('https://github.com/bazingamc/cubebridge')"
        >
          <ExternalLink class="h-3.5 w-3.5" />CubeBridge
        </button>
        <button
          type="button"
          class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors"
          :class="obsidian ? 'hover:bg-white/10' : 'cb-btn-ghost'"
          :style="linkBtnStyle"
          @click="openLink('https://opensource.org/licenses/MIT')"
        >
          <ExternalLink class="h-3.5 w-3.5" />MIT License
        </button>
      </div>
    </section>

    <!-- Offline Privacy Guarantee -->
    <section :class="cardClass" :style="cardStyle">
      <div class="flex items-center gap-2 text-sm font-semibold" :style="primaryTextStyle">
        <ShieldCheck class="h-4 w-4 text-emerald-400" />
        <span>{{ isEn ? 'Offline & Privacy Statement' : '离线与隐私承诺' }}</span>
      </div>
      <ul class="mt-2.5 list-disc space-y-1.5 pl-4 text-xs leading-relaxed sm:text-[13px]" :style="secondaryTextStyle">
        <li>{{ isEn ? '100% local offline storage — no accounts, no analytics, no telemetry.' : '纯本地离线运行，无需登录，不收集任何统计遥测或个人使用数据。' }}</li>
        <li>{{ isEn ? 'Strict CSP & allowlist SVG sanitization prevent script injection.' : '默认开启严格内容安全策略与 SVG 白名单净化，保障本地数据安全。' }}</li>
        <li>{{ isEn ? 'External AI API keys are stored strictly on-device and excluded from exports.' : '外部 AI 接口密钥仅保存于本机，导出 JSON 备份时自动脱敏排除。' }}</li>
      </ul>
    </section>
  </div>
</template>
