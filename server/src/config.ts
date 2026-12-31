import { existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

try {
  process.loadEnvFile()
} catch {
  // 没有 .env 时使用开发默认值
}

const serverRoot = fileURLToPath(new URL('..', import.meta.url))

function numberFromEnv(key: string, fallback: number): number {
  const value = Number(process.env[key])
  return Number.isFinite(value) && value > 0 ? value : fallback
}

// 允许 0（表示不限制 / 使用默认值）的非负整数配置
function nonNegativeFromEnv(key: string, fallback: number): number {
  const raw = process.env[key]
  if (raw === undefined || raw.trim() === '') return fallback
  const value = Number(raw)
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback
}

function boolFromEnv(key: string, fallback: boolean): boolean {
  const raw = process.env[key]
  if (raw === undefined || raw.trim() === '') return fallback
  const value = raw.trim().toLowerCase()
  return !(value === '0' || value === 'false' || value === 'off' || value === 'no')
}

export const config = {
  port: numberFromEnv('PORT', 8787),
  host: process.env.HOST ?? '0.0.0.0',
  dataDir: path.resolve(serverRoot, process.env.DATA_DIR ?? 'data'),
  dbPath: '',
  blobDir: '',
  postBlobDir: '',
  jwtSecret: process.env.JWT_SECRET ?? 'happyemoji-dev-secret-change-me',
  tokenTtlSeconds: numberFromEnv('TOKEN_TTL_SECONDS', 7 * 24 * 60 * 60),
  maxBlobBytes: numberFromEnv('MAX_BLOB_BYTES', 50 * 1024 * 1024),
  maxJsonBytes: 12 * 1024 * 1024,
  storageQuotaBytes: numberFromEnv('STORAGE_QUOTA_BYTES', 512 * 1024 * 1024),
  // 磁盘余量：低于 MIN 拒绝写入，低于 WARN 在日志 / 管理统计里告警
  diskMinFreeBytes: nonNegativeFromEnv('DISK_MIN_FREE_BYTES', 256 * 1024 * 1024),
  diskWarnFreeBytes: nonNegativeFromEnv('DISK_WARN_FREE_BYTES', 2 * 1024 * 1024 * 1024),
  // 注册治理（默认值，可在管理设置里覆盖并持久化到 app_settings）
  registrationOpen: boolFromEnv('REGISTRATION_OPEN', true),
  registrationInvite: (process.env.INVITE_CODE ?? '').trim(),
  registrationLimit: nonNegativeFromEnv('REGISTRATION_LIMIT', 0),
  newUserQuotaBytes: nonNegativeFromEnv('NEW_USER_QUOTA_BYTES', 0),
  cdnBaseUrl: (process.env.CDN_BASE_URL ?? '').trim().replace(/\/+$/, ''),
  adminUsernames: (process.env.ADMIN_USERNAMES ?? '')
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean),
  // AI 表情工坊：可插拔 Provider（mock / comfyui / siliconflow / ark / openai），Key 只放服务端
  aiProvider: (process.env.AI_PROVIDER ?? 'mock').trim().toLowerCase() || 'mock',
  aiApiKey: (process.env.AI_API_KEY ?? '').trim(),
  aiBaseUrl: (process.env.AI_BASE_URL ?? '').trim().replace(/\/+$/, ''),
  aiModel: (process.env.AI_MODEL ?? '').trim(),
  // 改图模型（硅基流动等：文生与编辑常常是不同模型，如 Kolors 文生 + Qwen-Image-Edit 改图）
  aiModelEdit: (process.env.AI_MODEL_EDIT ?? '').trim(),
  // 配文 / 自动打标用的视觉模型（硅基流动 / OpenAI 兼容走 /chat/completions）
  // 硅基流动的 Qwen2.5-VL 系列已下架，默认用 Qwen3-VL-8B-Instruct（非思考、便宜、快）
  aiCaptionModel:
    (process.env.AI_CAPTION_MODEL ?? '').trim() || 'Qwen/Qwen3-VL-8B-Instruct',
  aiRateLimit: numberFromEnv('AI_RATE_LIMIT', 30),
  // 配文单独限流（便宜、日常用得多，不占用生图额度）
  aiCaptionRateLimit: numberFromEnv('AI_CAPTION_RATE_LIMIT', 120),
  aiTimeoutMs: numberFromEnv('AI_TIMEOUT_MS', 180000),
  // 定时发布调度轮询间隔（毫秒，测试可调小）
  schedulerIntervalMs: numberFromEnv('SCHEDULER_INTERVAL_MS', 30000),
  // 火山方舟（Ark）图像生成：Seedream 系列文生图与参考图改图共用 /images/generations
  arkBaseUrl: (process.env.ARK_BASE_URL ?? 'https://ark.cn-beijing.volces.com/api/v3')
    .trim()
    .replace(/\/+$/, ''),
  arkApiKey: (process.env.ARK_API_KEY ?? '').trim(),
  // Seedream 模型 ID 或推理接入点 ID（如 doubao-seedream-4-0-260415 / ep-xxx）
  arkModel: (process.env.ARK_MODEL ?? '').trim(),
  // 改图模型，留空则与 ARK_MODEL 相同（Seedream 4.0/5.x 文生 / 改图同一个模型）
  arkModelEdit: (process.env.ARK_MODEL_EDIT ?? '').trim(),
  // 方舟配文 / 自动打标用的视觉理解模型（与生图共用 ARK_API_KEY）
  arkCaptionModel:
    (process.env.ARK_CAPTION_MODEL ?? '').trim() || 'doubao-seed-1-6-flash-250828',
  // Seedream 尺寸档位（4.0 支持 1K/2K/4K，5.x 支持 1K/1.5K/2K），留空用 1K
  arkSize: (process.env.ARK_SIZE ?? '').trim(),
  // 方舟可选模型列表（逗号分隔；界面模型下拉用，ARK_MODEL 默认模型会自动排在最前）
  arkModelOptions: (process.env.ARK_MODEL_OPTIONS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean),
  comfyUiBaseUrl: (process.env.COMFYUI_BASE_URL ?? 'http://127.0.0.1:8188')
    .trim()
    .replace(/\/+$/, ''),
  comfyUiWorkflow: process.env.COMFYUI_WORKFLOW
    ? path.resolve(serverRoot, process.env.COMFYUI_WORKFLOW.trim())
    : '',
  comfyUiEditWorkflow: process.env.COMFYUI_WORKFLOW_EDIT
    ? path.resolve(serverRoot, process.env.COMFYUI_WORKFLOW_EDIT.trim())
    : '',
  comfyUiCheckpoint: (process.env.COMFYUI_CHECKPOINT ?? '').trim(),
  comfyUiSize: (process.env.COMFYUI_SIZE ?? '').trim(),
  // 网页端静态目录：显式 WEB_DIR > ./web > ../out/renderer（本地开发）
  webDir: ''
}

const webDirCandidates = [
  process.env.WEB_DIR ? path.resolve(serverRoot, process.env.WEB_DIR) : null,
  path.resolve(serverRoot, 'web'),
  path.resolve(serverRoot, '../out/renderer')
].filter((value): value is string => Boolean(value))
config.webDir =
  webDirCandidates.find((dir) => existsSync(path.join(dir, 'index.html'))) ??
  webDirCandidates[0]

config.dbPath = path.join(config.dataDir, 'happyemoji.db')
config.blobDir = path.join(config.dataDir, 'blobs')
config.postBlobDir = path.join(config.dataDir, 'post-blobs')

mkdirSync(config.dataDir, { recursive: true })
mkdirSync(config.blobDir, { recursive: true })
mkdirSync(config.postBlobDir, { recursive: true })
