import { useEffect, useMemo, useState } from 'react'
import { Layers, X } from 'lucide-react'
import { getOriginal } from '../lib/db'
import {
  buildWorkingCanvasFromSource,
  DEFAULT_FONT_FAMILY,
  renderExport,
  type EditorRenderState,
  type ExportPreset,
  type TextLayer
} from '../lib/editor'
import { useLibrary } from '../lib/library'
import { readTextTemplates, type TextTemplateLayer } from '../lib/templates'
import type { Asset } from '../lib/types'

type Props = {
  ids: string[]
  onClose: () => void
  onCreated: (id: string) => void
}

type StyleOption = {
  id: string
  label: string
  layer: TextTemplateLayer
}

const MAX_PHRASES = 20
const MAX_RESULTS = 40

const BUILTIN_STYLES: StyleOption[] = [
  {
    id: 'builtin:bottom-white',
    label: '白字黑边 · 底部',
    layer: {
      kind: 'text',
      text: '',
      x: 0.5,
      y: 0.8,
      size: 0.11,
      color: '#ffffff',
      strokeColor: '#000000',
      strokeWidth: 0.01,
      align: 'center',
      fontFamily: DEFAULT_FONT_FAMILY,
      lineHeight: 1.2,
      background: '',
      wrapWidth: 0.86,
      rotation: 0
    }
  },
  {
    id: 'builtin:top-white',
    label: '白字黑边 · 顶部',
    layer: {
      kind: 'text',
      text: '',
      x: 0.5,
      y: 0.18,
      size: 0.09,
      color: '#ffffff',
      strokeColor: '#000000',
      strokeWidth: 0.008,
      align: 'center',
      fontFamily: DEFAULT_FONT_FAMILY,
      lineHeight: 1.2,
      background: '',
      wrapWidth: 0.9,
      rotation: 0
    }
  },
  {
    id: 'builtin:center-large',
    label: '大字居中',
    layer: {
      kind: 'text',
      text: '',
      x: 0.5,
      y: 0.5,
      size: 0.16,
      color: '#ffffff',
      strokeColor: '#000000',
      strokeWidth: 0.012,
      align: 'center',
      fontFamily: DEFAULT_FONT_FAMILY,
      lineHeight: 1.2,
      background: '',
      wrapWidth: 0.8,
      rotation: 0
    }
  },
  {
    id: 'builtin:bottom-yellow',
    label: '黄字黑边 · 底部',
    layer: {
      kind: 'text',
      text: '',
      x: 0.5,
      y: 0.8,
      size: 0.11,
      color: '#ffd54a',
      strokeColor: '#1a1a1a',
      strokeWidth: 0.012,
      align: 'center',
      fontFamily: DEFAULT_FONT_FAMILY,
      lineHeight: 1.2,
      background: '',
      wrapWidth: 0.86,
      rotation: 0
    }
  }
]

function sanitizeName(value: string): string {
  return value
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 20)
}

function phraseList(raw: string): string[] {
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
}

export default function EmojiSetDialog({ ids, onClose, onCreated }: Props) {
  const assets = useLibrary((state) => state.assets)
  const saveExport = useLibrary((state) => state.saveExport)
  const notify = useLibrary((state) => state.notify)

  const bases = useMemo(
    () =>
      ids
        .map((id) => assets.find((asset) => asset.id === id))
        .filter((asset): asset is Asset => Boolean(asset)),
    // 打开时按选择顺序取一次快照
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )

  const styles = useMemo<StyleOption[]>(() => {
    const saved = readTextTemplates().map((template) => ({
      id: `template:${template.id}`,
      label: `模板 · ${template.name}`,
      layer: template.layer
    }))
    return [...BUILTIN_STYLES, ...saved]
  }, [])

  const [phrasesInput, setPhrasesInput] = useState('')
  const [styleId, setStyleId] = useState(BUILTIN_STYLES[0].id)
  const [preset, setPreset] = useState<ExportPreset>('original')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [error, setError] = useState('')
  const [createdId, setCreatedId] = useState<string | null>(null)

  const allPhrases = phraseList(phrasesInput)
  const phrases = allPhrases.slice(0, MAX_PHRASES)
  const tooManyPhrases = allPhrases.length > MAX_PHRASES
  const total = bases.length * phrases.length
  const selectedStyle = styles.find((style) => style.id === styleId) ?? styles[0]

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [busy, onClose])

  async function create(): Promise<void> {
    if (busy || createdId) return
    if (phrases.length === 0) {
      setError('先写至少一条文案，每行一条')
      return
    }
    if (tooManyPhrases) {
      setError(`一次最多 ${MAX_PHRASES} 条文案，请删掉多余的文案`)
      return
    }
    if (total > MAX_RESULTS) {
      setError(`一次最多生成 ${MAX_RESULTS} 张，请减少底图或文案数量`)
      return
    }

    setBusy(true)
    setError('')
    setProgress({ done: 0, total })
    let done = 0
    let firstId: string | null = null

    try {
      for (const asset of bases) {
        const original = await getOriginal(asset.id)
        if (!original) throw new Error(`找不到「${asset.name}」的原图`)
        const bitmap = await createImageBitmap(original)
        const work = buildWorkingCanvasFromSource(
          bitmap,
          bitmap.width,
          bitmap.height,
          0,
          false,
          false
        )
        bitmap.close()

        const stem = asset.name.replace(/\.([a-z0-9]+)$/i, '').slice(0, 36) || '表情'
        for (const phrase of phrases) {
          const layer: TextLayer = {
            ...selectedStyle.layer,
            id: crypto.randomUUID(),
            text: phrase,
            visible: true,
            locked: false
          }
          const state: EditorRenderState = {
            crop: { x: 0, y: 0, w: work.width, h: work.height },
            layers: [layer],
            mosaic: { strokes: [], blockSize: 8 },
            selectedLayerId: null,
            rotation: 0,
            flipH: false,
            flipV: false
          }
          const result = await renderExport(work, state, preset)
          const suffix = sanitizeName(phrase) || `文案${done + 1}`
          const ext = result.format === 'jpeg' ? 'jpg' : 'png'
          const id = await saveExport(result.blob, `${stem}_${suffix}.${ext}`)
          if (!firstId) firstId = id
          done += 1
          setProgress({ done, total })
        }
      }

      notify(`已生成 ${done} 张表情套图`)
      setCreatedId(firstId)
      if (firstId) onCreated(firstId)
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : '生成套图失败')
      setBusy(false)
    }
  }

  return (
    <div
      className="settings-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose()
      }}
    >
      <div className="settings-panel set-maker-panel">
        <div className="settings-head">
          <div>
            <h2>制作表情套图</h2>
            <p>{bases.length} 张底图 · 每行一条文案，批量套用同一种文字样式</p>
          </div>
          <button
            className="icon-button"
            type="button"
            onClick={onClose}
            disabled={busy}
            title="关闭"
          >
            <X size={16} />
          </button>
        </div>

        <section className="settings-section">
          <h5>文案</h5>
          <textarea
            className="set-maker-phrases"
            value={phrasesInput}
            onChange={(event) => setPhrasesInput(event.target.value)}
            placeholder={'每行一条，例如：\n无语\n震惊\n笑死'}
            rows={5}
            disabled={busy}
          />
          <p className="settings-note">
            已填 {allPhrases.length} 条（最多 {MAX_PHRASES} 条）；可与多张底图组合，一次最多生成{' '}
            {MAX_RESULTS} 张。动图底图只取第一帧，输出为静图。
          </p>
          {tooManyPhrases && <p className="editor-error">超过 {MAX_PHRASES} 条，多出的文案不会生成</p>}
        </section>

        <section className="settings-section">
          <h5>文字样式</h5>
          <label className="batch-field">
            样式
            <select
              className="batch-select set-maker-style"
              value={selectedStyle.id}
              onChange={(event) => setStyleId(event.target.value)}
              disabled={busy}
            >
              {styles.map((style) => (
                <option key={style.id} value={style.id}>
                  {style.label}
                </option>
              ))}
            </select>
          </label>
          <p className="settings-note">
            内置几种常用位置与配色；也可以在编辑器里把喜欢的文字存成模板，这里会直接出现。
          </p>
        </section>

        <section className="settings-section">
          <h5>输出</h5>
          <div className="new-canvas-chips">
            <button
              className={`new-canvas-chip ${preset === 'original' ? 'active' : ''}`}
              type="button"
              onClick={() => setPreset('original')}
              disabled={busy}
            >
              原图尺寸
            </button>
            <button
              className={`new-canvas-chip ${preset === 'wechat' ? 'active' : ''}`}
              type="button"
              onClick={() => setPreset('wechat')}
              disabled={busy}
            >
              微信 240×240
            </button>
          </div>
          <p className="settings-note">
            将生成 {total} 张：{bases.length} 张底图 × {phrases.length} 条文案。结果作为新资产入库，原图保留。
          </p>
          {total > MAX_RESULTS && (
            <p className="editor-error">超过一次生成上限，请减少底图或文案数量</p>
          )}
          {busy && (
            <div className="pixel-studio-progress-bar set-maker-progress">
              <i style={{ width: `${total > 0 ? (progress.done / total) * 100 : 0}%` }} />
            </div>
          )}
          {error && <p className="editor-error">{error}</p>}
        </section>

        <div className="new-canvas-actions">
          <button className="settings-btn" type="button" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button
            className="primary"
            type="button"
            onClick={() => void create()}
            disabled={
              busy || phrases.length === 0 || tooManyPhrases || total > MAX_RESULTS
            }
          >
            <Layers size={14} />
            {busy ? `生成中 ${progress.done}/${progress.total}` : `生成 ${total} 张套图`}
          </button>
        </div>
      </div>
    </div>
  )
}
