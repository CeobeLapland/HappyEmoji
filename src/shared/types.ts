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
