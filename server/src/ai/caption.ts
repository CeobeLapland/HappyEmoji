import { AiError, type AiCaptionRequest, type AiReferenceImage } from './types.js'

// AI 配文的结构化结果（Provider 内部解析用，路由层再拼上 provider / model / 耗时）
export type CaptionPayload = {
  title: string
  description: string
  meme: string
  captions: Array<{ tone: string; text: string }>
  tags: string[]
}

const DEFAULT_TONES = ['可爱', '吐槽', '阴阳'] as const
const MAX_CAPTIONS = 3
const MAX_TAGS = 10

const CAPTION_SYSTEM_PROMPT = `你是表情包助手。请观察图片（画面内容、角色表情、图上的文字），用简体中文输出适合中文聊天场景的表情包信息。

只输出一个 JSON 对象，不要 Markdown 代码块，不要任何解释。格式：
{"title":"...","description":"...","meme":"...","captions":[{"tone":"可爱","text":"..."},{"tone":"吐槽","text":"..."},{"tone":"阴阳","text":"..."}],"tags":["...","..."]}

要求：
1. title：4-10 个汉字，概括这张表情的情绪或画面，适合直接作为表情包名字；
2. description：客观描述图片里有什么（角色 / 动物 / 人物、表情与动作、画面上的文字、背景与配色），40-100 个汉字；只陈述看到的内容，不要玩梗、不要主观评价；
3. meme：最贴切的网络梗名或口头禅（例如“汗流浃背了”“破防了”“我真的会谢”）；没有明显梗或你不确定时直接填空字符串 ""，不要硬凑；
4. captions：正好 3 条，语气依次为“可爱”“吐槽”“阴阳”，每条 10-30 个汉字，像真实聊天里会发的配文，可以带一点网络用语，但不要低俗冒犯；
5. tags：4-8 个中文短标签，每个 2-6 个字，不带 # 号；覆盖情绪（如 无语、开心）、角色或动物（如 猫猫、小狗）、场景（如 上班、考试）、动作（如 摸鱼、点赞）等维度，不要重复；
6. 如果图片里有文字，把文字的含义考虑进去；内容必须健康积极，不要性暗示、暴力或歧视。`

export type CaptionMessage = {
  role: 'system' | 'user'
  content:
    | string
    | Array<
        | { type: 'text'; text: string }
        | { type: 'image_url'; image_url: { url: string; detail?: 'low' | 'high' } }
      >
}

// 按硅基流动文档建议把图片放在文本前面；detail=low 更省 token、响应更快（表情包画面简单，够用）
export function buildCaptionMessages(
  image: AiReferenceImage,
  hint?: string
): CaptionMessage[] {
  const dataUrl = `data:${image.mime};base64,${image.data.toString('base64')}`
  const extra = (hint ?? '').trim().slice(0, 200)
  const text = extra
    ? `请为这张表情包写标题、图片描述、3 条不同语气的配文、梗名和标签。补充说明：${extra}`
    : '请为这张表情包写标题、图片描述、3 条不同语气的配文、梗名和标签。'
  return [
    { role: 'system', content: CAPTION_SYSTEM_PROMPT },
    {
      role: 'user',
      content: [
        { type: 'image_url', image_url: { url: dataUrl, detail: 'low' } },
        { type: 'text', text }
      ]
    }
  ]
}

function cleanText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return ''
  return value
    .replace(/[\r\n]+/g, ' ')
    .replace(/^["'“”‘’#＃\s]+|["'“”‘’#＃\s]+$/g, '')
    .trim()
    .slice(0, maxLength)
}

function cleanTag(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value
    .replace(/^[#＃\s]+/, '')
    .replace(/[\s，,。.；;、]+/g, '')
    .trim()
    .slice(0, 12)
}

// 把模型返回的 JSON 清洗成固定结构：字段截断、去掉 #、标签去重、配文最多 3 条
export function sanitizeCaptionPayload(raw: unknown): CaptionPayload {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new AiError(502, 'AI_CAPTION_INVALID', 'AI 配文返回格式不正确，请重试')
  }
  const body = raw as Record<string, unknown>
  const description = cleanText(body.description, 220)
  const meme = cleanText(body.meme, 24)
  const title = cleanText(body.title, 24) || meme

  const captions: Array<{ tone: string; text: string }> = []
  const rawCaptions = Array.isArray(body.captions) ? body.captions : []
  for (const item of rawCaptions) {
    if (captions.length >= MAX_CAPTIONS) break
    if (typeof item === 'string') {
      const text = cleanText(item, 60)
      if (text) captions.push({ tone: DEFAULT_TONES[captions.length] ?? '配文', text })
      continue
    }
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const text = cleanText(record.text, 60)
    if (!text) continue
    const tone = cleanText(record.tone, 8) || DEFAULT_TONES[captions.length] || '配文'
    captions.push({ tone, text })
  }

  const tags: string[] = []
  const rawTags = Array.isArray(body.tags) ? body.tags : []
  for (const item of rawTags) {
    const tag = cleanTag(item)
    if (!tag || tags.includes(tag)) continue
    tags.push(tag)
    if (tags.length >= MAX_TAGS) break
  }

  if (!title && !description && !meme && captions.length === 0 && tags.length === 0) {
    throw new AiError(502, 'AI_CAPTION_INVALID', 'AI 配文返回格式不正确，请重试')
  }
  return { title: title || meme || '未命名表情', description, meme, captions, tags }
}

// 从模型输出里提取 JSON（兼容 ```json 围栏、前后有解释文字、思考内容等情况）
export function parseCaptionContent(raw: string): CaptionPayload {
  const text = (raw ?? '').trim()
  if (!text) throw new AiError(502, 'AI_CAPTION_INVALID', 'AI 配文返回为空，请重试')
  let candidate = text
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)
  if (fenced) candidate = fenced[1].trim()
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start !== -1 && end > start) candidate = candidate.slice(start, end + 1)
  let parsed: unknown
  try {
    parsed = JSON.parse(candidate)
  } catch {
    throw new AiError(502, 'AI_CAPTION_INVALID', 'AI 配文返回格式不正确，请重试')
  }
  return sanitizeCaptionPayload(parsed)
}

type ChatCompletionPayload = {
  model?: string
  choices?: Array<{
    message?: { content?: unknown; reasoning_content?: unknown }
    finish_reason?: string
  }>
  error?: { message?: string; code?: string } | string
  message?: string
  code?: number | string
}

function extractMessageText(payload: ChatCompletionPayload | null): string {
  const message = payload?.choices?.[0]?.message
  if (!message) return ''
  if (typeof message.content === 'string' && message.content.trim()) return message.content
  if (Array.isArray(message.content)) {
    const joined = message.content
      .map((part) =>
        part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string'
          ? (part as { text: string }).text
          : ''
      )
      .join('')
    if (joined.trim()) return joined
  }
  // 带思考的模型 content 可能为空，退而取 reasoning_content（里面通常也有 JSON）
  if (typeof message.reasoning_content === 'string') return message.reasoning_content
  return ''
}

function providerErrorMessage(payload: ChatCompletionPayload | null, text: string): string {
  if (typeof payload?.error === 'string' && payload.error) return payload.error
  if (payload?.error && typeof payload.error === 'object' && payload.error.message) {
    return payload.error.message
  }
  if (payload?.message) return payload.message
  return text.slice(0, 160)
}

export type VisionCaptionOptions = {
  baseUrl: string
  apiKey: string
  model: string
  image: AiReferenceImage
  hint?: string
  timeoutMs: number
  signal?: AbortSignal
  // 服务商中文名，用于错误提示
  label: string
  // 配文模型对应的 .env 变量名（模型不存在 / 未开通时在错误里提示去改它）
  modelEnv?: string
  // 额外请求字段（例如方舟思考模型关闭思考）
  extraBody?: Record<string, unknown>
}

// 视觉模型走 OpenAI 兼容的 /chat/completions（硅基流动 / 火山方舟均兼容），返回解析好的配文
export async function requestVisionCaption(
  options: VisionCaptionOptions
): Promise<{ payload: CaptionPayload; model: string }> {
  const url = `${options.baseUrl.replace(/\/+$/, '')}/chat/completions`
  const timeoutSignal = AbortSignal.timeout(Math.max(1000, options.timeoutMs))
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeoutSignal])
    : timeoutSignal
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${options.apiKey}`
      },
      body: JSON.stringify({
        model: options.model,
        messages: buildCaptionMessages(options.image, options.hint),
        temperature: 0.7,
        max_tokens: 700,
        ...options.extraBody
      }),
      signal
    })
  } catch (error) {
    if (options.signal?.aborted) throw new AiError(499, 'AI_CANCELLED', '已取消配文')
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new AiError(504, 'AI_TIMEOUT', 'AI 配文超时，请稍后重试')
    }
    throw new AiError(502, 'AI_NETWORK', `连不上${options.label}，请检查网络与服务地址`)
  }

  const text = await response.text()
  let payload: ChatCompletionPayload | null = null
  try {
    payload = text ? (JSON.parse(text) as ChatCompletionPayload) : null
  } catch {
    payload = null
  }
  if (!response.ok) {
    const message = providerErrorMessage(payload, text) || `HTTP ${response.status}`
    // 模型名写错 / 已下架 / 未开通是最常见的配文失败原因，补一句可操作提示
    const modelIssue = /does not exist|not found|not exist|not activated|no such model|model.*(invalid|unsupported)|not open/i.test(
      message
    )
    const hint =
      modelIssue && options.modelEnv
        ? `（请检查服务端 .env 的 ${options.modelEnv}，填写服务商可用的模型 ID；方舟模型还需在控制台开通）`
        : ''
    throw new AiError(
      502,
      'AI_PROVIDER_ERROR',
      `${options.label}配文失败：${message}${hint}`.slice(0, 400)
    )
  }
  if (options.signal?.aborted) throw new AiError(499, 'AI_CANCELLED', '已取消配文')
  const content = extractMessageText(payload)
  return { payload: parseCaptionContent(content), model: payload?.model || options.model }
}
