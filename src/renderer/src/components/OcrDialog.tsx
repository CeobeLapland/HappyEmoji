import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent
} from 'react'
import { Copy, RotateCcw, RotateCw, ScanText, X } from 'lucide-react'
import type { OcrResult } from '@shared/types'
import { getOriginal } from '../lib/db'
import { useLibrary } from '../lib/library'
import type { OcrCropRect } from '../lib/ocr'

type Props = {
  assetId: string
  assetName: string
  onClose: () => void
  onRecognized?: (result: OcrResult) => void
}

type NormRect = { x: number; y: number; width: number; height: number }
type DisplayRect = { x: number; y: number; width: number; height: number }

// 选区是在「旋转后的预览」里画的，这里换算回原图坐标交给 OCR 预处理
function toOriginalRect(rect: NormRect, rotate: 0 | 90 | 180 | 270): OcrCropRect {
  const { x, y, width, height } = rect
  if (rotate === 90) {
    return { x: y, y: 1 - (x + width), width: height, height: width }
  }
  if (rotate === 180) {
    return { x: 1 - (x + width), y: 1 - (y + height), width, height }
  }
  if (rotate === 270) {
    return { x: 1 - (y + height), y: x, width: height, height: width }
  }
  return { x, y, width, height }
}

export default function OcrDialog({ assetId, assetName, onClose, onRecognized }: Props) {
  const ocrAsset = useLibrary((state) => state.ocrAsset)
  const notify = useLibrary((state) => state.notify)

  const [rotate, setRotate] = useState<0 | 90 | 180 | 270>(0)
  const [autoCrop, setAutoCrop] = useState(true)
  const [selection, setSelection] = useState<NormRect | null>(null)
  const [display, setDisplay] = useState<DisplayRect>({ x: 0, y: 0, width: 0, height: 0 })
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<OcrResult | null>(null)
  const [error, setError] = useState('')

  const imgRef = useRef<HTMLImageElement | null>(null)
  const urlRef = useRef('')
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const displayRef = useRef<DisplayRect>({ x: 0, y: 0, width: 0, height: 0 })
  const dragStartRef = useRef<{ u: number; v: number } | null>(null)

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    const stage = stageRef.current
    const img = imgRef.current
    if (!canvas || !stage || !img) return
    const width = Math.max(240, Math.round(stage.clientWidth))
    const height = 320
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, width, height)

    const swapped = rotate === 90 || rotate === 270
    const rw = swapped ? img.naturalHeight : img.naturalWidth
    const rh = swapped ? img.naturalWidth : img.naturalHeight
    const pad = 10
    const scale = Math.min((width - pad * 2) / rw, (height - pad * 2) / rh)
    const dw = rw * scale
    const dh = rh * scale
    const dx = (width - dw) / 2
    const dy = (height - dh) / 2
    const next = { x: dx, y: dy, width: dw, height: dh }
    displayRef.current = next
    setDisplay(next)

    ctx.save()
    ctx.translate(dx + dw / 2, dy + dh / 2)
    ctx.rotate((rotate * Math.PI) / 180)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(
      img,
      (-img.naturalWidth * scale) / 2,
      (-img.naturalHeight * scale) / 2,
      img.naturalWidth * scale,
      img.naturalHeight * scale
    )
    ctx.restore()
  }, [rotate])

  useEffect(() => {
    let alive = true
    void getOriginal(assetId)
      .then((blob) => {
        if (!blob || !alive) return
        const url = URL.createObjectURL(blob)
        urlRef.current = url
        const img = new Image()
        img.onload = () => {
          if (!alive) return
          imgRef.current = img
          setLoaded(true)
          window.requestAnimationFrame(() => draw())
        }
        img.onerror = () => {
          if (alive) setError('原图读取失败')
        }
        img.src = url
      })
      .catch(() => {
        if (alive) setError('原图读取失败')
      })
    return () => {
      alive = false
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
      urlRef.current = ''
    }
  }, [assetId, draw])

  useEffect(() => {
    if (loaded) draw()
  }, [loaded, rotate, draw])

  useEffect(() => {
    const onResize = (): void => draw()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [draw])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  function pointToNorm(event: ReactPointerEvent<HTMLDivElement>): { u: number; v: number } | null {
    const canvas = canvasRef.current
    if (!canvas) return null
    const box = canvas.getBoundingClientRect()
    const rect = displayRef.current
    if (rect.width <= 0 || rect.height <= 0) return null
    const u = (event.clientX - box.left - rect.x) / rect.width
    const v = (event.clientY - box.top - rect.y) / rect.height
    if (u < 0 || u > 1 || v < 0 || v > 1) return null
    return { u, v }
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    if (busy || !loaded) return
    const point = pointToNorm(event)
    if (!point) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragStartRef.current = point
    setSelection({ x: point.u, y: point.v, width: 0, height: 0 })
    setResult(null)
    setError('')
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
    if (!dragStartRef.current) return
    const point = pointToNorm(event)
    if (!point) return
    const start = dragStartRef.current
    setSelection({
      x: Math.min(start.u, point.u),
      y: Math.min(start.v, point.v),
      width: Math.abs(point.u - start.u),
      height: Math.abs(point.v - start.v)
    })
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLDivElement>): void {
    if (!dragStartRef.current) return
    dragStartRef.current = null
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // 忽略释放失败
    }
    setSelection((current) =>
      current && current.width >= 0.02 && current.height >= 0.02 ? current : null
    )
  }

  function turn(direction: 1 | -1): void {
    if (busy) return
    const next = ((rotate + direction * 90 + 360) % 360) as 0 | 90 | 180 | 270
    setRotate(next)
    setSelection(null)
  }

  async function recognize(): Promise<void> {
    if (busy || !loaded) return
    setBusy(true)
    setError('')
    setResult(null)
    try {
      const rect = selection ? toOriginalRect(selection, rotate) : null
      const response = await ocrAsset(assetId, {
        rotate,
        rect,
        autoCrop,
        autoRotate: !rect && rotate === 0
      })
      if (!response) {
        setError('识别失败，请重试')
        return
      }
      setResult(response)
      onRecognized?.(response)
    } catch (recognizeError) {
      setError(recognizeError instanceof Error ? recognizeError.message : '识别失败，请重试')
    } finally {
      setBusy(false)
    }
  }

  async function copyResult(): Promise<void> {
    if (!result?.text) return
    try {
      await navigator.clipboard.writeText(result.text)
      notify('已复制识别文字')
    } catch {
      notify('复制失败，请手动选择文字复制')
    }
  }

  const box =
    selection && display.width > 0
      ? {
          left: display.x + selection.x * display.width,
          top: display.y + selection.y * display.height,
          width: selection.width * display.width,
          height: selection.height * display.height
        }
      : null

  return (
    <div
      className="community-modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose()
      }}
    >
      <div className="community-modal ocr-dialog">
        <div className="community-modal-head">
          <div>
            <h2>识别文字</h2>
            <p>{assetName} · 图片只在本机处理</p>
          </div>
          <button
            className="icon-button"
            type="button"
            title="关闭"
            disabled={busy}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div
          className="ocr-stage"
          ref={stageRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <canvas ref={canvasRef} className="ocr-canvas" />
          {box && (
            <div
              className="ocr-selection"
              style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
            />
          )}
          {!loaded && !error && <span className="ocr-stage-hint">正在加载图片…</span>}
        </div>

        <div className="ocr-toolbar">
          <button className="community-action" type="button" disabled={busy} onClick={() => turn(-1)}>
            <RotateCcw size={14} />
            左转 90°
          </button>
          <button className="community-action" type="button" disabled={busy} onClick={() => turn(1)}>
            <RotateCw size={14} />
            右转 90°
          </button>
          <span className="ocr-rotate-label">当前方向 {rotate}°</span>
          {selection && (
            <button
              className="community-action"
              type="button"
              disabled={busy}
              onClick={() => setSelection(null)}
            >
              清除选区
            </button>
          )}
        </div>

        <div className="ocr-options">
          <label className="ocr-check">
            <input
              type="checkbox"
              checked={autoCrop}
              disabled={busy || Boolean(selection)}
              onChange={(event) => setAutoCrop(event.target.checked)}
            />
            自动裁剪背景与边距
          </label>
          <p className="ocr-options-hint">
            在图片上拖动可框选要识别的区域（适合聊天截图只取气泡）；不框选时默认自动裁掉大片纯色背景，正向识别效果不好会自动尝试其他方向。
          </p>
        </div>

        {error && <div className="community-error">{error}</div>}

        {result && (
          <div className="ocr-result">
            {result.text ? (
              <>
                <div className="ocr-text">{result.text}</div>
                <div className="ocr-result-meta">
                  置信度 {result.confidence}% · 用时 {(result.durationMs / 1000).toFixed(1)}s
                </div>
                <div className="community-edit-actions">
                  <button className="community-action" type="button" onClick={() => void copyResult()}>
                    <Copy size={13} />
                    复制文字
                  </button>
                </div>
              </>
            ) : (
              <p className="ocr-result-empty">没有识别到文字，可以试试框选区域或调整方向。</p>
            )}
          </div>
        )}

        <div className="community-modal-actions">
          <button className="profile-btn ghost" type="button" disabled={busy} onClick={onClose}>
            关闭
          </button>
          <button
            className="profile-btn primary"
            type="button"
            disabled={busy || !loaded}
            onClick={() => void recognize()}
          >
            <ScanText size={14} />
            {busy ? '识别中…' : selection ? '识别选中区域' : '开始识别'}
          </button>
        </div>
      </div>
    </div>
  )
}
