import { app } from 'electron'
import { existsSync, mkdirSync } from 'fs'
import { join } from 'path'
import { createWorker, OEM, type Worker } from 'tesseract.js'
import type { OcrResult } from '../shared/types'

const OCR_LANGS = ['chi_sim', 'eng']

let workerPromise: Promise<Worker> | null = null

function modelDir(): string {
  const packaged = join(process.resourcesPath, 'tessdata')
  if (existsSync(join(packaged, 'chi_sim.traineddata.gz'))) return packaged
  return join(__dirname, '../../resources/tessdata')
}

function cacheDir(): string {
  const dir = join(app.getPath('userData'), 'ocr-cache')
  mkdirSync(dir, { recursive: true })
  return dir
}

function workerPath(): string | undefined {
  const packaged = join(
    process.resourcesPath,
    'app.asar.unpacked',
    'node_modules',
    'tesseract.js',
    'src',
    'worker-script',
    'node',
    'index.js'
  )
  return existsSync(packaged) ? packaged : undefined
}

function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const dir = modelDir()
      for (const lang of OCR_LANGS) {
        const file = join(dir, `${lang}.traineddata.gz`)
        if (!existsSync(file)) {
          throw new Error(`缺少 OCR 模型：${file}`)
        }
      }

      const options: {
        langPath: string
        cachePath: string
        workerPath?: string
      } = {
        langPath: dir,
        cachePath: cacheDir()
      }
      const workerScript = workerPath()
      if (workerScript) options.workerPath = workerScript

      return createWorker(OCR_LANGS, OEM.LSTM_ONLY, {
        ...options,
        logger: () => {}
      })
    })().catch((error) => {
      workerPromise = null
      throw error
    })
  }

  return workerPromise
}

export async function recognizeImage(data: Uint8Array): Promise<OcrResult> {
  if (data.length === 0) throw new Error('图片内容为空')

  const started = Date.now()
  const worker = await getWorker()
  const result = await worker.recognize(Buffer.from(data))

  return {
    text: String(result.data.text ?? '')
      .replace(/\r\n/g, '\n')
      .trim(),
    confidence: Math.round(Number(result.data.confidence) || 0),
    durationMs: Date.now() - started
  }
}

export async function shutdownOcr(): Promise<void> {
  const pending = workerPromise
  if (!pending) return
  workerPromise = null
  try {
    const worker = await pending
    await worker.terminate()
  } catch {
    // 关闭时忽略 OCR 清理失败
  }
}
