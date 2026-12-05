<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ExternalLink, Heart, ShieldCheck, Layers } from 'lucide-vue-next'
import { platformBridge } from '@/utils/platformBridge'
import { useUiStore } from '@/stores/uiStore'
import type { AppRuntimeInfo } from '@/types/domain'

const ui = useUiStore()
const info = ref<AppRuntimeInfo>({
  appName: 'CubeBase Linux',
  version: '0.1.0',
  platform: 'linux',
  isElectron: false
})

onMounted(async () => {
  info.value = await platformBridge.getAppInfo()
})

async function openLink(url: string) {
  const res = await platformBridge.openExternalUrl(url)
  if (!res.ok) {
    ui.notify(res.error || '无法打开链接', 'warning')
  }
}
</script>

<template>
  <div class="cb-scroll h-full flex-1 overflow-y-auto p-6">
    <div class="mx-auto max-w-3xl space-y-6">
      <div class="cb-surface flex items-center gap-4 rounded-xl p-6">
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

      <section class="cb-surface rounded-xl p-5">
        <div class="flex items-center gap-2 text-sm font-semibold">
          <Heart class="h-4 w-4 text-rose-500" />
          <span>致谢上游开源项目</span>
        </div>
        <p class="mt-3 text-sm leading-relaxed" style="color: var(--text-secondary)">
          本项目在产品定位、四级公式库模型（阶数 → 模块 → 状态集 → 共享状态 → 多公式与图形映射）以及 2×2 / 3×3 / 4×4 动作 SVG 图例素材方面，深受开源 Android 项目
          <strong style="color: var(--text-primary)">Kidd-ing / CubeBase（魔小库）</strong> 的启发与帮助。
        </p>
        <p class="mt-2 text-sm leading-relaxed" style="color: var(--text-secondary)">
          我们对原项目（MIT License, commit <code>00ea304</code>）进行了完整安全审计后，面向 Linux 桌面环境重新设计了宽屏三栏工作台、增强了 SVG 白名单净化安全机制，并预置了经魔方社区广泛验证的三阶完整 CFOP 119 态公式库。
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
