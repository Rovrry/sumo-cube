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
 * Inspects Windows Bluetooth radio hardware & powered state via PowerShell WinRT / PnP
 * without blocking app startup; gracefully falls back to available=true if restricted.
 */
export async function checkWindowsBluetoothStatus(): Promise<BluetoothAdapterStatus> {
  const psScript = [
    '$ErrorActionPreference = "SilentlyContinue"',
    'try {',
    '  Add-Type -AssemblyName System.Runtime.WindowsRuntime | Out-Null',
    '  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq "AsTask" -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq "IAsyncOperation`1" })[0]',
    '  [Windows.Devices.Radios.Radio,Windows.System.Devices,ContentType=WindowsRuntime] | Out-Null',
    '  $op = [Windows.Devices.Radios.Radio]::GetRadiosAsync()',
    '  $task = $asTaskGeneric.MakeGenericMethod([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]]).Invoke($null, @($op))',
    '  $task.Wait(1500) | Out-Null',
    '  $bt = $task.Result | Where-Object { $_.Kind -eq "Bluetooth" } | Select-Object -First 1',
    '  if ($bt) { Write-Output ("RADIO:" + $bt.State + ":" + $bt.Name); exit 0 }',
    '} catch {}',
    '$dev = Get-PnpDevice -Class Bluetooth | Where-Object { $_.Status -eq "OK" -or $_.Status -eq "Error" } | Select-Object -First 1',
    'if (-not $dev) { Write-Output "NO_ADAPTER" } else { Write-Output ("PNP:" + $dev.Status + ":" + $dev.FriendlyName) }'
  ].join('; ')

  const out = (
    await runQuiet('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript], 2400)
  ).trim()

  const radioMatch = /RADIO:([^:\r\n]+):?([^\r\n]*)/i.exec(out)
  if (radioMatch) {
    const state = radioMatch[1].trim().toLowerCase()
    const adapterName = radioMatch[2]?.trim() || 'Windows Bluetooth'
    if (state === 'on') {
      return {
        available: true,
        hasAdapter: true,
        powered: true,
        blocked: false,
        adapterName,
        message: 'Windows 蓝牙适配器已就绪'
      }
    }
    if (state === 'off' || state === 'disabled') {
      return {
        available: false,
        hasAdapter: true,
        powered: false,
        blocked: state === 'disabled',
        adapterName,
        message: 'Windows 蓝牙未开启：请打开「设置 → 蓝牙和其他设备」开启蓝牙开关，然后再点击连接。'
      }
    }
  }

  if (out.includes('NO_ADAPTER')) {
    return {
      available: false,
      hasAdapter: false,
      powered: false,
      blocked: false,
      message: '未检测到蓝牙硬件：当前 Windows 电脑没有蓝牙适配器，请插入 USB 蓝牙适配器或先使用虚拟智能魔方。'
    }
  }

  return {
    available: true,
    hasAdapter: true,
    powered: true,
    blocked: false,
    message: 'Windows 蓝牙状态由系统管理'
  }
}

/**
 * Cross-platform desktop Bluetooth adapter check (Linux BlueZ / Windows WinRT).
 */
export async function checkSystemBluetoothStatus(platform: NodeJS.Platform = process.platform): Promise<BluetoothAdapterStatus> {
  if (platform === 'linux') {
    return checkLinuxBluetoothStatus()
  }
  if (platform === 'win32') {
    return checkWindowsBluetoothStatus()
  }
  return {
    available: true,
    hasAdapter: true,
    powered: true,
    blocked: false,
    message: '蓝牙状态由系统管理'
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
