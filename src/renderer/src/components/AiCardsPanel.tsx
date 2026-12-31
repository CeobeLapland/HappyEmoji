import { useState } from 'react'
import { Check, Pencil, Trash2, X } from 'lucide-react'
import type { AiCharacterCard } from '../lib/aiCards'

type Scope = 'image' | 'prompt' | 'all'

type Props = {
  cards: AiCharacterCard[]
  maxCards: number
  busy: boolean
  onApply: (card: AiCharacterCard, scope: Scope) => void
  onRename: (id: string, name: string) => void
  onDelete: (id: string) => void
  onGoEdit: () => void
}

// 角色卡独立页签：大卡片网格 + 改名 / 删除 / 三种应用方式
export default function AiCardsPanel({
  cards,
  maxCards,
  busy,
  onApply,
  onRename,
  onDelete,
  onGoEdit
}: Props) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState('')

  function startRename(card: AiCharacterCard): void {
    setEditingId(card.id)
    setEditingName(card.name)
  }

  function commitRename(): void {
    if (editingId) onRename(editingId, editingName)
    setEditingId(null)
    setEditingName('')
  }

  return (
    <section className="settings-section ai-cards-panel">
      <div className="ai-result-head">
        <h5>
          角色卡（{cards.length}
          {maxCards > 0 ? ` / ${maxCards}` : '（不限）'}）
        </h5>
        <button className="filter-btn" type="button" disabled={busy} onClick={onGoEdit}>
          去「参考图改图」新建
        </button>
      </div>
      <p className="ai-ref-hint">
        角色卡 = 一张参考图 + 一句常用指令 + 可选种子，只存在本机（{maxCards > 0 ? `最多 ${maxCards} 张` : '数量不限'}，可在「设置 → AI 工坊」调上限；不随备份 / 云同步迁移）。点卡片上的按钮直接把角色放进「参考图改图」。
      </p>
      {cards.length === 0 ? (
        <div className="ai-cards-empty">
          <strong>还没有角色卡</strong>
          <span>在「参考图改图」里放一张角色图，点「把图1存为角色卡」就能建一张。</span>
          <button className="primary" type="button" disabled={busy} onClick={onGoEdit}>
            去参考图改图
          </button>
        </div>
      ) : (
        <div className="ai-card-grid">
          {cards.map((card) => (
            <article className="ai-card-item" key={card.id}>
              <div className="ai-card-cover">
                <img src={card.image} alt={card.name} draggable={false} />
              </div>
              <div className="ai-card-body">
                {editingId === card.id ? (
                  <div className="ai-card-rename">
                    <input
                      className="ai-card-name-input"
                      value={editingName}
                      maxLength={24}
                      autoFocus
                      placeholder="角色卡名称（最多 24 字）"
                      onChange={(event) => setEditingName(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') commitRename()
                        if (event.key === 'Escape') {
                          event.stopPropagation()
                          setEditingId(null)
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="filter-btn"
                      title="保存名称"
                      onClick={commitRename}
                    >
                      <Check size={13} />
                    </button>
                    <button
                      type="button"
                      className="filter-btn"
                      title="取消"
                      onClick={() => setEditingId(null)}
                    >
                      <X size={13} />
                    </button>
                  </div>
                ) : (
                  <h6 className="ai-card-title" title={card.name}>
                    {card.name}
                  </h6>
                )}
                <p className="ai-card-prompt" title={card.prompt}>
                  {card.prompt ? card.prompt : '（没有存指令）'}
                </p>
                <span className="ai-card-meta">
                  {card.seed ? `种子 ${card.seed}` : '随机种子'}
                  {card.createdAt ? ` · ${new Date(card.createdAt).toLocaleDateString()}` : ''}
                </span>
                <div className="ai-card-actions">
                  <button
                    className="filter-btn ai-card-primary"
                    type="button"
                    disabled={busy}
                    title="参考图 + 指令 + 种子一起带进「参考图改图」"
                    onClick={() => onApply(card, 'all')}
                  >
                    用于改图
                  </button>
                  <button
                    className="filter-btn"
                    type="button"
                    disabled={busy}
                    title="只把图设为参考图 1，保留当前指令 / 种子"
                    onClick={() => onApply(card, 'image')}
                  >
                    只用图
                  </button>
                  <button
                    className="filter-btn"
                    type="button"
                    disabled={busy}
                    title="带参考图和指令，不带种子"
                    onClick={() => onApply(card, 'prompt')}
                  >
                    图 + 指令
                  </button>
                  <button
                    className="filter-btn"
                    type="button"
                    disabled={busy}
                    title="重命名角色卡"
                    onClick={() => startRename(card)}
                  >
                    <Pencil size={12} />
                  </button>
                  <button
                    className="filter-btn"
                    type="button"
                    disabled={busy}
                    title="删除角色卡"
                    onClick={() => {
                      if (window.confirm(`删除角色卡「${card.name}」？`)) onDelete(card.id)
                    }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
