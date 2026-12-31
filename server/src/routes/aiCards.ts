import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requireUser } from '../auth.js'
import { db, transaction } from '../db.js'
import { parseZod } from '../helpers.js'

// AI 角色卡云同步：每用户最多 500 张（与客户端 AI_CARDS_HARD_MAX 一致）；墓碑保留 90 天
const MAX_CARDS = 500
const TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60 * 1000
const CARD_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/

const cardSchema = z.object({
  id: z.string().trim().regex(CARD_ID_PATTERN, '角色卡 ID 不合法'),
  name: z.string().max(40, '角色卡名称最多 40 字').optional(),
  image: z
    .string()
    .max(900000, '角色卡图片太大了')
    .refine(
      (value) => value === '' || /^data:image\/(webp|png|jpeg|jpg);base64,/.test(value),
      '角色卡图片格式不支持'
    ),
  prompt: z.string().max(2000, '角色卡指令最多 2000 字').optional(),
  seed: z.string().max(40, '种子最多 40 字符').optional(),
  createdAt: z.number().int().nonnegative().optional(),
  updatedAt: z.number().int().nonnegative().optional()
})

const tombstoneSchema = z.object({
  id: z.string().trim().regex(CARD_ID_PATTERN, '角色卡 ID 不合法'),
  deletedAt: z.number().int().nonnegative()
})

const cardsSyncSchema = z.object({
  cards: z.array(cardSchema).max(MAX_CARDS, `角色卡最多 ${MAX_CARDS} 张`).optional(),
  tombstones: z.array(tombstoneSchema).max(MAX_CARDS * 2, '删除记录太多了').optional()
})

type CardRow = {
  id: string
  name: string
  image: string
  prompt: string
  seed: string
  created_at: number
  updated_at: number
  deleted_at: number | null
}

export type SyncedAiCard = {
  id: string
  name: string
  image: string
  prompt: string
  seed: string
  createdAt: number
  updatedAt: number
}

export type SyncedAiCardTombstone = { id: string; deletedAt: number }

function readUserCards(userId: string): {
  cards: SyncedAiCard[]
  tombstones: SyncedAiCardTombstone[]
} {
  const rows = db
    .prepare(
      `SELECT id, name, image, prompt, seed, created_at, updated_at
         FROM user_ai_cards
        WHERE user_id = ? AND deleted_at IS NULL
        ORDER BY created_at DESC, id ASC
        LIMIT ?`
    )
    .all(userId, MAX_CARDS) as CardRow[]
  const tombstoneRows = db
    .prepare(
      `SELECT id, deleted_at FROM user_ai_cards
        WHERE user_id = ? AND deleted_at IS NOT NULL
        ORDER BY deleted_at DESC
        LIMIT ?`
    )
    .all(userId, MAX_CARDS * 2) as { id: string; deleted_at: number }[]
  return {
    cards: rows.map((row) => ({
      id: row.id,
      name: row.name,
      image: row.image,
      prompt: row.prompt,
      seed: row.seed,
      createdAt: Number(row.created_at) || 0,
      updatedAt: Number(row.updated_at) || Number(row.created_at) || 0
    })),
    tombstones: tombstoneRows.map((row) => ({
      id: row.id,
      deletedAt: Number(row.deleted_at) || 0
    }))
  }
}

// 客户端推送本地全量卡片 + 删除墓碑，服务端按 updatedAt / deletedAt 做「最后写入优先」合并，
// 返回合并后的云端全量（卡片 + 墓碑），客户端据此覆盖本地。
export function registerAiCardRoutes(app: FastifyInstance): void {
  app.get('/api/ai/cards', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    return { ok: true, ...readUserCards(payload.uid) }
  })

  app.post('/api/ai/cards/sync', async (request, reply) => {
    const payload = requireUser(request, reply)
    if (!payload) return
    const body = parseZod(cardsSyncSchema, request.body ?? {}, reply)
    if (!body) return

    const userId = payload.uid
    const now = Date.now()
    const loadRow = db.prepare('SELECT * FROM user_ai_cards WHERE user_id = ? AND id = ?')
    const upsertCard = db.prepare(
      `INSERT INTO user_ai_cards (user_id, id, name, image, prompt, seed, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)
       ON CONFLICT(user_id, id) DO UPDATE SET
         name = excluded.name,
         image = excluded.image,
         prompt = excluded.prompt,
         seed = excluded.seed,
         created_at = excluded.created_at,
         updated_at = excluded.updated_at,
         deleted_at = NULL`
    )
    const upsertTombstone = db.prepare(
      `INSERT INTO user_ai_cards (user_id, id, name, image, prompt, seed, created_at, updated_at, deleted_at)
       VALUES (?, ?, '', '', '', '', ?, ?, ?)
       ON CONFLICT(user_id, id) DO UPDATE SET
         name = '', image = '', prompt = '', seed = '',
         updated_at = excluded.updated_at,
         deleted_at = excluded.deleted_at`
    )
    const purgeOldTombstones = db.prepare(
      'DELETE FROM user_ai_cards WHERE user_id = ? AND deleted_at IS NOT NULL AND deleted_at < ?'
    )

    const merged = transaction(() => {
      for (const card of body.cards ?? []) {
        const createdAt = Number(card.createdAt) || 0
        // updatedAt 是权威的修改时间；没传才退回 createdAt，不能取两者最大（否则旧客户端带新 createdAt 会覆盖新改名）
        const updatedAt = Number(card.updatedAt) || createdAt || now
        const existing = loadRow.get(userId, card.id) as CardRow | undefined
        if (existing) {
          const deletedAt = existing.deleted_at === null ? null : Number(existing.deleted_at) || 0
          // 这张卡在云端已被更新的删除标记干掉：不复活
          if (deletedAt !== null && updatedAt <= deletedAt) continue
          // 云端卡片比推送的新：保留云端
          if (deletedAt === null && Number(existing.updated_at) > updatedAt) continue
        }
        upsertCard.run(
          userId,
          card.id,
          (card.name ?? '').trim().slice(0, 40),
          card.image,
          card.prompt ?? '',
          card.seed ?? '',
          createdAt || updatedAt,
          updatedAt
        )
      }

      for (const tombstone of body.tombstones ?? []) {
        const deletedAt = Number(tombstone.deletedAt) || 0
        if (deletedAt <= 0) continue
        const existing = loadRow.get(userId, tombstone.id) as CardRow | undefined
        if (existing) {
          const existingDeleted =
            existing.deleted_at === null ? 0 : Number(existing.deleted_at) || 0
          if (existingDeleted >= deletedAt) continue
          // 卡片在删除之后又被更新过（例如另一台设备改名）：不删
          if (existing.deleted_at === null && Number(existing.updated_at) > deletedAt) continue
        }
        upsertTombstone.run(userId, tombstone.id, deletedAt, deletedAt, deletedAt)
      }

      purgeOldTombstones.run(userId, now - TOMBSTONE_TTL_MS)
      return readUserCards(userId)
    })

    return { ok: true, cards: merged.cards, tombstones: merged.tombstones }
  })
}
