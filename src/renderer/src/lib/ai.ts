import { CloudError, requestJson, type CloudSession } from './cloud'

export type AiFeatures = {
  maxRefImages: number
  supportsSize: boolean
  supportsNegative: boolean
  editSlow: boolean
  supportsAspect?: boolean
  supportsTransparent?: boolean
}

export type AiUsage = {
  used: number
  remaining: number
  resetAt: number
}

export type AiProviderOption = {
  id: string
  label: string
  configured: boolean
  default: boolean
}

export type AiStatus = {
  enabled: boolean
  provider: string
  requestedProvider?: string
  label: string
  model: string
  // 当前服务商可选的模型列表（目前只有火山方舟返回；空 / 缺省 = 不可选）
  models?: string[]
  // 当前服务商的 Key 来源：user = 用户在设置里填的自有 Key；server = 服务端 .env；none = 不需要 / 未配置
  keySource?: 'user' | 'server' | 'none'
  capabilities: { generate: boolean; edit: boolean; caption?: boolean }
  features?: AiFeatures
  online: boolean | null
  detail: string
  notice?: string
  providers?: AiProviderOption[]
  limits: { rateLimitPerHour: number; maxCount: number; maxPrompt: number }
  usage?: AiUsage
  // AI 配文 / 自动打标能力（独立于当前生图服务商，服务端自动挑可用视觉模型）
  caption?: AiCaptionInfo
}

export type AiCaptionInfo = {
  available: boolean
  provider: string
  label: string
  model: string
  keySource: 'user' | 'server' | 'none'
  usage: AiUsage
}

export type AiGenerateParams = {
  prompt: string
  negative?: string
  count?: number
  size?: number
  seed?: number
  // 本次使用的 AI 服务商（服务端 provider id）；不传则用服务端默认
  provider?: string
  // 画面比例（'1:1' / '3:4' / '16:9' 等）；仅云端模型支持
  aspect?: string
  // 透明背景直出（原生 RGBA）；仅支持的模型生效
  transparent?: boolean
  // 模型覆盖（需在当前服务商的 models 列表内）
  model?: string
}

export type AiEditParams = AiGenerateParams & {
  images: string[]
}

export type AiGenerateResponse = {
  blobs: Blob[]
  seed: number
  provider: string
  model: string
  durationMs: number
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl)
  if (!match) throw new Error('AI 返回的图片格式不正确')
  const mime = match[1] || 'image/png'
  if (match[2]) {
    const binary = atob(match[3])
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index)
    }
    return new Blob([bytes], { type: mime })
  }
  return new Blob([decodeURIComponent(match[3])], { type: mime })
}

// 把参考图压到最长边 maxSide 的 WebP（不支持时退回 JPEG），铺白底避免透明 PNG 变黑；用于上传和角色卡存储
export async function blobToReferenceDataUrl(blob: Blob, maxSide = 1024): Promise<string> {
  const bitmap = await createImageBitmap(blob)
  try {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法读取参考图')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, width, height)
    let dataUrl = canvas.toDataURL('image/webp', 0.9)
    if (!dataUrl.startsWith('data:image/webp')) dataUrl = canvas.toDataURL('image/jpeg', 0.9)
    return dataUrl
  } finally {
    bitmap.close()
  }
}

export async function fetchAiStatus(
  session: CloudSession,
  provider?: string,
  model?: string
): Promise<AiStatus> {
  const params = new URLSearchParams()
  if (provider && provider.trim()) params.set('provider', provider.trim())
  if (model && model.trim()) params.set('model', model.trim())
  const query = params.toString()
  return requestJson<AiStatus>(session.server, `/api/ai/status${query ? `?${query}` : ''}`, {
    token: session.token
  })
}

async function postAiRequest(
  session: CloudSession,
  path: string,
  params: unknown,
  signal?: AbortSignal
): Promise<AiGenerateResponse> {
  let response: Response
  try {
    response = await fetch(`${session.server}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(params),
      signal
    })
  } catch (error) {
    if (signal?.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
      throw new Error('已取消生成')
    }
    throw new CloudError('连不上服务器，请确认后端已启动、地址和网络正确')
  }

  const text = await response.text()
  type GeneratePayload = {
    ok?: boolean
    error?: string
    images?: string[]
    seed?: number
    provider?: string
    model?: string
    durationMs?: number
  }
  let payload: GeneratePayload | null = null
  try {
    payload = text ? (JSON.parse(text) as GeneratePayload) : null
  } catch {
    payload = null
  }
  if (!response.ok || !payload || payload.ok === false) {
    throw new CloudError(payload?.error ?? `请求失败（HTTP ${response.status}）`, response.status)
  }
  const images = Array.isArray(payload.images) ? payload.images : []
  if (images.length === 0) throw new CloudError('AI 没有返回图片')
  return {
    blobs: images.map(dataUrlToBlob),
    seed: Number(payload.seed) || 0,
    provider: payload.provider ?? '',
    model: payload.model ?? '',
    durationMs: Number(payload.durationMs) || 0
  }
}

export async function generateAiImages(
  session: CloudSession,
  params: AiGenerateParams,
  signal?: AbortSignal
): Promise<AiGenerateResponse> {
  return postAiRequest(session, '/api/ai/generate', params, signal)
}

export async function editAiImages(
  session: CloudSession,
  params: AiEditParams,
  signal?: AbortSignal
): Promise<AiGenerateResponse> {
  return postAiRequest(session, '/api/ai/edit', params, signal)
}

// AI 配文 / 自动打标：看一张图，返回标题、梗名、3 条不同语气的配文与建议标签
export type AiCaptionResponse = {
  provider: string
  label: string
  model: string
  durationMs: number
  title: string
  // 图片客观描述（图里有什么：角色 / 表情动作 / 画面文字 / 背景配色）
  description: string
  meme: string
  captions: Array<{ tone: string; text: string }>
  tags: string[]
}

export type AiCaptionParams = {
  // 图片 data URL（PNG / JPG / WebP，建议先压到最长边 768 左右）
  image: string
  // 补充说明（可选），如「给老板用」
  hint?: string
  // 指定服务商（可选）；不传由服务端自动挑选可用的配文模型
  provider?: string
}

export async function captionAiImage(
  session: CloudSession,
  params: AiCaptionParams,
  signal?: AbortSignal
): Promise<AiCaptionResponse> {
  let response: Response
  try {
    response = await fetch(`${session.server}/api/ai/caption`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(params),
      signal
    })
  } catch (error) {
    if (signal?.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
      throw new Error('已取消配文')
    }
    throw new CloudError('连不上服务器，请确认后端已启动、地址和网络正确')
  }

  const text = await response.text()
  type CaptionPayload = Partial<AiCaptionResponse> & { ok?: boolean; error?: string }
  let payload: CaptionPayload | null = null
  try {
    payload = text ? (JSON.parse(text) as CaptionPayload) : null
  } catch {
    payload = null
  }
  if (!response.ok || !payload || payload.ok === false) {
    throw new CloudError(payload?.error ?? `请求失败（HTTP ${response.status}）`, response.status)
  }
  return {
    provider: payload.provider ?? '',
    label: payload.label ?? '',
    model: payload.model ?? '',
    durationMs: Number(payload.durationMs) || 0,
    title: typeof payload.title === 'string' ? payload.title : '',
    description: typeof payload.description === 'string' ? payload.description : '',
    meme: typeof payload.meme === 'string' ? payload.meme : '',
    captions: Array.isArray(payload.captions) ? payload.captions : [],
    tags: Array.isArray(payload.tags) ? payload.tags : []
  }
}

// 用户自带 AI API Key（只返回尾号提示，明文只在保存时发给服务端一次）
export type AiUserKeyInfo = {
  provider: string
  hint: string
  updatedAt: number
}

export async function fetchAiKeys(session: CloudSession): Promise<AiUserKeyInfo[]> {
  const data = await requestJson<{ ok?: boolean; keys?: AiUserKeyInfo[] }>(
    session.server,
    '/api/ai/keys',
    { token: session.token }
  )
  return Array.isArray(data.keys) ? data.keys : []
}

export async function saveAiKey(
  session: CloudSession,
  provider: string,
  apiKey: string
): Promise<AiUserKeyInfo> {
  const data = await requestJson<{ ok?: boolean; key?: AiUserKeyInfo }>(
    session.server,
    `/api/ai/keys/${encodeURIComponent(provider)}`,
    {
      method: 'PUT',
      token: session.token,
      contentType: 'application/json',
      body: JSON.stringify({ apiKey })
    }
  )
  if (!data.key) throw new CloudError('保存失败，服务端没有返回结果')
  return data.key
}

export async function deleteAiKey(session: CloudSession, provider: string): Promise<void> {
  await requestJson<{ ok?: boolean }>(
    session.server,
    `/api/ai/keys/${encodeURIComponent(provider)}`,
    { method: 'DELETE', token: session.token }
  )
}
