<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Check, Copy, ExternalLink, Heart, Layers, ShieldCheck, Trash2 } from 'lucide-vue-next'
import { platformBridge } from '@/utils/platformBridge'
import { useI18n } from '@/i18n'
import { useUiStore } from '@/stores/uiStore'
import type { AppRuntimeInfo } from '@/types/domain'

const { t, isEn } = useI18n()
const ui = useUiStore()
const info = ref<AppRuntimeInfo>({
  appName: 'CubeBase Linux',
  version: '1.2.0',
  platform: 'linux',
  isElectron: false
})
const copiedCmd = ref('')

const UNINSTALL_STEPS = [
  {
    id: 'remove',
    title: '方式一：仅卸载软件（推荐，保留个人公式与掌握进度）',
    desc: '卸载程序本体，若将来重新安装，你之前收藏和编辑的公式仍会自动保留。',
    cmd: 'sudo apt remove -y cubebase-linux'
  },
  {
    id: 'purge',
    title: '方式二：彻底卸载软件与系统残留配置',
    desc: '移除软件包并自动清理不再需要的残留依赖。',
    cmd: 'sudo apt purge -y cubebase-linux && sudo apt autoremove -y'
  },
  {
    id: 'userdata',
    title: '方式三（可选）：连同本地个人公式库数据一并清空',
    desc: '如果你希望彻底抹除个人数据库与备份快照，再额外执行此命令（建议先在设置页导出 JSON 备份）。',
    cmd: 'rm -rf ~/.config/cubebase-linux ~/.config/CubeBase-Linux'
  }
]

onMounted(async () => {
  info.value = await platformBridge.getAppInfo()
})

async function openLink(url: string) {
  const res = await platformBridge.openExternalUrl(url)
  if (!res.ok) {
    ui.notify(res.error || '无法打开链接', 'warning')
  }
}

async function copyCmd(cmd: string) {
  try {
    await navigator.clipboard.writeText(cmd)
    copiedCmd.value = cmd
    ui.notify('命令已复制到剪贴板，可粘贴到终端执行', 'success', 1800)
    setTimeout(() => {
      if (copiedCmd.value === cmd) copiedCmd.value = ''
    }, 1800)
  } catch {
    ui.notify('请手动选中命令复制', 'warning')
  }
}
</script>

<template>
  <div class="cb-scroll h-full flex-1 overflow-y-auto p-6">
    <div class="mx-auto max-w-3xl space-y-6">
      <div class="cb-pref-group flex items-center gap-4 p-6">
        <div
          class="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl shadow-md transition-colors"
          style="background: var(--accent); color: var(--accent-fg, #ffffff)"
        >
          <Layers class="h-7 w-7" />
        </div>
        <div>
          <h1 class="text-xl font-bold">{{ info.appName }}</h1>
          <p class="mt-1 text-xs" style="color: var(--text-muted)">
            版本 v{{ info.version }} · 运行环境：{{ info.platform }}{{ info.electronVersion ? ` (Electron ${info.electronVersion})` : '' }} · MIT License
          </p>
        </div>
      </div>

      <!-- Beginner Linux Uninstall Guide -->
      <section data-testid="uninstall-guide" class="cb-pref-group p-5">
        <div class="flex items-center gap-2 text-sm font-semibold">
          <Trash2 class="h-4 w-4 text-red-500" />
          <span>{{ t('about.uninstallTitle') }}</span>
        </div>
        <p class="mt-2 text-xs leading-relaxed" style="color: var(--text-secondary)">
          如果你使用的是 Ubuntu / Debian 系统，需要卸载本软件时，可按下快捷键 <kbd class="rounded border px-1 font-mono">Ctrl + Alt + T</kbd> 打开终端，复制下面任意一行命令粘贴回车（按提示输入开机密码即可；输入密码时屏幕不显示星号属正常现象）：
        </p>

        <div class="mt-3.5 space-y-3">
          <div
            v-for="step in UNINSTALL_STEPS"
            :key="step.id"
            class="rounded-lg border p-3"
            style="background: var(--bg-surface-muted); border-color: var(--border-subtle)"
          >
            <div class="text-xs font-semibold" style="color: var(--text-primary)">{{ step.title }}</div>
            <p class="mt-0.5 text-[11px]" style="color: var(--text-muted)">{{ step.desc }}</p>
            <div class="cb-glass-pill mt-2 flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5">
              <code class="select-all overflow-x-auto font-mono text-xs" style="color: var(--text-primary)">{{ step.cmd }}</code>
              <button
                type="button"
                class="cb-btn-ghost inline-flex shrink-0 items-center gap-1 rounded px-2 py-1 text-[11px]"
                @click="copyCmd(step.cmd)"
              >
                <Check v-if="copiedCmd === step.cmd" class="h-3.5 w-3.5 text-emerald-500" />
                <Copy v-else class="h-3.5 w-3.5" />
                <span>{{ copiedCmd === step.cmd ? '已复制' : '复制' }}</span>
              </button>
            </div>
          </div>
        </div>

        <p class="mt-3 text-xs leading-relaxed" style="color: var(--text-muted)">
          图形界面卸载方法：也可以直接打开 Ubuntu 桌面左侧的「应用中心 / 软件商店」，进入「管理 / 已安装」列表，找到 <strong>CubeBase Linux</strong> 点击卸载即可。
        </p>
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
            Built for Linux desktops with a high-FPS 3D interactive cube player, complete 2×2 (Ortega + CLL, 24) + 3×3 (Beginner LBL + CFOP + Roux, 176) + 4×4 (Redux/Yau + Parity, 18) official presets (218 cases total), 1.0s hold-to-start WCA timer, CubeBridge multi-brand BLE smart cube studio, streaming AI Solve Coach, and interactive CubeBot AI assistant.
          </template>
          <template v-else>
            面向 Linux 桌面环境，我们打造了高帧率原生清爽界面、带固定参考面与转动箭头的交互式 3D 魔方动画演示、覆盖二阶（Ortega + CLL 共 24 态）、三阶（层先法 + CFOP + 桥式共 176 态）与四阶（降阶 / Yau + 特殊情况共 18 态）的 218 态官方公式库、1 秒长按起表 WCA 计时器、CubeBridge 多品牌智能魔方工作台、流式 AI 复盘教练以及可互动全局 AI 虚拟形象 CubeBot。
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
