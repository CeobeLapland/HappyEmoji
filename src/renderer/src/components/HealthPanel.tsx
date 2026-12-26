import { useEffect, useMemo, useState } from 'react'
import { Activity, X } from 'lucide-react'
import {
  cachedGifDuration,
  collectHealthIssues,
  measureGifDuration,
  type HealthIssue
} from '../lib/health'
import { useLibrary } from '../lib/library'

type Props = {
  onClose: () => void
  embedded?: boolean
}

export default function HealthPanel({ onClose, embedded = false }: Props) {
  const assets = useLibrary((state) => state.assets)
  const batchConvert = useLibrary((state) => state.batchConvert)
  const batchAddTag = useLibrary((state) => state.batchAddTag)
  const progress = useLibrary((state) => state.batchProgress)

  const [durations, setDurations] = useState<Map<string, number | null>>(new Map())
  const [scanning, setScanning] = useState<{ done: number; total: number } | null>(null)
  const [trashOriginal, setTrashOriginal] = useState(true)
  const [tagDraft, setTagDraft] = useState('')

  const busy = progress !== null

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [busy, onClose])

  useEffect(() => {
    let disposed = false

    const gifs = assets.filter((asset) => (asset.format || '').toLowerCase() === 'gif')
    const cached = new Map<string, number | null>()
    let missing = 0

    for (const asset of gifs) {
      const value = cachedGifDuration(asset)
      if (value !== undefined) cached.set(asset.id, value)
      else missing += 1
    }

    setDurations(cached)
    if (missing === 0) {
      setScanning(null)
      return
    }

    setScanning({ done: 0, total: missing })

    void (async () => {
      let done = 0
      for (const asset of gifs) {
        if (disposed) return
        if (cachedGifDuration(asset) !== undefined) continue

        const value = await measureGifDuration(asset)
        if (disposed) return
        cached.set(asset.id, value)
        done += 1

        if (done % 2 === 0 || done === missing) {
          setDurations(new Map(cached))
          setScanning({ done, total: missing })
        }
        await new Promise((resolve) => window.setTimeout(resolve, 0))
      }

      if (!disposed) {
        setDurations(new Map(cached))
        setScanning(null)
      }
    })()

    return () => {
      disposed = true
    }
  }, [assets])

  const issues = useMemo(
    () => collectHealthIssues(assets, durations),
    [assets, durations]
  )
  const problemCount = useMemo(
    () => new Set(issues.flatMap((issue) => issue.ids)).size,
    [issues]
  )

  async function runFix(issue: HealthIssue): Promise<void> {
    if (busy || issue.ids.length === 0) return

    if (issue.action === 'tag') {
      const tag = tagDraft.trim()
      if (!tag) return
      await batchAddTag(issue.ids, tag)
      setTagDraft('')
      return
    }

    if (issue.action === 'trim-gif') {
      await batchConvert(issue.ids, {
        mode: 'wechat',
        maxSide: 240,
        trimGifMs: 3000,
        trashOriginal
      })
      return
    }

    if (issue.action === 'resize') {
      await batchConvert(issue.ids, {
        mode: 'resize',
        maxSide: issue.maxSide ?? 1024,
        trashOriginal
      })
      return
    }

    await batchConvert(issue.ids, {
      mode: 'wechat',
      maxSide: 240,
      trashOriginal
    })
  }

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
      <div className="settings-panel health-panel">
        <div className="settings-head">
          <div>
            <h2>
              <Activity size={16} />
              表情包体检
            </h2>
            <p>
              共 {assets.length} 张
              {problemCount > 0 ? ` · ${problemCount} 张需要处理` : ' · 暂时没发现问题'}
            </p>
          </div>
          <button
            className="icon-button"
            type="button"
            onClick={onClose}
            title="关闭表情包体检"
            disabled={busy}
          >
            <X size={16} />
          </button>
        </div>

        <section className="settings-section">
          {embedded && (
            <p className="settings-note health-scan">
              共 {assets.length} 张
              {problemCount > 0 ? ` · ${problemCount} 张需要处理` : ' · 暂时没发现问题'}
            </p>
          )}
          {scanning && (
            <p className="settings-note health-scan">
              正在读取动图时长… {scanning.done}/{scanning.total}
            </p>
          )}
          {progress && (
            <p className="settings-note health-scan">
              正在处理… {progress.done}/{progress.total}
            </p>
          )}

          <div className="health-list">
            {issues.map((issue) => (
              <div
                className={`health-item ${issue.ids.length > 0 ? 'has-issue' : ''}`}
                key={issue.id}
              >
                <div className="health-copy">
                  <strong>{issue.title}</strong>
                  <span>{issue.hint}</span>
                </div>
                <em>{issue.ids.length}</em>
                {issue.ids.length > 0 && (
                  <div className="health-fix-row">
                    {issue.action === 'tag' ? (
                      <>
                        <input
                          className="batch-input"
                          value={tagDraft}
                          onChange={(event) => setTagDraft(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              event.preventDefault()
                              void runFix(issue)
                            }
                          }}
                          placeholder="输入一个标签"
                          disabled={busy}
                        />
                        <button
                          className="batch-btn solid"
                          type="button"
                          onClick={() => void runFix(issue)}
                          disabled={busy || !tagDraft.trim()}
                        >
                          批量加标签
                        </button>
                      </>
                    ) : (
                      <button
                        className="batch-btn solid"
                        type="button"
                        onClick={() => void runFix(issue)}
                        disabled={busy}
                      >
                        {progress ? '处理中…' : issue.actionLabel}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>

          <label className="batch-check">
            <input
              type="checkbox"
              checked={trashOriginal}
              onChange={(event) => setTrashOriginal(event.target.checked)}
              disabled={busy}
            />
            修复后把原图移入回收站（可在回收站恢复）
          </label>
          <p className="settings-note">
            体检只读取本地元数据；GIF 时长需要读取原图，首次会慢一些。修复会生成新表情包，重复内容自动跳过。
          </p>
        </section>
      </div>
    </div>
  )
}
