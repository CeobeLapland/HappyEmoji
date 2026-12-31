import { useEffect, useState } from 'react'
import { Database, Download, FolderOpen, X } from 'lucide-react'
import type { AppSettings, LanInfo } from '../../../shared/types'
import type { ExportPreset } from '../lib/editor'
import { useLibrary } from '../lib/library'
import { platform } from '../platform'
import { runAutoBackup } from '../lib/autoBackup'
import { AI_LIMITS_MAX, readAiLimits, saveAiLimits } from '../lib/aiSettings'
import { readCloudSession } from '../lib/cloud'
import { deleteAiKey, fetchAiKeys, saveAiKey, type AiUserKeyInfo } from '../lib/ai'
import {
  ACCENT_PRESETS,
  applyAppearance,
  applyFontScale,
  applyOverlayBlur,
  FONT_SCALE_OPTIONS,
  formatHotkey,
  readAccentColor,
  readAutoBackupPrefs,
  readAutoDraft,
  readDefaultExportPreset,
  readFontScale,
  readLanAddress,
  readLanPin,
  readOverlayBlur,
  readThemeMode,
  readTrashLimitMb,
  readTrashRetentionDays,
  saveAccentColor,
  saveAutoBackupPrefs,
  saveAutoDraft,
  saveDefaultExportPreset,
  saveFontScale,
  saveLanAddress,
  saveLanPin,
  saveOverlayBlur,
  saveThemeMode,
  saveTrashLimitMb,
  saveTrashRetentionDays,
  type AutoBackupPrefs,
  type CollectionTreeMode,
  type FontScale,
  type GalleryScope,
  type ThemeMode
} from '../lib/prefs'

type Props = {
  onClose: () => void
  embedded?: boolean
  showCardName: boolean
  onShowCardNameChange: (value: boolean) => void
  collectionTreeMode: CollectionTreeMode
  onCollectionTreeModeChange: (value: CollectionTreeMode) => void
  onHotkeyChange: (value: string) => void
  autoCollectGallery: boolean
  onAutoCollectChange: (value: boolean) => void
  galleryScope: GalleryScope
  onGalleryScopeChange: (value: GalleryScope) => void
  onScanGallery: () => Promise<void>
}

const AI_KEY_PROVIDERS = [
  { id: 'ark', label: '火山方舟', hint: '使用你自己的方舟 API Key（需先在方舟控制台开通对应模型）' },
  { id: 'siliconflow', label: '硅基流动', hint: '使用你自己的硅基流动 API Key' }
] as const

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function hotkeyFromEvent(event: KeyboardEvent): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(event.key)) return null

  let key = ''
  if (/^[a-z]$/i.test(event.key)) key = event.key.toUpperCase()
  else if (/^[0-9]$/.test(event.key)) key = event.key
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(event.key)) key = event.key
  if (!key) return null

  if (!event.ctrlKey && !event.altKey && !event.metaKey) return null

  const parts: string[] = []
  if (event.ctrlKey || event.metaKey) parts.push('CommandOrControl')
  if (event.altKey) parts.push('Alt')
  if (event.shiftKey) parts.push('Shift')
  parts.push(key)
  return parts.join('+')
}

export default function SettingsPanel({
  onClose,
  embedded = false,
  showCardName,
  onShowCardNameChange,
  collectionTreeMode,
  onCollectionTreeModeChange,
  onHotkeyChange,
  autoCollectGallery,
  onAutoCollectChange,
  galleryScope,
  onGalleryScopeChange,
  onScanGallery
}: Props) {
  const assets = useLibrary((state) => state.assets)
  const trash = useLibrary((state) => state.trash)
  const collections = useLibrary((state) => state.collections)
  const exportLibrary = useLibrary((state) => state.exportLibrary)
  const importLibrary = useLibrary((state) => state.importLibrary)
  const sendLibraryToLan = useLibrary((state) => state.sendLibraryToLan)
  const receiveLibraryFromLan = useLibrary((state) => state.receiveLibraryFromLan)
  const purgeExpiredTrash = useLibrary((state) => state.purgeExpiredTrash)
  const purgeTrashOverLimit = useLibrary((state) => state.purgeTrashOverLimit)
  const notify = useLibrary((state) => state.notify)

  const [busy, setBusy] = useState<'export' | 'import' | 'replace' | 'auto' | null>(null)
  const [dirBusy, setDirBusy] = useState(false)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [replaceConfirm, setReplaceConfirm] = useState(false)
  const [autoBackup, setAutoBackup] = useState<AutoBackupPrefs>(readAutoBackupPrefs)
  const [hotkeyRecording, setHotkeyRecording] = useState(false)
  const [hotkeyBusy, setHotkeyBusy] = useState(false)
  const [trashRetention, setTrashRetention] = useState(readTrashRetentionDays)
  const [trashLimit, setTrashLimit] = useState(readTrashLimitMb)
  const [clipboardWatch, setClipboardWatch] = useState(
    () => window.localStorage.getItem('happyemoji:clipboard-watch') === '1'
  )
  const [defaultPreset, setDefaultPreset] = useState<ExportPreset>(readDefaultExportPreset)
  const [autoDraft, setAutoDraft] = useState(readAutoDraft)
  const [aiCardsLimitInput, setAiCardsLimitInput] = useState(() => String(readAiLimits().cardsLimit))
  const [aiHistoryLimitInput, setAiHistoryLimitInput] = useState(() => String(readAiLimits().historyLimit))
  const [session] = useState(() => readCloudSession())
  const [aiKeyList, setAiKeyList] = useState<AiUserKeyInfo[]>([])
  const [aiKeyInputs, setAiKeyInputs] = useState<Record<string, string>>({})
  const [aiKeyBusy, setAiKeyBusy] = useState<string | null>(null)
  const [aiKeyError, setAiKeyError] = useState('')
  const [theme, setTheme] = useState<ThemeMode>(readThemeMode)
  const [accent, setAccent] = useState(readAccentColor)
  const [fontScale, setFontScale] = useState<FontScale>(readFontScale)
  const [overlayBlur, setOverlayBlur] = useState(readOverlayBlur)
  const [galleryAccess, setGalleryAccess] = useState<boolean | null>(null)
  const [galleryBusy, setGalleryBusy] = useState(false)
  const [lanInfo, setLanInfo] = useState<LanInfo | null>(null)
  const [lanBusy, setLanBusy] = useState(false)
  const [lanAddress, setLanAddress] = useState(readLanAddress)
  const [lanPin, setLanPin] = useState(readLanPin)
  const [lanSending, setLanSending] = useState(false)
  const [lanReceiving, setLanReceiving] = useState(false)

  useEffect(() => {
    if (!session) return
    let alive = true
    void (async () => {
      try {
        const keys = await fetchAiKeys(session)
        if (alive) setAiKeyList(keys)
      } catch {
        // 读取失败不阻塞设置页，保存 / 清除时再提示
      }
    })()
    return () => {
      alive = false
    }
  }, [session])

  async function handleSaveAiKey(provider: string): Promise<void> {
    if (!session || aiKeyBusy) return
    const apiKey = (aiKeyInputs[provider] ?? '').trim()
    if (!apiKey) {
      setAiKeyError('请先粘贴 API Key')
      return
    }
    setAiKeyError('')
    setAiKeyBusy(provider)
    try {
      const saved = await saveAiKey(session, provider, apiKey)
      setAiKeyList((previous) => [
        ...previous.filter((item) => item.provider !== provider),
        saved
      ])
      setAiKeyInputs((previous) => ({ ...previous, [provider]: '' }))
      const label = AI_KEY_PROVIDERS.find((item) => item.id === provider)?.label ?? provider
      notify(`${label} 的 API Key 已保存，下次在 AI 工坊使用该服务商时生效`)
    } catch (error) {
      setAiKeyError(error instanceof Error ? error.message : '保存失败')
    } finally {
      setAiKeyBusy(null)
    }
  }

  async function handleDeleteAiKey(provider: string): Promise<void> {
    if (!session || aiKeyBusy) return
    const label = AI_KEY_PROVIDERS.find((item) => item.id === provider)?.label ?? provider
    if (!window.confirm(`清除自己的「${label}」API Key？清除后将改回服务端默认 Key。`)) return
    setAiKeyError('')
    setAiKeyBusy(provider)
    try {
      await deleteAiKey(session, provider)
      setAiKeyList((previous) => previous.filter((item) => item.provider !== provider))
      notify(`已清除「${label}」的自定义 API Key`)
    } catch (error) {
      setAiKeyError(error instanceof Error ? error.message : '清除失败')
    } finally {
      setAiKeyBusy(null)
    }
  }

  function commitAiLimit(kind: 'cardsLimit' | 'historyLimit', raw: string): void {
    const num = Number(raw)
    const fallback = readAiLimits()[kind]
    const value =
      raw.trim() !== '' && Number.isFinite(num)
        ? Math.min(AI_LIMITS_MAX, Math.max(0, Math.floor(num)))
        : fallback
    const saved = saveAiLimits({ [kind]: value })
    if (kind === 'cardsLimit') setAiCardsLimitInput(String(saved.cardsLimit))
    else setAiHistoryLimitInput(String(saved.historyLimit))
  }

  const libraryBytes = assets.reduce((total, asset) => total + asset.bytes, 0)
  const trashBytes = trash.reduce((total, asset) => total + asset.bytes, 0)
  const hotkey = settings?.clipboardHotkey ?? 'CommandOrControl+Shift+E'

  useEffect(() => {
    let alive = true
    void platform.getSettings().then((value) => {
      if (alive && value) setSettings(value)
    })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    window.localStorage.setItem(
      'happyemoji:clipboard-watch',
      clipboardWatch ? '1' : '0'
    )
    void platform.setClipboardWatch(clipboardWatch)
  }, [clipboardWatch])

  useEffect(() => {
    if (!platform.capabilities.galleryScan) return
    let alive = true
    void platform.galleryAccess().then((access) => {
      if (alive) setGalleryAccess(access.granted)
    })
    return () => {
      alive = false
    }
  }, [autoCollectGallery])

  useEffect(() => {
    if (!platform.capabilities.lanServer) return
    let alive = true
    void platform.getLanInfo().then((info) => {
      if (alive) setLanInfo(info)
    })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (!hotkeyRecording) return

    function handleKeyDown(event: KeyboardEvent) {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') {
        setHotkeyRecording(false)
        return
      }
      const accelerator = hotkeyFromEvent(event)
      if (!accelerator) return
      setHotkeyRecording(false)
      void applyHotkey(accelerator)
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [hotkeyRecording])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !hotkeyRecording) onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose, hotkeyRecording])

  async function applyHotkey(accelerator: string): Promise<void> {
    if (hotkeyBusy) return
    setHotkeyBusy(true)
    try {
      const result = await platform.setClipboardHotkey(accelerator)
      if (!result) return
      if (!result.ok) {
        notify(result.message ?? '快捷键设置失败，换一个组合试试')
        return
      }
      setSettings((prev) => (prev ? { ...prev, clipboardHotkey: result.hotkey } : prev))
      onHotkeyChange(result.hotkey)
      notify(`全局热键已改为 ${formatHotkey(result.hotkey)}`)
    } finally {
      setHotkeyBusy(false)
    }
  }

  async function handleChooseSaveDir(): Promise<void> {
    if (dirBusy) return
    setDirBusy(true)
    try {
      const next = await platform.chooseSaveDir()
      if (next) {
        setSettings(next)
        notify('默认保存位置已更新')
      }
    } finally {
      setDirBusy(false)
    }
  }

  async function handleResetSaveDir(): Promise<void> {
    if (dirBusy) return
    setDirBusy(true)
    try {
      const next = await platform.resetSaveDir()
      if (next) {
        setSettings(next)
        notify('默认保存位置已恢复为系统文件夹')
      }
    } finally {
      setDirBusy(false)
    }
  }

  async function handleOpenDir(kind: 'data' | 'save' | 'auto-backup'): Promise<void> {
    const opened = await platform.openSettingsDir(kind)
    if (!opened) {
      notify(
        kind === 'data'
          ? '打开数据目录失败'
          : kind === 'auto-backup'
            ? '打开自动备份目录失败'
            : '先选择默认保存位置'
      )
    }
  }

  async function toggleCloseToTray(): Promise<void> {
    if (!settings) return
    const next = await platform.setCloseToTray(!settings.closeToTray)
    if (next) {
      setSettings(next)
      notify(next.closeToTray ? '关闭窗口后会最小化到托盘' : '关闭窗口将直接退出')
    }
  }

  async function toggleAutoStart(): Promise<void> {
    if (!settings) return
    if (!settings.autoStartAvailable) {
      notify('开发模式不修改开机自启，安装版可用')
      return
    }
    const next = await platform.setAutoStart(!settings.autoStart)
    if (next) {
      setSettings(next)
      notify(next.autoStart ? '已开启开机自启，将隐藏到托盘启动' : '已关闭开机自启')
    }
  }

  async function toggleAutoCollectGallery(): Promise<void> {
    if (galleryBusy) return
    setGalleryBusy(true)
    try {
      if (!autoCollectGallery) {
        const access = await platform.requestGalleryAccess()
        setGalleryAccess(access.granted)
        if (!access.granted) {
          notify('没有拿到相册权限，自动收图没有开启')
          return
        }
        onAutoCollectChange(true)
        notify('已开启相册自动收图；在微信/QQ 保存图片后回到这里即可入库')
      } else {
        onAutoCollectChange(false)
      }
    } finally {
      setGalleryBusy(false)
    }
  }

  async function grantGalleryAccess(): Promise<void> {
    if (galleryBusy) return
    setGalleryBusy(true)
    try {
      const access = await platform.requestGalleryAccess()
      setGalleryAccess(access.granted)
      notify(access.granted ? '已获得相册权限' : '未授权相册权限')
    } finally {
      setGalleryBusy(false)
    }
  }

  async function scanGalleryNow(): Promise<void> {
    if (galleryBusy) return
    setGalleryBusy(true)
    try {
      await onScanGallery()
    } finally {
      setGalleryBusy(false)
      const access = await platform.galleryAccess()
      setGalleryAccess(access.granted)
    }
  }

  async function toggleLanServer(): Promise<void> {
    if (lanBusy) return
    setLanBusy(true)
    try {
      if (lanInfo?.running) {
        await platform.stopLanServer()
        setLanInfo(null)
        notify('手机互传服务已关闭')
        return
      }
      const info = await platform.startLanServer()
      if (!info) {
        notify('启动互传服务失败')
        return
      }
      setLanInfo(info)
      notify('手机互传服务已开启，把地址和 PIN 填到手机上')
    } catch {
      notify('启动互传服务失败，请重试')
    } finally {
      setLanBusy(false)
    }
  }

  async function sendToComputer(): Promise<void> {
    if (lanSending) return
    const address = lanAddress.trim()
    const value = lanPin.trim()
    if (!address) {
      notify('先填电脑地址')
      return
    }
    if (!/^\d{6}$/.test(value)) {
      notify('PIN 是电脑上显示的 6 位数字')
      return
    }

    setLanSending(true)
    saveLanAddress(address)
    saveLanPin(value)
    try {
      await sendLibraryToLan(address, value)
    } finally {
      setLanSending(false)
    }
  }

  async function receiveFromComputer(): Promise<void> {
    if (lanReceiving) return
    const address = lanAddress.trim()
    const value = lanPin.trim()
    if (!address) {
      notify('先填电脑地址')
      return
    }
    if (!/^\d{6}$/.test(value)) {
      notify('PIN 是电脑上显示的 6 位数字')
      return
    }

    setLanReceiving(true)
    saveLanAddress(address)
    saveLanPin(value)
    try {
      await receiveLibraryFromLan(address, value)
    } finally {
      setLanReceiving(false)
    }
  }

  async function handleExport() {
    if (busy) return
    setBusy('export')
    try {
      await exportLibrary()
    } finally {
      setBusy(null)
    }
  }

  async function handleImport(mode: 'merge' | 'replace') {
    if (busy) return
    setBusy(mode === 'replace' ? 'replace' : 'import')
    try {
      await importLibrary(mode)
    } finally {
      setBusy(null)
    }
  }

  function toggleAutoBackup(): void {
    const next = saveAutoBackupPrefs({ enabled: !autoBackup.enabled })
    setAutoBackup(next)
    if (next.enabled) void handleAutoBackupNow()
    else notify('已关闭自动备份，已有备份文件不会删除')
  }

  function chooseAutoBackupKeep(value: number): void {
    setAutoBackup(saveAutoBackupPrefs({ keep: value }))
  }

  async function handleAutoBackupNow(): Promise<void> {
    if (busy) return
    setBusy('auto')
    try {
      const result = await runAutoBackup(true)
      setAutoBackup(readAutoBackupPrefs())
      if (result.ok) {
        notify(
          result.removed
            ? `已自动备份整库，并清理 ${result.removed} 份旧备份`
            : '已自动备份整库'
        )
      } else if (result.reason === 'empty') {
        notify('当前图库还没有表情，无需备份')
      } else if (result.reason === 'unsupported') {
        notify('当前环境不支持自动备份')
      } else if (result.reason === 'running') {
        notify('正在备份，稍后再试')
      } else {
        notify(result.error ? `自动备份失败：${result.error}` : '自动备份失败')
      }
    } finally {
      setBusy(null)
    }
  }

  function chooseTheme(next: ThemeMode): void {
    setTheme(next)
    saveThemeMode(next)
    applyAppearance(next, accent)
  }

  function chooseAccent(next: string): void {
    setAccent(next)
    saveAccentColor(next)
    applyAppearance(theme, next)
  }

  function chooseFontScale(next: FontScale): void {
    setFontScale(next)
    saveFontScale(next)
    applyFontScale(next)
  }

  function chooseOverlayBlur(next: boolean): void {
    setOverlayBlur(next)
    saveOverlayBlur(next)
    applyOverlayBlur(next)
  }

  function chooseTrashRetention(days: number): void {
    setTrashRetention(days)
    saveTrashRetentionDays(days)
    if (days > 0) void purgeExpiredTrash(days)
  }

  function chooseTrashLimit(limitMb: number): void {
    setTrashLimit(limitMb)
    saveTrashLimitMb(limitMb)
    if (limitMb > 0) void purgeTrashOverLimit(limitMb)
  }

  return (
    <div
      className={embedded ? 'page-embed' : 'settings-overlay'}
      onMouseDown={
        embedded
          ? undefined
          : (event) => {
              if (event.target === event.currentTarget) onClose()
            }
      }
    >
      <div className="settings-panel">
        <div className="settings-head">
          <div>
            <h2>设置</h2>
            <p>外观、收集、编辑与本地数据</p>
          </div>
          <button className="icon-button" type="button" onClick={onClose} title="关闭设置">
            <X size={16} />
          </button>
        </div>

        {platform.capabilities.galleryScan && (
          <section className="settings-section">
            <h5>快速收集</h5>
            <div className="settings-row">
              <div>
                <strong>相册自动收图</strong>
                <p>
                  在微信/QQ 里长按图片 → 保存到手机；回到 Happy Emoji 会自动收进图库。
                  只扫描微信/QQ 的保存目录；开启「同时收截图」后也会扫描截图目录，不上传。
                </p>
              </div>
              <button
                className={`settings-btn ${autoCollectGallery ? 'active' : ''}`}
                type="button"
                disabled={galleryBusy}
                onClick={() => void toggleAutoCollectGallery()}
                aria-pressed={autoCollectGallery}
              >
                {galleryBusy ? '处理中…' : autoCollectGallery ? '已开启' : '已关闭'}
              </button>
            </div>
            <div className="settings-row">
              <div>
                <strong>相册扫描范围</strong>
                <p>
                  默认只扫微信/QQ 保存目录；可加上截图目录（截图只有一帧，动图会丢动画、带聊天背景），
                  或扫所有相册图片（只收开启后的新图）。
                </p>
              </div>
              <div className="settings-segment">
                {(
                  [
                    { value: 'chat', label: '微信/QQ' },
                    { value: 'chat-screenshots', label: '加截图' },
                    { value: 'all', label: '所有图片' }
                  ] as const
                ).map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={galleryScope === item.value ? 'active' : ''}
                    disabled={!autoCollectGallery}
                    aria-pressed={galleryScope === item.value}
                    onClick={() => onGalleryScopeChange(item.value)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="settings-row">
              <div>
                <strong>相册读取权限</strong>
                <p>
                  {galleryAccess === null
                    ? '正在检查…'
                    : galleryAccess
                      ? '已授权，可以扫描微信/QQ 目录的新图。'
                      : '未授权；自动收图需要读取相册权限。'}
                </p>
              </div>
              <div className="settings-segment">
                {!galleryAccess && (
                  <button type="button" disabled={galleryBusy} onClick={() => void grantGalleryAccess()}>
                    授权
                  </button>
                )}
                <button
                  type="button"
                  disabled={!autoCollectGallery || galleryBusy}
                  onClick={() => void scanGalleryNow()}
                >
                  立即扫描
                </button>
              </div>
            </div>
            <p className="settings-note">
              若系统只允许「选择部分照片」，自动收图可能漏图；也可以用「导入图片」手动多选。
            </p>
          </section>
        )}

        {platform.capabilities.lanSend && (
          <section className="settings-section">
            <h5>与电脑互传</h5>
            <div className="settings-row">
              <div>
                <strong>电脑地址</strong>
                <p>电脑端「设置 → 手机互传」开启后显示。USB 模式填 127.0.0.1 和电脑上的端口。</p>
              </div>
              <input
                className="lan-input"
                value={lanAddress}
                onChange={(event) => setLanAddress(event.target.value)}
                placeholder="127.0.0.1:38473"
                aria-label="电脑地址"
              />
            </div>
            <div className="settings-row">
              <div>
                <strong>PIN</strong>
                <p>电脑上显示的 6 位数字。</p>
              </div>
              <input
                className="lan-input"
                value={lanPin}
                onChange={(event) => setLanPin(event.target.value.slice(0, 6))}
                inputMode="numeric"
                maxLength={6}
                placeholder="6 位数字"
                aria-label="电脑 PIN"
              />
            </div>
            <div className="settings-row">
              <div>
                <strong>发送同步</strong>
                <p>先取电脑清单，只发电脑没有的图片，并同步改名、标签、备注、收藏、合集、删除与恢复。</p>
              </div>
              <button
                className="settings-btn"
                type="button"
                disabled={lanSending || lanReceiving}
                onClick={() => void sendToComputer()}
              >
                {lanSending ? '发送中…' : '发送'}
              </button>
            </div>
            <div className="settings-row">
              <div>
                <strong>接收同步</strong>
                <p>先取电脑清单，只下载手机没有的图片，并同步资料、删除与恢复。</p>
              </div>
              <button
                className="settings-btn"
                type="button"
                disabled={lanSending || lanReceiving}
                onClick={() => void receiveFromComputer()}
              >
                {lanReceiving ? '接收中…' : '接收'}
              </button>
            </div>
            <p className="settings-note">
              发送和接收都填同一个电脑地址与 PIN，并会先取清单做增量：只传新增图片与资料更新；删除会作为墓碑同步，恢复也会传回另一端。两边都改过时按最近修改时间保留。校园网常开客户端隔离，手机连不上电脑时用 USB 模式：数据线连电脑、打开 USB 调试，地址填 127.0.0.1，端口抄电脑上的。
            </p>
          </section>
        )}

        {platform.capabilities.clipboardWatch && (
          <section className="settings-section">
            <h5>快速收集</h5>
            <div className="settings-row">
              <div>
                <strong>剪贴板自动入库</strong>
                <p>
                  复制图片后自动收进图库，只读取图片，不读取文字内容，也不会上传。
                  按全局热键可随时把剪贴板里的图片收下并切换到前台。
                </p>
              </div>
              <button
                className={`settings-btn ${clipboardWatch ? 'active' : ''}`}
                type="button"
                onClick={() => setClipboardWatch((value) => !value)}
                aria-pressed={clipboardWatch}
              >
                {clipboardWatch ? '已开启' : '已关闭'}
              </button>
            </div>
            <div className="settings-row">
              <div>
                <strong>全局收集热键</strong>
                <p>
                  当前 {formatHotkey(hotkey)}；需包含 Ctrl 或 Alt，避免和输入框里打字冲突。
                </p>
              </div>
              <div className="settings-segment">
                <button
                  className={hotkeyRecording ? 'active' : ''}
                  type="button"
                  disabled={hotkeyBusy}
                  onClick={() => setHotkeyRecording((value) => !value)}
                >
                  {hotkeyRecording ? '请按组合键…' : '修改'}
                </button>
                <button
                  type="button"
                  disabled={hotkeyBusy}
                  onClick={() => void applyHotkey('CommandOrControl+Shift+E')}
                >
                  默认
                </button>
              </div>
            </div>
            <p className="settings-note">
              关闭自动入库时，仍可用右上角剪贴板按钮或全局热键手动收集。
            </p>
          </section>
        )}

        <section className="settings-section">
          <h5>外观</h5>
          <div className="settings-row">
            <div>
              <strong>界面模式</strong>
              <p>可固定浅色或深色，也可以跟随系统的深浅色设置自动切换。</p>
            </div>
            <div className="settings-segment">
              <button
                className={theme === 'light' ? 'active' : ''}
                type="button"
                onClick={() => chooseTheme('light')}
              >
                浅色
              </button>
              <button
                className={theme === 'dark' ? 'active' : ''}
                type="button"
                onClick={() => chooseTheme('dark')}
              >
                深色
              </button>
              <button
                className={theme === 'system' ? 'active' : ''}
                type="button"
                onClick={() => chooseTheme('system')}
              >
                跟随系统
              </button>
            </div>
          </div>
          <div className="settings-row">
            <div>
              <strong>界面字号</strong>
              <p>整体放大或缩小界面文字，按钮与间距会一起适配；立即生效。</p>
            </div>
            <div className="settings-segment">
              {FONT_SCALE_OPTIONS.map((option) => (
                <button
                  className={fontScale === option.value ? 'active' : ''}
                  key={option.value}
                  type="button"
                  onClick={() => chooseFontScale(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <div className="settings-row">
            <div>
              <strong>合集分组样式</strong>
              <p>
                「树状」按父子层级展示侧边栏合集，点父合集同时筛选子合集；「平铺」恢复原来的平面合集列表，层级数据会保留。
              </p>
            </div>
            <div className="settings-segment">
              <button
                className={collectionTreeMode === 'flat' ? 'active' : ''}
                type="button"
                onClick={() => onCollectionTreeModeChange('flat')}
              >
                平铺（原来）
              </button>
              <button
                className={collectionTreeMode === 'tree' ? 'active' : ''}
                type="button"
                onClick={() => onCollectionTreeModeChange('tree')}
              >
                树状（现在）
              </button>
            </div>
          </div>
          <div className="settings-row">
            <div>
              <strong>弹窗背景虚化</strong>
              <p>关闭后弹窗只保留浅色遮罩，不再模糊背后的界面；大功能已改为页面，不受影响。</p>
            </div>
            <button
              className={`settings-btn ${overlayBlur ? 'active' : ''}`}
              type="button"
              onClick={() => chooseOverlayBlur(!overlayBlur)}
              aria-pressed={overlayBlur}
            >
              {overlayBlur ? '已开启' : '已关闭'}
            </button>
          </div>
          <div className="settings-row">
            <div>
              <strong>主题色</strong>
              <p>按钮、选中状态与强调元素会使用这个颜色，立即生效。</p>
            </div>
            <div className="accent-swatches">
              {ACCENT_PRESETS.map((preset) => (
                <button
                  className={accent.toLowerCase() === preset.color ? 'active' : ''}
                  key={preset.color}
                  type="button"
                  title={preset.name}
                  style={{ background: preset.color }}
                  onClick={() => chooseAccent(preset.color)}
                />
              ))}
            </div>
          </div>
        </section>

        {platform.capabilities.folderSettings && (
          <section className="settings-section">
            <h5>浏览与显示</h5>
            <div className="settings-row">
              <div>
                <strong>悬停显示文件名</strong>
                <p>关闭后缩略图只显示画面，悬停也不再出现名称；不影响搜索与详情页。</p>
              </div>
              <button
                className={`settings-btn ${showCardName ? 'active' : ''}`}
                type="button"
                onClick={() => onShowCardNameChange(!showCardName)}
                aria-pressed={showCardName}
              >
                {showCardName ? '已开启' : '已关闭'}
              </button>
            </div>
          </section>
        )}

        <section className="settings-section">
          <h5>编辑器</h5>
          <div className="settings-row">
            <div>
              <strong>默认导出规格</strong>
              <p>打开编辑器时默认选中的规格；导出前仍可在编辑器里临时切换。</p>
            </div>
            <div className="settings-segment">
              <button
                className={defaultPreset === 'original' ? 'active' : ''}
                type="button"
                onClick={() => {
                  setDefaultPreset('original')
                  saveDefaultExportPreset('original')
                }}
              >
                原图尺寸
              </button>
              <button
                className={defaultPreset === 'wechat' ? 'active' : ''}
                type="button"
                onClick={() => {
                  setDefaultPreset('wechat')
                  saveDefaultExportPreset('wechat')
                }}
              >
                微信表情
              </button>
            </div>
          </div>
          <div className="settings-row">
            <div>
              <strong>自动保存编辑草稿</strong>
              <p>编辑后约 1 秒把当前状态存到本地，重新打开同一张图时可恢复；关闭后未导出的修改不会保留。</p>
            </div>
            <button
              className={`settings-btn ${autoDraft ? 'active' : ''}`}
              type="button"
              onClick={() => {
                const next = !autoDraft
                setAutoDraft(next)
                saveAutoDraft(next)
              }}
              aria-pressed={autoDraft}
            >
              {autoDraft ? '已开启' : '已关闭'}
            </button>
          </div>
        </section>

        <section className="settings-section">
          <h5>AI 工坊</h5>
          <div className="settings-row">
            <div>
              <strong>角色卡上限</strong>
              <p>
                最多保存多少张角色卡（只存在本机 localStorage，默认 30；0 表示不限制，最大 {AI_LIMITS_MAX}）。调低不会删除已有角色卡，只是达到上限后不能再存新卡。
              </p>
            </div>
            <input
              className="settings-number"
              type="number"
              min={0}
              max={AI_LIMITS_MAX}
              step={1}
              value={aiCardsLimitInput}
              aria-label="角色卡上限"
              onChange={(event) => setAiCardsLimitInput(event.target.value)}
              onBlur={(event) => commitAiLimit('cardsLimit', event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur()
              }}
            />
          </div>
          <div className="settings-row">
            <div>
              <strong>历史生成上限</strong>
              <p>
                「历史生成」里最多保留多少组（存本机 IndexedDB，含整组原图，默认 50；0 表示不限制，最大 {AI_LIMITS_MAX}）。超出上限时每次新生成会自动丢掉最旧的记录，现有记录可在「历史生成」页签里手动删除。
              </p>
            </div>
            <input
              className="settings-number"
              type="number"
              min={0}
              max={AI_LIMITS_MAX}
              step={1}
              value={aiHistoryLimitInput}
              aria-label="历史生成上限"
              onChange={(event) => setAiHistoryLimitInput(event.target.value)}
              onBlur={(event) => commitAiLimit('historyLimit', event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.currentTarget.blur()
              }}
            />
          </div>
          <div className="settings-row">
            <div>
              <strong>自定义 API Key</strong>
              <p>
                {session
                  ? '填了自己的 Key 后，AI 工坊里使用对应服务商时优先用你的 Key（不消耗服务端额度）。Key 会加密保存在当前服务器，只用于调用该服务商，接口只返回尾号，随时可清除；服务端仍需配置该服务商的默认模型。'
                  : '登录并连接服务器后，可以在这里填写自己的火山方舟 / 硅基流动 API Key，优先使用自己的 Key 调用。'}
              </p>
            </div>
          </div>
          {session &&
            AI_KEY_PROVIDERS.map((provider) => {
              const info = aiKeyList.find((item) => item.provider === provider.id)
              return (
                <div className="settings-row ai-key-row" key={provider.id}>
                  <div>
                    <strong>
                      {provider.label}
                      <span className={`ai-key-badge ${info ? '' : 'empty'}`}>
                        {info ? `已设置 ${info.hint}` : '未设置'}
                      </span>
                    </strong>
                    <p>{info ? provider.hint : `${provider.hint}；留空则使用服务端默认 Key`}</p>
                  </div>
                  <div className="ai-key-actions">
                    <input
                      className="ai-key-input"
                      type="password"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder={info ? '粘贴新 Key 以覆盖' : '粘贴 API Key'}
                      value={aiKeyInputs[provider.id] ?? ''}
                      disabled={aiKeyBusy === provider.id}
                      aria-label={`${provider.label} API Key`}
                      onChange={(event) =>
                        setAiKeyInputs((previous) => ({
                          ...previous,
                          [provider.id]: event.target.value
                        }))
                      }
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') void handleSaveAiKey(provider.id)
                      }}
                    />
                    <button
                      className="settings-btn active"
                      type="button"
                      disabled={aiKeyBusy === provider.id || !(aiKeyInputs[provider.id] ?? '').trim()}
                      onClick={() => void handleSaveAiKey(provider.id)}
                    >
                      {aiKeyBusy === provider.id ? '保存中…' : '保存'}
                    </button>
                    {info && (
                      <button
                        className="settings-btn"
                        type="button"
                        disabled={aiKeyBusy === provider.id}
                        onClick={() => void handleDeleteAiKey(provider.id)}
                      >
                        清除
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          {aiKeyError && <p className="ai-key-error">{aiKeyError}</p>}
        </section>

        {platform.capabilities.lanServer && (
          <section className="settings-section">
            <h5>手机互传</h5>
            <div className="settings-row">
              <div>
                <strong>双向增量互传</strong>
                <p>
                  开启后手机端在「设置 → 与电脑互传」填地址和 PIN：两端先交换清单，只传新增图片与资料更新，删除和恢复也会同步，可以推过来也可以拉走。
                </p>
              </div>
              <button
                className={`settings-btn ${lanInfo?.running ? 'active' : ''}`}
                type="button"
                disabled={lanBusy}
                onClick={() => void toggleLanServer()}
                aria-pressed={Boolean(lanInfo?.running)}
              >
                {lanBusy ? '处理中…' : lanInfo?.running ? '已开启' : '已关闭'}
              </button>
            </div>

            {lanInfo?.running && (
              <>
                <div className="settings-row">
                  <div>
                    <strong>PIN</strong>
                    <p className="lan-pin">{lanInfo.pin}</p>
                  </div>
                  <div className="settings-segment">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(lanInfo.pin)
                        notify('PIN 已复制')
                      }}
                    >
                      复制
                    </button>
                  </div>
                </div>

                <div className="settings-row">
                  <div>
                    <strong>USB 模式（校园网推荐）</strong>
                    <p>手机地址填下面这个，端口和 PIN 抄给手机。</p>
                    <p className="lan-url">{lanInfo.usbUrl}</p>
                    {lanInfo.usbMessage && <p className="lan-hint">{lanInfo.usbMessage}</p>}
                  </div>
                </div>

                <div className="settings-row">
                  <div>
                    <strong>局域网模式</strong>
                    <p>手机和电脑在同一个 Wi-Fi、且网络没有隔离时使用。</p>
                    {lanInfo.urls.length === 0 ? (
                      <p className="lan-hint">没有检测到可用的局域网地址</p>
                    ) : (
                      lanInfo.urls.map((item) => (
                        <p className="lan-url" key={item.url}>
                          {item.label}：{item.url}
                        </p>
                      ))
                    )}
                  </div>
                </div>
              </>
            )}

            <p className="settings-note">
              手机端在「与电脑互传」里填地址和 PIN，发送与接收都用这一组，并按清单只传新增图片与资料，删除/恢复走墓碑。校园网/公司网经常禁止设备互访，优先用 USB 模式；不开启服务时不会监听端口。
            </p>
          </section>
        )}

        <section className="settings-section">
          <h5>本地数据与位置</h5>
          <div className="settings-row">
            <div>
              <strong>回收站保留期</strong>
              <p>超过保留期的表情会在启动时自动永久删除；关闭则永不自动清理。</p>
            </div>
            <div className="settings-segment">
              {[
                { value: 0, label: '关闭' },
                { value: 7, label: '7天' },
                { value: 30, label: '30天' },
                { value: 90, label: '90天' }
              ].map((option) => (
                <button
                  className={trashRetention === option.value ? 'active' : ''}
                  key={option.value}
                  type="button"
                  onClick={() => chooseTrashRetention(option.value)}
                >
                  {option.label}
                </button>
              ))}
              <button
                type="button"
                disabled={trashRetention === 0}
                onClick={() => void purgeExpiredTrash(trashRetention)}
              >
                清理
              </button>
            </div>
          </div>
          <div className="settings-row">
            <div>
              <strong>回收站容量上限</strong>
              <p>
                超过上限时从最早删除的表情开始永久删除；关闭则不按容量清理。当前回收站{' '}
                {trash.length} 张 · {formatBytes(trashBytes)}。
              </p>
            </div>
            <div className="settings-segment">
              {[
                { value: 0, label: '关闭' },
                { value: 200, label: '200MB' },
                { value: 500, label: '500MB' },
                { value: 1024, label: '1GB' }
              ].map((option) => (
                <button
                  className={trashLimit === option.value ? 'active' : ''}
                  key={option.value}
                  type="button"
                  onClick={() => chooseTrashLimit(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          {platform.capabilities.folderSettings && (
            <>
              {platform.capabilities.tray && (
                <>
                  <div className="settings-row">
                    <div>
                      <strong>关闭窗口时最小化到托盘</strong>
                      <p>
                        关闭窗口后全局热键、剪贴板收集、手机互传和自动同步继续运行；从托盘菜单退出。
                      </p>
                    </div>
                    <button
                      className={`settings-btn ${settings?.closeToTray ? 'active' : ''}`}
                      type="button"
                      aria-pressed={Boolean(settings?.closeToTray)}
                      onClick={() => void toggleCloseToTray()}
                    >
                      {settings?.closeToTray ? '已开启' : '已关闭'}
                    </button>
                  </div>
                  <div className="settings-row">
                    <div>
                      <strong>开机自启</strong>
                      <p>登录 Windows 后自动启动并隐藏到托盘；只在安装版生效。</p>
                    </div>
                    <button
                      className={`settings-btn ${settings?.autoStart ? 'active' : ''}`}
                      type="button"
                      disabled={!settings?.autoStartAvailable}
                      aria-pressed={Boolean(settings?.autoStart)}
                      onClick={() => void toggleAutoStart()}
                    >
                      {!settings?.autoStartAvailable
                        ? '仅安装版'
                        : settings?.autoStart
                          ? '已开启'
                          : '已关闭'}
                    </button>
                  </div>
                </>
              )}
              <div className="settings-row">
                <div>
                  <strong>默认保存位置</strong>
                  <p>另存为与整库备份的默认文件夹。</p>
                  <span className="settings-path">
                    {settings?.defaultSaveDir ?? '跟随系统（图片到「图片」，备份到「文档」）'}
                  </span>
                </div>
                <div className="settings-segment">
                  <button type="button" disabled={dirBusy} onClick={() => void handleChooseSaveDir()}>
                    选择
                  </button>
                  <button type="button" disabled={dirBusy} onClick={() => void handleResetSaveDir()}>
                    默认
                  </button>
                  <button
                    type="button"
                    disabled={dirBusy || !settings?.defaultSaveDir}
                    onClick={() => void handleOpenDir('save')}
                  >
                    打开
                  </button>
                </div>
              </div>
              <div className="settings-row">
                <div>
                  <strong>数据目录</strong>
                  <p>表情包原图与缩略图存放在应用本地数据库里，不读取外部原文件。</p>
                  <span className="settings-path">{settings?.dataDir ?? '读取中…'}</span>
                </div>
                <button
                  className="settings-btn"
                  type="button"
                  onClick={() => void handleOpenDir('data')}
                >
                  <FolderOpen size={14} />
                  打开
                </button>
              </div>
            </>
          )}
          <div className="settings-row">
            <div>
              <strong>导出整库</strong>
              <p>
                {assets.length} 张表情包、{collections.length} 个合集，连同标签与备注，会打包成一个
                zip。
              </p>
            </div>
            <button
              className="settings-btn"
              type="button"
              onClick={() => void handleExport()}
              disabled={busy !== null}
            >
              <Download size={14} />
              {busy === 'export' ? '导出中…' : '导出'}
            </button>
          </div>
          <div className="settings-row">
            <div>
              <strong>导入整库</strong>
              <p>合并会按 hash 去重、合集按名称合并；替换会先清空当前图库再用备份重建。</p>
            </div>
            <div className="settings-segment">
              <button
                type="button"
                onClick={() => void handleImport('merge')}
                disabled={busy !== null}
              >
                {busy === 'import' ? '导入中…' : '合并导入'}
              </button>
              <button
                type="button"
                onClick={() => setReplaceConfirm(true)}
                disabled={busy !== null}
              >
                {busy === 'replace' ? '替换中…' : '替换导入'}
              </button>
            </div>
          </div>
          {platform.capabilities.autoBackup && (
            <>
              <div className="settings-row">
                <div>
                  <strong>自动备份</strong>
                  <p>
                    每天首次打开或回到应用时，把整库导出到默认保存位置下的「HappyEmoji
                    自动备份」文件夹；只保留最近几份。
                  </p>
                  <span className="settings-path">
                    {autoBackup.lastAt
                      ? `上次 ${new Date(autoBackup.lastAt).toLocaleString('zh-CN')}`
                      : '还没有自动备份'}
                    {settings?.autoBackupDir ? ` · ${settings.autoBackupDir}` : ''}
                  </span>
                  {autoBackup.error && (
                    <p className="settings-note">上次失败：{autoBackup.error}</p>
                  )}
                </div>
                <div className="settings-segment">
                  <button
                    className={autoBackup.enabled ? 'active' : ''}
                    type="button"
                    aria-pressed={autoBackup.enabled}
                    onClick={toggleAutoBackup}
                  >
                    {autoBackup.enabled ? '已开启' : '已关闭'}
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void handleAutoBackupNow()}
                  >
                    {busy === 'auto' ? '备份中…' : '立即备份'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOpenDir('auto-backup')}
                  >
                    打开
                  </button>
                </div>
              </div>
              <div className="settings-row">
                <div>
                  <strong>自动备份保留份数</strong>
                  <p>超过份数后自动删除最早的自动备份，手动导出的 zip 不受影响。</p>
                </div>
                <div className="settings-segment">
                  {[3, 5, 10].map((value) => (
                    <button
                      className={autoBackup.keep === value ? 'active' : ''}
                      key={value}
                      type="button"
                      onClick={() => chooseAutoBackupKeep(value)}
                    >
                      {value} 份
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
          <p className="settings-note">
            当前库 {assets.length} 张 · 原图约 {formatBytes(libraryBytes)}；回收站 {trash.length}{' '}
            张 · 约 {formatBytes(trashBytes)}。备份不含回收站，包含原图与缩略图。
            {platform.capabilities.receiveShare &&
              ' Android 端卸载应用或清除应用数据会丢失本地库，建议定期导出整库备份。'}
          </p>
        </section>

        <section className="settings-section">
          <h5>关于</h5>
          <div className="settings-about">
            <Database size={18} />
            <p>
              HappyEmoji v0.0.1 · {platform.label}
              <br />
              本地优先；在「我的」登录云端账号并同步后，图片与资料会上传到自己的服务器。
              {platform.capabilities.clipboardWatch && (
                <>
                  <br />
                  全局收集热键 {formatHotkey(hotkey)}。
                </>
              )}
            </p>
          </div>
        </section>
      </div>

      {replaceConfirm && (
        <div
          className="editor-confirm-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setReplaceConfirm(false)
          }}
        >
          <div className="editor-confirm">
            <h4>替换整库？</h4>
            <p>
              当前图库、回收站、编辑草稿、删除墓碑与冲突副本都会被清空，再用备份内容重建。操作不可撤销。
              已登录云端时，下次同步仍可能把云端内容重新拉回本地。
            </p>
            <div className="editor-confirm-actions">
              <button
                className="editor-tool"
                type="button"
                onClick={() => setReplaceConfirm(false)}
              >
                取消
              </button>
              <button
                className="primary"
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  setReplaceConfirm(false)
                  void handleImport('replace')
                }}
              >
                替换并导入
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
