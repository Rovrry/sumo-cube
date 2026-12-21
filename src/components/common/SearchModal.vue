<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Search, X, CheckCircle2 } from 'lucide-vue-next'
import { remapColorTermsInText } from '@/core/cubeColorScheme'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useUiStore } from '@/stores/uiStore'
import { useViewportLayout } from '@/utils/mobileEnv'
import SafeSvgViewer from '@/components/legend/SafeSvgViewer.vue'

const route = useRoute()
const router = useRouter()
const library = useLibraryStore()
const settings = useSettingStore()
const ui = useUiStore()
const { isNarrowPhone } = useViewportLayout()
const query = ref('')
const inputRef = ref<HTMLInputElement | null>(null)

watch(
  () => ui.searchOpen,
  async (open) => {
    if (open) {
      query.value = ''
      await nextTick()
      inputRef.value?.focus()
    }
  }
)

const results = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return library.states.slice(0, 14)

  return library.states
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
</script>

<template>
  <Teleport to="body">
    <Transition name="cb-modal">
      <div
        v-if="ui.searchOpen"
        class="fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-4"
        style="padding-top: max(4.5rem, calc(var(--cb-safe-top, env(safe-area-inset-top, 0px)) + 1.25rem))"
        @click.self="ui.searchOpen = false"
      >
      <div class="cb-glass-modal w-full max-w-xl overflow-hidden rounded-2xl">
        <div class="flex items-center gap-3 border-b px-4 py-3">
          <Search class="h-4 w-4 shrink-0" style="color: var(--text-muted)" />
          <input
            ref="inputRef"
            v-model="query"
            type="text"
            placeholder="搜索状态编号、名称、描述或公式片段（如 OLL-27 / R U R'）..."
            class="w-full bg-transparent text-sm outline-none"
            style="color: var(--text-primary)"
            @keydown.esc="ui.searchOpen = false"
          />
          <button type="button" class="rounded p-1 hover:bg-black/5" @click="ui.searchOpen = false">
            <X class="h-4 w-4" style="color: var(--text-muted)" />
          </button>
        </div>

        <div class="cb-scroll max-h-96 overflow-y-auto p-2">
          <div v-if="results.length === 0" class="py-10 text-center text-sm" style="color: var(--text-muted)">
            未找到匹配的魔方状态或公式
          </div>
          <button
            v-for="st in results"
            :key="st.id"
            type="button"
            class="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors"
            style="color: var(--text-primary)"
            @mouseenter="($event.currentTarget as HTMLElement).style.backgroundColor = 'var(--bg-hover)'"
            @mouseleave="($event.currentTarget as HTMLElement).style.backgroundColor = 'transparent'"
            @click="selectState(st.id!)"
          >
            <div class="h-10 w-10 shrink-0 overflow-hidden rounded-md p-0.5" style="background: var(--bg-surface-muted)">
              <SafeSvgViewer :image="st.image" :image-type="st.imageType" :alt="st.name" />
            </div>
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2">
                <span class="truncate text-sm font-medium">{{ st.name }}</span>
                <CheckCircle2 v-if="library.isStateMastered(st.id!)" class="h-3.5 w-3.5 shrink-0 text-emerald-500" />
              </div>
              <p class="truncate font-mono text-xs" style="color: var(--text-muted)">
                {{ library.getFormulasByState(st.id!)[0]?.formatted || remapColorTermsInText(st.desc, settings.formulaColorPalette, settings.locale) || '暂无公式' }}
              </p>
            </div>
          </button>
        </div>
      </div>
    </div>
    </Transition>
  </Teleport>
</template>
