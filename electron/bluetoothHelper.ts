import fs from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { BluetoothAdapterStatus } from '../src/types/domain'

const execFileAsync = promisify(execFile)

async function runQuiet(cmd: string, args: string[], timeout = 1800): Promise<string> {
  try {
    const { stdout } = await execFileAsync(cmd, args, { timeout })
    return stdout || ''
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string }
    return `${e.stdout || ''}\n${e.stderr || ''}`
  }
}

/**
 * Inspects Linux BlueZ adapter presence, rfkill state, and powered state so the UI
 * immediately shows an actionable prompt when Bluetooth is turned off instead of silently failing.
 */
export async function checkLinuxBluetoothStatus(): Promise<BluetoothAdapterStatus> {
  if (process.platform !== 'linux') {
    return {
      available: true,
      hasAdapter: true,
      powered: true,
      blocked: false,
      message: '蓝牙状态由系统管理'
    }
  }

  // 1. Check kernel /sys/class/bluetooth adapters
  let adapters: string[] = []
  try {
    const entries = await fs.readdir('/sys/class/bluetooth')
    adapters = entries.filter((name) => name.startsWith('hci'))
  } catch {
    adapters = []
  }

  if (adapters.length === 0) {
    return {
      available: false,
      hasAdapter: false,
      powered: false,
      blocked: false,
      message: '未检测到蓝牙硬件：当前 Linux 电脑没有蓝牙适配器，请插入 USB 蓝牙适配器或先使用虚拟智能魔方。'
    }
  }

  // 2. Check rfkill soft/hard block state
  const rfkillOut = await runQuiet('rfkill', ['list', 'bluetooth'])
  const softBlocked = /Soft blocked:\s*yes/i.test(rfkillOut)
  const hardBlocked = /Hard blocked:\s*yes/i.test(rfkillOut)

  if (hardBlocked) {
    return {
      available: false,
      hasAdapter: true,
      powered: false,
      blocked: true,
      adapterName: adapters[0],
      message: '蓝牙硬件开关已被物理关闭（Hard blocked），请先打开笔记本蓝牙/飞行模式物理开关。'
    }
  }

  if (softBlocked) {
    return {
      available: false,
      hasAdapter: true,
      powered: false,
      blocked: true,
      adapterName: adapters[0],
      message: '电脑蓝牙未开启：请先点击系统右上角打开蓝牙开关（或在终端运行 rfkill unblock bluetooth && bluetoothctl power on）。'
    }
  }

  // 3. Query BlueZ controller power status via bluetoothctl
  const btOut = await runQuiet('bluetoothctl', ['show'])
  if (/No default controller available/i.test(btOut)) {
    return {
      available: false,
      hasAdapter: true,
      powered: false,
      blocked: false,
      adapterName: adapters[0],
      message: 'Linux 蓝牙服务（BlueZ）未启动或控制器未就绪：请先打开系统蓝牙，或在终端执行 sudo systemctl start bluetooth。'
    }
  }

  if (/Powered:\s*no/i.test(btOut)) {
    return {
      available: false,
      hasAdapter: true,
      powered: false,
      blocked: false,
      adapterName: adapters[0],
      message: '电脑蓝牙未开启：请先在系统设置 / 顶部状态栏打开蓝牙开关，然后再点击连接。'
    }
  }

  const nameMatch = btOut.match(/Name:\s*(.+)/i)
  return {
    available: true,
    hasAdapter: true,
    powered: true,
    blocked: false,
    adapterName: nameMatch ? nameMatch[1].trim() : adapters[0],
    message: 'Linux 蓝牙适配器已就绪'
  }
}
