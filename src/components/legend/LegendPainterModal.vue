<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { Upload, RotateCcw, X } from 'lucide-vue-next'
import type { CubeMode, StateRecord } from '@/types/domain'
import { sanitizeSvg } from '@/core/svgSanitizer'
import { getBlankLegendTemplate } from '@/core/cfopSvgGenerator'
import { useSettingStore } from '@/stores/settingStore'
import { processUploadedImage } from '@/utils/imageHandler'
import { modalMorphHooks } from '@/utils/modalMorph'

const props = defineProps<{
  open: boolean
  mode: CubeMode
  initialImage?: string
  initialImageType?: StateRecord['imageType']
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'save', payload: { image: string; imageType: StateRecord['imageType'] }): void
}>()

const settings = useSettingStore()

const PALETTE = computed(() => {
  const p = settings.formulaColorPalette
  return [
    { name: `${p.faceLabelsZh.U} (顶 U)`, color: '#FACC15', swatch: p.faceHex.U },
    { name: `${p.faceLabelsZh.D} (底 D)`, color: '#F8FAFC', swatch: p.faceHex.D },
    { name: `${p.faceLabelsZh.F} (前 F)`, color: '#22C55E', swatch: p.faceHex.F },
    { name: `${p.faceLabelsZh.B} (后 B)`, color: '#3B82F6', swatch: p.faceHex.B },
    { name: `${p.faceLabelsZh.R} (右 R)`, color: '#F97316', swatch: p.faceHex.R },
    { name: `${p.faceLabelsZh.L} (左 L)`, color: '#EF4444', swatch: p.faceHex.L },
    { name: '浅灰', color: '#CBD5E1', swatch: '#CBD5E1' },
    { name: '深灰', color: '#475569', swatch: '#475569' }
  ]
})

const selectedColor = ref('#FACC15')
const variant = ref<'top' | 'global'>('top')
const svgHostRef = ref<HTMLDivElement | null>(null)
const currentImageType = ref<StateRecord['imageType']>('svg')
const uploadedRaster = ref('')
const uploadError = ref('')

function mountSanitizedSvg(rawSvg: string) {
  const host = svgHostRef.value
  if (!host) return
  host.replaceChildren()
  const clean = sanitizeSvg(rawSvg)
  if (!clean) return
  const doc = new DOMParser().parseFromString(clean, 'image/svg+xml')
  const svgEl = doc.documentElement
  if (svgEl && svgEl.tagName.toLowerCase() === 'svg') {
    if (!svgEl.getAttribute('viewBox')) {
      const w = parseFloat(svgEl.getAttribute('width') || '120') || 120
      const h = parseFloat(svgEl.getAttribute('height') || '120') || 120
      svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`)
    }
    svgEl.setAttribute('width', '220')
    svgEl.setAttribute('height', '220')
    svgEl.style.cursor = 'pointer'
    host.appendChild(document.importNode(svgEl, true))
  }
}

watch(
  () => props.open,
  async (isOpen) => {
    if (!isOpen) return
    uploadError.value = ''
    if (props.initialImage && props.initialImageType && props.initialImageType !== 'svg') {
      currentImageType.value = props.initialImageType
      uploadedRaster.value = props.initialImage
    } else {
      currentImageType.value = 'svg'
      uploadedRaster.value = ''
      await nextTick()
      const seedSvg =
        props.initialImage && props.initialImage.includes('<svg')
          ? props.initialImage
          : getBlankLegendTemplate(props.mode, variant.value)
      mountSanitizedSvg(seedSvg)
    }
  }
)

async function loadBlankTemplate(nextVariant: 'top' | 'global') {
  variant.value = nextVariant
  currentImageType.value = 'svg'
  uploadedRaster.value = ''
  await nextTick()
  mountSanitizedSvg(getBlankLegendTemplate(props.mode, nextVariant))
}

function handleSvgClick(event: MouseEvent) {
  const target = event.target as SVGElement | null
  if (!target) return
  const tag = target.tagName.toLowerCase()
  if (['rect', 'polygon', 'path', 'circle'].includes(tag)) {
    const hasCell = target.hasAttribute('data-cell') || tag !== 'path'
    if (hasCell) {
      target.setAttribute('fill', selectedColor.value)
    }
  }
}

async function handleFileUpload(event: Event) {
  uploadError.value = ''
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    const processed = await processUploadedImage(file)
    currentImageType.value = processed.imageType
    if (processed.imageType === 'svg') {
      uploadedRaster.value = ''
      await nextTick()
      mountSanitizedSvg(processed.image)
    } else {
      uploadedRaster.value = processed.image
    }
  } catch (err) {
    uploadError.value = err instanceof Error ? err.message : '图片处理失败'
  } finally {
    input.value = ''
  }
}

function handleSave() {
  if (currentImageType.value !== 'svg' && uploadedRaster.value) {
    emit('save', { image: uploadedRaster.value, imageType: currentImageType.value })
    return
  }
  const svgEl = svgHostRef.value?.querySelector('svg')
  if (!svgEl) {
    emit('save', { image: '', imageType: '' })
    return
  }
  const serialized = sanitizeSvg(new XMLSerializer().serializeToString(svgEl))
  emit('save', { image: serialized, imageType: serialized ? 'svg' : '' })
}
</script>

<template>
  <Teleport to="body">
    <Transition :css="false" v-bind="modalMorphHooks">
      <div
        v-if="open"
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        @click.self="emit('close')"
      >
      <div class="cb-glass-modal w-full max-w-lg rounded-2xl p-5">
        <div class="flex items-center justify-between border-b pb-3">
          <h3 class="text-base font-semibold" style="color: var(--text-primary)">魔方图例编辑器</h3>
          <button type="button" class="rounded p-1 hover:bg-black/5" @click="emit('close')">
            <X class="h-4 w-4" style="color: var(--text-muted)" />
          </button>
        </div>

        <div class="mt-4 flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-1.5">
            <button
              type="button"
              class="rounded-md px-2.5 py-1 text-xs font-medium"
              :class="variant === 'top' && currentImageType === 'svg' ? 'cb-btn-primary' : 'cb-btn-ghost'"
              @click="loadBlankTemplate('top')"
            >
              顶视图模板
            </button>
            <button
              type="button"
              class="rounded-md px-2.5 py-1 text-xs font-medium"
              :class="variant === 'global' && currentImageType === 'svg' ? 'cb-btn-primary' : 'cb-btn-ghost'"
              @click="loadBlankTemplate('global')"
            >
              立体视图模板
            </button>
          </div>

          <label class="cb-btn-ghost inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium">
            <Upload class="h-3.5 w-3.5" />
            <span>上传自定义图片</span>
            <input type="file" accept=".svg,.png,.jpg,.jpeg,.webp" class="hidden" @change="handleFileUpload" />
          </label>
        </div>

        <p v-if="uploadError" class="mt-2 text-xs text-red-500">{{ uploadError }}</p>

        <div
          class="mt-4 flex min-h-[248px] items-center justify-center rounded-xl p-4"
          style="background: var(--bg-surface-muted); border: 1px solid var(--border-subtle)"
        >
          <img
            v-if="currentImageType !== 'svg' && uploadedRaster"
            :src="uploadedRaster"
            alt="Custom Legend"
            class="max-h-56 max-w-56 rounded-lg object-contain"
          />
          <div v-else ref="svgHostRef" class="flex items-center justify-center" @click="handleSvgClick" />
        </div>

        <div v-if="currentImageType === 'svg'" class="mt-4">
          <div class="mb-2 flex items-center justify-between text-xs" style="color: var(--text-muted)">
            <span>选择颜色后点击上方色块填色：</span>
            <button type="button" class="inline-flex items-center gap-1 hover:underline" @click="loadBlankTemplate(variant)">
              <RotateCcw class="h-3 w-3" />重置为空白模板
            </button>
          </div>
          <div class="grid grid-cols-4 gap-2">
            <button
              v-for="item in PALETTE"
              :key="item.color"
              type="button"
              class="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-all"
              :style="{
                borderColor: selectedColor === item.color ? 'var(--accent)' : 'var(--border-subtle)',
                background: selectedColor === item.color ? 'var(--accent-soft)' : 'var(--bg-surface)'
              }"
              @click="selectedColor = item.color"
            >
              <span class="h-4 w-4 rounded-sm border border-slate-400/60" :style="{ backgroundColor: item.swatch }" />
              <span style="color: var(--text-primary)">{{ item.name }}</span>
            </button>
          </div>
        </div>

        <div class="mt-5 flex justify-end gap-2">
          <button type="button" class="cb-btn-ghost rounded-lg px-4 py-2 text-sm" @click="emit('close')">取消</button>
          <button type="button" class="cb-btn-primary rounded-lg px-4 py-2 text-sm font-medium" @click="handleSave">
            保存图例
          </button>
        </div>
      </div>
    </div>
    </Transition>
  </Teleport>
</template>
