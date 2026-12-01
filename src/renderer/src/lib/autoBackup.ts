import { platform } from '../platform'
import { createBackup } from './backup'
import { listAssets } from './db'
import { readAutoBackupPrefs, saveAutoBackupPrefs } from './prefs'

export const AUTO_BACKUP_INTERVAL = 24 * 60 * 60 * 1000

export type AutoBackupRun = {
  ok: boolean
  skipped?: boolean
  reason?: 'disabled' | 'unsupported' | 'interval' | 'empty' | 'running'
  path?: string
  removed?: number
  error?: string
}

let running = false

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

export function autoBackupFileName(): string {
  const date = new Date()
  return `HappyEmoji-自动备份-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(
    date.getDate()
  )}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}.zip`
}

export async function runAutoBackup(force = false): Promise<AutoBackupRun> {
  if (!platform.capabilities.autoBackup) {
    return { ok: false, skipped: true, reason: 'unsupported' }
  }
  if (running) return { ok: false, skipped: true, reason: 'running' }

  const prefs = readAutoBackupPrefs()
  if (!force && !prefs.enabled) {
    return { ok: false, skipped: true, reason: 'disabled' }
  }
  if (
    !force &&
    prefs.lastAt > 0 &&
    Date.now() - prefs.lastAt < AUTO_BACKUP_INTERVAL
  ) {
    return { ok: false, skipped: true, reason: 'interval' }
  }

  running = true
  try {
    const assets = await listAssets()
    if (assets.length === 0) {
      return { ok: false, skipped: true, reason: 'empty' }
    }

    const data = await createBackup()
    const result = await platform.autoBackupLibrary(data, autoBackupFileName(), prefs.keep)
    saveAutoBackupPrefs({ lastAt: Date.now(), lastPath: result.path, error: '' })
    return { ok: true, path: result.path, removed: result.removed }
  } catch (error) {
    const message = error instanceof Error ? error.message : '自动备份失败'
    saveAutoBackupPrefs({ error: message })
    return { ok: false, error: message }
  } finally {
    running = false
  }
}

export function maybeAutoBackup(): Promise<AutoBackupRun> {
  return runAutoBackup(false)
}
