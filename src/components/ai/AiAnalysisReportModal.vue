<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  Activity,
  Brain,
  Check,
  Clock,
  Copy,
  RefreshCw,
  Sparkles,
  Square,
  Target,
  X,
  Zap
} from 'lucide-vue-next'
import {
  extractStreamingCoachingPreview,
  formatAnalysisReportToMarkdown,
  type AiSolveAnalysisReport,
  type PhaseRating
} from '@/core/aiSolveAnalyzer'
import { useI18n } from '@/i18n'
import { modalMorphHooks } from '@/utils/modalMorph'

const props = defineProps<{
  open: boolean
  report: AiSolveAnalysisReport | null
  analyzing?: boolean
  streamingText?: string
  streamingReasoning?: string
  elapsedMs?: number
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'reanalyze'): void
  (e: 'cancel'): void
  (e: 'jump-drill', targetModule: 'F2L' | 'OLL' | 'PLL' | '层先法' | '桥式 (Roux)'): void
}>()

const { isEn, entityName } = useI18n()
const showThinkingTrace = ref(false)
const copiedMd = ref(false)

const livePreview = computed(() => extractStreamingCoachingPreview(props.streamingText || ''))

const PHASE_COLORS: Record<'cross' | 'f2l' | 'oll' | 'pll', string> = {
  cross: '#0EA5E9',
  f2l: '#F97316',
  oll: '#8B5CF6',
  pll: '#10B981'
}

function depthLabel(depth?: string): string {
  if (isEn.value) {
    if (depth === 'off') return 'Fast Mode'
    if (depth === 'low') return 'Low Think'
    if (depth === 'medium') return 'Medium Think'
    if (depth === 'high') return 'Deep Think'
    return depth || ''
  }
  if (depth === 'off') return '极速模式'
  if (depth === 'low') return '低思考深度'
  if (depth === 'medium') return '中思考深度'
  if (depth === 'high') return '高思考深度'
  return depth || ''
}

function ratingLabel(rating: PhaseRating): string {
  if (isEn.value) {
    switch (rating) {
      case 'excellent': return 'Great'
      case 'good': return 'Good'
      case 'slow': return 'Slow'
      case 'bottleneck': return 'Bottleneck'
      case 'skipped': return 'Skip'
    }
  }
  switch (rating) {
    case 'excellent': return '优秀'
    case 'good': return '正常'
    case 'slow': return '偏慢'
    case 'bottleneck': return '瓶颈'
    case 'skipped': return '跳步'
  }
}

function ratingBadgeClass(rating: PhaseRating): string {
  switch (rating) {
    case 'excellent':
    case 'skipped':
      return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
    case 'good':
      return 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
    case 'slow':
      return 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
    case 'bottleneck':
      return 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
  }
}

async function copyMarkdownReport() {
  if (!props.report) return
  try {
    await navigator.clipboard.writeText(formatAnalysisReportToMarkdown(props.report))
    copiedMd.value = true
    setTimeout(() => {
      copiedMd.value = false
    }, 1800)
  } catch {
    // Ignore clipboard error
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition :css="false" v-bind="modalMorphHooks">
      <div
        v-if="open && report"
        data-testid="ai-report-modal"
        class="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 sm:p-6"
        @click.self="emit('close')"
      >
        <div
          class="w-full max-w-5xl max-h-[90vh] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl flex flex-col overflow-hidden"
        >
          <!-- Modal Header -->
          <div class="px-5 py-4 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 bg-[var(--bg-surface-muted)]">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                <Sparkles class="w-5 h-5" />
              </div>
              <div class="min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                  <h2 class="text-[16px] font-bold text-[var(--text-primary)] truncate">
                    {{ isEn ? 'AI Solve Coaching Report (L1–L3)' : 'AI 复原深度复盘报告（L1–L3）' }}
                  </h2>
                  <span class="text-[11px] font-mono px-2 py-0.5 rounded-full border border-[var(--accent)]/35 bg-[var(--accent-soft)] text-[var(--accent)] font-semibold">
                    {{ report.llmMeta.model || report.llmMeta.providerLabel }}
                  </span>
                  <span
                    v-if="report.llmMeta.thinkingDepth"
                    class="text-[11px] px-2 py-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                  >
                    {{ depthLabel(report.llmMeta.thinkingDepth) }}
                  </span>
                  <span
                    v-if="report.llmMeta.cached && !analyzing"
                    data-testid="ai-cache-badge"
                    class="text-[11px] px-2 py-0.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-semibold inline-flex items-center gap-1"
                  >
                    <Zap class="w-3 h-3" />
                    {{ isEn ? 'Instant Cache · 0ms' : '缓存秒开 · 0ms' }}
                  </span>
                  <span
                    v-else-if="report.llmMeta.latencyMs && !analyzing"
                    class="text-[11px] font-mono text-[var(--text-muted)]"
                  >
                    {{ isEn ? `${(report.llmMeta.latencyMs / 1000).toFixed(1)}s` : `耗时 ${(report.llmMeta.latencyMs / 1000).toFixed(1)}s` }}
                  </span>
                </div>
                <p class="text-[12px] text-[var(--text-muted)] mt-0.5 truncate">{{ report.solveTitle }}</p>
              </div>
            </div>

            <div class="flex items-center gap-2">
              <button
                v-if="analyzing"
                type="button"
                data-testid="ai-cancel-stream-btn"
                class="h-8 px-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11.5px] font-semibold inline-flex items-center gap-1.5 hover:bg-rose-500/15"
                @click="emit('cancel')"
              >
                <Square class="w-3 h-3" />
                {{ isEn ? 'Stop' : '停止生成' }}
              </button>
              <button
                type="button"
                data-testid="ai-modal-close-btn"
                class="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                @click="emit('close')"
              >
                <X class="w-4 h-4" />
              </button>
            </div>
          </div>

          <!-- Live Streaming Progress Banner (0ms Modal Open with Instant L1/L2 + Live Stream) -->
          <div
            v-if="analyzing"
            data-testid="ai-streaming-banner"
            class="px-5 py-2.5 border-b border-[var(--accent)]/30 bg-[var(--accent-soft)] flex flex-wrap items-center justify-between gap-2 text-[12px]"
          >
            <div class="flex items-center gap-2 text-[var(--accent)] font-semibold">
              <RefreshCw class="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>
                {{
                  isEn
                    ? `3D L1/L2 telemetry ready · AI coach streaming live (${((elapsedMs || 0) / 1000).toFixed(1)}s)...`
                    : `3D L1/L2 精准测算已就绪 · 大模型正在实时流式生成 L3 点评（${((elapsedMs || 0) / 1000).toFixed(1)}s）...`
                }}
              </span>
            </div>
            <span class="text-[11px] font-mono text-[var(--text-muted)]">
              {{
                streamingText
                  ? isEn
                    ? `${streamingText.length} chars received`
                    : `已实时接收 ${streamingText.length} 字`
                  : streamingReasoning
                    ? isEn
                      ? `Thinking (${streamingReasoning.length} chars)...`
                      : `模型思考中（${streamingReasoning.length} 字）...`
                    : isEn
                      ? 'Waiting for first token...'
                      : '等待首字响应...'
              }}
            </span>
          </div>

          <!-- Scrollable Dashboard Content -->
          <div class="cb-scroll flex-1 overflow-y-auto p-5 flex flex-col gap-4">
            <!-- Top Executive KPI Strip -->
            <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5">
                <div class="text-[11px] text-[var(--text-muted)]">{{ isEn ? 'Solve Time' : '复原总耗时' }}</div>
                <div class="font-mono text-[18px] font-bold text-[var(--text-primary)] mt-0.5">
                  {{ (report.totalDurationMs / 1000).toFixed(2) }}s
                </div>
              </div>
              <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5">
                <div class="text-[11px] text-[var(--text-muted)]">{{ isEn ? 'Moves (STM)' : '总步数 (STM)' }}</div>
                <div class="font-mono text-[18px] font-bold text-[var(--text-primary)] mt-0.5">
                  {{ report.totalMoves }}{{ isEn ? '' : ' 步' }}
                </div>
              </div>
              <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5">
                <div class="text-[11px] text-[var(--text-muted)]">{{ isEn ? 'Avg / Net TPS' : '综合 / 净手速' }}</div>
                <div class="font-mono text-[15px] font-bold text-[var(--text-primary)] mt-1">
                  {{ report.l2.overallTps }} / <span class="text-[var(--accent)]">{{ report.l2.executionTps }}</span>
                </div>
              </div>
              <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5">
                <div class="text-[11px] text-[var(--text-muted)]">{{ isEn ? 'Total Pauses' : '观察停顿总计' }}</div>
                <div class="font-mono text-[18px] font-bold text-amber-600 dark:text-amber-400 mt-0.5">
                  {{ (report.l1.totalPauseMs / 1000).toFixed(2) }}s
                </div>
              </div>
              <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5">
                <div class="text-[11px] text-[var(--text-muted)]">{{ isEn ? 'Fluency Score' : '手法连贯评分' }}</div>
                <div class="font-mono text-[18px] font-bold text-[var(--accent)] mt-0.5">
                  {{ report.l2.fluencyScore }}<span class="text-[11px] font-normal text-[var(--text-muted)]">/100</span>
                </div>
              </div>
              <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5">
                <div class="text-[11px] text-[var(--text-muted)]">{{ isEn ? 'Mistakes' : '操作错误次数' }}</div>
                <div
                  class="font-mono text-[18px] font-bold mt-0.5"
                  :class="report.l2.totalErrorCount > 0 ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400'"
                >
                  {{ report.l2.totalErrorCount }}{{ isEn ? '' : ' 次' }}
                </div>
              </div>
            </div>

            <!-- Live Streaming Reasoning Preview (while streaming) -->
            <div
              v-if="analyzing && streamingReasoning"
              class="rounded-xl border border-[var(--accent)]/30 bg-[var(--bg-canvas)] p-3"
            >
              <div class="text-[11px] font-semibold text-[var(--accent)] inline-flex items-center gap-1.5 mb-1">
                <Brain class="w-3.5 h-3.5" />
                {{ isEn ? 'Live Thinking Stream...' : '模型实时思考流...' }}
              </div>
              <pre class="text-[11px] font-mono text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed max-h-28 overflow-y-auto cb-scroll">{{ streamingReasoning.slice(-600) }}</pre>
            </div>

            <!-- Collapsible Model Thinking Process (CoT / Reasoning Trace) -->
            <div
              v-if="report.llmMeta.reasoningContent"
              data-testid="ai-thinking-trace"
              class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] overflow-hidden"
            >
              <button
                type="button"
                class="w-full px-3.5 py-2.5 flex items-center justify-between text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]"
                @click="showThinkingTrace = !showThinkingTrace"
              >
                <span class="inline-flex items-center gap-1.5">
                  <Brain class="w-4 h-4 text-[var(--accent)]" />
                  <span>模型原始思考过程（Thinking / Reasoning）</span>
                </span>
                <span class="text-[11px] text-[var(--accent)]">{{ showThinkingTrace ? '收起' : '展开查看' }}</span>
              </button>
              <pre
                v-if="showThinkingTrace"
                class="px-4 py-3 border-t border-[var(--border-subtle)] text-[11.5px] font-mono text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed max-h-56 overflow-y-auto cb-scroll"
              >{{ report.llmMeta.reasoningContent }}</pre>
            </div>

            <!-- Middle 2-Column Dashboard: L1 (Left) & L2 (Right) -->
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <!-- L1: Process & Observation Pauses -->
              <section data-testid="ai-l1-section" class="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 flex flex-col gap-3">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2">
                    <Clock class="w-4 h-4 text-sky-500" />
                    <h3 class="text-[14px] font-bold text-[var(--text-primary)]">L1 · 还原过程与停顿观察时间</h3>
                  </div>
                  <span class="text-[11px] font-mono text-[var(--text-muted)]">
                    {{ report.l1.timingSource === 'smart-cube-timestamps' ? '实测逐动时间戳' : '按步数估算' }}
                  </span>
                </div>

                <!-- Stacked CFOP Bar -->
                <div class="h-3 w-full rounded-full overflow-hidden flex bg-[var(--bg-surface-muted)]">
                  <div
                    v-for="ph in report.l1.phases"
                    :key="ph.id"
                    :style="{ width: `${Math.max(ph.sharePercent, ph.moveCount > 0 ? 4 : 0)}%`, backgroundColor: PHASE_COLORS[ph.id] }"
                    :title="`${ph.label}: ${(ph.durationMs / 1000).toFixed(2)}s (${ph.sharePercent}%)`"
                  />
                </div>

                <!-- 4-Phase Grid -->
                <div class="grid grid-cols-2 gap-2">
                  <div
                    v-for="ph in report.l1.phases"
                    :key="ph.id"
                    :data-testid="`ai-phase-${ph.id}`"
                    class="rounded-xl border p-3 flex flex-col gap-1"
                    :class="
                      ph.id === 'f2l'
                        ? 'border-orange-500/45 bg-orange-500/5'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
                    "
                  >
                    <div class="flex items-center justify-between gap-1">
                      <span class="text-[12px] font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                        <span class="w-2.5 h-2.5 rounded-full" :style="{ backgroundColor: PHASE_COLORS[ph.id] }" />
                        {{ ph.label }}
                      </span>
                      <span class="text-[10px] px-1.5 py-0.5 rounded font-semibold" :class="ratingBadgeClass(ph.rating)">
                        {{ ratingLabel(ph.rating) }}
                      </span>
                    </div>
                    <div class="flex items-baseline justify-between font-mono">
                      <span class="text-[16px] font-bold text-[var(--text-primary)]">{{ (ph.durationMs / 1000).toFixed(2) }}s</span>
                      <span class="text-[11px] text-[var(--text-muted)]">{{ ph.sharePercent }}% · {{ ph.moveCount }}步</span>
                    </div>
                    <div class="text-[10.5px] font-mono text-[var(--text-muted)]">
                      {{ ph.tps }} TPS · 停顿 {{ (ph.pauseMs / 1000).toFixed(2) }}s
                    </div>
                  </div>
                </div>

                <!-- Pause Events Timeline -->
                <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 flex flex-col gap-1.5">
                  <div class="flex items-center justify-between text-[11.5px]">
                    <span class="font-semibold text-[var(--text-primary)]">观察停顿明细（阈值 {{ report.l1.effectivePauseThresholdMs }}ms）</span>
                    <span class="font-mono text-[var(--text-muted)]">
                      共 {{ report.l1.pauseCount }} 次 · 占 {{ report.l1.pauseSharePercent }}%
                    </span>
                  </div>
                  <div v-if="report.l1.pauseEvents.length === 0" class="text-[11.5px] text-[var(--text-muted)]">
                    {{
                      report.l1.timingSource === 'estimated-by-moves'
                        ? '当前为静态步骤数据，连接智能魔方实测后将自动捕获逐动毫秒级停顿时间轴。'
                        : '本次复原未检测到超过阈值的明显观察停顿，节奏非常流畅！'
                    }}
                  </div>
                  <div v-else class="flex flex-wrap gap-1.5">
                    <span
                      v-for="ev in report.l1.pauseEvents.slice(0, 8)"
                      :key="ev.moveIndex"
                      class="px-2 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 font-mono text-[11px] text-amber-700 dark:text-amber-300"
                    >
                      #{{ ev.moveIndex }} {{ ev.phase.toUpperCase() }} · {{ (ev.durationMs / 1000).toFixed(2) }}s ({{ ev.beforeMove }}→{{ ev.afterMove }})
                    </span>
                  </div>
                </div>

                <div
                  v-if="report.l1.llmInsight || (analyzing && livePreview.l1)"
                  class="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] p-3 text-[12.5px] text-[var(--text-primary)] leading-relaxed"
                >
                  <div class="text-[11px] font-bold text-[var(--accent)] mb-1">
                    {{ isEn ? 'AI Coach · L1 Insight' : 'AI 教练 · L1 深度解读' }}
                  </div>
                  {{ report.l1.llmInsight || livePreview.l1 }}
                </div>
              </section>

              <!-- L2: Fluency & Mistakes -->
              <section data-testid="ai-l2-section" class="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 flex flex-col gap-3">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2">
                    <Activity class="w-4 h-4 text-emerald-500" />
                    <h3 class="text-[14px] font-bold text-[var(--text-primary)]">L2 · 手法连贯性与错误次数</h3>
                  </div>
                  <span class="text-[11px] text-[var(--text-muted)]">{{ report.l2.tpsStabilityLabel }}</span>
                </div>

                <!-- Fluency Score Progress Bar -->
                <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 flex flex-col gap-2">
                  <div class="flex items-baseline justify-between">
                    <span class="text-[12px] font-semibold text-[var(--text-primary)]">手法连贯综合评分</span>
                    <span class="font-mono text-[20px] font-bold text-[var(--accent)]">{{ report.l2.fluencyScore }} / 100</span>
                  </div>
                  <div class="h-2.5 w-full rounded-full bg-[var(--bg-surface-muted)] overflow-hidden">
                    <div
                      class="h-full rounded-full transition-all"
                      :style="{
                        width: `${report.l2.fluencyScore}%`,
                        backgroundColor: report.l2.fluencyScore >= 80 ? '#10B981' : report.l2.fluencyScore >= 60 ? '#F59E0B' : '#EF4444'
                      }"
                    />
                  </div>
                </div>

                <!-- Detailed Error Breakdown -->
                <div class="grid grid-cols-2 gap-2">
                  <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                    <div class="text-[11px] text-[var(--text-muted)]">回退撤销 (如 R → R')</div>
                    <div class="font-mono text-[16px] font-bold mt-0.5" :class="report.l2.backtrackCount > 0 ? 'text-rose-500' : 'text-[var(--text-primary)]'">
                      {{ report.l2.backtrackCount }} 次
                    </div>
                  </div>
                  <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                    <div class="text-[11px] text-[var(--text-muted)]">未合并同面 (如 U U)</div>
                    <div class="font-mono text-[16px] font-bold mt-0.5" :class="report.l2.unmergedSameFaceCount > 0 ? 'text-amber-500' : 'text-[var(--text-primary)]'">
                      {{ report.l2.unmergedSameFaceCount }} 次
                    </div>
                  </div>
                  <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                    <div class="text-[11px] text-[var(--text-muted)]">连续顶层找槽试探</div>
                    <div class="font-mono text-[16px] font-bold mt-0.5" :class="report.l2.excessiveAufCount > 0 ? 'text-amber-500' : 'text-[var(--text-primary)]'">
                      {{ report.l2.excessiveAufCount }} 次
                    </div>
                  </div>
                  <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                    <div class="text-[11px] text-[var(--text-muted)]">整体换手 (x/y/z)</div>
                    <div class="font-mono text-[16px] font-bold text-[var(--text-primary)] mt-0.5">
                      {{ report.l2.rotationCount }} 次
                    </div>
                  </div>
                </div>

                <!-- Concrete Error Details -->
                <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-[11.5px]">
                  <div class="font-semibold text-[var(--text-primary)] mb-1">检出失误明细</div>
                  <div v-if="report.l2.errorDetails.length === 0" class="text-emerald-600 dark:text-emerald-400">
                    未检出明显回退或冗余转动失误，手法干脆利落。
                  </div>
                  <ul v-else class="space-y-1 text-rose-600 dark:text-rose-400 list-disc pl-4">
                    <li v-for="(err, idx) in report.l2.errorDetails.slice(0, 6)" :key="idx">{{ err }}</li>
                  </ul>
                </div>

                <div
                  v-if="report.l2.llmInsight || (analyzing && livePreview.l2)"
                  class="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] p-3 text-[12.5px] text-[var(--text-primary)] leading-relaxed"
                >
                  <div class="text-[11px] font-bold text-[var(--accent)] mb-1">
                    {{ isEn ? 'AI Coach · L2 Execution' : 'AI 教练 · L2 手法点评' }}
                  </div>
                  {{ report.l2.llmInsight || livePreview.l2 }}
                </div>
              </section>
            </div>

            <!-- Bottom Full-Width Section: L3 Coaching Summary, Alternative Solution & Targeted Drills -->
            <section data-testid="ai-l3-section" class="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 flex flex-col gap-4">
              <div class="flex items-center gap-2">
                <Sparkles class="w-4 h-4 text-[var(--accent)]" />
                <h3 class="text-[14px] font-bold text-[var(--text-primary)]">
                  {{ isEn ? 'L3 · AI Summary, Optimization & Drills' : 'L3 · AI 总结优化与针对性训练' }}
                </h3>
              </div>

              <div class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-[13px] text-[var(--text-primary)] leading-relaxed">
                <template v-if="report.l3.summary">{{ report.l3.summary }}</template>
                <template v-else-if="analyzing && (livePreview.l3 || livePreview.rawFallback)">
                  {{ livePreview.l3 || livePreview.rawFallback }}<span class="inline-block w-1.5 h-3.5 ml-0.5 bg-[var(--accent)] animate-pulse align-middle" />
                </template>
                <span v-else class="text-[var(--text-muted)]">
                  {{ isEn ? 'Streaming AI coaching summary...' : '正在实时接收大模型综合复盘结论...' }}
                </span>
              </div>

              <!-- Side-by-Side Alternative Solution Comparison (if provided by LLM) -->
              <div
                v-if="report.l3.alternativeSolution"
                data-testid="ai-alt-solution"
                class="rounded-xl border border-emerald-500/35 bg-emerald-500/5 p-4 flex flex-col gap-2"
              >
                <div class="text-[12.5px] font-bold text-emerald-700 dark:text-emerald-300">
                  替代优化解法对比（{{ report.l3.alternativeSolution.phaseLabel }}）
                </div>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <div class="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                    <div class="text-[10.5px] text-[var(--text-muted)]">原步骤片段</div>
                    <div class="font-mono text-[12.5px] font-semibold text-[var(--text-secondary)] mt-1 break-words">
                      {{ report.l3.alternativeSolution.originalMoves || '（见原还原过程）' }}
                    </div>
                  </div>
                  <div class="rounded-lg border border-emerald-500/40 bg-[var(--bg-surface)] p-2.5">
                    <div class="text-[10.5px] text-emerald-600 dark:text-emerald-400 font-semibold">AI 推荐优化改法</div>
                    <div class="font-mono text-[12.5px] font-bold text-[var(--text-primary)] mt-1 break-words">
                      {{ report.l3.alternativeSolution.suggestedMoves }}
                    </div>
                  </div>
                </div>
                <p class="text-[12px] text-[var(--text-secondary)] leading-relaxed">
                  {{ report.l3.alternativeSolution.explanation }}
                </p>
              </div>

              <!-- Optimization Tips + Targeted Drills side-by-side -->
              <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div class="flex flex-col gap-2">
                  <h4 class="text-[12.5px] font-semibold text-[var(--text-primary)]">关键优化建议</h4>
                  <div
                    v-for="tip in report.l3.optimizationTips"
                    :key="tip.id"
                    class="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-[12px]"
                  >
                    <div class="font-semibold text-[var(--text-primary)]">{{ tip.title }}</div>
                    <p class="text-[var(--text-secondary)] mt-1 leading-relaxed">{{ tip.detail }}</p>
                  </div>
                </div>

                <div class="flex flex-col gap-2">
                  <h4 class="text-[12.5px] font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                    <Target class="w-4 h-4 text-[var(--accent)]" />
                    针对性专项练习（直达公式库）
                  </h4>
                  <div
                    v-for="drill in report.l3.targetedDrills"
                    :key="drill.id"
                    class="rounded-xl border border-[var(--accent)]/35 bg-[var(--accent-soft)] p-3 flex flex-col gap-1.5"
                  >
                    <div class="flex items-center justify-between gap-2">
                      <span class="text-[12.5px] font-semibold text-[var(--text-primary)]">{{ drill.title }}</span>
                      <button
                        type="button"
                        class="shrink-0 px-2.5 py-1 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-semibold hover:opacity-90"
                        @click="emit('jump-drill', drill.targetModule)"
                      >
                        {{ isEn ? `Practice ${entityName(drill.targetModule)} →` : `去练 ${drill.targetModule} →` }}
                      </button>
                    </div>
                    <div class="text-[11.5px] text-[var(--text-secondary)]">{{ drill.reason }}</div>
                    <div class="text-[11.5px] text-[var(--text-muted)] leading-relaxed">{{ drill.goal }}</div>
                  </div>
                </div>
              </div>
            </section>
          </div>

          <!-- Modal Footer -->
          <div class="px-5 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              data-testid="ai-copy-md-btn"
              class="h-9 px-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[12px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 hover:border-[var(--accent)]"
              @click="copyMarkdownReport"
            >
              <Check v-if="copiedMd" class="w-4 h-4 text-emerald-500" />
              <Copy v-else class="w-4 h-4" />
              <span>
                {{
                  copiedMd
                    ? isEn ? 'Copied Markdown Report' : '已复制 Markdown 报告'
                    : isEn ? 'Copy Markdown Report' : '一键复制 Markdown 复盘报告'
                }}
              </span>
            </button>

            <div class="flex items-center gap-2">
              <button
                type="button"
                data-testid="ai-reanalyze-btn"
                class="h-9 px-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[12px] font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 hover:border-[var(--accent)] disabled:opacity-60"
                :disabled="analyzing"
                @click="emit('reanalyze')"
              >
                <RefreshCw class="w-3.5 h-3.5" :class="analyzing ? 'animate-spin' : ''" />
                {{
                  analyzing
                    ? isEn ? 'Streaming...' : '流式分析中...'
                    : isEn ? 'Re-analyze' : '重新分析'
                }}
              </button>
              <button
                type="button"
                class="h-9 px-4 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-[12px] font-semibold hover:opacity-90"
                @click="emit('close')"
              >
                {{ isEn ? 'Close' : '关闭' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
