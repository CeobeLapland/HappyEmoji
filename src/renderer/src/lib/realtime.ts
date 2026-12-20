import type { CloudSession } from './cloud'

type RealtimeListener = (event: string, data: unknown) => void

const listeners = new Set<RealtimeListener>()
let controller: AbortController | null = null
let runningKey = ''
let stopped = true

export function subscribeRealtime(listener: RealtimeListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function dispatch(event: string, data: unknown): void {
  for (const listener of listeners) {
    try {
      listener(event, data)
    } catch {
      // 单个监听器异常不影响其他监听器
    }
  }
}

export function stopRealtime(): void {
  stopped = true
  runningKey = ''
  controller?.abort()
  controller = null
}

export function startRealtime(session: CloudSession): void {
  const key = `${session.server}|${session.token}|${session.user.id}`
  if (runningKey === key && !stopped) return
  stopRealtime()
  stopped = false
  runningKey = key

  const run = async (): Promise<void> => {
    let delay = 2000
    while (!stopped && runningKey === key) {
      const abort = new AbortController()
      controller = abort
      try {
        const response = await fetch(`${session.server}/api/events`, {
          headers: {
            Authorization: `Bearer ${session.token}`,
            Accept: 'text/event-stream'
          },
          signal: abort.signal
        })
        if (!response.ok || !response.body) {
          if (response.status === 401 || response.status === 403) {
            // 登录失效 / 设备被下线：停止重连，交给云同步统一提示重新登录
            if (controller === abort) controller = null
            return
          }
          throw new Error(`HTTP ${response.status}`)
        }
        delay = 2000
        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        while (!stopped && runningKey === key) {
          const { value, done } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          let index = buffer.indexOf('\n\n')
          while (index !== -1) {
            const frame = buffer.slice(0, index)
            buffer = buffer.slice(index + 2)
            let event = 'message'
            const dataLines: string[] = []
            for (const line of frame.split('\n')) {
              if (line.startsWith('event:')) event = line.slice(6).trim()
              else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim())
            }
            if (dataLines.length > 0) {
              let parsed: unknown = dataLines.join('\n')
              try {
                parsed = JSON.parse(String(parsed))
              } catch {
                // 保留字符串
              }
              dispatch(event, parsed)
            }
            index = buffer.indexOf('\n\n')
          }
        }
      } catch {
        // 网络中断 / 服务重启：稍后重连
      } finally {
        if (controller === abort) controller = null
      }
      if (stopped || runningKey !== key) return
      await new Promise((resolve) => window.setTimeout(resolve, delay))
      delay = Math.min(delay * 2, 15000)
    }
  }
  void run()
}
