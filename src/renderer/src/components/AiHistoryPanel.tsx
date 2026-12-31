import { Check, Clock, Loader2, Save, Trash2 } from 'lucide-react'
import type { AiHistoryMeta } from '../lib/aiDraft'

type Props = {
  items: AiHistoryMeta[]
  maxItems: number
  busy: boolean
  onLoad: (item: AiHistoryMeta) => void
  onDelete: (item: AiHistoryMeta) => void
  onDeleteImage: (item: AiHistoryMeta, index: number) => void
  onCompare: (item: AiHistoryMeta, index: number) => void
  onSave: (item: AiHistoryMeta) => void
  savingId: string | null
  onClear: () => void
  onZoom: (url: string, label: string) => void
}

function formatTime(value: number): string {
  if (!value) return ''
  const date = new Date(value)
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const day = `${date.getDate()}`.padStart(2, '0')
  const hour = `${date.getHours()}`.padStart(2, '0')
  const minute = `${date.getMinutes()}`.padStart(2, '0')
  return `${month}-${day} ${hour}:${minute}`
}

function savedCountOf(item: AiHistoryMeta): number {
  return item.thumbs.reduce(
    (total, _, index) => total + (item.savedIds && item.savedIds[index] ? 1 : 0),
    0
  )
}

// 组头部的保存按钮：直接把这一组未入库的图存进图库（不用先载入）
function SaveGroupButton({
  item,
  busy,
  saving,
  blocked,
  onSave
}: {
  item: AiHistoryMeta
  busy: boolean
  saving: boolean
  blocked: boolean
  onSave: (item: AiHistoryMeta) => void
}) {
  const total = item.thumbs.length
  if (total === 0) return null
  const saved = savedCountOf(item)
  const allSaved = saved >= total
  const remaining = total - saved
  return (
    <button
      className={`filter-btn ai-history-save-btn ${allSaved ? 'done' : ''}`}
      type="button"
      disabled={busy || blocked || allSaved}
      title={
        allSaved
          ? '这一组的图都已经在图库里了'
          : '把这一组直接存入图库（自动打 AI 标签；已入库的图会跳过，相同图片不会重复保存）'
      }
      onClick={() => onSave(item)}
    >
      {saving ? (
        <>
          <Loader2 size={12} className="ai-spin" />
          保存中…
        </>
      ) : allSaved ? (
        <>
          <Check size={12} />
          已入库
        </>
      ) : (
        <>
          <Save size={12} />
          {saved > 0 ? `保存剩余 ${remaining}` : '保存'}
        </>
      )}
    </button>
  )
}

// 历史生成独立页签：每组一张卡（缩略图网格 + 元信息），可载入、删单张、删整组、清空全部
export default function AiHistoryPanel({
  items,
  maxItems,
  busy,
  onLoad,
  onDelete,
  onDeleteImage,
  onCompare,
  onSave,
  savingId,
  onClear,
  onZoom
}: Props) {
  return (
    <section className="settings-section ai-history-panel">
      <div className="ai-result-head">
        <h5>历史生成（{items.length} 组）</h5>
        {items.length > 0 && (
          <button
            className="filter-btn"
            type="button"
            disabled={busy || savingId !== null}
            onClick={onClear}
          >
            <Trash2 size={13} />
            清空全部
          </button>
        )}
      </div>
      <p className="ai-ref-hint">
        每次生成成功的整组图都会在本机存一份历史（{maxItems > 0 ? `最多 ${maxItems} 组，超过自动丢最旧的` : '数量不限'}，可在「设置 → AI 工坊」调上限）。这里只管历史存档，删了不影响已入库到图库的图；「保存」直接把整组存进图库（打 AI 标签，已入库的会跳过），「载入」把这一组放回生成页继续入库、重生成或继续改。
      </p>
      {items.length === 0 ? (
        <div className="ai-history-empty">
          <Clock size={22} />
          <strong>还没有历史生成</strong>
          <span>去「文生表情」或「参考图改图」生成一组，它就会出现在这里。</span>
        </div>
      ) : (
        <div className="ai-history-groups">
          {items.map((item) => (
            <article className="ai-history-group" key={item.id}>
              <div className="ai-history-group-head">
                <div className="ai-history-group-title">
                  <span className="ai-history-tag">{item.mode === 'edit' ? '改图' : '文生'}</span>
                  <strong title={item.prompt}>{item.prompt || '（无描述）'}</strong>
                </div>
                <span className="ai-history-group-meta">
                  {item.count} 张 · {formatTime(item.createdAt)}
                  {item.meta?.model ? ` · ${item.meta.model}` : ''}
                </span>
                <div className="ai-history-group-actions">
                  <SaveGroupButton
                    item={item}
                    busy={busy}
                    saving={savingId === item.id}
                    blocked={savingId !== null}
                    onSave={onSave}
                  />
                  <button
                    className="filter-btn"
                    type="button"
                    disabled={busy || savingId !== null}
                    title="把这一组放回生成页（不删除历史）"
                    onClick={() => onLoad(item)}
                  >
                    载入
                  </button>
                  <button
                    className="filter-btn"
                    type="button"
                    disabled={busy || savingId !== null}
                    title="删除这组历史（不影响图库）"
                    onClick={() => onDelete(item)}
                  >
                    <Trash2 size={12} />
                    删除
                  </button>
                </div>
              </div>
              {item.thumbs.length > 0 ? (
                <div className="ai-history-thumbs">
                  {item.thumbs.map((thumb, index) => (
                    <div className="ai-history-thumb" key={`${item.id}-${index}`}>
                      {item.savedIds && item.savedIds[index] && (
                        <span className="ai-history-thumb-saved" title="已入库">
                          <Check size={10} />
                        </span>
                      )}
                      <button
                        type="button"
                        className="ai-history-thumb-img"
                        title="点击放大（缩略图）"
                        onClick={() =>
                          onZoom(
                            thumb,
                            `历史 · ${item.prompt.slice(0, 10) || '无描述'} #${index + 1}`
                          )
                        }
                      >
                        <img src={thumb} alt={`历史图片 ${index + 1}`} draggable={false} />
                      </button>
                      <button
                        type="button"
                        className="ai-history-thumb-cmp"
                        disabled={busy}
                        title="加入对比托盘（可跨批次、以及和当前候选并排对比）"
                        onClick={() => onCompare(item, index)}
                      >
                        对比
                      </button>
                      <button
                        type="button"
                        className="ai-history-thumb-del"
                        disabled={busy || savingId !== null}
                        title="删除这一张"
                        onClick={() => onDeleteImage(item, index)}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="ai-meta">这组没有缩略图，点「载入」查看原图。</p>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
