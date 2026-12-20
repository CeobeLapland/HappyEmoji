import { randomUUID } from 'node:crypto'
import type { ServerResponse } from 'node:http'

type SseClient = {
  id: string
  userId: string
  deviceId: string
  res: ServerResponse
}

const clients = new Set<SseClient>()

export function addSseClient(
  userId: string,
  deviceId: string,
  res: ServerResponse
): () => void {
  const client: SseClient = { id: randomUUID(), userId, deviceId, res }
  clients.add(client)
  return () => {
    clients.delete(client)
    try {
      res.end()
    } catch {
      // 连接已断开
    }
  }
}

export function sendSse(res: ServerResponse, event: string, data: unknown): void {
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  } catch {
    // 写入失败由 close 事件清理
  }
}

export function emitToUser(
  userId: string,
  event: string,
  data: unknown,
  options: { exceptDeviceId?: string } = {}
): number {
  let sent = 0
  for (const client of clients) {
    if (client.userId !== userId) continue
    if (options.exceptDeviceId && client.deviceId === options.exceptDeviceId) continue
    sendSse(client.res, event, data)
    sent += 1
  }
  return sent
}

export function broadcast(event: string, data: unknown): number {
  let sent = 0
  for (const client of clients) {
    sendSse(client.res, event, data)
    sent += 1
  }
  return sent
}

export function onlineCount(): number {
  return clients.size
}
