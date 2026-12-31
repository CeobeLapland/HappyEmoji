import { config } from '../config.js'
import { ComfyUiProvider } from './comfyui.js'
import { MockProvider } from './mock.js'
import { OpenAiCompatProvider } from './openai.js'
import { SiliconFlowProvider } from './siliconflow.js'
import type { AiProvider } from './types.js'

export function getAiProvider(): AiProvider {
  const name = config.aiProvider
  if (name === 'comfyui') return new ComfyUiProvider()
  if (name === 'siliconflow') return new SiliconFlowProvider()
  if (name === 'openai' || name === 'openai-compatible') return new OpenAiCompatProvider()
  return new MockProvider()
}
