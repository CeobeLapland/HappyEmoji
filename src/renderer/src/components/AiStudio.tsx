import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import { Check, Loader2, Pencil, RefreshCw, Save, Sparkles, Upload, Wand2, X } from 'lucide-react'
import { readCloudSession } from '../lib/cloud'
import {
  blobToReferenceDataUrl,
  dataUrlToBlob,
  editAiImages,
  fetchAiStatus,
  generateAiImages,
  type AiStatus
} from '../lib/ai'
import {
  AI_DEFAULT_NEGATIVE,
  AI_EDIT_PRESETS,
  AI_MOODS,
  AI_STYLES,
  aiStyleLabel,
  composeAiPrompt
} from '../lib/aiPresets'
import { addAiCard, readAiCards, removeAiCard, type AiCharacterCard } from '../lib/aiCards'
import { processAiImage, type AiOutline } from '../lib/aiPost'
import { useLibrary } from '../lib/library'

type Props = {
  onClose: () => void
  onOpenProfile: () => void
  onOpenEditor: (id: string) => void
  embedded?: boolean
}

type Preview = { blob: Blob; url: string }

type BatchMeta = {
  model: string
  provider: string
  seed: number
  durationMs: number
}

type SizeChoice = 'auto' | '512' | '768' | '1024'

type Mode = 't2i' | 'edit'

type RefImage = { id: string; blob: Blob; url: string; name: string }

const MAX_REF_IMAGES = 2

function aiFileName(text: string, label: string, index: number): string {
  const clean = text.replace(/[\\/:*?"<>|\s]+/g, '').slice(0, 12)
  return `AI_${clean || label}_${index + 1}.png`
}

export default function AiStudio({ onClose, onOpenProfile, onOpenEditor, embedded = false }: Props) {
  const saveExport = useLibrary((state) => state.saveExport)
  const addTag = useLibrary((state) => state.addTag)
  const notify = useLibrary((state) => state.notify)
  const session = useMemo(() => readCloudSession(), [])

  const [status, setStatus] = useState<AiStatus | null>(null)
  const [statusLoading, setStatusLoading] = useState(false)
  const [statusError, setStatusError] = useState('')

  const [mode, setMode] = useState<Mode>('t2i')
  const [prompt, setPrompt] = useState('')
  const [styleId, setStyleId] = useState('auto')
  const [count, setCount] = useState(4)
  const [editCount, setEditCount] = useState(1)
  const [sizeChoice, setSizeChoice] = useState<SizeChoice>('auto')
  const [seedInput, setSeedInput] = useState('')
  const [negative, setNegative] = useState('')

  const [removeBackground, setRemoveBackground] = useState(true)
  const [outline, setOutline] = useState<AiOutline>('white')
  const [outputSize, setOutputSize] = useState<240 | 512>(512)

  const [refImages, setRefImages] = useState<RefImage[]>([])
  const [cards, setCards] = useState<AiCharacterCard[]>(() => readAiCards())

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState('')
  const [meta, setMeta] = useState<BatchMeta | null>(null)
  const [rawBlobs, setRawBlobs] = useState<Blob[]>([])
  const [previews, setPreviews] = useState<Preview[]>([])
  const [processing, setProcessing] = useState(false)
  const [savedIds, setSavedIds] = useState<Record<number, string>>({})
  const [savingIndex, setSavingIndex] = useState<number | null>(null)

  const abortRef = useRef<AbortController | null>(null)
  const processToken = useRef(0)
  const refInputRef = useRef<HTMLInputElement>(null)
  const refImagesRef = useRef<RefImage[]>([])

  async function loadStatus(): Promise<void> {
    if (!session) return
    setStatusLoading(true)
    setStatusError('')
    try {
      setStatus(await fetchAiStatus(session))
    } catch (loadError) {
      setStatusError(loadError instanceof Error ? loadError.message : '读取 AI 服务状态失败')
    } finally {
      setStatusLoading(false)
    }
  }

  useEffect(() => {
    void loadStatus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [busy, onClose])

  useEffect(() => {
    refImagesRef.current = refImages
  }, [refImages])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      for (const item of refImagesRef.current) URL.revokeObjectURL(item.url)
    }
  }, [])

  // 原始图或后处理选项变化时重新生成预览（去白底 / 描边 / 输出尺寸）
  useEffect(() => {
    if (rawBlobs.length === 0) {
      setPreviews([])
      setProcessing(false)
      return
    }
    const token = ++processToken.current
    let cancelled = false
    const createdUrls: string[] = []
    setPreviews([])
    setProcessing(true)
    void (async () => {
      try {
        const results: Blob[] = []
        for (const blob of rawBlobs) {
          const processed = await processAiImage(blob, { removeBackground, outline, outputSize })
          if (cancelled) break
          results.push(processed)
        }
        if (cancelled || token !== processToken.current) return
        const next = results.map((blob) => {
          const url = URL.createObjectURL(blob)
          createdUrls.push(url)
          return { blob, url }
        })
        setPreviews(next)
      } catch (processError) {
        if (!cancelled) {
          setError(processError instanceof Error ? processError.message : '后处理失败')
        }
      } finally {
        if (!cancelled && token === processToken.current) setProcessing(false)
      }
    })()
    return () => {
      cancelled = true
      for (const url of createdUrls) URL.revokeObjectURL(url)
    }
  }, [rawBlobs, removeBackground, outline, outputSize])

  function clearResults(): void {
    setError('')
    setProgress('')
    setMeta(null)
    setSavedIds({})
    setRawBlobs([])
    setPreviews([])
  }

  function switchMode(next: Mode): void {
    if (busy || next === mode) return
    if (next === 'edit' && status?.capabilities.edit === false) return
    setMode(next)
    clearResults()
  }

  function applyMood(moodPrompt: string): void {
    setPrompt((previous) => {
      let next: string
      if (mode === 'edit') {
        next = previous.trim()
          ? `${previous.trim()}, ${moodPrompt}`
          : `Change the facial expression to ${moodPrompt}, keep the character design, pose and style unchanged`
      } else {
        next = previous.trim() ? `${previous.trim()}, ${moodPrompt}` : moodPrompt
      }
      return next.slice(0, status?.limits.maxPrompt ?? 1000)
    })
  }

  function applyEditPreset(presetPrompt: string): void {
    setPrompt((previous) => {
      const next = previous.trim() ? `${previous.trim()}. ${presetPrompt}` : presetPrompt
      return next.slice(0, status?.limits.maxPrompt ?? 1000)
    })
  }

  function addRefFiles(files: FileList | File[]): void {
    const list = Array.from(files).filter((file) => file.type.startsWith('image/'))
    if (list.length === 0) {
      setError('请选择 PNG / JPG / WebP 图片')
      return
    }
    const remaining = MAX_REF_IMAGES - refImages.length
    if (remaining <= 0) {
      setError(`最多放 ${MAX_REF_IMAGES} 张参考图（图1 底图/模板，图2 角色）`)
      return
    }
    const accepted = list.slice(0, remaining)
    const next = accepted.map((file) => ({
      id: crypto.randomUUID(),
      blob: file,
      url: URL.createObjectURL(file),
      name: file.name
    }))
    setRefImages((previous) => [...previous, ...next])
    setError(list.length > remaining ? `最多放 ${MAX_REF_IMAGES} 张参考图，多出来的已忽略` : '')
  }

  function handleRefInput(event: ChangeEvent<HTMLInputElement>): void {
    if (event.target.files) addRefFiles(event.target.files)
    event.target.value = ''
  }

  function handleRefDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault()
    if (busy) return
    if (event.dataTransfer.files?.length) addRefFiles(event.dataTransfer.files)
  }

  function removeRef(id: string): void {
    setRefImages((previous) => {
      const target = previous.find((item) => item.id === id)
      if (target) URL.revokeObjectURL(target.url)
      return previous.filter((item) => item.id !== id)
    })
  }

  function applyCard(card: AiCharacterCard): void {
    if (busy) return
    try {
      const blob = dataUrlToBlob(card.image)
      for (const item of refImages) URL.revokeObjectURL(item.url)
      setMode('edit')
      setRefImages([
        {
          id: crypto.randomUUID(),
          blob,
          url: URL.createObjectURL(blob),
          name: card.name
        }
      ])
      setPrompt(card.prompt)
      setSeedInput(card.seed)
      clearResults()
    } catch {
      setError('角色卡图片读取失败，请删除后重新保存')
    }
  }

  async function handleSaveCard(): Promise<void> {
    const ref = refImages[0]
    if (!ref) return
    try {
      const image = await blobToReferenceDataUrl(ref.blob, 512)
      const name = (prompt.trim() || '角色卡').slice(0, 12)
      setCards(addAiCard({ name, image, prompt: prompt.trim(), seed: seedInput.trim() }))
      notify('已把图1存为角色卡')
    } catch {
      setError('保存角色卡失败')
    }
  }

  async function handleGenerate(): Promise<void> {
    if (!session || busy) return
    const text = prompt.trim()
    if (!text) {
      setError(mode === 'edit' ? '先写一句修改指令，比如「把表情改成震惊」' : '先写一句表情描述，比如「无语的猫猫」')
      return
    }
    if (mode === 'edit' && refImages.length === 0) {
      setError('先添加一张参考图（也可以点上面的角色卡）')
      return
    }
    let seedValue: number | undefined
    if (seedInput.trim()) {
      const parsed = Number(seedInput.trim())
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 2147483647) {
        setError('种子需要是 0–2147483647 的整数')
        return
      }
      seedValue = parsed
    }

    const targetCount = mode === 'edit' ? editCount : count
    setError('')
    setSavedIds({})
    setMeta(null)
    setRawBlobs([])
    setPreviews([])
    setBusy(true)
    setProgress(mode === 'edit' ? `正在改图（${targetCount} 张）…` : `正在生成 ${targetCount} 张候选…`)
    const controller = new AbortController()
    abortRef.current = controller
    try {
      const result =
        mode === 'edit'
          ? await editAiImages(
              session,
              {
                prompt: text,
                negative: negative.trim() || AI_DEFAULT_NEGATIVE,
                count: targetCount,
                size: sizeChoice === 'auto' ? undefined : Number(sizeChoice),
                seed: seedValue,
                images: await Promise.all(
                  refImages.map((item) => blobToReferenceDataUrl(item.blob))
                )
              },
              controller.signal
            )
          : await generateAiImages(
              session,
              {
                prompt: composeAiPrompt(text, styleId),
                negative: negative.trim() || AI_DEFAULT_NEGATIVE,
                count,
                size: sizeChoice === 'auto' ? undefined : Number(sizeChoice),
                seed: seedValue
              },
              controller.signal
            )
      setRawBlobs(result.blobs)
      setMeta({
        model: result.model,
        provider: result.provider,
        seed: result.seed,
        durationMs: result.durationMs
      })
      setProgress(
        mode === 'edit'
          ? `已生成 ${result.blobs.length} 张改图`
          : `已生成 ${result.blobs.length} 张`
      )
    } catch (generateError) {
      const message = generateError instanceof Error ? generateError.message : '生成失败'
      if (message === '已取消生成') {
        setProgress('已取消生成')
      } else {
        setError(message)
        setProgress('')
      }
    } finally {
      abortRef.current = null
      setBusy(false)
    }
  }

  async function saveCandidate(index: number): Promise<string | null> {
    const preview = previews[index]
    if (!preview) return null
    if (savedIds[index]) return savedIds[index]
    const id = await saveExport(
      preview.blob,
      aiFileName(prompt.trim(), mode === 'edit' ? '改图' : aiStyleLabel(styleId), index)
    )
    await addTag(id, 'AI')
    setSavedIds((previous) => ({ ...previous, [index]: id }))
    return id
  }

  async function handleSaveOne(index: number): Promise<void> {
    if (savingIndex !== null) return
    setError('')
    setSavingIndex(index)
    try {
      await saveCandidate(index)
      notify('已存入图库并打上「AI」标签')
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '保存失败')
    } finally {
      setSavingIndex(null)
    }
  }

  async function handleSaveAll(): Promise<void> {
    if (savingIndex !== null || previews.length === 0) return
    setError('')
    setSavingIndex(-1)
    try {
      let saved = 0
      for (let index = 0; index < previews.length; index += 1) {
        if (savedIds[index]) continue
        await saveCandidate(index)
        saved += 1
      }
      notify(saved > 0 ? `已入库 ${saved} 张 AI 表情` : '这些候选已经入库过了')
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '保存失败')
    } finally {
      setSavingIndex(null)
    }
  }

  async function handleEdit(index: number): Promise<void> {
    if (savingIndex !== null) return
    setError('')
    setSavingIndex(index)
    try {
      const id = await saveCandidate(index)
      if (id) onOpenEditor(id)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '保存失败')
    } finally {
      setSavingIndex(null)
    }
  }

  const canGenerate = Boolean(
    session &&
      status &&
      prompt.trim() &&
      !busy &&
      status.online !== false &&
      (mode === 't2i' || refImages.length > 0)
  )
  const currentCount = mode === 'edit' ? editCount : count
  const maxPrompt = status?.limits.maxPrompt ?? 1000

  return (
    <div
      className={embedded ? 'page-embed' : 'settings-overlay'}
      onMouseDown={
        embedded
          ? undefined
          : (event) => {
              if (event.target === event.currentTarget && !busy) onClose()
            }
      }
    >
      <div className="settings-panel ai-studio-panel">
        <div className="settings-head">
          <div>
            <h2>AI 表情工坊</h2>
            <p>描述一句生成新表情，或上传参考图用一句话改图；自动去白底、裁边、描边后入库。</p>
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

        {!session ? (
          <div className="ai-studio-empty">
            <Sparkles size={26} />
            <strong>先在「我的」登录云端账号</strong>
            <span>AI 工坊由服务端代理生成（本地 ComfyUI 或云端 API），需要一个登录账号。</span>
            <button className="primary" type="button" onClick={onOpenProfile}>
              去登录
            </button>
          </div>
        ) : statusError ? (
          <div className="ai-studio-empty">
            <strong>读取 AI 服务状态失败</strong>
            <span>{statusError}</span>
            <div className="ai-studio-empty-actions">
              <button className="filter-btn" type="button" onClick={() => void loadStatus()}>
                <RefreshCw size={13} />
                重试
              </button>
              <button className="filter-btn" type="button" onClick={onOpenProfile}>
                去「我的」检查账号
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="ai-studio-status">
              {statusLoading ? (
                <span>正在检测 AI 服务…</span>
              ) : status ? (
                <>
                  <span className={`ai-badge ${status.provider === 'mock' ? 'mock' : ''}`}>
                    {status.label}
                  </span>
                  <span className="ai-model">{status.model}</span>
                  {status.online === true && <span className="ai-online">已连接</span>}
                  {status.online === false && (
                    <span className="ai-offline">
                      {status.detail || '本地模型未连接'}
                      <button type="button" onClick={() => void loadStatus()}>
                        重新检测
                      </button>
                    </span>
                  )}
                  <span className="ai-limit">每小时最多 {status.limits.rateLimitPerHour} 次</span>
                </>
              ) : null}
            </div>

            <div className="ai-mode-tabs" role="tablist">
              <button
                className={mode === 't2i' ? 'active' : ''}
                type="button"
                disabled={busy}
                onClick={() => switchMode('t2i')}
              >
                文生表情
              </button>
              <button
                className={mode === 'edit' ? 'active' : ''}
                type="button"
                disabled={busy || status?.capabilities.edit === false}
                title={
                  status?.capabilities.edit === false
                    ? '服务端未配置参考图编辑工作流'
                    : '上传参考图，用一句话改表情 / 换风格 / 换角色'
                }
                onClick={() => switchMode('edit')}
              >
                参考图改图
              </button>
              {status && status.capabilities.edit === false && (
                <span className="ai-mode-hint">当前服务未配置参考图编辑工作流</span>
              )}
            </div>

            {mode === 'edit' && (
              <section className="settings-section">
                <div className="ai-result-head">
                  <h5>参考图（最多 2 张：图1 底图/模板，图2 角色）</h5>
                  <button
                    className="filter-btn"
                    type="button"
                    disabled={busy || refImages.length >= MAX_REF_IMAGES}
                    onClick={() => refInputRef.current?.click()}
                  >
                    <Upload size={13} />
                    添加参考图
                  </button>
                </div>
                <input
                  ref={refInputRef}
                  className="ai-hidden-input"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/*"
                  multiple
                  hidden
                  style={{ display: 'none' }}
                  onChange={handleRefInput}
                />
                {refImages.length > 0 ? (
                  <div className="ai-ref-row">
                    {refImages.map((item, index) => (
                      <div className="ai-ref-item" key={item.id}>
                        <div className="ai-ref-thumb">
                          <img src={item.url} alt={item.name} />
                        </div>
                        <span className="ai-ref-label" title={item.name}>
                          图{index + 1} · {item.name}
                        </span>
                        <button
                          className="ai-ref-remove"
                          type="button"
                          disabled={busy}
                          title="移除参考图"
                          onClick={() => removeRef(item.id)}
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div
                    className="ai-ref-empty"
                    role="button"
                    tabIndex={0}
                    onClick={() => refInputRef.current?.click()}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        refInputRef.current?.click()
                      }
                    }}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={handleRefDrop}
                  >
                    <Upload size={20} />
                    <span>点这里选参考图，或拖一张图片进来（PNG / JPG / WebP）</span>
                  </div>
                )}
                {cards.length > 0 && (
                  <div className="ai-cards">
                    <span>角色卡：</span>
                    {cards.map((card) => (
                      <span className="ai-card-chip" key={card.id}>
                        <button
                          type="button"
                          className="ai-card-load"
                          disabled={busy}
                          title={card.prompt || card.name}
                          onClick={() => applyCard(card)}
                        >
                          <img src={card.image} alt={card.name} />
                          <span>{card.name}</span>
                        </button>
                        <button
                          type="button"
                          className="ai-card-del"
                          disabled={busy}
                          title="删除角色卡"
                          onClick={() => setCards(removeAiCard(card.id))}
                        >
                          <X size={10} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                {refImages.length > 0 && (
                  <button
                    className="filter-btn ai-save-card"
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSaveCard()}
                  >
                    <Save size={13} />
                    把图1存为角色卡
                  </button>
                )}
              </section>
            )}

            <section className="settings-section">
              <h5>{mode === 'edit' ? '修改指令' : '描述'}</h5>
              <textarea
                className="ai-prompt"
                rows={3}
                maxLength={maxPrompt}
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder={
                  mode === 'edit'
                    ? '例如：把表情改成震惊，保持角色和画风不变；或「把图1的角色换成图2的角色，保留构图」'
                    : '例如：一只无语的猫猫，翻白眼；本地 Qwen 模型中文直接写就行，也可以点下面的情绪快捷词'
                }
                disabled={busy}
              />
              <div className="ai-moods">
                <span>{mode === 'edit' ? '情绪改图：' : '情绪快捷：'}</span>
                {AI_MOODS.map((mood) => (
                  <button
                    key={mood.label}
                    className="new-canvas-chip"
                    type="button"
                    disabled={busy}
                    title={mood.prompt}
                    onClick={() => applyMood(mood.prompt)}
                  >
                    {mood.label}
                  </button>
                ))}
              </div>
              {mode === 'edit' && (
                <div className="ai-moods">
                  <span>常用指令：</span>
                  {AI_EDIT_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      className="new-canvas-chip"
                      type="button"
                      disabled={busy}
                      title={preset.prompt}
                      onClick={() => applyEditPreset(preset.prompt)}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              )}
              {mode === 't2i' && (
                <div className="ai-style-row">
                  <span>风格：</span>
                  <div className="new-canvas-chips">
                    {AI_STYLES.map((style) => (
                      <button
                        key={style.id}
                        className={`new-canvas-chip ${styleId === style.id ? 'active' : ''}`}
                        type="button"
                        disabled={busy}
                        title={style.prompt || '不追加风格词'}
                        onClick={() => setStyleId(style.id)}
                      >
                        {style.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>

            <section className="settings-section">
              <h5>生成与后处理</h5>
              <div className="ai-options-row">
                <label className="batch-field">
                  张数
                  <select
                    value={currentCount}
                    onChange={(event) => {
                      const value = Number(event.target.value)
                      if (mode === 'edit') setEditCount(value)
                      else setCount(value)
                    }}
                    disabled={busy}
                  >
                    <option value={1}>1 张</option>
                    <option value={2}>2 张</option>
                    <option value={4}>4 张</option>
                  </select>
                </label>
                <label className="batch-field">
                  生成尺寸
                  <select
                    value={sizeChoice}
                    onChange={(event) => setSizeChoice(event.target.value as SizeChoice)}
                    disabled={busy}
                  >
                    <option value="auto">自动</option>
                    <option value="512">512</option>
                    <option value="768">768</option>
                    <option value="1024">1024</option>
                  </select>
                </label>
                <label className="batch-field">
                  种子
                  <input
                    type="number"
                    min={0}
                    step={1}
                    className="ai-seed-input"
                    placeholder="随机"
                    value={seedInput}
                    onChange={(event) => setSeedInput(event.target.value)}
                    disabled={busy}
                    title="固定种子后同样指令更容易得到一致的角色；留空随机"
                  />
                </label>
                <label className="video-gif-check">
                  <input
                    type="checkbox"
                    checked={removeBackground}
                    onChange={(event) => setRemoveBackground(event.target.checked)}
                    disabled={busy}
                  />
                  自动去白底
                </label>
                {removeBackground && (
                  <label className="batch-field">
                    描边
                    <select
                      value={outline}
                      onChange={(event) => setOutline(event.target.value as AiOutline)}
                      disabled={busy}
                    >
                      <option value="white">白边</option>
                      <option value="black">黑边</option>
                      <option value="none">无</option>
                    </select>
                  </label>
                )}
                <label className="batch-field">
                  输出
                  <select
                    value={outputSize}
                    onChange={(event) => setOutputSize(Number(event.target.value) as 240 | 512)}
                    disabled={busy}
                  >
                    <option value={512}>512×512</option>
                    <option value={240}>240 微信</option>
                  </select>
                </label>
              </div>
              {mode === 't2i' && (
                <input
                  className="ai-negative"
                  value={negative}
                  onChange={(event) => setNegative(event.target.value)}
                  maxLength={500}
                  placeholder={`负面词（可选，留空用默认：${AI_DEFAULT_NEGATIVE.slice(0, 36)}…）`}
                  disabled={busy}
                />
              )}
            </section>

            <div className="ai-studio-actions">
              {busy && (
                <button
                  className="filter-btn"
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                >
                  取消生成
                </button>
              )}
              <button
                className="primary"
                type="button"
                onClick={() => void handleGenerate()}
                disabled={!canGenerate}
              >
                {busy ? (
                  <>
                    <Loader2 size={14} className="ai-spin" />
                    {progress || '生成中…'}
                  </>
                ) : (
                  <>
                    <Wand2 size={14} />
                    {mode === 'edit'
                      ? rawBlobs.length > 0
                        ? '再改一组'
                        : '开始改图'
                      : rawBlobs.length > 0
                        ? '再生成一组'
                        : '生成表情'}
                  </>
                )}
              </button>
            </div>

            {error && <div className="ai-error">{error}</div>}

            {(busy || previews.length > 0 || processing) && (
              <section className="settings-section ai-result-section">
                <div className="ai-result-head">
                  <h5>{mode === 'edit' ? '改图候选' : '候选'}</h5>
                  {previews.length > 0 && !busy && (
                    <button
                      className="filter-btn"
                      type="button"
                      disabled={savingIndex !== null || processing}
                      onClick={() => void handleSaveAll()}
                    >
                      <Save size={13} />
                      {savingIndex === -1 ? '入库中…' : '全部入库'}
                    </button>
                  )}
                </div>

                {busy ? (
                  <div className="ai-studio-grid">
                    {Array.from({ length: currentCount }, (_, index) => (
                      <div className="ai-studio-card placeholder" key={`loading-${index}`}>
                        <Loader2 size={20} className="ai-spin" />
                        <span>排队生成…</span>
                      </div>
                    ))}
                  </div>
                ) : previews.length > 0 ? (
                  <div className="ai-studio-grid">
                    {previews.map((preview, index) => (
                      <div
                        className={`ai-studio-card ${savedIds[index] ? 'saved' : ''}`}
                        key={preview.url}
                      >
                        <div className="ai-studio-preview">
                          <img src={preview.url} alt={`候选 ${index + 1}`} />
                        </div>
                        <div className="ai-studio-card-actions">
                          {savedIds[index] ? (
                            <span className="ai-saved">
                              <Check size={13} />
                              已入库
                            </span>
                          ) : (
                            <button
                              className="filter-btn"
                              type="button"
                              disabled={savingIndex !== null || processing}
                              onClick={() => void handleSaveOne(index)}
                            >
                              <Save size={13} />
                              {savingIndex === index ? '保存中…' : '入库'}
                            </button>
                          )}
                          <button
                            className="filter-btn"
                            type="button"
                            disabled={savingIndex !== null || processing}
                            title="入库并打开编辑器加文字 / 贴纸"
                            onClick={() => void handleEdit(index)}
                          >
                            <Pencil size={13} />
                            进编辑器
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="ai-processing">正在后处理（去白底 / 描边）…</p>
                )}

                {processing && !busy && previews.length > 0 && (
                  <p className="ai-processing">正在重新处理后处理选项…</p>
                )}
                {progress && !busy && (
                  <p className="ai-meta">
                    {progress}
                    {meta
                      ? ` · ${(meta.durationMs / 1000).toFixed(1)} 秒 · ${meta.model} · seed ${meta.seed}`
                      : ''}
                  </p>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  )
}
