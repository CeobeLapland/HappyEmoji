export type AiGenerateRequest = {
  prompt: string
  negative: string
  count: number
  size?: number
  seed?: number
}

export type AiImage = {
  data: Buffer
  mime: string
}

export type AiGenerateResult = {
  images: AiImage[]
  seed: number
  model: string
}

export type AiReferenceImage = {
  data: Buffer
  mime: string
}

export type AiEditRequest = {
  prompt: string
  negative: string
  count: number
  size?: number
  seed?: number
  images: AiReferenceImage[]
}

export type AiCapabilities = {
  generate: boolean
  edit: boolean
}

export type AiProbe = {
  online: boolean
  detail?: string
}

export type AiProvider = {
  id: string
  label: string
  model: string
  capabilities: AiCapabilities
  probe?: () => Promise<AiProbe>
  generate: (request: AiGenerateRequest) => Promise<AiGenerateResult>
  edit?: (request: AiEditRequest) => Promise<AiGenerateResult>
}

export class AiError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'AiError'
    this.status = status
    this.code = code
  }
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 2147483647)
}
