<script setup lang="ts">
import { ref } from 'vue'
import { Cpu, ExternalLink, PlugZap, Radio, Terminal, Trash2 } from 'lucide-vue-next'
import {
  DEFAULT_CUBEBRIDGE_CONFIG,
  SUPPORTED_CUBEBRIDGE_HARDWARE,
  type CubeBridgeConfig,
  type SmartCubeBridgeEvent
} from '@/types/smartCubeBridge'
import { platformBridge } from '@/utils/platformBridge'
import { useUiStore } from '@/stores/uiStore'

const ui = useUiStore()
const config = ref<CubeBridgeConfig>({ ...DEFAULT_CUBEBRIDGE_CONFIG })
const eventLog = ref<SmartCubeBridgeEvent[]>([])

async function openCubeBridgeRepo() {
  const res = await platformBridge.openExternalUrl('https://github.com/bazingamc/cubebridge')
  if (!res.ok) {
    ui.notify(res.error || '无法打开仓库链接', 'warning')
  }
}

function pushEvent(ev: SmartCubeBridgeEvent) {
  eventLog.value = [ev, ...eventLog.value].slice(0, 12)
}

function emitMockMove(move: string) {
  pushEvent({
    type: 'move',
    move,
    timestamp: Date.now(),
    source: 'mock'
  })
}

function emitMockBattery() {
  pushEvent({
    type: 'battery',
    level: 96,
    timestamp: Date.now()
  })
}

function emitMockState() {
  pushEvent({
    type: 'state',
    facelets: 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB',
    synced: true,
    timestamp: Date.now()
  })
}

function clearLogs() {
  eventLog.value = []
}
</script>

<template>
  <div class="cb-scroll h-full flex-1 overflow-y-auto p-6">
    <div class="mx-auto max-w-4xl space-y-6">
      <!-- Header Banner -->
      <div class="cb-surface flex flex-wrap items-start justify-between gap-4 rounded-xl p-6">
        <div class="flex items-start gap-4">
          <div
            class="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl shadow-sm"
            style="background: var(--accent-soft); color: var(--accent)"
          >
            <Cpu class="h-6 w-6" />
          </div>
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <h1 class="text-lg font-bold" style="color: var(--text-primary)">开发者对接窗口 · 智能魔方扩展</h1>
              <span class="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                预留窗口 · 暂未启用硬件驱动
              </span>
            </div>
            <p class="mt-1.5 text-xs leading-relaxed" style="color: var(--text-secondary)">
              本页面为后续接入 ESP32 / ESP32-S3 智能魔方蓝牙网关（<code>bazingamc/cubebridge</code>）预留的开发者配置面板与标准事件契约，当前版本不开启后台蓝牙扫描或外部网络连接。
            </p>
          </div>
        </div>

        <button
          type="button"
          class="cb-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
          @click="openCubeBridgeRepo"
        >
          <ExternalLink class="h-3.5 w-3.5" />查看 CubeBridge 上游仓库
        </button>
      </div>

      <!-- Target Bridge Protocol Card -->
      <section class="cb-surface rounded-xl p-5">
        <div class="flex items-center gap-2 text-sm font-semibold">
          <Radio class="h-4 w-4" style="color: var(--accent)" />
          <span>CubeBridge 目标对接架构</span>
        </div>

        <div class="mt-3 grid gap-3 sm:grid-cols-3">
          <div class="rounded-lg border p-3" style="background: var(--bg-surface-muted); border-color: var(--border-subtle)">
            <div class="text-[11px]" style="color: var(--text-muted)">目标协议</div>
            <div class="mt-1 font-mono text-xs font-semibold">GAN Gen2 BLE / ESP32 UART</div>
          </div>
          <div class="rounded-lg border p-3" style="background: var(--bg-surface-muted); border-color: var(--border-subtle)">
            <div class="text-[11px]" style="color: var(--text-muted)">网关默认广播名</div>
            <div class="mt-1 font-mono text-xs font-semibold">{{ config.bleDeviceName }}</div>
          </div>
          <div class="rounded-lg border p-3" style="background: var(--bg-surface-muted); border-color: var(--border-subtle)">
            <div class="text-[11px]" style="color: var(--text-muted)">接口契约文件</div>
            <div class="mt-1 font-mono text-xs font-semibold">src/types/smartCubeBridge.ts</div>
          </div>
        </div>

        <div class="mt-4">
          <div class="text-xs font-medium" style="color: var(--text-secondary)">计划兼容的实体智能魔方（经 CubeBridge 网关转接）</div>
          <div class="mt-2 flex flex-wrap gap-2">
            <span
              v-for="hw in SUPPORTED_CUBEBRIDGE_HARDWARE"
              :key="hw"
              class="rounded-md border px-2.5 py-1 font-mono text-xs"
              style="background: var(--bg-surface-muted); border-color: var(--border-subtle); color: var(--text-primary)"
            >
              {{ hw }}
            </span>
          </div>
        </div>
      </section>

      <!-- Reserved Connection Parameters (Preview / Placeholder Only) -->
      <section class="cb-surface rounded-xl p-5">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2 text-sm font-semibold">
            <PlugZap class="h-4 w-4" style="color: var(--accent)" />
            <span>预留对接参数槽位（开发占位）</span>
          </div>
          <span class="text-[11px]" style="color: var(--text-muted)">仅预览配置结构，不会发起真实连接</span>
        </div>

        <div class="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label class="mb-1 block text-xs" style="color: var(--text-secondary)">接入通道类型</label>
            <select
              v-model="config.transport"
              class="w-full rounded-lg border px-3 py-2 text-xs outline-none"
              style="background: var(--bg-surface-muted); border-color: var(--border-subtle); color: var(--text-primary)"
            >
              <option value="ble-gan-gen2">BLE · GAN Gen2 协议（GAN356iCarry）</option>
              <option value="usb-serial-uart">USB Serial · ESP32 / S3 串口直连</option>
              <option value="local-ws-bridge">Local WebSocket · 本机桥接守护进程</option>
            </select>
          </div>

          <div>
            <label class="mb-1 block text-xs" style="color: var(--text-secondary)">目标 BLE 广播名 / 本地端点</label>
            <input
              v-if="config.transport === 'ble-gan-gen2'"
              v-model="config.bleDeviceName"
              type="text"
              class="w-full rounded-lg border px-3 py-2 font-mono text-xs outline-none"
              style="background: var(--bg-surface-muted); border-color: var(--border-subtle); color: var(--text-primary)"
            />
            <input
              v-else-if="config.transport === 'usb-serial-uart'"
              v-model.number="config.serialBaudRate"
              type="number"
              class="w-full rounded-lg border px-3 py-2 font-mono text-xs outline-none"
              style="background: var(--bg-surface-muted); border-color: var(--border-subtle); color: var(--text-primary)"
            />
            <input
              v-else
              v-model="config.localWsUrl"
              type="text"
              class="w-full rounded-lg border px-3 py-2 font-mono text-xs outline-none"
              style="background: var(--bg-surface-muted); border-color: var(--border-subtle); color: var(--text-primary)"
            />
          </div>
        </div>

        <div class="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <label class="inline-flex items-center gap-2 text-xs" style="color: var(--text-secondary)">
            <input v-model="config.autoSyncTo3D" type="checkbox" class="h-4 w-4 rounded" />
            <span>后续接入后自动将实体魔方转动同步到 3D 魔方演示器与步骤判定</span>
          </label>
          <button type="button" class="cb-btn-primary rounded-lg px-4 py-1.5 text-xs font-medium" disabled>
            连接硬件（待接入 CubeBridge 适配器）
          </button>
        </div>
      </section>

      <!-- Local-only Mock Event Inspector -->
      <section class="cb-surface rounded-xl p-5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2 text-sm font-semibold">
            <Terminal class="h-4 w-4" style="color: var(--accent)" />
            <span>事件总线契约预览（纯本地模拟）</span>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <button type="button" class="cb-btn-ghost rounded-md px-2.5 py-1 font-mono text-xs" @click="emitMockMove('R')">
              模拟 R
            </button>
            <button type="button" class="cb-btn-ghost rounded-md px-2.5 py-1 font-mono text-xs" @click="emitMockMove(&quot;U'&quot;)">
              模拟 U'
            </button>
            <button type="button" class="cb-btn-ghost rounded-md px-2.5 py-1 text-xs" @click="emitMockState">
              模拟状态同步
            </button>
            <button type="button" class="cb-btn-ghost rounded-md px-2.5 py-1 text-xs" @click="emitMockBattery">
              模拟电量 96%
            </button>
            <button
              v-if="eventLog.length > 0"
              type="button"
              class="rounded-md p-1 text-red-500 hover:bg-red-500/10"
              title="清空日志"
              @click="clearLogs"
            >
              <Trash2 class="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div
          class="cb-scroll mt-3 max-h-48 overflow-y-auto rounded-lg border p-3 font-mono text-xs"
          style="background: var(--bg-surface-muted); border-color: var(--border-subtle)"
        >
          <div v-if="eventLog.length === 0" style="color: var(--text-muted)">
            // 等待事件… 点击上方按钮可预览 SmartCubeBridgeEvent 标准 JSON 载荷结构（纯本地无外连）。
          </div>
          <div
            v-for="(ev, idx) in eventLog"
            :key="`${ev.timestamp}-${idx}`"
            class="border-b py-1 last:border-b-0"
            style="border-color: var(--border-subtle); color: var(--text-primary)"
          >
            {{ JSON.stringify(ev) }}
          </div>
        </div>
      </section>
    </div>
  </div>
</template>
