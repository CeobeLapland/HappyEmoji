import {
  app,
  shell,
  BrowserWindow,
  ipcMain,
  dialog,
  clipboard,
  ClipboardItem,
  globalShortcut,
  nativeImage,
  Menu,
  Notification,
  Tray
} from 'electron'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, writeFileSync } from 'fs'
import { basename, join } from 'path'
import { mkdir, readdir, readFile, rm, unlink, writeFile } from 'fs/promises'
import { pathToFileURL } from 'url'
import type {
  AppSettings,
  AutoBackupResult,
  HotkeyResult,
  PickedImage,
  TraySyncState
} from '../shared/types'
import { completeLanExport, getLanInfo, shutdownLanServer, startLanServer, stopLanServer } from './lan'
import { recognizeImage, shutdownOcr } from './ocr'
import { readMainSettings, updateMainSettings } from './settings'

const debugPort = process.env['HAPPY_DEBUG_PORT']
if (debugPort) {
  app.commandLine.appendSwitch('remote-debugging-port', debugPort)
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => showMainWindow())
}

async function pickImages(): Promise<PickedImage[]> {
  const result = await dialog.showOpenDialog({
    title: '选择表情包图片',
    properties: ['openFile', 'multiSelections'],
    filters: [
      {
        name: '图片 / Live Photo',
        extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'heif', 'mov', 'mp4', 'm4v']
      }
    ]
  })

  if (result.canceled) return []

  return Promise.all(
    result.filePaths.map(async (filePath) => ({
      name: basename(filePath),
      data: new Uint8Array(await readFile(filePath))
    }))
  )
}

async function saveLibrary(
  _event: unknown,
  data: Uint8Array,
  fileName: string
): Promise<boolean> {
  const result = await dialog.showSaveDialog({
    title: '导出 HappyEmoji 整库',
    defaultPath: join(preferredSaveDir(app.getPath('documents')), fileName),
    filters: [{ name: 'HappyEmoji 备份', extensions: ['zip'] }]
  })

  if (result.canceled || !result.filePath) return false
  await writeFile(result.filePath, Buffer.from(data))
  return true
}

async function openLibrary(): Promise<Uint8Array | null> {
  const result = await dialog.showOpenDialog({
    title: '选择 HappyEmoji 备份',
    properties: ['openFile'],
    filters: [{ name: 'HappyEmoji 备份', extensions: ['zip'] }]
  })

  if (result.canceled || result.filePaths.length === 0) return null
  return new Uint8Array(await readFile(result.filePaths[0]))
}

const EXTENSION_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp'
}

const FORMAT_NAME_BY_EXTENSION: Record<string, string> = {
  png: 'PNG 图片',
  jpg: 'JPEG 图片',
  gif: 'GIF 动图',
  webp: 'WebP 图片'
}

function safeImageFileName(fileName: string, extension: string): string {
  const base = fileName
    .replace(/\.(png|jpe?g|gif|webp)$/i, '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .trim()

  return `${(base || '表情包').slice(0, 100)}.${extension}`
}

const DEFAULT_CLIPBOARD_HOTKEY = 'CommandOrControl+Shift+E'

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false
let trayState: TraySyncState = { loggedIn: false, syncing: false, error: false }
const startHidden = process.argv.includes('--hidden')
let watchRunning = false
let watchTimer: ReturnType<typeof setTimeout> | null = null
let lastClipboardHash = ''

const CLIPBOARD_IMAGE_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp'
}

async function readClipboardImage(): Promise<PickedImage | null> {
  try {
    const items = await clipboard.read()
    for (const item of items) {
      const type = item.types.find((entry) => entry in CLIPBOARD_IMAGE_TYPES)
      if (!type) continue

      const value = await item.getType(type)
      if (!(value instanceof Blob)) continue

      const data = new Uint8Array(await value.arrayBuffer())
      if (data.length === 0) continue

      return {
        name: `剪贴板-${Date.now()}.${CLIPBOARD_IMAGE_TYPES[type]}`,
        data
      }
    }
  } catch {
    return null
  }

  return null
}

function hashImage(data: Uint8Array): string {
  return createHash('sha256').update(Buffer.from(data)).digest('hex')
}

function stopClipboardWatch(): void {
  watchRunning = false
  if (watchTimer) clearTimeout(watchTimer)
  watchTimer = null
}

function scheduleClipboardWatch(): void {
  if (!watchRunning) return
  watchTimer = setTimeout(async () => {
    watchTimer = null
    if (watchRunning && mainWindow) {
      const image = await readClipboardImage()
      if (image) {
        const hash = hashImage(image.data)
        if (hash !== lastClipboardHash) {
          lastClipboardHash = hash
          mainWindow.webContents.send('clipboard:image', image)
        }
      }
    }
    scheduleClipboardWatch()
  }, 1000)
}

async function startClipboardWatch(): Promise<void> {
  stopClipboardWatch()
  watchRunning = true
  const current = await readClipboardImage()
  lastClipboardHash = current ? hashImage(current.data) : ''
  scheduleClipboardWatch()
}

async function markClipboardBaseline(): Promise<void> {
  if (!watchRunning) return
  const current = await readClipboardImage()
  lastClipboardHash = current ? hashImage(current.data) : ''
}

function focusMainWindow(): BrowserWindow | null {
  if (!mainWindow) return null
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
  return mainWindow
}

async function captureClipboardImage(): Promise<void> {
  const image = await readClipboardImage()
  const window = focusMainWindow()
  if (!image) {
    window?.webContents.send('clipboard:empty')
    return
  }
  lastClipboardHash = hashImage(image.data)
  window?.webContents.send('clipboard:image', image)
}

let activeHotkey = ''

function tryRegisterClipboardHotkey(accelerator: string): boolean {
  try {
    return globalShortcut.register(accelerator, () => {
      void captureClipboardImage()
    })
  } catch {
    return false
  }
}

function initializeClipboardHotkey(): void {
  const stored = readMainSettings().clipboardHotkey || DEFAULT_CLIPBOARD_HOTKEY
  if (tryRegisterClipboardHotkey(stored)) {
    activeHotkey = stored
    return
  }

  if (stored !== DEFAULT_CLIPBOARD_HOTKEY && tryRegisterClipboardHotkey(DEFAULT_CLIPBOARD_HOTKEY)) {
    activeHotkey = DEFAULT_CLIPBOARD_HOTKEY
    updateMainSettings({ clipboardHotkey: DEFAULT_CLIPBOARD_HOTKEY })
    console.warn(`热键 ${stored} 不可用，已回退到 ${DEFAULT_CLIPBOARD_HOTKEY}`)
    return
  }

  console.warn(`全局热键 ${stored} 注册失败，可能被其他应用占用`)
}

function setClipboardHotkey(accelerator: unknown): HotkeyResult {
  const next = typeof accelerator === 'string' ? accelerator.trim() : ''
  if (!next || next.length > 80) {
    return {
      ok: false,
      hotkey: activeHotkey || DEFAULT_CLIPBOARD_HOTKEY,
      message: '快捷键格式不正确'
    }
  }
  if (next === activeHotkey) return { ok: true, hotkey: next }

  const registered = tryRegisterClipboardHotkey(next)
  if (!registered) {
    return {
      ok: false,
      hotkey: activeHotkey || DEFAULT_CLIPBOARD_HOTKEY,
      message: '这个组合键被其他应用占用，换一个试试'
    }
  }

  if (activeHotkey) globalShortcut.unregister(activeHotkey)
  activeHotkey = next
  updateMainSettings({ clipboardHotkey: next })
  return { ok: true, hotkey: next }
}

function loginItemEnabled(): boolean {
  return app.getLoginItemSettings({
    path: process.execPath,
    args: ['--hidden']
  }).openAtLogin
}

function currentAppSettings(): AppSettings {
  const settings = readMainSettings()
  return {
    defaultSaveDir: settings.defaultSaveDir,
    clipboardHotkey: activeHotkey || settings.clipboardHotkey,
    dataDir: app.getPath('userData'),
    picturesDir: app.getPath('pictures'),
    autoBackupDir: autoBackupDir(),
    closeToTray: settings.closeToTray,
    autoStart: loginItemEnabled(),
    autoStartAvailable: !process.env['ELECTRON_RENDERER_URL']
  }
}

function preferredSaveDir(fallback: string): string {
  const dir = readMainSettings().defaultSaveDir
  return dir && existsSync(dir) ? dir : fallback
}

const AUTO_BACKUP_FOLDER = 'HappyEmoji 自动备份'

function autoBackupDir(): string {
  return join(preferredSaveDir(app.getPath('documents')), AUTO_BACKUP_FOLDER)
}

function safeBackupFileName(fileName: string): string {
  const name =
    basename(fileName)
      .replace(/[\\/:*?"<>|]/g, '_')
      .slice(0, 80) || 'HappyEmoji-自动备份.zip'
  return name.toLowerCase().endsWith('.zip') ? name : `${name}.zip`
}

async function autoBackupLibrary(
  _event: unknown,
  data: Uint8Array,
  fileName: string,
  keep: number
): Promise<AutoBackupResult> {
  const dir = autoBackupDir()
  await mkdir(dir, { recursive: true })
  const target = join(dir, safeBackupFileName(fileName))
  await writeFile(target, Buffer.from(data))

  const retention = Math.max(1, Math.min(30, Math.round(Number(keep)) || 5))
  const entries = await readdir(dir, { withFileTypes: true })
  const backups = entries
    .filter(
      (entry) =>
        entry.isFile() &&
        entry.name.startsWith('HappyEmoji-自动备份-') &&
        entry.name.endsWith('.zip')
    )
    .map((entry) => entry.name)
    .sort()

  let removed = 0
  while (backups.length > retention) {
    const name = backups.shift()
    if (!name) break
    try {
      await unlink(join(dir, name))
      removed += 1
    } catch {
      // 单个旧文件删不掉不影响本次备份
    }
  }

  return { path: target, removed }
}

async function chooseSaveDir(): Promise<AppSettings | null> {
  const settings = readMainSettings()
  const result = await dialog.showOpenDialog({
    title: '选择默认保存位置',
    defaultPath: settings.defaultSaveDir ?? app.getPath('pictures'),
    properties: ['openDirectory', 'createDirectory']
  })
  if (result.canceled || result.filePaths.length === 0) return null

  updateMainSettings({ defaultSaveDir: result.filePaths[0] })
  return currentAppSettings()
}

async function copyImage(_event: unknown, data: Uint8Array, mime: string): Promise<void> {
  const type = mime === 'image/jpeg' ? 'image/jpeg' : 'image/png'
  await clipboard.write([
    new ClipboardItem({ [type]: new Blob([Buffer.from(data)], { type }) })
  ])
  await markClipboardBaseline()
}

async function copyImageFile(
  _event: unknown,
  data: Uint8Array,
  fileName: string,
  mime: string
): Promise<void> {
  const extension = EXTENSION_BY_MIME[mime] ?? 'png'
  const targetDir = join(app.getPath('temp'), 'HappyEmoji', 'share')
  await mkdir(targetDir, { recursive: true })

  const target = join(targetDir, `${Date.now()}-${safeImageFileName(fileName, extension)}`)
  await writeFile(target, Buffer.from(data))
  await clipboard.write([
    new ClipboardItem({ 'text/uri-list': pathToFileURL(target).href })
  ])
  await markClipboardBaseline()
}

let dragFileSeq = 0

function dragTargetPath(fileName: string, extension: string): string {
  dragFileSeq += 1
  return join(
    app.getPath('temp'),
    'HappyEmoji',
    'drag',
    `${Date.now()}-${dragFileSeq}-${safeImageFileName(fileName, extension)}`
  )
}

async function prepareDrag(
  _event: unknown,
  data: Uint8Array,
  fileName: string,
  mime: string
): Promise<string> {
  const extension = EXTENSION_BY_MIME[mime] ?? 'png'
  await mkdir(join(app.getPath('temp'), 'HappyEmoji', 'drag'), { recursive: true })
  const target = dragTargetPath(fileName, extension)
  await writeFile(target, Buffer.from(data))
  return target
}

function prepareDragSync(
  event: Electron.IpcMainEvent,
  data: Uint8Array,
  fileName: string,
  mime: string
): void {
  try {
    const extension = EXTENSION_BY_MIME[mime] ?? 'png'
    mkdirSync(join(app.getPath('temp'), 'HappyEmoji', 'drag'), { recursive: true })
    const target = dragTargetPath(fileName, extension)
    writeFileSync(target, Buffer.from(data))
    event.returnValue = target
  } catch {
    event.returnValue = ''
  }
}

function startDrag(
  event: Electron.IpcMainEvent,
  input: string | string[],
  iconDataUrl?: string
): void {
  const files = (Array.isArray(input) ? input : [input]).filter(
    (file) => typeof file === 'string' && file.length > 0
  )
  if (files.length === 0) return

  let icon = iconDataUrl ? nativeImage.createFromDataURL(iconDataUrl) : nativeImage.createEmpty()
  if (icon.isEmpty()) {
    try {
      icon = nativeImage.createFromPath(files[0])
    } catch {
      icon = nativeImage.createEmpty()
    }
  }
  if (!icon.isEmpty()) icon = icon.resize({ width: 64 })

  event.sender.startDrag({
    file: files[0],
    files,
    icon
  })
}

async function saveImage(
  _event: unknown,
  data: Uint8Array,
  fileName: string,
  mime: string
): Promise<string | null> {
  const extension = EXTENSION_BY_MIME[mime] ?? 'png'
  const result = await dialog.showSaveDialog({
    title: '保存表情包',
    defaultPath: join(
      preferredSaveDir(app.getPath('pictures')),
      safeImageFileName(fileName, extension)
    ),
    filters: [{ name: FORMAT_NAME_BY_EXTENSION[extension], extensions: [extension] }]
  })

  if (result.canceled || !result.filePath) return null
  await writeFile(result.filePath, Buffer.from(data))
  return result.filePath
}

function showMainWindow(): void {
  if (!app.isReady()) return
  if (!mainWindow) {
    createWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function trayIconPath(): string {
  const packaged = join(process.resourcesPath, 'icon.png')
  return existsSync(packaged) ? packaged : join(__dirname, '../../build/icon.png')
}

function buildTrayMenu(): Menu {
  const settings = readMainSettings()
  const lan = getLanInfo()
  const loggedIn = trayState.loggedIn
  const syncing = trayState.syncing
  const syncStatus = syncing
    ? '云端同步：同步中…'
    : !loggedIn
      ? '云端同步：未登录'
      : trayState.error
        ? '云端同步：最近一次失败'
        : '云端同步：已登录'
  const dev = Boolean(process.env['ELECTRON_RENDERER_URL'])
  const autoStart = loginItemEnabled()

  return Menu.buildFromTemplate([
    { label: '打开 HappyEmoji', click: () => showMainWindow() },
    { type: 'separator' },
    {
      label: lan ? `手机互传：已开启 · PIN ${lan.pin}` : '手机互传：未开启',
      click: () => showMainWindow()
    },
    { label: syncStatus, enabled: false },
    {
      label: '立即同步',
      enabled: loggedIn && !syncing,
      click: () => {
        if (mainWindow && !mainWindow.webContents.isDestroyed()) {
          mainWindow.webContents.send('tray:sync-now')
        }
      }
    },
    { type: 'separator' },
    {
      label: '关闭窗口时最小化到托盘',
      type: 'checkbox',
      checked: settings.closeToTray,
      click: (item) => {
        updateMainSettings({ closeToTray: item.checked })
        refreshTrayMenu()
      }
    },
    {
      label: dev ? '开机自启（安装版可用）' : '开机自启',
      type: 'checkbox',
      checked: !dev && autoStart,
      enabled: !dev,
      click: (item) => {
        if (dev) return
        app.setLoginItemSettings({
          openAtLogin: item.checked,
          path: process.execPath,
          args: item.checked ? ['--hidden'] : []
        })
        refreshTrayMenu()
      }
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        isQuitting = true
        app.quit()
      }
    }
  ])
}

function refreshTrayMenu(): void {
  if (!tray) return
  const lan = getLanInfo()
  tray.setContextMenu(buildTrayMenu())
  tray.setToolTip(
    [
      'HappyEmoji',
      lan ? `手机互传 PIN ${lan.pin}` : '',
      trayState.loggedIn ? (trayState.syncing ? '同步中' : '云端已登录') : ''
    ]
      .filter(Boolean)
      .join(' · ')
  )
}

function createTray(): void {
  if (tray) return

  const source = nativeImage.createFromPath(trayIconPath())
  const icon = source.isEmpty()
    ? nativeImage.createEmpty()
    : source.resize({ width: 16, height: 16 })
  tray = new Tray(icon)
  tray.setToolTip('HappyEmoji')
  tray.on('click', () => showMainWindow())
  tray.on('double-click', () => showMainWindow())
  refreshTrayMenu()
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 620,
    show: false,
    frame: false,
    icon: trayIconPath(),
    title: 'HappyEmoji',
    backgroundColor: '#f7f4ee',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow = window
  window.on('maximize', () => window.webContents.send('window:maximized', true))
  window.on('unmaximize', () => window.webContents.send('window:maximized', false))
  window.on('ready-to-show', () => {
    if (!startHidden) window.show()
  })
  window.on('close', (event) => {
    if (isQuitting) return
    const settings = readMainSettings()
    if (!settings.closeToTray) return

    event.preventDefault()
    window.hide()

    if (!settings.trayHintShown) {
      updateMainSettings({ trayHintShown: true })
      if (Notification.isSupported()) {
        new Notification({
          title: 'HappyEmoji 已最小化到托盘',
          body: '全局热键、剪贴板收集和手机互传会继续运行；单击或双击托盘图标即可打开。'
        }).show()
      }
    }
  })
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null
    refreshTrayMenu()
  })

  window.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  const rendererUrl = process.env['ELECTRON_RENDERER_URL']
  if (rendererUrl) {
    window.loadURL(rendererUrl)
  } else {
    window.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  ipcMain.handle('window:minimize', () => {
    mainWindow?.minimize()
  })
  ipcMain.handle('window:toggle-maximize', () => {
    if (!mainWindow) return false
    if (mainWindow.isMaximized()) mainWindow.unmaximize()
    else mainWindow.maximize()
    return mainWindow.isMaximized()
  })
  ipcMain.handle('window:close', () => {
    mainWindow?.close()
  })
  ipcMain.handle('window:is-maximized', () => mainWindow?.isMaximized() ?? false)
  ipcMain.handle('dialog:pick-images', pickImages)
  ipcMain.handle('ocr:recognize', (_event, data: Uint8Array) => recognizeImage(data))
  ipcMain.handle('dialog:save-library', saveLibrary)
  ipcMain.handle('dialog:open-library', openLibrary)
  ipcMain.handle('backup:auto-save', autoBackupLibrary)
  ipcMain.handle('dialog:save-image', saveImage)
  ipcMain.handle('clipboard:copy-image', copyImage)
  ipcMain.handle('clipboard:copy-file', copyImageFile)
  ipcMain.handle('clipboard:read-image', async () => {
    const image = await readClipboardImage()
    if (image) lastClipboardHash = hashImage(image.data)
    return image
  })
  ipcMain.handle('clipboard:watch', (_event, enabled: boolean) => {
    if (enabled) void startClipboardWatch()
    else stopClipboardWatch()
  })
  ipcMain.handle('drag:prepare', prepareDrag)
  ipcMain.on('drag:prepare-sync', prepareDragSync)
  ipcMain.on('drag:start', startDrag)
  ipcMain.handle('settings:get', () => currentAppSettings())
  ipcMain.handle('settings:set-close-to-tray', (_event, enabled: boolean) => {
    updateMainSettings({ closeToTray: Boolean(enabled) })
    refreshTrayMenu()
    return currentAppSettings()
  })
  ipcMain.handle('settings:set-auto-start', (_event, enabled: boolean) => {
    if (!process.env['ELECTRON_RENDERER_URL']) {
      app.setLoginItemSettings({
        openAtLogin: Boolean(enabled),
        path: process.execPath,
        args: Boolean(enabled) ? ['--hidden'] : []
      })
    }
    refreshTrayMenu()
    return currentAppSettings()
  })
  ipcMain.on('tray:state', (_event, state: TraySyncState) => {
    trayState = {
      loggedIn: Boolean(state?.loggedIn),
      syncing: Boolean(state?.syncing),
      error: Boolean(state?.error)
    }
    refreshTrayMenu()
  })
  ipcMain.handle('settings:choose-save-dir', chooseSaveDir)
  ipcMain.handle('settings:reset-save-dir', () => {
    updateMainSettings({ defaultSaveDir: null })
    return currentAppSettings()
  })
  ipcMain.handle('settings:set-hotkey', (_event, accelerator: unknown) =>
    setClipboardHotkey(accelerator)
  )
  ipcMain.handle('settings:open-dir', async (_event, kind: 'data' | 'save' | 'auto-backup') => {
    if (kind === 'auto-backup') {
      const dir = autoBackupDir()
      await mkdir(dir, { recursive: true })
      const error = await shell.openPath(dir)
      return !error
    }
    const settings = readMainSettings()
    const dir = kind === 'save' ? settings.defaultSaveDir : app.getPath('userData')
    if (!dir) return false
    const error = await shell.openPath(dir)
    return !error
  })
  ipcMain.handle('lan:start', async () => {
    const info = await startLanServer()
    refreshTrayMenu()
    return info
  })
  ipcMain.handle('lan:stop', async () => {
    await stopLanServer()
    refreshTrayMenu()
  })
  ipcMain.handle('lan:info', () => getLanInfo())
  ipcMain.handle(
    'lan:export-result',
    (_event, requestId: string, data: Uint8Array | null) =>
      completeLanExport(requestId, data ?? null)
  )
  void rm(join(app.getPath('temp'), 'HappyEmoji', 'drag'), {
    recursive: true,
    force: true
  })
  void rm(join(app.getPath('temp'), 'HappyEmoji', 'share'), {
    recursive: true,
    force: true
  })
  createWindow()
  createTray()
  initializeClipboardHotkey()

  app.on('activate', () => {
    showMainWindow()
  })
})

app.on('before-quit', () => {
  isQuitting = true
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
  stopClipboardWatch()
  void shutdownLanServer()
  void shutdownOcr()
  tray?.destroy()
  tray = null
  void rm(join(app.getPath('temp'), 'HappyEmoji', 'drag'), {
    recursive: true,
    force: true
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
