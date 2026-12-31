import { requestJson, type CloudSession } from './cloud'
import {
  normalizeAiCardTombstones,
  normalizeAiCards,
  readAiCardTombstones,
  readAiCards,
  writeAiCardTombstones,
  writeAiCards
} from './aiCards'

type CardsSyncPayload = {
  ok?: boolean
  cards?: unknown
  tombstones?: unknown
}

export type CloudCardsSyncResult = {
  total: number
  // 本次同步后本地角色卡发生的新增 / 修改 / 删除数量（用于同步完成提示）
  changes: number
}

// 角色卡云同步：推送本地全量卡片 + 删除墓碑，服务端合并后返回云端全量，覆盖回本地
export async function syncCloudCards(session: CloudSession): Promise<CloudCardsSyncResult> {
  const before = readAiCards()
  const localTombstones = readAiCardTombstones()
  const data = await requestJson<CardsSyncPayload>(session.server, '/api/ai/cards/sync', {
    method: 'POST',
    token: session.token,
    contentType: 'application/json',
    body: JSON.stringify({ cards: before, tombstones: localTombstones })
  })
  const cards = normalizeAiCards(data.cards)
  const tombstones = normalizeAiCardTombstones(data.tombstones)

  const beforeById = new Map(before.map((card) => [card.id, card]))
  const afterIds = new Set(cards.map((card) => card.id))
  const added = cards.filter((card) => !beforeById.has(card.id)).length
  const updated = cards.filter((card) => {
    const old = beforeById.get(card.id)
    return (
      Boolean(old) &&
      (old?.name !== card.name ||
        old?.image !== card.image ||
        old?.prompt !== card.prompt ||
        old?.seed !== card.seed ||
        (old?.updatedAt ?? old?.createdAt ?? 0) !== (card.updatedAt ?? card.createdAt ?? 0))
    )
  }).length
  const removed = before.filter((card) => !afterIds.has(card.id)).length

  writeAiCards(cards)
  writeAiCardTombstones(tombstones)
  return { total: cards.length, changes: added + updated + removed }
}
