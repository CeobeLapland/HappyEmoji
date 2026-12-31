import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { config } from '../config.js'
import {
  AiError,
  randomSeed,
  type AiEditRequest,
  type AiGenerateRequest,
  type AiGenerateResult,
  type AiImage,
  type AiProbe,
  type AiProvider,
  type AiReferenceImage
} from './types.js'

type WorkflowNode = { class_type: string; inputs: Record<string, unknown> }
type Workflow = Record<string, WorkflowNode>

type ComfyImageRef = { filename: string; subfolder: string; type: string }

type ComfyHistoryEntry = {
  outputs?: Record<string, { images?: Array<{ filename?: string; subfolder?: string; type?: string }> }>
  status?: { status_str?: string; completed?: boolean; messages?: unknown }
}

export type ComfyUiOptions = {
  baseUrl?: string
  workflowPath?: string
  editWorkflowPath?: string
  checkpoint?: string
  size?: string
  timeoutMs?: number
  pollMs?: number
}

const DEFAULT_NEGATIVE =
  'low quality, blurry, watermark, text, letters, ugly, deformed, extra limbs, bad anatomy'

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function defaultWorkflow(checkpoint: string): Workflow {
  return {
    '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: checkpoint } },
    '2': { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['1', 1] } },
    '3': { class_type: 'CLIPTextEncode', inputs: { text: DEFAULT_NEGATIVE, clip: ['1', 1] } },
    '4': { class_type: 'EmptyLatentImage', inputs: { width: 512, height: 512, batch_size: 1 } },
    '5': {
      class_type: 'KSampler',
      inputs: {
        seed: 1,
        steps: 25,
        cfg: 7,
        sampler_name: 'euler',
        scheduler: 'normal',
        denoise: 1,
        model: ['1', 0],
        positive: ['2', 0],
        negative: ['3', 0],
        latent_image: ['4', 0]
      }
    },
    '6': { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
    '7': { class_type: 'SaveImage', inputs: { filename_prefix: 'happyemoji', images: ['6', 0] } }
  }
}

// SDXL / Flux / SD3 等大模型默认 1024，其余（SD1.5）用 512 更快
function autoSize(checkpoint: string): number {
  return /xl|flux|sd3|sd_3|qwen|hunyuan|kolors|1024/i.test(checkpoint) ? 1024 : 512
}

function isLink(value: unknown): value is [string, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === 'string' &&
    typeof value[1] === 'number'
  )
}

function hasPromptInput(node: WorkflowNode): boolean {
  return typeof node.inputs.text === 'string' || typeof node.inputs.prompt === 'string'
}

// 沿 conditioning 连线找到真正存提示词的文本节点（兼容 FluxGuidance 等中间节点）
function resolveTextNode(workflow: Workflow, link: unknown, depth = 0): string | null {
  if (!isLink(link) || depth > 8) return null
  const node = workflow[link[0]]
  if (!node) return null
  if (hasPromptInput(node)) return link[0]
  for (const value of Object.values(node.inputs)) {
    if (isLink(value)) {
      const found = resolveTextNode(workflow, value, depth + 1)
      if (found) return found
    }
  }
  return null
}

// 兼容两类文本节点：CLIPTextEncode（inputs.text）与 Qwen-Image 2.1 的 TextEncodeQwenImage21（inputs.prompt / negative_prompt）
function setPositivePrompt(node: WorkflowNode, prompt: string): void {
  if (typeof node.inputs.prompt === 'string') {
    node.inputs.prompt = prompt
    if (typeof node.inputs.negative_prompt === 'string') node.inputs.negative_prompt = ''
  } else {
    node.inputs.text = prompt
  }
}

function setNegativePrompt(node: WorkflowNode, negative: string): void {
  if (typeof node.inputs.negative_prompt === 'string') node.inputs.negative_prompt = negative
  else if (typeof node.inputs.text === 'string') node.inputs.text = negative
}

export function applyWorkflow(
  workflow: Workflow,
  options: {
    prompt: string
    negative: string
    count: number
    size: number
    seed: number
    checkpoint?: string
  }
): Workflow {
  const patched = JSON.parse(JSON.stringify(workflow)) as Workflow
  const nodes = Object.entries(patched)

  if (options.checkpoint) {
    for (const [, node] of nodes) {
      if (node.class_type === 'CheckpointLoaderSimple' && 'ckpt_name' in node.inputs) {
        node.inputs.ckpt_name = options.checkpoint
      }
    }
  }

  const samplers = nodes.filter(([, node]) => /KSampler/i.test(node.class_type))
  const textNodeIds = new Set<string>()
  for (const [, sampler] of samplers) {
    const positiveId = resolveTextNode(patched, sampler.inputs.positive)
    const negativeId = resolveTextNode(patched, sampler.inputs.negative)
    if (positiveId) {
      const node = patched[positiveId]
      setPositivePrompt(node, options.prompt)
      // 同一个节点同时带 prompt / negative_prompt（如 TextEncodeQwenImage21）时一并写入负向
      if (typeof node.inputs.negative_prompt === 'string') {
        node.inputs.negative_prompt = options.negative
      }
      textNodeIds.add(positiveId)
    }
    if (negativeId && negativeId !== positiveId) {
      setNegativePrompt(patched[negativeId], options.negative)
      textNodeIds.add(negativeId)
    }
    if ('seed' in sampler.inputs) sampler.inputs.seed = options.seed
    if ('noise_seed' in sampler.inputs) sampler.inputs.noise_seed = options.seed
  }

  if (textNodeIds.size === 0) {
    // 兜底：找不到采样器连线时，把前两个文本节点当作正向/负向
    const clipNodes = nodes.filter(([, node]) => hasPromptInput(node))
    if (clipNodes.length === 0) {
      throw new AiError(
        500,
        'COMFYUI_WORKFLOW_INVALID',
        '工作流里找不到可替换的提示词节点（CLIPTextEncode / TextEncodeQwenImage21）'
      )
    }
    setPositivePrompt(clipNodes[0][1], options.prompt)
    if (clipNodes[0][1].inputs.negative_prompt !== undefined) {
      setNegativePrompt(clipNodes[0][1], options.negative)
    } else if (clipNodes[1]) {
      setNegativePrompt(clipNodes[1][1], options.negative)
    }
  }

  for (const [, node] of nodes) {
    if (
      typeof node.inputs.width === 'number' &&
      typeof node.inputs.height === 'number' &&
      /Empty|Latent/i.test(node.class_type)
    ) {
      node.inputs.width = options.size
      node.inputs.height = options.size
      if ('batch_size' in node.inputs) node.inputs.batch_size = options.count
    }
    if (node.class_type === 'RandomNoise' && 'noise_seed' in node.inputs) {
      node.inputs.noise_seed = options.seed
    }
    if (node.class_type === 'SaveImage' && 'filename_prefix' in node.inputs) {
      node.inputs.filename_prefix = 'happyemoji'
    }
  }

  return patched
}

// 参考图编辑：把上传到 ComfyUI 的图片名填进 LoadImage 节点；参考图少于节点数时裁掉多余 LoadImage 及其连线
export function applyEditWorkflow(
  workflow: Workflow,
  options: {
    uploadedImages: string[]
    prompt: string
    negative: string
    count: number
    size: number
    seed: number
    checkpoint?: string
  }
): Workflow {
  const patched = JSON.parse(JSON.stringify(workflow)) as Workflow
  const loadImageIds = Object.keys(patched)
    .filter((id) => patched[id].class_type === 'LoadImage')
    .sort((a, b) => (Number(a) || 0) - (Number(b) || 0) || a.localeCompare(b))
  if (loadImageIds.length === 0) {
    throw new AiError(500, 'COMFYUI_WORKFLOW_INVALID', '编辑工作流里找不到 LoadImage 节点')
  }
  if (options.uploadedImages.length > loadImageIds.length) {
    throw new AiError(
      400,
      'AI_EDIT_TOO_MANY_IMAGES',
      `当前编辑工作流最多支持 ${loadImageIds.length} 张参考图`
    )
  }
  const removedIds = new Set<string>()
  loadImageIds.forEach((id, index) => {
    const uploaded = options.uploadedImages[index]
    if (uploaded) {
      patched[id].inputs.image = uploaded
    } else {
      removedIds.add(id)
      delete patched[id]
    }
  })
  // 删除指向被裁掉 LoadImage 的输入（例如 TextEncodeQwenImage21 的 images.image_2）
  for (const node of Object.values(patched)) {
    for (const [key, value] of Object.entries(node.inputs)) {
      if (isLink(value) && removedIds.has(value[0])) delete node.inputs[key]
    }
  }
  return applyWorkflow(patched, {
    prompt: options.prompt,
    negative: options.negative,
    count: options.count,
    size: options.size,
    seed: options.seed,
    checkpoint: options.checkpoint
  })
}

// 读取自定义工作流里 Empty*Latent* 节点的默认宽高，作为「尺寸自动」时的默认值
function workflowDefaultSize(workflow: Workflow): number | null {
  for (const node of Object.values(workflow)) {
    if (
      /Empty|Latent/i.test(node.class_type) &&
      typeof node.inputs.width === 'number' &&
      node.inputs.width >= 256 &&
      node.inputs.width <= 1280
    ) {
      return node.inputs.width
    }
  }
  return null
}

function extractComfyError(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return ''
  const body = payload as {
    error?: { message?: string; details?: string } | string
    node_errors?: Record<string, { errors?: Array<{ message?: string; details?: string }> }>
  }
  const parts: string[] = []
  if (typeof body.error === 'string') parts.push(body.error)
  else if (body.error?.message) parts.push(body.error.message)
  if (body.node_errors) {
    for (const [nodeId, nodeError] of Object.entries(body.node_errors)) {
      const first = nodeError.errors?.[0]
      if (first?.message) {
        parts.push(`节点 ${nodeId}: ${first.message}${first.details ? `（${first.details}）` : ''}`)
      }
    }
  }
  return parts.join('；').slice(0, 300)
}

function extractExecutionError(messages: unknown): string {
  if (!Array.isArray(messages)) return ''
  for (const item of messages) {
    if (Array.isArray(item) && item[0] === 'execution_error' && item[1] && typeof item[1] === 'object') {
      const info = item[1] as { exception_message?: string; node_type?: string }
      if (info.exception_message) {
        return `${info.node_type ? `${info.node_type}: ` : ''}${info.exception_message}`.slice(0, 300)
      }
    }
  }
  return ''
}

function collectImages(entry: ComfyHistoryEntry | undefined): ComfyImageRef[] {
  if (!entry?.outputs) return []
  const images: ComfyImageRef[] = []
  const nodeIds = Object.keys(entry.outputs).sort(
    (a, b) => (Number(a) || 0) - (Number(b) || 0) || a.localeCompare(b)
  )
  for (const nodeId of nodeIds) {
    const list = entry.outputs[nodeId]?.images
    if (!Array.isArray(list)) continue
    for (const item of list) {
      if (item && typeof item.filename === 'string') {
        images.push({
          filename: item.filename,
          subfolder: typeof item.subfolder === 'string' ? item.subfolder : '',
          type: typeof item.type === 'string' ? item.type : 'output'
        })
      }
    }
  }
  return images
}

export class ComfyUiProvider implements AiProvider {
  id = 'comfyui'
  label = '本地 ComfyUI'
  private options: ComfyUiOptions

  constructor(options: ComfyUiOptions = {}) {
    this.options = options
  }

  get capabilities() {
    return {
      generate: true,
      edit: Boolean(this.options.editWorkflowPath ?? config.comfyUiEditWorkflow),
      caption: false
    }
  }

  features = { maxRefImages: 2, supportsSize: true, supportsNegative: true, editSlow: true }

  get model(): string {
    const workflowPath = this.options.workflowPath ?? config.comfyUiWorkflow
    if (workflowPath) return workflowPath.split(/[\\/]/).pop() || '自定义工作流'
    return (this.options.checkpoint ?? config.comfyUiCheckpoint ?? '') || 'ComfyUI（自动检测模型）'
  }

  private baseUrl(): string {
    return (this.options.baseUrl ?? config.comfyUiBaseUrl).replace(/\/+$/, '')
  }

  private async request(pathname: string, init: RequestInit, timeoutMs: number): Promise<Response> {
    try {
      return await fetch(`${this.baseUrl()}${pathname}`, {
        ...init,
        signal: AbortSignal.timeout(Math.max(1000, timeoutMs))
      })
    } catch (error) {
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        throw new AiError(504, 'AI_TIMEOUT', '本地模型响应超时，请稍后重试（可调大 AI_TIMEOUT_MS）')
      }
      throw new AiError(
        503,
        'COMFYUI_OFFLINE',
        `连不上本地 ComfyUI（${this.baseUrl()}），请先启动 ComfyUI`
      )
    }
  }

  async probe(): Promise<AiProbe> {
    try {
      const response = await this.request('/system_stats', { method: 'GET' }, 1800)
      return response.ok
        ? { online: true }
        : { online: false, detail: `ComfyUI 返回 HTTP ${response.status}` }
    } catch (error) {
      return { online: false, detail: error instanceof Error ? error.message : '连不上 ComfyUI' }
    }
  }

  private async resolveCheckpoint(): Promise<string> {
    const response = await this.request('/object_info/CheckpointLoaderSimple', { method: 'GET' }, 8000)
    if (!response.ok) {
      throw new AiError(502, 'COMFYUI_ERROR', `读取 ComfyUI 模型列表失败（HTTP ${response.status}）`)
    }
    const data = (await response.json()) as {
      CheckpointLoaderSimple?: { input?: { required?: { ckpt_name?: unknown } } }
    }
    const ckptInput = data.CheckpointLoaderSimple?.input?.required?.ckpt_name
    const list = Array.isArray(ckptInput) && Array.isArray(ckptInput[0]) ? (ckptInput[0] as unknown[]) : []
    const first = list.find((item): item is string => typeof item === 'string' && item.length > 0)
    if (!first) {
      throw new AiError(
        503,
        'COMFYUI_NO_CHECKPOINT',
        'ComfyUI 里还没有可用的模型，请先放入一个 checkpoint（或设置 COMFYUI_CHECKPOINT）'
      )
    }
    return first
  }

  private loadWorkflowFile(workflowPath: string): Workflow {
    try {
      const parsed = JSON.parse(readFileSync(workflowPath, 'utf8')) as unknown
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('不是 API 格式工作流 JSON')
      }
      return parsed as Workflow
    } catch (error) {
      throw new AiError(
        500,
        'COMFYUI_WORKFLOW_INVALID',
        `读取自定义工作流失败：${error instanceof Error ? error.message : '格式不正确'}`
      )
    }
  }

  private clampSize(requested: number | undefined, fallback: number): number {
    const sizeOption = this.options.size ?? config.comfyUiSize
    const value = requested ?? (sizeOption ? Number(sizeOption) : 0)
    return Number.isFinite(value) && value > 0
      ? Math.min(1280, Math.max(256, Math.round(value / 8) * 8))
      : fallback
  }

  private async executeWorkflow(
    workflow: Workflow,
    count: number,
    timeoutMs: number,
    pollMs: number
  ): Promise<AiImage[]> {
    const promptResponse = await this.request(
      '/prompt',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: workflow, client_id: randomUUID() })
      },
      Math.min(timeoutMs, 30000)
    )
    const promptText = await promptResponse.text()
    let promptPayload: { prompt_id?: string } | null = null
    try {
      promptPayload = promptText ? (JSON.parse(promptText) as { prompt_id?: string }) : null
    } catch {
      promptPayload = null
    }
    if (!promptResponse.ok || !promptPayload?.prompt_id) {
      const message =
        extractComfyError(promptPayload) || `ComfyUI 拒绝了工作流（HTTP ${promptResponse.status}）`
      throw new AiError(502, 'COMFYUI_WORKFLOW_ERROR', message)
    }
    const promptId = promptPayload.prompt_id

    const deadline = Date.now() + timeoutMs
    let imageRefs: ComfyImageRef[] = []
    while (Date.now() < deadline) {
      const remaining = deadline - Date.now()
      const historyResponse = await this.request(
        `/history/${encodeURIComponent(promptId)}`,
        { method: 'GET' },
        Math.min(15000, Math.max(2000, remaining))
      )
      if (historyResponse.ok) {
        const history = (await historyResponse.json()) as Record<string, ComfyHistoryEntry | undefined>
        const entry = history[promptId]
        if (entry?.status?.status_str === 'error') {
          throw new AiError(
            502,
            'COMFYUI_FAILED',
            extractExecutionError(entry.status.messages) || 'ComfyUI 执行工作流失败'
          )
        }
        const collected = collectImages(entry)
        if (collected.length > 0) {
          imageRefs = collected
          break
        }
      }
      await sleep(pollMs)
    }

    if (imageRefs.length === 0) {
      void fetch(`${this.baseUrl()}/interrupt`, { method: 'POST' }).catch(() => {})
      throw new AiError(504, 'AI_TIMEOUT', '本地模型生成超时，请稍后重试（可调大 AI_TIMEOUT_MS）')
    }

    const images: AiImage[] = []
    for (const ref of imageRefs.slice(0, count)) {
      const query = new URLSearchParams({
        filename: ref.filename,
        subfolder: ref.subfolder,
        type: ref.type
      })
      const viewResponse = await this.request(`/view?${query.toString()}`, { method: 'GET' }, 20000)
      if (!viewResponse.ok) {
        throw new AiError(502, 'COMFYUI_ERROR', `下载 ComfyUI 生成结果失败（HTTP ${viewResponse.status}）`)
      }
      const lower = ref.filename.toLowerCase()
      const mime = lower.endsWith('.webp')
        ? 'image/webp'
        : /\.jpe?g$/.test(lower)
          ? 'image/jpeg'
          : 'image/png'
      images.push({ data: Buffer.from(await viewResponse.arrayBuffer()), mime })
    }
    if (images.length === 0) {
      throw new AiError(502, 'COMFYUI_NO_OUTPUT', 'ComfyUI 没有返回图片')
    }
    return images
  }

  private async uploadReferenceImage(image: AiReferenceImage, index: number): Promise<string> {
    const ext = image.mime.includes('jpeg') ? 'jpg' : image.mime.includes('webp') ? 'webp' : 'png'
    const filename = `happyemoji-ref-${randomUUID()}.${ext}`
    const form = new FormData()
    form.append('image', new Blob([new Uint8Array(image.data)], { type: image.mime }), filename)
    form.append('overwrite', 'true')
    const response = await this.request('/upload/image', { method: 'POST', body: form }, 30000)
    const text = await response.text()
    let payload: { name?: string; subfolder?: string } | null = null
    try {
      payload = text ? (JSON.parse(text) as { name?: string; subfolder?: string }) : null
    } catch {
      payload = null
    }
    if (!response.ok || !payload?.name) {
      throw new AiError(
        502,
        'COMFYUI_UPLOAD_FAILED',
        `上传参考图 ${index + 1} 到 ComfyUI 失败（HTTP ${response.status}）`
      )
    }
    return payload.subfolder ? `${payload.subfolder}/${payload.name}` : payload.name
  }

  async generate(request: AiGenerateRequest): Promise<AiGenerateResult> {
    const timeoutMs = this.options.timeoutMs ?? config.aiTimeoutMs
    const pollMs = this.options.pollMs ?? 600
    const workflowPath = this.options.workflowPath ?? config.comfyUiWorkflow
    const explicitCheckpoint = this.options.checkpoint ?? config.comfyUiCheckpoint
    // 自定义工作流可能不用 CheckpointLoaderSimple（如 Flux 用 UNETLoader），所以只有内置工作流才自动探测 checkpoint
    const checkpoint = workflowPath
      ? explicitCheckpoint || '自定义工作流'
      : explicitCheckpoint || (await this.resolveCheckpoint())
    const workflow = workflowPath ? this.loadWorkflowFile(workflowPath) : defaultWorkflow(checkpoint)
    const seed = request.seed ?? randomSeed()
    const size = this.clampSize(
      request.size,
      workflowPath ? workflowDefaultSize(workflow) ?? 1024 : autoSize(checkpoint)
    )

    const patched = applyWorkflow(workflow, {
      prompt: request.prompt,
      negative: request.negative || DEFAULT_NEGATIVE,
      count: request.count,
      size,
      seed,
      checkpoint: explicitCheckpoint || undefined
    })
    const images = await this.executeWorkflow(patched, request.count, timeoutMs, pollMs)
    return { images, seed, model: workflowPath ? this.model : checkpoint }
  }

  async edit(request: AiEditRequest): Promise<AiGenerateResult> {
    const editWorkflowPath = this.options.editWorkflowPath ?? config.comfyUiEditWorkflow
    if (!editWorkflowPath) {
      throw new AiError(
        501,
        'AI_EDIT_UNSUPPORTED',
        '服务端未配置参考图编辑工作流（请在 server/.env 设置 COMFYUI_WORKFLOW_EDIT）'
      )
    }
    if (request.images.length === 0) {
      throw new AiError(400, 'AI_EDIT_NO_IMAGE', '请先上传一张参考图')
    }
    const timeoutMs = this.options.timeoutMs ?? config.aiTimeoutMs
    const pollMs = this.options.pollMs ?? 600
    const workflow = this.loadWorkflowFile(editWorkflowPath)
    const loadImageCount = Object.values(workflow).filter(
      (node) => node.class_type === 'LoadImage'
    ).length
    if (loadImageCount === 0) {
      throw new AiError(500, 'COMFYUI_WORKFLOW_INVALID', '编辑工作流里找不到 LoadImage 节点')
    }
    if (request.images.length > loadImageCount) {
      throw new AiError(
        400,
        'AI_EDIT_TOO_MANY_IMAGES',
        `当前编辑工作流最多支持 ${loadImageCount} 张参考图`
      )
    }

    const seed = request.seed ?? randomSeed()
    const size = this.clampSize(request.size, workflowDefaultSize(workflow) ?? 768)
    const uploadedImages: string[] = []
    for (let index = 0; index < request.images.length; index += 1) {
      uploadedImages.push(await this.uploadReferenceImage(request.images[index], index))
    }
    const explicitCheckpoint = this.options.checkpoint ?? config.comfyUiCheckpoint
    const patched = applyEditWorkflow(workflow, {
      uploadedImages,
      prompt: request.prompt,
      negative: request.negative || DEFAULT_NEGATIVE,
      count: request.count,
      size,
      seed,
      checkpoint: explicitCheckpoint || undefined
    })
    const images = await this.executeWorkflow(patched, request.count, timeoutMs, pollMs)
    return {
      images,
      seed,
      model: editWorkflowPath.split(/[\\/]/).pop() || '自定义工作流'
    }
  }
}
