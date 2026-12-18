export type CollageCell = {
  x: number
  y: number
  size: number
}

export type CollageLayout = {
  width: number
  height: number
  cellSize: number
  columns: number
  rows: number
  gap: number
  cells: CollageCell[]
}

export const MAX_STRIP_ITEMS = 12

// 方形网格与竖排长图共用：格宽由输出宽度与列数推导，高度随行数增长。
export function collageLayout(
  outputWidth: number,
  columns: number,
  rows: number,
  gap: number
): CollageLayout {
  const width = Math.max(16, Math.round(outputWidth))
  const cols = Math.max(1, Math.min(8, Math.round(columns)))
  const rowCount = Math.max(1, Math.round(rows))
  const spacing = Math.max(0, Math.min(width / (cols + 1), Math.round(gap)))
  const cellSize = Math.max(
    1,
    Math.floor((width - spacing * (cols + 1)) / cols)
  )
  const contentWidth = cellSize * cols + spacing * (cols - 1)
  const offsetX = (width - contentWidth) / 2
  const height = Math.max(1, cellSize * rowCount + spacing * (rowCount + 1))
  const cells: CollageCell[] = []

  for (let row = 0; row < rowCount; row += 1) {
    for (let column = 0; column < cols; column += 1) {
      cells.push({
        x: offsetX + column * (cellSize + spacing),
        y: spacing + row * (cellSize + spacing),
        size: cellSize
      })
    }
  }

  return { width, height, cellSize, columns: cols, rows: rowCount, gap: spacing, cells }
}

export type CoverRect = {
  x: number
  y: number
  w: number
  h: number
}

// 让源图按 cover 规则铺满目标方形，居中裁掉多出的部分。
export function coverSourceRect(
  sourceWidth: number,
  sourceHeight: number,
  targetSize: number
): CoverRect {
  const width = Math.max(1, sourceWidth)
  const height = Math.max(1, sourceHeight)
  const target = Math.max(1, targetSize)
  const scale = Math.max(target / width, target / height)
  const w = Math.min(width, target / scale)
  const h = Math.min(height, target / scale)
  return {
    x: (width - w) / 2,
    y: (height - h) / 2,
    w,
    h
  }
}
