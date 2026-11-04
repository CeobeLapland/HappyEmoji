import { app } from 'electron'
import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

export type MainSettings = {
  defaultSaveDir: string | null
  clipboardHotkey: string
  closeToTray: boolean
  trayHintShown: boolean
}

const DEFAULTS: MainSettings = {
  defaultSaveDir: null,
  clipboardHotkey: 'CommandOrControl+Shift+E',
  closeToTray: true,
  trayHintShown: false
}

function settingsFile(): string {
  return join(app.getPath('userData'), 'settings.json')
}

export function readMainSettings(): MainSettings {
  try {
    const raw = readFileSync(settingsFile(), 'utf8')
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return { ...DEFAULTS }

    const value = parsed as Partial<MainSettings>
    return {
      defaultSaveDir:
        typeof value.defaultSaveDir === 'string' ? value.defaultSaveDir : null,
      clipboardHotkey:
        typeof value.clipboardHotkey === 'string' && value.clipboardHotkey
          ? value.clipboardHotkey
          : DEFAULTS.clipboardHotkey,
      closeToTray:
        typeof value.closeToTray === 'boolean' ? value.closeToTray : DEFAULTS.closeToTray,
      trayHintShown:
        typeof value.trayHintShown === 'boolean' ? value.trayHintShown : DEFAULTS.trayHintShown
    }
  } catch {
    return { ...DEFAULTS }
  }
}

export function updateMainSettings(patch: Partial<MainSettings>): MainSettings {
  const next = { ...readMainSettings(), ...patch }
  try {
    writeFileSync(settingsFile(), JSON.stringify(next, null, 2), 'utf8')
  } catch {
    // 写入失败不阻塞当前会话，设置只在下次启动时丢失。
  }
  return next
}
