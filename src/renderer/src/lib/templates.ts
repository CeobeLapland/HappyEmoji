import type { TextLayer } from './editor'

export type TextTemplateLayer = Omit<TextLayer, 'id' | 'visible' | 'locked'>

export type TextTemplate = {
  id: string
  name: string
  createdAt: number
  layer: TextTemplateLayer
}

const STORAGE_KEY = 'happyemoji:text-templates'
const MAX_TEMPLATES = 30

function writeTemplates(templates: TextTemplate[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(templates))
  } catch {
    // 本地存储写满时不阻塞编辑，模板只在当前会话生效。
  }
}

export function readTextTemplates(): TextTemplate[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is TextTemplate =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as TextTemplate).id === 'string' &&
        typeof (item as TextTemplate).name === 'string' &&
        typeof (item as TextTemplate).layer === 'object' &&
        (item as TextTemplate).layer !== null
    )
  } catch {
    return []
  }
}

export function saveTextTemplate(
  layer: TextTemplateLayer,
  name: string
): TextTemplate[] {
  const template: TextTemplate = {
    id: crypto.randomUUID(),
    name,
    createdAt: Date.now(),
    layer
  }
  const next = [template, ...readTextTemplates()].slice(0, MAX_TEMPLATES)
  writeTemplates(next)
  return next
}

export function deleteTextTemplate(id: string): TextTemplate[] {
  const next = readTextTemplates().filter((template) => template.id !== id)
  writeTemplates(next)
  return next
}
