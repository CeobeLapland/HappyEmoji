export type AssetType = 'static' | 'animated'

export type PickedImage = {
  name: string
  data: Uint8Array
}

export type AppSettings = {
  defaultSaveDir: string | null
  clipboardHotkey: string
  dataDir: string
  picturesDir: string
}

export type HotkeyResult = {
  ok: boolean
  hotkey: string
  message?: string
}

export type LanUrl = {
  label: string
  url: string
}

export type LanInfo = {
  running: boolean
  port: number
  pin: string
  urls: LanUrl[]
  usbUrl: string
  usbConnected: boolean
  usbMessage?: string
}

export type LanBackup = {
  data: Uint8Array
  fileName: string
}
