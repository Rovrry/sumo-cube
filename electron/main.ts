import path from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, Menu, session, shell } from 'electron'
import { isAllowedExternalUrl, registerIpcHandlers } from './ipcHandlers'
import { PhoneGyroBridgeServer } from './phoneGyroServer'

const isDev = !app.isPackaged && Boolean(process.env.VITE_DEV_SERVER_URL || process.env.NODE_ENV === 'development')
const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5173'

// Enable Web Bluetooth API for Linux BlueZ & Windows BLE smart cube communication
app.commandLine.appendSwitch('enable-experimental-web-platform-features')
// Allow procedural launch splash audio to play immediately on cold start without blocking
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
// Set Windows AppUserModelId for proper taskbar pinning and native notifications
if (process.platform === 'win32') {
  app.setAppUserModelId('io.github.rovrry.sumo-cube')
}
// Use native Wayland on Wayland sessions (eliminates XWayland compositing jitter) while auto-falling back to X11
if (process.platform === 'linux' && !process.env.ELECTRON_OZONE_PLATFORM_HINT) {
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto')
}

let mainWindow: BrowserWindow | null = null
let pendingBluetoothCallback: ((deviceId: string) => void) | null = null
const phoneGyroServer = new PhoneGyroBridgeServer()

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
}

function createMainWindow(): BrowserWindow {
  const iconFile = process.platform === 'win32' ? 'icon.ico' : 'icon.png'
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, iconFile)
    : path.join(__dirname, '../build/icons', iconFile)

  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: '素魔 — 魔方公式库',
    icon: iconPath,
    backgroundColor: '#F8FAFC',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false
    }
  })

  win.once('ready-to-show', () => {
    win.show()
  })

  // Prevent arbitrary in-app navigation or popup windows
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (isDev && targetUrl.startsWith(DEV_SERVER_URL)) return
    event.preventDefault()
  })

  // Route Chromium Web Bluetooth device discovery to the renderer's in-app picker
  win.webContents.on('select-bluetooth-device', (event, deviceList, callback) => {
    event.preventDefault()
    pendingBluetoothCallback = callback
    win.webContents.send(
      'cubebase:ble-devices',
      deviceList.map((d) => ({
        deviceId: d.deviceId,
        deviceName: d.deviceName || '未命名蓝牙设备'
      }))
    )
  })

  win.on('closed', () => {
    if (pendingBluetoothCallback) {
      pendingBluetoothCallback('')
      pendingBluetoothCallback = null
    }
    void phoneGyroServer.stop()
  })

  if (isDev) {
    void win.loadURL(DEV_SERVER_URL)
  } else {
    void win.loadFile(path.join(__dirname, '../dist/index.html'))
  }

  return win
}

app.whenReady().then(() => {
  // Enforce strict offline CSP headers on packaged app (allow local blob: media playback for exported solve videos)
  if (app.isPackaged) {
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'"
          ]
        }
      })
    })
  }

  // Permit local Web Bluetooth scanning/pairing while denying unrelated browser permissions
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => {
    return String(permission) === 'bluetooth'
  })
  session.defaultSession.setDevicePermissionHandler((details) => {
    return String(details.deviceType) === 'bluetooth'
  })

  // Minimal clean application menu
  Menu.setApplicationMenu(null)

  registerIpcHandlers(ipcMain, dialog, shell, app)
  ipcMain.handle('cubebase:ble-select', (_event, deviceId: string) => {
    if (pendingBluetoothCallback) {
      const cb = pendingBluetoothCallback
      pendingBluetoothCallback = null
      cb(String(deviceId || ''))
    }
  })
  ipcMain.handle('cubebase:phone-gyro-start', async () => {
    return phoneGyroServer.start((packet) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('cubebase:phone-gyro-packet', packet)
      }
    })
  })
  ipcMain.handle('cubebase:phone-gyro-stop', async () => {
    return phoneGyroServer.stop()
  })
  mainWindow = createMainWindow()

  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
