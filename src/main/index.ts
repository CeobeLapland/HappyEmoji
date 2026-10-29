import { app, shell, BrowserWindow, ipcMain, dialog, clipboard, ClipboardItem } from 'electron'
import { basename, join } from 'path'
import { mkdir, readFile, writeFile } from 'fs/promises'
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

async function copyImage(_event: unknown, data: Uint8Array, mime: string): Promise<void> {
  const type = mime === 'image/jpeg' ? 'image/jpeg' : 'image/png'
  await clipboard.write([
    new ClipboardItem({ [type]: new Blob([Buffer.from(data)], { type }) })
  ])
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

  window.on('ready-to-show', () => window.show())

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
  ipcMain.handle('dialog:pick-images', pickImages)
  ipcMain.handle('dialog:save-library', saveLibrary)
  ipcMain.handle('dialog:open-library', openLibrary)
  ipcMain.handle('dialog:save-image', saveImage)
  ipcMain.handle('clipboard:copy-image', copyImage)
  ipcMain.handle('clipboard:copy-file', copyImageFile)
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
