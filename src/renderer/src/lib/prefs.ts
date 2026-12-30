import type { ExportPreset } from './editor'

const SHOW_CARD_NAME_KEY = 'happyemoji:show-card-name'
const EXPORT_PRESET_KEY = 'happyemoji:export-preset'
const AUTO_DRAFT_KEY = 'happyemoji:auto-draft'
const THEME_KEY = 'happyemoji:theme'
const ACCENT_KEY = 'happyemoji:accent'
const SEARCH_HISTORY_KEY = 'happyemoji:search-history'
const TRASH_RETENTION_KEY = 'happyemoji:trash-retention-days'
const TRASH_LIMIT_KEY = 'happyemoji:trash-limit-mb'
const AUTO_COLLECT_GALLERY_KEY = 'happyemoji:auto-collect-gallery'
const AUTO_COLLECT_SCREENSHOTS_KEY = 'happyemoji:auto-collect-screenshots'
const GALLERY_SCAN_AT_KEY = 'happyemoji:gallery-scan-at'
const LAN_ADDRESS_KEY = 'happyemoji:lan-address'
const LAN_PIN_KEY = 'happyemoji:lan-pin'

export type ThemeMode = 'light' | 'dark' | 'system'

export type FontScale = 'compact' | 'standard' | 'large' | 'xlarge'

export const FONT_SCALE_OPTIONS: { value: FontScale; label: string }[] = [
  { value: 'compact', label: '紧凑' },
  { value: 'standard', label: '标准' },
  { value: 'large', label: '大' },
  { value: 'xlarge', label: '特大' }
]

const FONT_SCALE_KEY = 'happyemoji:font-scale'

export function readFontScale(): FontScale {
  const value = window.localStorage.getItem(FONT_SCALE_KEY)
  return value === 'compact' || value === 'large' || value === 'xlarge' ? value : 'standard'
}

export function saveFontScale(value: FontScale): void {
  window.localStorage.setItem(FONT_SCALE_KEY, value)
}

export function applyFontScale(value: FontScale = readFontScale()): void {
  document.documentElement.dataset.fontScale = value
}

const PANE_WIDTH_KEYS = {
  sidebar: 'happyemoji:layout-sidebar-width',
  detail: 'happyemoji:layout-detail-width',
  editor: 'happyemoji:layout-editor-width'
} as const

export function readPaneWidth(kind: 'sidebar' | 'detail' | 'editor', fallback: number): number {
  const value = Number(window.localStorage.getItem(PANE_WIDTH_KEYS[kind]))
  return Number.isFinite(value) && value > 0 ? value : fallback
}

export function savePaneWidth(kind: 'sidebar' | 'detail' | 'editor', width: number): void {
  window.localStorage.setItem(PANE_WIDTH_KEYS[kind], String(Math.round(width)))
}

const EDITOR_PANEL_COLLAPSED_KEY = 'happyemoji:editor-panel-collapsed'

export function readEditorPanelCollapsed(): boolean {
  return window.localStorage.getItem(EDITOR_PANEL_COLLAPSED_KEY) === '1'
}

export function saveEditorPanelCollapsed(value: boolean): void {
  window.localStorage.setItem(EDITOR_PANEL_COLLAPSED_KEY, value ? '1' : '0')
}

export type LibraryViewMode = 'grid' | 'list'

const LIBRARY_VIEW_MODE_KEY = 'happyemoji:library-view-mode'

export function readLibraryViewMode(): LibraryViewMode {
  return window.localStorage.getItem(LIBRARY_VIEW_MODE_KEY) === 'list' ? 'list' : 'grid'
}

export function saveLibraryViewMode(value: LibraryViewMode): void {
  window.localStorage.setItem(LIBRARY_VIEW_MODE_KEY, value)
}

export type CommunityViewMode = 'grid' | 'list' | 'tile'

const COMMUNITY_VIEW_MODE_KEY = 'happyemoji:community-view-mode'
const COMMUNITY_CARD_SIZE_KEY = 'happyemoji:community-card-size'
export const COMMUNITY_CARD_SIZE_MIN = 180
export const COMMUNITY_CARD_SIZE_MAX = 420
export const COMMUNITY_CARD_SIZE_DEFAULT = 280

export function readCommunityViewMode(): CommunityViewMode {
  const value = window.localStorage.getItem(COMMUNITY_VIEW_MODE_KEY)
  if (value === 'list' || value === 'tile') return value
  return 'grid'
}

export function saveCommunityViewMode(value: CommunityViewMode): void {
  window.localStorage.setItem(COMMUNITY_VIEW_MODE_KEY, value)
}

export type CommunityCoverRatio = '4:3' | '1:1' | '3:4' | '16:9'

const COMMUNITY_COVER_RATIO_KEY = 'happyemoji:community-cover-ratio'
export const COMMUNITY_COVER_RATIO_DEFAULT: CommunityCoverRatio = '4:3'
export const COMMUNITY_COVER_RATIO_OPTIONS: {
  value: CommunityCoverRatio
  label: string
  css: string
}[] = [
  { value: '4:3', label: '4:3 横版', css: '4 / 3' },
  { value: '1:1', label: '1:1 方形', css: '1 / 1' },
  { value: '3:4', label: '3:4 竖版', css: '3 / 4' },
  { value: '16:9', label: '16:9 宽屏', css: '16 / 9' }
]

export function readCommunityCoverRatio(): CommunityCoverRatio {
  const value = window.localStorage.getItem(COMMUNITY_COVER_RATIO_KEY)
  return COMMUNITY_COVER_RATIO_OPTIONS.some((option) => option.value === value)
    ? (value as CommunityCoverRatio)
    : COMMUNITY_COVER_RATIO_DEFAULT
}

export function saveCommunityCoverRatio(value: CommunityCoverRatio): void {
  window.localStorage.setItem(COMMUNITY_COVER_RATIO_KEY, value)
}

export function communityCoverRatioCss(value: CommunityCoverRatio): string {
  return (
    COMMUNITY_COVER_RATIO_OPTIONS.find((option) => option.value === value)?.css ?? '4 / 3'
  )
}

export function readCommunityCardSize(): number {
  const value = Number(window.localStorage.getItem(COMMUNITY_CARD_SIZE_KEY))
  if (!Number.isFinite(value)) return COMMUNITY_CARD_SIZE_DEFAULT
  return Math.min(
    COMMUNITY_CARD_SIZE_MAX,
    Math.max(COMMUNITY_CARD_SIZE_MIN, Math.round(value))
  )
}

export function saveCommunityCardSize(value: number): void {
  const clamped = Math.min(
    COMMUNITY_CARD_SIZE_MAX,
    Math.max(COMMUNITY_CARD_SIZE_MIN, Math.round(value))
  )
  window.localStorage.setItem(COMMUNITY_CARD_SIZE_KEY, String(clamped))
}

export type ListColumnKey =
  | 'tags'
  | 'collections'
  | 'dims'
  | 'size'
  | 'format'
  | 'date'
  | 'uses'

export type ListColumnWidthKey = 'name' | ListColumnKey

export type ListColumnWidths = Partial<Record<ListColumnWidthKey, number>>

export const LIST_COLUMN_OPTIONS: { key: ListColumnKey; label: string }[] = [
  { key: 'tags', label: '标签' },
  { key: 'collections', label: '合集' },
  { key: 'dims', label: '尺寸' },
  { key: 'size', label: '体积' },
  { key: 'format', label: '格式' },
  { key: 'date', label: '入库时间' },
  { key: 'uses', label: '使用次数' }
]

export const LIST_COLUMN_WIDTH_LIMITS: Record<
  ListColumnWidthKey,
  { min: number; max: number }
> = {
  name: { min: 110, max: 420 },
  tags: { min: 70, max: 260 },
  collections: { min: 70, max: 260 },
  dims: { min: 58, max: 150 },
  size: { min: 52, max: 140 },
  format: { min: 38, max: 110 },
  date: { min: 68, max: 170 },
  uses: { min: 32, max: 90 }
}

const LIST_HIDDEN_COLUMNS_KEY = 'happyemoji:list-hidden-columns'
const LIST_COLUMN_WIDTHS_KEY = 'happyemoji:list-column-widths'
const LIST_COLUMN_ORDER_KEY = 'happyemoji:list-column-order'

const LIST_COLUMN_KEYS = LIST_COLUMN_OPTIONS.map((option) => option.key)
const LIST_COLUMN_WIDTH_KEYS: ListColumnWidthKey[] = ['name', ...LIST_COLUMN_KEYS]

export function readListColumnOrder(): ListColumnWidthKey[] {
  const fallback = [...LIST_COLUMN_WIDTH_KEYS]
  try {
    const raw = window.localStorage.getItem(LIST_COLUMN_ORDER_KEY)
    if (!raw) return fallback
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return fallback
    const order: ListColumnWidthKey[] = []
    for (const item of parsed) {
      if (
        typeof item === 'string' &&
        LIST_COLUMN_WIDTH_KEYS.includes(item as ListColumnWidthKey) &&
        !order.includes(item as ListColumnWidthKey)
      ) {
        order.push(item as ListColumnWidthKey)
      }
    }
    for (const key of fallback) {
      if (!order.includes(key)) order.push(key)
    }
    return order
  } catch {
    return fallback
  }
}

export function saveListColumnOrder(order: ListColumnWidthKey[]): void {
  try {
    window.localStorage.setItem(LIST_COLUMN_ORDER_KEY, JSON.stringify(order))
  } catch {
    // localStorage 写满时忽略，仅本次会话生效
  }
}

export function readHiddenListColumns(): ListColumnKey[] {
  try {
    const raw = window.localStorage.getItem(LIST_HIDDEN_COLUMNS_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is ListColumnKey =>
        typeof item === 'string' && LIST_COLUMN_KEYS.includes(item as ListColumnKey)
    )
  } catch {
    return []
  }
}

export function saveHiddenListColumns(hidden: ListColumnKey[]): void {
  try {
    window.localStorage.setItem(LIST_HIDDEN_COLUMNS_KEY, JSON.stringify(hidden))
  } catch {
    // localStorage 写满时忽略，仅本次会话生效
  }
}

export function readListColumnWidths(): ListColumnWidths {
  try {
    const raw = window.localStorage.getItem(LIST_COLUMN_WIDTHS_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const source = parsed as Record<string, unknown>
    const result: ListColumnWidths = {}
    for (const key of LIST_COLUMN_WIDTH_KEYS) {
      const value = source[key]
      if (typeof value !== 'number' || !Number.isFinite(value)) continue
      const limits = LIST_COLUMN_WIDTH_LIMITS[key]
      result[key] = Math.round(Math.max(limits.min, Math.min(limits.max, value)))
    }
    return result
  } catch {
    return {}
  }
}

export function saveListColumnWidths(widths: ListColumnWidths): void {
  try {
    window.localStorage.setItem(LIST_COLUMN_WIDTHS_KEY, JSON.stringify(widths))
  } catch {
    // localStorage 写满时忽略，仅本次会话生效
  }
}

const OVERLAY_BLUR_KEY = 'happyemoji:overlay-blur'

export function readOverlayBlur(): boolean {
  return window.localStorage.getItem(OVERLAY_BLUR_KEY) !== '0'
}

export function saveOverlayBlur(value: boolean): void {
  window.localStorage.setItem(OVERLAY_BLUR_KEY, value ? '1' : '0')
}

export function applyOverlayBlur(value: boolean = readOverlayBlur()): void {
  document.documentElement.dataset.overlayBlur = value ? 'on' : 'off'
}

export const ACCENT_PRESETS = [
  { name: '朱砂', color: '#c4472b' },
  { name: '墨蓝', color: '#33566e' },
  { name: '松绿', color: '#2e6a56' },
  { name: '藕紫', color: '#6f4f96' },
  { name: '琥珀', color: '#b5791f' },
  { name: '胭脂', color: '#b34d6d' }
]

export const DEFAULT_ACCENT = ACCENT_PRESETS[0].color

export function formatHotkey(accelerator: string): string {
  return accelerator.replace(/CommandOrControl|Control/gi, 'Ctrl').replace(/\+/g, ' + ')
}

export function readShowCardName(): boolean {
  return window.localStorage.getItem(SHOW_CARD_NAME_KEY) !== '0'
}

export function saveShowCardName(value: boolean): void {
  window.localStorage.setItem(SHOW_CARD_NAME_KEY, value ? '1' : '0')
}

export type CollectionTreeMode = 'tree' | 'flat'

const COLLECTION_TREE_MODE_KEY = 'happyemoji:collection-tree-mode'

export function readCollectionTreeMode(): CollectionTreeMode {
  return window.localStorage.getItem(COLLECTION_TREE_MODE_KEY) === 'flat' ? 'flat' : 'tree'
}

export function saveCollectionTreeMode(value: CollectionTreeMode): void {
  window.localStorage.setItem(COLLECTION_TREE_MODE_KEY, value)
}

export function readDefaultExportPreset(): ExportPreset {
  return window.localStorage.getItem(EXPORT_PRESET_KEY) === 'wechat'
    ? 'wechat'
    : 'original'
}

export function saveDefaultExportPreset(value: ExportPreset): void {
  window.localStorage.setItem(EXPORT_PRESET_KEY, value)
}

export function readAutoDraft(): boolean {
  return window.localStorage.getItem(AUTO_DRAFT_KEY) !== '0'
}

export function saveAutoDraft(value: boolean): void {
  window.localStorage.setItem(AUTO_DRAFT_KEY, value ? '1' : '0')
}

export function readThemeMode(): ThemeMode {
  const value = window.localStorage.getItem(THEME_KEY)
  return value === 'dark' || value === 'system' ? value : 'light'
}

export function saveThemeMode(value: ThemeMode): void {
  window.localStorage.setItem(THEME_KEY, value)
}

export function readAccentColor(): string {
  const value = window.localStorage.getItem(ACCENT_KEY)
  return value && /^#[0-9a-f]{6}$/i.test(value) ? value : DEFAULT_ACCENT
}

export function saveAccentColor(value: string): void {
  window.localStorage.setItem(ACCENT_KEY, value)
}

let systemThemeBound = false

export function applyAppearance(
  mode: ThemeMode = readThemeMode(),
  accent: string = readAccentColor()
): void {
  const root = document.documentElement
  const resolved =
    mode === 'system'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : mode
  root.dataset.theme = resolved
  root.dataset.fontScale = readFontScale()
  root.dataset.overlayBlur = readOverlayBlur() ? 'on' : 'off'
  root.style.setProperty('--accent', accent)
  window.dispatchEvent(
    new CustomEvent('happyemoji:appearance', { detail: { dark: resolved === 'dark' } })
  )

  if (!systemThemeBound) {
    systemThemeBound = true
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (readThemeMode() === 'system') applyAppearance('system', readAccentColor())
    })
  }
}

export function readSearchHistory(): string[] {
  try {
    const raw = window.localStorage.getItem(SEARCH_HISTORY_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is string => typeof item === 'string')
      .slice(0, 8)
  } catch {
    return []
  }
}

export function rememberSearch(value: string): string[] {
  const keyword = value.trim()
  if (!keyword) return readSearchHistory()

  const history = readSearchHistory().filter(
    (item) => item.toLowerCase() !== keyword.toLowerCase()
  )
  const next = [keyword, ...history].slice(0, 8)
  window.localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next))
  return next
}

export function clearSearchHistory(): string[] {
  window.localStorage.removeItem(SEARCH_HISTORY_KEY)
  return []
}

export function readTrashRetentionDays(): number {
  const value = Number(window.localStorage.getItem(TRASH_RETENTION_KEY))
  return [7, 30, 90].includes(value) ? value : 0
}

export function saveTrashRetentionDays(days: number): void {
  window.localStorage.setItem(TRASH_RETENTION_KEY, String(days))
}

export function readTrashLimitMb(): number {
  const value = Number(window.localStorage.getItem(TRASH_LIMIT_KEY))
  return [200, 500, 1024].includes(value) ? value : 0
}

export function saveTrashLimitMb(limitMb: number): void {
  window.localStorage.setItem(TRASH_LIMIT_KEY, String(limitMb))
}

export function readAutoCollectGallery(): boolean {
  return window.localStorage.getItem(AUTO_COLLECT_GALLERY_KEY) === '1'
}

export function saveAutoCollectGallery(value: boolean): void {
  window.localStorage.setItem(AUTO_COLLECT_GALLERY_KEY, value ? '1' : '0')
}

export function readAutoCollectScreenshots(): boolean {
  return window.localStorage.getItem(AUTO_COLLECT_SCREENSHOTS_KEY) === '1'
}

export function saveAutoCollectScreenshots(value: boolean): void {
  window.localStorage.setItem(AUTO_COLLECT_SCREENSHOTS_KEY, value ? '1' : '0')
}

export function readGalleryScanAt(): number {
  const value = Number(window.localStorage.getItem(GALLERY_SCAN_AT_KEY))
  return Number.isFinite(value) && value > 0 ? value : 0
}

export function saveGalleryScanAt(seconds: number): void {
  window.localStorage.setItem(GALLERY_SCAN_AT_KEY, String(Math.floor(seconds)))
}

export function readLanAddress(): string {
  return window.localStorage.getItem(LAN_ADDRESS_KEY) ?? '127.0.0.1:38473'
}

export function saveLanAddress(value: string): void {
  window.localStorage.setItem(LAN_ADDRESS_KEY, value)
}

export function readLanPin(): string {
  return window.localStorage.getItem(LAN_PIN_KEY) ?? ''
}

export function saveLanPin(value: string): void {
  window.localStorage.setItem(LAN_PIN_KEY, value)
}

const AUTO_BACKUP_KEY = 'happyemoji:auto-backup'
const AUTO_BACKUP_KEEP_DEFAULT = 5

export type AutoBackupPrefs = {
  enabled: boolean
  keep: number
  lastAt: number
  lastPath: string
  error: string
}

function defaultAutoBackupPrefs(): AutoBackupPrefs {
  return { enabled: false, keep: AUTO_BACKUP_KEEP_DEFAULT, lastAt: 0, lastPath: '', error: '' }
}

export function readAutoBackupPrefs(): AutoBackupPrefs {
  try {
    const raw = window.localStorage.getItem(AUTO_BACKUP_KEY)
    if (!raw) return defaultAutoBackupPrefs()
    const parsed = JSON.parse(raw) as Partial<AutoBackupPrefs>
    const keep = Math.round(Number(parsed.keep))
    return {
      enabled: Boolean(parsed.enabled),
      keep: Number.isFinite(keep)
        ? Math.max(2, Math.min(20, keep))
        : AUTO_BACKUP_KEEP_DEFAULT,
      lastAt: Number(parsed.lastAt) || 0,
      lastPath: typeof parsed.lastPath === 'string' ? parsed.lastPath : '',
      error: typeof parsed.error === 'string' ? parsed.error : ''
    }
  } catch {
    return defaultAutoBackupPrefs()
  }
}

export function saveAutoBackupPrefs(patch: Partial<AutoBackupPrefs>): AutoBackupPrefs {
  const next = { ...readAutoBackupPrefs(), ...patch }
  try {
    window.localStorage.setItem(AUTO_BACKUP_KEY, JSON.stringify(next))
  } catch {
    // 本地存储写满时不阻塞设置保存，自动备份状态只在本次会话生效。
  }
  return next
}

export type GalleryScope = 'chat' | 'chat-screenshots' | 'all'

const GALLERY_SCOPE_KEY = 'happyemoji:auto-collect-scope'

export function readGalleryScope(): GalleryScope {
  const value = window.localStorage.getItem(GALLERY_SCOPE_KEY)
  if (value === 'chat' || value === 'chat-screenshots' || value === 'all') return value
  return readAutoCollectScreenshots() ? 'chat-screenshots' : 'chat'
}

export function saveGalleryScope(value: GalleryScope): void {
  window.localStorage.setItem(GALLERY_SCOPE_KEY, value)
  saveAutoCollectScreenshots(value === 'chat-screenshots')
}
