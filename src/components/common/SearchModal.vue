<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { CheckCircle2, Search, X } from 'lucide-vue-next'
import { remapColorTermsInText } from '@/core/cubeColorScheme'
import { playWheelTickSound, unlockAudioContext } from '@/core/petSoundEngine'
import { useI18n } from '@/i18n'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useUiStore } from '@/stores/uiStore'
import { isAndroidNative, triggerMobileHaptic, useViewportLayout } from '@/utils/mobileEnv'
import SafeSvgViewer from '@/components/legend/SafeSvgViewer.vue'

type SearchFilterTab = 'all' | 'unmastered' | 'mastered'

const route = useRoute()
const router = useRouter()
const { isEn } = useI18n()
const library = useLibraryStore()
const settings = useSettingStore()
const ui = useUiStore()
const { isNarrowPhone, isAndroidTouchMode } = useViewportLayout()

const query = ref('')
const filterTab = ref<SearchFilterTab>('all')
const inputRef = ref<HTMLInputElement | null>(null)

// Thermal receipt print choreography state: 'retracted' | 'printing' | 'printed' | 'retracting' | 'jog'
const paperPhase = ref<'retracted' | 'printing' | 'printed' | 'retracting' | 'jog'>('retracted')
const receiptEpoch = ref(0)

let phaseTimers: Array<ReturnType<typeof setTimeout>> = []

function clearPhaseTimers(): void {
  for (const id of phaseTimers) clearTimeout(id)
  phaseTimers = []
}

function playPrinterFeedTicks(count = 3): void {
  if (!isAndroidNative()) return
  unlockAudioContext()
  for (let i = 0; i < count; i++) {
    const id = setTimeout(() => {
      void triggerMobileHaptic('light')
      playWheelTickSound()
    }, i * 85)
    phaseTimers.push(id)
  }
}

function triggerFullPrint(): void {
  clearPhaseTimers()
  paperPhase.value = 'retracted'
  receiptEpoch.value += 1
  const t1 = setTimeout(() => {
    paperPhase.value = 'printing'
    playPrinterFeedTicks(3)
    const t2 = setTimeout(() => {
      paperPhase.value = 'printed'
    }, 460)
    phaseTimers.push(t2)
  }, 32)
  phaseTimers.push(t1)
}

function switchFilterTab(next: SearchFilterTab): void {
  if (filterTab.value === next) return
  clearPhaseTimers()
  if (isAndroidNative()) {
    unlockAudioContext()
    void triggerMobileHaptic('light')
    playWheelTickSound()
  }
  // Phase 1: Retract old receipt back into printer slot (echoes reference video Frames #6-#8)
  paperPhase.value = 'retracting'
  const t1 = setTimeout(() => {
    filterTab.value = next
    receiptEpoch.value += 1
    // Phase 2: Feed fresh receipt smoothly out of the slot (Frames #8-#11)
    paperPhase.value = 'printing'
    playPrinterFeedTicks(3)
    const t2 = setTimeout(() => {
      paperPhase.value = 'printed'
    }, 460)
    phaseTimers.push(t2)
  }, 190)
  phaseTimers.push(t1)
}

function closeSearch(): void {
  if (!ui.searchOpen) return
  clearPhaseTimers()
  paperPhase.value = 'retracting'
  const t = setTimeout(() => {
    ui.searchOpen = false
  }, 150)
  phaseTimers.push(t)
}

function focusSearchInput(): void {
  inputRef.value?.focus()
}

watch(
  () => ui.searchOpen,
  async (open) => {
    clearPhaseTimers()
    if (open) {
      query.value = ''
      filterTab.value = 'all'
      triggerFullPrint()
      await nextTick()
      if (isAndroidNative() || isAndroidTouchMode.value) {
        // On Android/touch: keep soft keyboard closed on open so the full thermal receipt prints cleanly;
        // keyboard only appears when the user explicitly taps the search input box.
        inputRef.value?.blur()
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur()
        }
      } else {
        inputRef.value?.focus()
      }
    } else {
      paperPhase.value = 'retracted'
    }
  }
)

watch(query, () => {
  if (!ui.searchOpen || paperPhase.value === 'retracting' || paperPhase.value === 'printing') return
  // Snappy tactile paper-jog nudge when typing (instant results, zero input lag)
  paperPhase.value = 'jog'
  const t = setTimeout(() => {
    if (paperPhase.value === 'jog') paperPhase.value = 'printed'
  }, 140)
  phaseTimers.push(t)
})

const FILTER_KEYS: ReadonlyArray<{ id: SearchFilterTab; zh: string; en: string }> = [
  { id: 'all', zh: '全部', en: 'All' },
  { id: 'unmastered', zh: '未学', en: 'Todo' },
  { id: 'mastered', zh: '已学', en: 'Done' }
]

const results = computed(() => {
  const q = query.value.trim().toLowerCase()
  const scoped = library.states.filter((st) => {
    if (filterTab.value === 'mastered') return library.isStateMastered(st.id!)
    if (filterTab.value === 'unmastered') return !library.isStateMastered(st.id!)
    return true
  })

  if (!q) return scoped.slice(0, 14)

  return scoped
    .filter((st) => {
      if (st.code.toLowerCase().includes(q) || st.name.toLowerCase().includes(q) || st.desc.toLowerCase().includes(q)) {
        return true
      }
      const forms = library.getFormulasByState(st.id!)
      return forms.some(
        (f) => f.formatted.toLowerCase().includes(q) || f.remark.toLowerCase().includes(q)
      )
    })
    .slice(0, 24)
})

const receiptTimestamp = computed(() => {
  const now = new Date()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  const hh = String(now.getHours()).padStart(2, '0')
  const mm = String(now.getMinutes()).padStart(2, '0')
  return `${now.getFullYear()}-${m}-${d} ${hh}:${mm}`
})

function selectState(stateId: number) {
  const stateSets = library.getSetsForState(stateId)
  const builtInSet = stateSets.find((s) => s.type === 'builtIn') ?? stateSets[0]
  if (builtInSet?.id !== undefined) {
    library.selectedModuleId = builtInSet.moduleId
    library.selectedSetId = builtInSet.id
  }
  library.selectedStateId = stateId
  ui.searchOpen = false
  if (isNarrowPhone.value) {
    ui.openMobileDetail()
  }
  if (route.path !== '/') {
    void router.push('/')
  }
}

onBeforeUnmount(() => {
  clearPhaseTimers()
})
</script>

<template>
  <Teleport to="body">
    <Transition name="cb-receipt-backdrop">
      <div
        v-if="ui.searchOpen"
        data-testid="search-modal"
        class="fixed inset-0 z-[120] flex items-start justify-center bg-black/52 px-3 sm:px-4"
        style="padding-top: max(1.5rem, calc(var(--cb-safe-top, env(safe-area-inset-top, 0px)) + 0.75rem))"
        @click.self="closeSearch"
      >
        <div class="cb-printer-shell w-full max-w-[460px]">
          <!-- Top Anodized Hardware Thermal Printer Console Head -->
          <div class="cb-printer-head relative z-20 rounded-[20px] p-3">
            <!-- Micro Brand Strip & Live Match Counter LED -->
            <div class="mb-2 flex items-center justify-between gap-2 px-1">
              <div class="flex items-center gap-2">
                <span class="font-mono text-[10px] font-bold tracking-[0.16em] text-zinc-400">SUMO · INDEX</span>
                <span class="h-1.5 w-1.5 rounded-full bg-amber-400 shadow-[0_0_8px_#FBBF24]" />
                <span
                  data-testid="search-match-count"
                  class="font-mono text-[11px] font-semibold tabular-nums text-amber-300 drop-shadow-[0_0_6px_rgba(251,191,36,0.45)]"
                >
                  {{ String(results.length).padStart(2, '0') }} {{ isEn ? 'HITS' : '条匹配' }}
                </span>
              </div>

              <!-- Tactile Hardware Filter Keys (All / Todo / Done) + Close Key -->
              <div class="flex items-center gap-1">
                <button
                  v-for="tab in FILTER_KEYS"
                  :key="tab.id"
                  type="button"
                  :data-testid="`search-filter-${tab.id}`"
                  class="cb-printer-key flex flex-col items-center justify-center rounded-lg px-2 py-1 text-[10px] font-semibold transition-all active:scale-95"
                  :class="filterTab === tab.id ? 'is-active' : ''"
                  @click="switchFilterTab(tab.id)"
                >
                  <span
                    class="mb-0.5 h-1 w-1 rounded-full transition-all"
                    :class="filterTab === tab.id ? 'bg-amber-400 shadow-[0_0_6px_#FBBF24]' : 'bg-zinc-600'"
                  />
                  <span>{{ isEn ? tab.en : tab.zh }}</span>
                </button>
                <button
                  type="button"
                  data-testid="search-modal-close"
                  aria-label="Close search"
                  class="cb-printer-key ml-0.5 flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition-all hover:text-zinc-100 active:scale-95"
                  @click="closeSearch"
                >
                  <X class="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <!-- Recessed Amber OLED Search Input Screen (zero ugly focus ring; tap to summon keyboard on Android) -->
            <div
              class="cb-printer-oled flex cursor-text items-center gap-2.5 rounded-xl px-3 py-2.5"
              @click="focusSearchInput"
            >
              <Search class="h-4 w-4 shrink-0 text-amber-400/90" />
              <input
                ref="inputRef"
                v-model="query"
                data-testid="search-modal-input"
                type="text"
                :placeholder="isEn ? 'Search code, name, or moves (OLL-27 / R U R\')...' : '搜索状态编号、名称或公式片段（如 OLL-27 / R U R\'）...'"
                class="cb-printer-input w-full bg-transparent font-mono text-[13px] text-amber-100 placeholder:text-zinc-500"
                @keydown.esc="closeSearch"
              />
              <button
                v-if="query"
                type="button"
                class="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 hover:bg-white/10 hover:text-zinc-200"
                @click="query = ''"
              >
                CLR
              </button>
            </div>

            <!-- Recessed Dark Physical Paper Ejection Slot -->
            <div class="mx-auto mt-2.5 h-[7px] w-[90%] rounded-full bg-black/90 shadow-[inset_0_2px_4px_rgba(0,0,0,0.95),0_1px_0_rgba(255,255,255,0.08)]" />
          </div>

          <!-- Paper Clipping Chute Directly Under the Printer Slot -->
          <div class="relative z-10 mx-auto -mt-2 w-[88%] overflow-hidden px-1.5 pb-6 pt-1">
            <!-- Animated Thermal Receipt Paper Sheet -->
            <div
              :key="receiptEpoch"
              data-testid="search-receipt-sheet"
              class="cb-receipt-paper relative origin-top will-change-transform"
              :class="[
                paperPhase === 'retracted' ? 'is-retracted' : '',
                paperPhase === 'printing' ? 'is-printing' : '',
                paperPhase === 'retracting' ? 'is-retracting' : '',
                paperPhase === 'jog' ? 'is-jog' : ''
              ]"
            >
              <!-- Slot Cast Shadow on Top of Emerging Paper -->
              <div
                aria-hidden="true"
                class="pointer-events-none absolute inset-x-0 top-0 z-10 h-4 bg-gradient-to-b from-black/22 to-transparent"
              />

              <!-- Receipt Header Stamp -->
              <div class="px-4 pb-2 pt-3.5 text-center">
                <div class="font-mono text-[11px] font-bold tracking-[0.22em] text-zinc-700">
                  ~ SUMO ARCHIVE ~
                </div>
                <div class="mt-0.5 font-mono text-[9.5px] tracking-wider text-zinc-400 tabular-nums">
                  {{ receiptTimestamp }} · {{ filterTab.toUpperCase() }}
                </div>
                <div class="mt-2 border-b border-dashed border-zinc-300" />
              </div>

              <!-- Scrollable Formula Matches Printed on Receipt Paper -->
              <div
                class="cb-scroll overflow-y-auto px-2.5 pb-2"
                :class="isNarrowPhone ? 'max-h-[50vh]' : 'max-h-[52vh]'"
              >
                <div v-if="results.length === 0" class="py-8 text-center font-mono text-xs text-zinc-500">
                  {{ isEn ? 'NO MATCHING ALGORITHMS' : '— 未打印出匹配公式 —' }}
                </div>

                <button
                  v-for="(st, idx) in results"
                  :key="st.id"
                  type="button"
                  data-testid="search-result-item"
                  class="cb-receipt-row group flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors"
                  @click="selectState(st.id!)"
                >
                  <div class="h-10 w-10 shrink-0 overflow-hidden rounded-md border border-zinc-200/90 bg-white p-0.5 shadow-xs">
                    <SafeSvgViewer :image="st.image" :image-type="st.imageType" :alt="st.name" />
                  </div>
                  <div class="min-w-0 flex-1">
                    <div class="flex items-center justify-between gap-1.5">
                      <span class="truncate text-[13px] font-semibold text-zinc-900">{{ st.name }}</span>
                      <span
                        v-if="library.isStateMastered(st.id!)"
                        class="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-emerald-600/45 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-emerald-700"
                      >
                        <CheckCircle2 class="h-2.5 w-2.5" />
                        <span>{{ isEn ? 'OK' : '已学' }}</span>
                      </span>
                      <span v-else class="shrink-0 font-mono text-[10px] text-zinc-400 tabular-nums">
                        #{{ String(idx + 1).padStart(2, '0') }}
                      </span>
                    </div>
                    <p class="mt-0.5 truncate font-mono text-[11.5px] font-medium text-zinc-600">
                      {{
                        library.getFormulasByState(st.id!)[0]?.formatted ||
                        remapColorTermsInText(st.desc, settings.formulaColorPalette, settings.locale) ||
                        '暂无公式'
                      }}
                    </p>
                  </div>
                </button>
              </div>

              <!-- Receipt Footer Summary + Barcode + Serrated Tear-Off Teeth -->
              <div class="px-4 pb-3 pt-1.5">
                <div class="border-t border-dashed border-zinc-300 pt-2" />
                <div class="flex items-center justify-between font-mono text-[10.5px] text-zinc-500">
                  <span>{{ isEn ? 'TOTAL PRINTED' : '本次检索' }}</span>
                  <span class="rounded-full border border-rose-500/55 px-2 py-0.5 font-bold text-zinc-900 tabular-nums">
                    {{ results.length }} {{ isEn ? 'CASES' : '条' }}
                  </span>
                </div>
                <div class="mt-2 flex flex-col items-center gap-1">
                  <div class="cb-receipt-barcode h-[16px] w-[144px] opacity-80" aria-hidden="true" />
                  <span class="font-mono text-[8.5px] tracking-[0.2em] text-zinc-400">
                    SUMO-CUBE · TAP ITEM TO OPEN
                  </span>
                </div>
              </div>

              <!-- Crisp Zig-Zag Serrated Thermal Paper Bottom Edge -->
              <div aria-hidden="true" class="cb-receipt-teeth h-[9px] w-full" />
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* Backdrop + Printer Head Entrance */
.cb-receipt-backdrop-enter-active,
.cb-receipt-backdrop-leave-active {
  transition: opacity 220ms ease;
}

.cb-receipt-backdrop-enter-active .cb-printer-head,
.cb-receipt-backdrop-leave-active .cb-printer-head {
  transition: transform 280ms cubic-bezier(0.22, 1.12, 0.36, 1), opacity 200ms ease;
}

.cb-receipt-backdrop-enter-from,
.cb-receipt-backdrop-leave-to {
  opacity: 0;
}

.cb-receipt-backdrop-enter-from .cb-printer-head {
  opacity: 0;
  transform: translate3d(0, -18px, 0) scale(0.96);
}

.cb-receipt-backdrop-leave-to .cb-printer-head {
  opacity: 0;
  transform: translate3d(0, -12px, 0) scale(0.97);
}

/* Anodized Dark Matte Thermal Printer Console Chassis */
.cb-printer-head {
  background: linear-gradient(180deg, #2d3038 0%, #1d1f26 54%, #15171d 100%);
  border: 1px solid rgba(255, 255, 255, 0.14);
  box-shadow:
    0 18px 38px -10px rgba(0, 0, 0, 0.62),
    0 4px 12px -2px rgba(0, 0, 0, 0.4),
    inset 0 1px 0 rgba(255, 255, 255, 0.2),
    inset 0 -2px 3px rgba(0, 0, 0, 0.55);
}

.cb-printer-oled {
  background: linear-gradient(180deg, #0b0c10 0%, #12141a 100%);
  border: 1px solid rgba(255, 255, 255, 0.08);
  box-shadow:
    inset 0 2px 6px rgba(0, 0, 0, 0.85),
    0 1px 0 rgba(255, 255, 255, 0.07);
}

.cb-printer-input {
  outline: none !important;
  box-shadow: none !important;
  border: none !important;
  caret-color: #fbbf24;
}

.cb-printer-key {
  background: linear-gradient(180deg, #323640 0%, #242730 100%);
  color: #a1a1aa;
  border: 1px solid rgba(255, 255, 255, 0.09);
  box-shadow:
    0 2px 4px rgba(0, 0, 0, 0.35),
    inset 0 1px 0 rgba(255, 255, 255, 0.14);
}

.cb-printer-key.is-active {
  color: #fef3c7;
  background: linear-gradient(180deg, #3b3f4c 0%, #272a34 100%);
  border-color: rgba(251, 191, 36, 0.42);
}

/* Warm Archival Thermal Receipt Paper Sheet */
.cb-receipt-paper {
  background: linear-gradient(180deg, #f6f3eb 0%, #fbf9f4 14%, #f8f5ee 100%);
  color: #18181b;
  filter: drop-shadow(0 14px 20px rgba(0, 0, 0, 0.34));
  transform: translate3d(0, 0, 0) rotate(0deg);
  transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease;
}

.cb-receipt-paper.is-retracted {
  transform: translate3d(0, -104%, 0) rotate(-1.5deg);
  opacity: 0.7;
  transition: none;
}

.cb-receipt-paper.is-printing {
  animation: cb-receipt-print-out 460ms cubic-bezier(0.2, 0.96, 0.32, 1) forwards;
}

.cb-receipt-paper.is-retracting {
  transform: translate3d(0, -104%, 0) rotate(1.6deg);
  opacity: 0.45;
  transition: transform 185ms cubic-bezier(0.55, 0, 0.85, 0.35), opacity 165ms ease;
}

.cb-receipt-paper.is-jog {
  animation: cb-receipt-jog 135ms ease-out;
}

@keyframes cb-receipt-print-out {
  0% {
    transform: translate3d(0, -102%, 0) rotate(-1.8deg);
  }
  38% {
    transform: translate3d(0, -48%, 0) rotate(1.1deg);
  }
  72% {
    transform: translate3d(0, -12%, 0) rotate(-0.55deg);
  }
  90% {
    transform: translate3d(0, 3px, 0) rotate(0.25deg);
  }
  100% {
    transform: translate3d(0, 0, 0) rotate(0deg);
  }
}

@keyframes cb-receipt-jog {
  0% {
    transform: translate3d(0, -7px, 0);
  }
  100% {
    transform: translate3d(0, 0, 0);
  }
}

.cb-receipt-row:hover {
  background-color: rgba(24, 24, 27, 0.06);
}

.cb-receipt-row:active {
  background-color: rgba(24, 24, 27, 0.1);
}

.cb-receipt-barcode {
  background-image: repeating-linear-gradient(
    90deg,
    #18181b 0px,
    #18181b 2px,
    transparent 2px,
    transparent 4px,
    #18181b 4px,
    #18181b 5px,
    transparent 5px,
    transparent 8px,
    #18181b 8px,
    #18181b 11px,
    transparent 11px,
    transparent 13px,
    #18181b 13px,
    #18181b 14.5px,
    transparent 14.5px,
    transparent 17px
  );
}

/* Crisp Zig-Zag Serrated Thermal Paper Tear-Off Edge */
.cb-receipt-teeth {
  background:
    linear-gradient(135deg, #f8f5ee 50%, transparent 50%) 0 0 / 12px 9px repeat-x,
    linear-gradient(225deg, #f8f5ee 50%, transparent 50%) 0 0 / 12px 9px repeat-x;
  margin-bottom: -9px;
}
</style>
