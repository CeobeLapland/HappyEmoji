import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import {
  FlipHorizontal2,
  FlipVertical2,
  Plus,
  RotateCcw,
  RotateCw,
  Trash2,
  Type,
  X
} from 'lucide-react'
import { getOriginal } from '../lib/db'
import { useLibrary } from '../lib/library'
import type { Asset } from '../lib/types'
import {
  aspectCrop,
  buildWorkingCanvas,
  cropHandles,
  drawCropEditor,
  drawEditor,
  hitTestText,
  renderExport,
  resizeCrop,
  squareCrop,
  type CropHandleName,
  type ExportPreset,
  type Rect,
  type TextAlign,
  type TextLayer
} from '../lib/editor'

type EditorProps = {
  asset: Asset
  onClose: () => void
  onSaved: (id: string) => void
}

type AspectMode = 'free' | 'original' | 'square' | '4:3' | '16:9'
type Tab = 'view' | 'crop' | 'text' | 'export'

const ASPECT_OPTIONS: { label: string; mode: AspectMode }[] = [
  { label: '自由', mode: 'free' },
  { label: '原始', mode: 'original' },
  { label: '1:1', mode: 'square' },
  { label: '4:3', mode: '4:3' },
  { label: '16:9', mode: '16:9' }
]

const TEXT_PRESETS = [
  { name: '白字黑边', color: '#ffffff', strokeColor: '#000000', strokeWidth: 0.01 },
  { name: '黑字白边', color: '#111111', strokeColor: '#ffffff', strokeWidth: 0.012 },
  { name: '黄字黑边', color: '#ffd400', strokeColor: '#000000', strokeWidth: 0.012 }
]

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export default function Editor({ asset, onClose, onSaved }: EditorProps) {
  const saveExport = useLibrary((state) => state.saveExport)

  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const [title, setTitle] = useState(asset.name)

  const [rotation, setRotation] = useState(0)
  const [flipH, setFlipH] = useState(false)
  const [flipV, setFlipV] = useState(false)

  const [crop, setCrop] = useState<Rect>({ x: 0, y: 0, w: 0, h: 0 })
  const [cropBackup, setCropBackup] = useState<{
    crop: Rect
    aspectMode: AspectMode
  } | null>(null)
  const [aspectMode, setAspectMode] = useState<AspectMode>('free')
  const [cropWInput, setCropWInput] = useState('')
  const [cropHInput, setCropHInput] = useState('')

  const [texts, setTexts] = useState<TextLayer[]>([])
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null)
  const [preset, setPreset] = useState<ExportPreset>('original')
  const [saving, setSaving] = useState(false)
  const [tab, setTab] = useState<Tab>('view')

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const dragRef = useRef<{ id: string; offsetX: number; offsetY: number } | null>(null)
  const cropDragRef = useRef<{
    handle: CropHandleName
    startX: number
    startY: number
    startCrop: Rect
  } | null>(null)

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      const target = event.target
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return
      onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  useEffect(() => {
    let disposed = false
    let loaded: ImageBitmap | null = null
    setBitmap(null)
    setLoadError(null)

    void getOriginal(asset.id)
      .then(async (blob) => {
        if (!blob) throw new Error('missing')
        const next = await createImageBitmap(blob)
        if (disposed) {
          next.close()
          return
        }
        loaded = next
        setBitmap(next)
      })
      .catch(() => {
        if (!disposed) setLoadError('原图读取失败，请返回后重试')
      })

    return () => {
      disposed = true
      if (loaded) loaded.close()
    }
  }, [asset.id])

  const work = useMemo(
    () => (bitmap ? buildWorkingCanvas(bitmap, rotation, flipH, flipV) : null),
    [bitmap, rotation, flipH, flipV]
  )

  useEffect(() => {
    if (!work) return
    setCrop({ x: 0, y: 0, w: work.width, h: work.height })
    setAspectMode('free')
    setCropBackup(null)
    setPreset('original')
  }, [work])

  useEffect(() => {
    setCropWInput(String(Math.round(crop.w)))
    setCropHInput(String(Math.round(crop.h)))
  }, [crop.w, crop.h])

  const cropAspect = useMemo(() => {
    if (!work) return null
    if (aspectMode === 'free') return null
    if (aspectMode === 'original') return work.width / work.height
    if (aspectMode === 'square') return 1
    if (aspectMode === '4:3') return 4 / 3
    return 16 / 9
  }, [aspectMode, work])

  const cropInfo = { width: Math.round(crop.w), height: Math.round(crop.h) }
  const selectedText = texts.find((layer) => layer.id === selectedTextId) ?? null

  useEffect(() => {
    const canvas = canvasRef.current
    if (!work || !canvas) return
    if (tab === 'crop') {
      drawCropEditor(canvas, work, crop)
    } else {
      drawEditor(canvas, work, { crop, texts, selectedTextId })
    }
  }, [work, crop, texts, selectedTextId, tab])

  function selectTab(next: Tab) {
    if (next === 'crop' && tab !== 'crop') {
      setCropBackup({ crop, aspectMode })
    }
    setTab(next)
  }

  function rotateBy(delta: number) {
    setRotation((prev) => (((prev + delta) % 360) + 360) % 360)
  }

  function resetView() {
    setRotation(0)
    setFlipH(false)
    setFlipV(false)
    if (work) setCrop({ x: 0, y: 0, w: work.width, h: work.height })
    setAspectMode('free')
    setPreset('original')
  }

  function chooseAspect(mode: AspectMode) {
    if (!work) return
    setAspectMode(mode)
    if (mode === 'free') {
      setPreset('original')
      return
    }

    const aspect =
      mode === 'original'
        ? work.width / work.height
        : mode === 'square'
          ? 1
          : mode === '4:3'
            ? 4 / 3
            : 16 / 9
    const centerX = crop.x + crop.w / 2
    const centerY = crop.y + crop.h / 2
    setCrop(aspectCrop(work.width, work.height, aspect, centerX, centerY))
    if (aspect !== 1) setPreset('original')
  }

  function choosePreset(next: ExportPreset) {
    setPreset(next)
    if (next === 'wechat' && work) {
      setAspectMode('square')
      setCrop(squareCrop(crop, work.width, work.height))
    }
  }

  function resetCrop() {
    if (!work) return
    setAspectMode('free')
    setCrop({ x: 0, y: 0, w: work.width, h: work.height })
  }

  function cancelCrop() {
    if (cropBackup) {
      setCrop(cropBackup.crop)
      setAspectMode(cropBackup.aspectMode)
    }
    setTab('view')
  }

  function applyCropSize(axis: 'w' | 'h') {
    if (!work) return
    const rawW = Number.parseInt(cropWInput, 10)
    const rawH = Number.parseInt(cropHInput, 10)
    let w = Number.isFinite(rawW) ? rawW : Math.round(crop.w)
    let h = Number.isFinite(rawH) ? rawH : Math.round(crop.h)

    w = clamp(w, 16, work.width)
    h = clamp(h, 16, work.height)

    if (cropAspect) {
      if (axis === 'w') h = w / cropAspect
      else w = h * cropAspect
      if (h > work.height) {
        h = work.height
        w = h * cropAspect
      }
      if (w > work.width) {
        w = work.width
        h = w / cropAspect
      }
      if (h < 16) {
        h = 16
        w = h * cropAspect
      }
      if (w < 16) {
        w = 16
        h = w / cropAspect
      }
    }

    const centerX = crop.x + crop.w / 2
    const centerY = crop.y + crop.h / 2
    const next: Rect = {
      x: clamp(centerX - w / 2, 0, work.width - w),
      y: clamp(centerY - h / 2, 0, work.height - h),
      w,
      h
    }
    setCrop(next)
    setCropWInput(String(Math.round(next.w)))
    setCropHInput(String(Math.round(next.h)))
  }

  function addText() {
    const layer: TextLayer = {
      id: crypto.randomUUID(),
      text: '在这里输入',
      x: 0.5,
      y: 0.5,
      size: 0.12,
      color: '#ffffff',
      strokeColor: '#000000',
      strokeWidth: 0.01,
      align: 'center'
    }
    setTexts((prev) => [...prev, layer])
    setSelectedTextId(layer.id)
  }

  function updateText(patch: Partial<Omit<TextLayer, 'id'>>) {
    if (!selectedTextId) return
    setTexts((prev) =>
      prev.map((layer) => (layer.id === selectedTextId ? { ...layer, ...patch } : layer))
    )
  }

  function removeText(id: string) {
    setTexts((prev) => prev.filter((layer) => layer.id !== id))
    setSelectedTextId((current) => (current === id ? null : current))
  }

  function pointFromEvent(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = event.currentTarget
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height
    }
  }

  function handlePointerDown(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = event.currentTarget

    if (tab === 'crop') {
      if (!work) return
      const point = pointFromEvent(event)
      const imageX = (point.x / canvas.width) * work.width
      const imageY = (point.y / canvas.height) * work.height
      const scale = canvas.width / work.width
      const hitRadius = 14 / scale

      let best: { name: CropHandleName; distance: number } | null = null
      for (const handle of cropHandles(crop)) {
        const distance = Math.hypot(handle.x - imageX, handle.y - imageY)
        if (distance <= hitRadius && (!best || distance < best.distance)) {
          best = { name: handle.name, distance }
        }
      }

      let name: CropHandleName
      if (best) {
        name = best.name
      } else if (
        imageX >= crop.x &&
        imageX <= crop.x + crop.w &&
        imageY >= crop.y &&
        imageY <= crop.y + crop.h
      ) {
        name = 'move'
      } else {
        return
      }

      cropDragRef.current = {
        handle: name,
        startX: imageX,
        startY: imageY,
        startCrop: crop
      }
      canvas.setPointerCapture(event.pointerId)
      return
    }

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const point = pointFromEvent(event)
    const hit = hitTestText(ctx, texts, canvas.width, canvas.height, point.x, point.y)
    if (!hit) {
      setSelectedTextId(null)
      return
    }

    const layer = texts.find((item) => item.id === hit)
    if (!layer) return

    setSelectedTextId(hit)
    dragRef.current = {
      id: hit,
      offsetX: point.x - layer.x * canvas.width,
      offsetY: point.y - layer.y * canvas.height
    }
    canvas.setPointerCapture(event.pointerId)
  }

  function handlePointerMove(event: PointerEvent<HTMLCanvasElement>) {
    const cropDrag = cropDragRef.current
    if (cropDrag && work && tab === 'crop') {
      const canvas = event.currentTarget
      const point = pointFromEvent(event)
      const imageX = (point.x / canvas.width) * work.width
      const imageY = (point.y / canvas.height) * work.height
      setCrop(
        resizeCrop(
          cropDrag.startCrop,
          cropDrag.handle,
          imageX - cropDrag.startX,
          imageY - cropDrag.startY,
          work.width,
          work.height,
          cropAspect
        )
      )
      return
    }

    const drag = dragRef.current
    if (!drag) return

    const canvas = event.currentTarget
    const point = pointFromEvent(event)
    const x = clamp((point.x - drag.offsetX) / canvas.width, 0, 1)
    const y = clamp((point.y - drag.offsetY) / canvas.height, 0, 1)

    setTexts((prev) =>
      prev.map((layer) => (layer.id === drag.id ? { ...layer, x, y } : layer))
    )
  }

  function handlePointerUp(event: PointerEvent<HTMLCanvasElement>) {
    dragRef.current = null
    cropDragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  async function handleExport() {
    if (!work || saving) return
    setSaving(true)
    setExportError(null)

    try {
      const result = await renderExport(
        work,
        { crop, texts, selectedTextId: null },
        preset
      )
      const name = `${title.trim() || asset.name}_编辑`
      const newId = await saveExport(result.blob, name)
      onSaved(newId)
    } catch (error) {
      setExportError(error instanceof Error ? error.message : '导出失败，请重试')
      setSaving(false)
    }
  }

  return (
    <div className="editor-overlay">
      <header className="editor-topbar">
        <button className="icon-button" type="button" onClick={onClose} title="关闭编辑">
          <X size={18} />
        </button>
        <input
          className="editor-title-input"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          aria-label="表情包名称"
        />
        <span className="editor-badge">
          {preset === 'wechat'
            ? '微信表情 240×240'
            : `原图 ${cropInfo.width}×${cropInfo.height}`}
        </span>
        <button
          className="primary"
          type="button"
          onClick={() => void handleExport()}
          disabled={saving || !work}
        >
          {saving ? '导出中…' : '导出'}
        </button>
      </header>

      <div className="editor-body">
        <div className="editor-stage">
          {loadError ? <div className="editor-error">{loadError}</div> : null}
          {!loadError && work ? (
            <div className="editor-canvas-wrap">
              <canvas
                ref={canvasRef}
                className={`editor-canvas ${tab === 'crop' ? 'cropping' : ''}`}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
              />
            </div>
          ) : null}
          {!loadError && !work ? <div className="hint">正在读取原图…</div> : null}
        </div>

        <aside className="editor-panel">
          <div className="editor-tabs">
            {(
              [
                { key: 'view', label: '画面' },
                { key: 'crop', label: '裁剪' },
                { key: 'text', label: '文字' },
                { key: 'export', label: '导出' }
              ] as { key: Tab; label: string }[]
            ).map((item) => (
              <button
                key={item.key}
                className={tab === item.key ? 'active' : ''}
                type="button"
                onClick={() => selectTab(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>

          {tab === 'view' && (
            <>
              <section className="editor-section">
                <h5>画面</h5>
                <div className="editor-tools">
                  <button className="editor-tool" type="button" onClick={() => rotateBy(-90)}>
                    <RotateCcw size={14} />
                    左转
                  </button>
                  <button className="editor-tool" type="button" onClick={() => rotateBy(90)}>
                    <RotateCw size={14} />
                    右转
                  </button>
                </div>
                <div className="editor-tools">
                  <button
                    className={`editor-tool ${flipH ? 'active' : ''}`}
                    type="button"
                    onClick={() => setFlipH((value) => !value)}
                  >
                    <FlipHorizontal2 size={14} />
                    水平
                  </button>
                  <button
                    className={`editor-tool ${flipV ? 'active' : ''}`}
                    type="button"
                    onClick={() => setFlipV((value) => !value)}
                  >
                    <FlipVertical2 size={14} />
                    垂直
                  </button>
                </div>
                <button className="editor-link" type="button" onClick={resetView}>
                  重置画面
                </button>
                <p className="editor-note">
                  当前裁剪 {cropInfo.width}×{cropInfo.height}。旋转或翻转会重置裁剪。
                </p>
              </section>

              <section className="editor-section">
                <h5>裁剪</h5>
                <button className="editor-add" type="button" onClick={() => selectTab('crop')}>
                  打开裁剪框
                </button>
                <p className="editor-note">
                  拖动四边或四角调整大小，框内拖动可移动；也可以直接输入像素尺寸。
                </p>
              </section>
            </>
          )}

          {tab === 'crop' && (
            <section className="editor-section">
              <h5>裁剪</h5>
              <div className="editor-options">
                {ASPECT_OPTIONS.map((option) => (
                  <button
                    key={option.mode}
                    className={aspectMode === option.mode ? 'active' : ''}
                    type="button"
                    onClick={() => chooseAspect(option.mode)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <div className="crop-size-row">
                <label>
                  宽
                  <input
                    type="number"
                    min={16}
                    value={cropWInput}
                    onChange={(event) => setCropWInput(event.target.value)}
                    onBlur={() => applyCropSize('w')}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        applyCropSize('w')
                      }
                    }}
                  />
                  px
                </label>
                <span>×</span>
                <label>
                  高
                  <input
                    type="number"
                    min={16}
                    value={cropHInput}
                    onChange={(event) => setCropHInput(event.target.value)}
                    onBlur={() => applyCropSize('h')}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        applyCropSize('h')
                      }
                    }}
                  />
                  px
                </label>
              </div>
              <p className="editor-note">
                拖动四边或四角调整大小，框内拖动可移动。按比例时拖动会自动保持比例。
              </p>
              <div className="editor-tools">
                <button className="editor-tool" type="button" onClick={resetCrop}>
                  重置
                </button>
                <button className="editor-tool" type="button" onClick={cancelCrop}>
                  取消
                </button>
                <button
                  className="editor-tool active"
                  type="button"
                  onClick={() => setTab('view')}
                >
                  完成
                </button>
              </div>
            </section>
          )}

          {tab === 'text' && (
            <section className="editor-section">
              <h5>文字</h5>
              <button className="editor-add" type="button" onClick={addText}>
                <Plus size={14} />
                添加文字
              </button>

              {texts.length > 0 && (
                <div className="text-layer-list">
                  {texts.map((layer) => (
                    <div
                      className={`text-layer ${selectedTextId === layer.id ? 'active' : ''}`}
                      key={layer.id}
                    >
                      <button
                        className="text-layer-main"
                        type="button"
                        onClick={() => setSelectedTextId(layer.id)}
                      >
                        <Type size={12} />
                        <span>{layer.text || '空文字'}</span>
                      </button>
                      <button
                        className="text-layer-del"
                        type="button"
                        onClick={() => removeText(layer.id)}
                        title="删除这段文字"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {selectedText ? (
                <>
                  <textarea
                    className="note-input"
                    value={selectedText.text}
                    onChange={(event) => updateText({ text: event.target.value })}
                    rows={3}
                    placeholder="输入文字，支持换行"
                  />
                  <label className="editor-slider">
                    <span>
                      字号 <b>{Math.round(selectedText.size * 100)}%</b>
                    </span>
                    <input
                      type="range"
                      min={0.04}
                      max={0.3}
                      step={0.005}
                      value={selectedText.size}
                      onChange={(event) => updateText({ size: Number(event.target.value) })}
                    />
                  </label>
                  <label className="editor-slider">
                    <span>
                      描边 <b>{(selectedText.strokeWidth * 100).toFixed(1)}%</b>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={0.03}
                      step={0.002}
                      value={selectedText.strokeWidth}
                      onChange={(event) =>
                        updateText({ strokeWidth: Number(event.target.value) })
                      }
                    />
                  </label>
                  <div className="editor-colors">
                    <label>
                      文字
                      <input
                        type="color"
                        value={selectedText.color}
                        onChange={(event) => updateText({ color: event.target.value })}
                      />
                    </label>
                    <label>
                      描边
                      <input
                        type="color"
                        value={selectedText.strokeColor}
                        onChange={(event) => updateText({ strokeColor: event.target.value })}
                      />
                    </label>
                  </div>
                  <div className="editor-options">
                    {(['left', 'center', 'right'] as TextAlign[]).map((align) => (
                      <button
                        key={align}
                        className={selectedText.align === align ? 'active' : ''}
                        type="button"
                        onClick={() => updateText({ align })}
                      >
                        {align === 'left' ? '左' : align === 'center' ? '中' : '右'}
                      </button>
                    ))}
                  </div>
                  <div className="editor-presets">
                    {TEXT_PRESETS.map((item) => (
                      <button
                        key={item.name}
                        type="button"
                        onClick={() =>
                          updateText({
                            color: item.color,
                            strokeColor: item.strokeColor,
                            strokeWidth: item.strokeWidth
                          })
                        }
                      >
                        {item.name}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <p className="editor-note">
                  添加一段文字后，可在画布上拖动，也可以在这里改字号和描边。
                </p>
              )}
            </section>
          )}

          {tab === 'export' && (
            <section className="editor-section">
              <h5>导出</h5>
              <div className="editor-options">
                <button
                  className={preset === 'wechat' ? 'active' : ''}
                  type="button"
                  onClick={() => choosePreset('wechat')}
                >
                  微信表情
                </button>
                <button
                  className={preset === 'original' ? 'active' : ''}
                  type="button"
                  onClick={() => choosePreset('original')}
                >
                  原图尺寸
                </button>
              </div>
              <p className="editor-note">
                {preset === 'wechat'
                  ? '1:1 · 240×240 · 不超过 500KB。超限时会自动转 JPEG，透明背景会丢失。'
                  : `保持当前裁剪 ${cropInfo.width}×${cropInfo.height} · PNG`}
              </p>
              {exportError && <div className="editor-error">{exportError}</div>}
              <button
                className="editor-save"
                type="button"
                onClick={() => void handleExport()}
                disabled={saving || !work}
              >
                {saving ? '导出中…' : '导出为新表情包'}
              </button>
            </section>
          )}
        </aside>
      </div>
    </div>
  )
}
