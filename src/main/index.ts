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
  Menu
} from 'electron'
import { createHash } from 'crypto'
import { mkdirSync, writeFileSync } from 'fs'
import { basename, join } from 'path'
import { mkdir, readFile, rm, writeFile } from 'fs/promises'
import { pathToFileURL } from 'url'
import type { PickedImage } from '../shared/types'

const debugPort = process.env['HAPPY_DEBUG_PORT']
if (debugPort) {
  app.commandLine.appendSwitch('remote-debugging-port', debugPort)
}

async function pickImages(): Promise<PickedImage[]> {
  const result = await dialog.showOpenDialog({
    title: '选择表情包图片',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: '图片', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }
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
    defaultPath: join(app.getPath('documents'), fileName),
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

const CLIPBOARD_HOTKEY = 'CommandOrControl+Shift+E'

let mainWindow: BrowserWindow | null = null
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
    defaultPath: join(app.getPath('pictures'), safeImageFileName(fileName, extension)),
    filters: [{ name: FORMAT_NAME_BY_EXTENSION[extension], extensions: [extension] }]
  })

  if (result.canceled || !result.filePath) return null
  await writeFile(result.filePath, Buffer.from(data))
  return result.filePath
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 620,
    show: false,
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
  window.on('ready-to-show', () => window.show())
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null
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
  ipcMain.handle('dialog:pick-images', pickImages)
  ipcMain.handle('dialog:save-library', saveLibrary)
  ipcMain.handle('dialog:open-library', openLibrary)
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
  void rm(join(app.getPath('temp'), 'HappyEmoji', 'drag'), {
    recursive: true,
    force: true
  })
  createWindow()

  if (
    !globalShortcut.register(CLIPBOARD_HOTKEY, () => {
      void captureClipboardImage()
    })
  ) {
    console.warn(`全局热键 ${CLIPBOARD_HOTKEY} 注册失败，可能被其他应用占用`)
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
  stopClipboardWatch()
  void rm(join(app.getPath('temp'), 'HappyEmoji', 'drag'), {
    recursive: true,
    force: true
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
