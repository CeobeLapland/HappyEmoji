export const ASSET_DRAG_TYPE = 'application/x-happyemoji-assets'
export const FRAME_DRAG_TYPE = 'application/x-happyemoji-frame'
export const MANUAL_ORDER_DRAG_TYPE = 'application/x-happyemoji-manual-order'

export function hasManualOrderDrag(dataTransfer: DataTransfer): boolean {
  return Array.from(dataTransfer.types).includes(MANUAL_ORDER_DRAG_TYPE)
}

const NATIVE_DRAG_TTL = 10_000

let nativeDragIds: string[] = []
let nativeDragAt = 0

export function hasAssetDrag(dataTransfer: DataTransfer): boolean {
  return Array.from(dataTransfer.types).includes(ASSET_DRAG_TYPE)
}

export function hasFrameDrag(dataTransfer: DataTransfer): boolean {
  return Array.from(dataTransfer.types).includes(FRAME_DRAG_TYPE)
}

export function readAssetDragIds(dataTransfer: DataTransfer): string[] {
  const raw = dataTransfer.getData(ASSET_DRAG_TYPE)
  if (!raw) return []

  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((id): id is string => typeof id === 'string')
  } catch {
    return []
  }
}

// 原生文件拖出期间，系统拖拽不会再携带内部 MIME，
// 用一份短时缓存把「正在拖出的卡片」映射回来，内部投放才能继续生效。
export function beginNativeAssetDrag(ids: string[]): void {
  nativeDragIds = ids.slice()
  nativeDragAt = Date.now()
}

export function endNativeAssetDrag(): void {
  nativeDragIds = []
  nativeDragAt = 0
}

export function readNativeAssetDragIds(): string[] {
  if (nativeDragIds.length === 0) return []
  if (Date.now() - nativeDragAt > NATIVE_DRAG_TTL) {
    endNativeAssetDrag()
    return []
  }
  return nativeDragIds.slice()
}

export function hasDraggableAsset(dataTransfer: DataTransfer): boolean {
  if (hasAssetDrag(dataTransfer)) return true
  if (readNativeAssetDragIds().length === 0) return false
  return Array.from(dataTransfer.types).includes('Files') || dataTransfer.files.length > 0
}

export function readDraggableAssetIds(dataTransfer: DataTransfer): string[] {
  const ids = readAssetDragIds(dataTransfer)
  if (ids.length > 0) return ids
  if (dataTransfer.files.length === 0) return []
  return readNativeAssetDragIds()
}
