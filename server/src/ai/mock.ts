import { encodePng } from './png.js'
import {
  randomSeed,
  type AiCaptionRequest,
  type AiCaptionResult,
  type AiEditRequest,
  type AiGenerateRequest,
  type AiGenerateResult,
  type AiProvider
} from './types.js'

type Rgb = { r: number; g: number; b: number }

const PALETTE = [
  '#ffd166',
  '#ffb703',
  '#fb8500',
  '#ff8fab',
  '#f28482',
  '#b8a1e3',
  '#90caf9',
  '#80cbc4',
  '#a5d6a7',
  '#ffcc80'
]
const INK: Rgb = { r: 58, g: 46, b: 42 }
const BLUSH: Rgb = { r: 255, g: 143, b: 163 }
const TONGUE: Rgb = { r: 242, g: 132, b: 130 }

function hashString(value: string): number {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function parseHex(hex: string): Rgb {
  const clean = hex.replace('#', '')
  return {
    r: Number.parseInt(clean.slice(0, 2), 16),
    g: Number.parseInt(clean.slice(2, 4), 16),
    b: Number.parseInt(clean.slice(4, 6), 16)
  }
}

function inEllipse(
  x: number,
  y: number,
  centerX: number,
  centerY: number,
  radiusX: number,
  radiusY: number
): boolean {
  const dx = (x - centerX) / radiusX
  const dy = (y - centerY) / radiusY
  return dx * dx + dy * dy <= 1
}

function mixChannel(from: number, to: number, amount: number): number {
  return Math.round(from + (to - from) * amount)
}

// 纯代码画的贴纸风占位表情：白底 + 圆脸 + 不同表情，方便离线演示去白底/裁边/描边全链路
function drawMockSticker(size: number, seed: number, variant: number): Buffer {
  const random = mulberry32(seed)
  const face = parseHex(PALETTE[Math.floor(random() * PALETTE.length)])
  const centerX = size / 2
  const centerY = size / 2 + size * 0.012
  const faceRadius = size * 0.32
  const ringRadius = faceRadius + size * 0.015
  const eyeY = centerY - size * 0.055
  const eyeX = size * 0.115
  const eyeRadius = size * 0.048
  const mouthY = centerY + size * 0.115
  const stroke = Math.max(1.5, size * 0.012)
  const eyeMode = variant % 2
  const mouthMode = variant % 4
  const data = new Uint8Array(size * size * 4)

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const px = x + 0.5
      const py = y + 0.5
      let r = 255
      let g = 255
      let b = 255
      const dx = px - centerX
      const dy = py - centerY
      const dist = Math.hypot(dx, dy)

      if (dist <= ringRadius) {
        r = INK.r
        g = INK.g
        b = INK.b
      }
      if (dist <= faceRadius) {
        r = face.r
        g = face.g
        b = face.b
      }
      if (dist <= faceRadius * 0.94) {
        const blush =
          inEllipse(px, py, centerX - size * 0.2, centerY + size * 0.075, size * 0.065, size * 0.036) ||
          inEllipse(px, py, centerX + size * 0.2, centerY + size * 0.075, size * 0.065, size * 0.036)
        if (blush) {
          r = mixChannel(r, BLUSH.r, 0.45)
          g = mixChannel(g, BLUSH.g, 0.45)
          b = mixChannel(b, BLUSH.b, 0.45)
        }
      }

      if (eyeMode === 0) {
        const leftEye = inEllipse(px, py, centerX - eyeX, eyeY, eyeRadius, eyeRadius * 1.25)
        const rightEye = inEllipse(px, py, centerX + eyeX, eyeY, eyeRadius, eyeRadius * 1.25)
        if (leftEye || rightEye) {
          r = INK.r
          g = INK.g
          b = INK.b
        } else if (
          inEllipse(px, py, centerX - eyeX + eyeRadius * 0.35, eyeY - eyeRadius * 0.4, eyeRadius * 0.28, eyeRadius * 0.28) ||
          inEllipse(px, py, centerX + eyeX + eyeRadius * 0.35, eyeY - eyeRadius * 0.4, eyeRadius * 0.28, eyeRadius * 0.28)
        ) {
          r = 255
          g = 255
          b = 255
        }
      } else if (
        Math.abs(py - eyeY) <= stroke * 0.6 &&
        (Math.abs(px - (centerX - eyeX)) <= eyeRadius * 0.95 ||
          Math.abs(px - (centerX + eyeX)) <= eyeRadius * 0.95)
      ) {
        r = INK.r
        g = INK.g
        b = INK.b
      }

      if (mouthMode === 0) {
        const mouthDx = px - centerX
        const mouthDy = py - (mouthY - size * 0.045)
        const mouthDist = Math.hypot(mouthDx, mouthDy)
        if (Math.abs(mouthDist - size * 0.1) <= stroke && py > mouthY - size * 0.02) {
          r = INK.r
          g = INK.g
          b = INK.b
        }
      } else if (mouthMode === 1) {
        if (Math.abs(py - mouthY) <= stroke * 0.6 && Math.abs(px - centerX) <= size * 0.075) {
          r = INK.r
          g = INK.g
          b = INK.b
        }
      } else if (mouthMode === 2) {
        if (inEllipse(px, py, centerX, mouthY + size * 0.012, size * 0.06, size * 0.075)) {
          r = INK.r
          g = INK.g
          b = INK.b
          if (inEllipse(px, py, centerX, mouthY + size * 0.06, size * 0.035, size * 0.025)) {
            r = TONGUE.r
            g = TONGUE.g
            b = TONGUE.b
          }
        }
      } else {
        const ellipse =
          ((px - centerX) / (size * 0.045)) ** 2 + ((py - mouthY) / (size * 0.055)) ** 2
        if (Math.abs(ellipse - 1) <= 0.28) {
          r = INK.r
          g = INK.g
          b = INK.b
        }
      }

      const offset = (y * size + x) * 4
      data[offset] = r
      data[offset + 1] = g
      data[offset + 2] = b
      data[offset + 3] = 255
    }
  }

  return encodePng(size, size, data)
}

export class MockProvider implements AiProvider {
  id = 'mock'
  label = '演示模式（Mock）'
  model = 'mock-sticker-v1'
  captionModel = 'mock-caption-v1'
  capabilities = { generate: true, edit: true, caption: true }

  async generate(request: AiGenerateRequest): Promise<AiGenerateResult> {
    const requested = request.size ?? 512
    const size = Math.min(1024, Math.max(256, Math.round(requested / 8) * 8))
    const baseSeed = request.seed ?? randomSeed()
    const promptHash = hashString(request.prompt)
    const images = Array.from({ length: request.count }, (_, index) => ({
      data: drawMockSticker(size, (baseSeed + promptHash + index * 7919) >>> 0, index),
      mime: 'image/png'
    }))
    return { images, seed: baseSeed, model: this.model }
  }

  async edit(request: AiEditRequest): Promise<AiGenerateResult> {
    // mock 不真正读参考图，只根据指令和参考图数量生成不同占位表情，方便离线演示完整改图流程
    return this.generate({
      prompt: `${request.prompt} #edit${request.images.length}`,
      negative: request.negative,
      count: request.count,
      size: request.size ?? 512,
      seed: request.seed
    })
  }

  // 演示配文：固定返回一组结构完整的示例，方便离线演示与测试（不真正读图）
  async caption(request: AiCaptionRequest): Promise<AiCaptionResult> {
    const hint = (request.hint ?? '').trim()
    const variant = hashString(hint || 'mock') % 3
    const examples = [
      {
        title: '摸鱼小猫',
        description: '一只圆滚滚的卡通橘猫趴在桌边，眯着眼睛嘴角带笑，旁边放着一条小鱼干，整体是暖黄色调。',
        meme: '摸鱼',
        captions: [
          { tone: '可爱', text: '今天也要元气满满地摸鱼喵～' },
          { tone: '吐槽', text: '活是干不完的，鱼是摸不完的。' },
          { tone: '阴阳', text: '收到，马上处理（指先摸十分钟鱼）。' }
        ],
        tags: ['摸鱼', '打工人', '猫猫', '可爱']
      },
      {
        title: '无语望天',
        description: '一个卡通小人翻着白眼、嘴巴抿成一条直线，头顶飘着几道黑色短线，背景是浅灰色。',
        meme: '我真的会谢',
        captions: [
          { tone: '可爱', text: '人家只是有一点点无语啦～' },
          { tone: '吐槽', text: '行吧，你开心就好，我先沉默了。' },
          { tone: '阴阳', text: '哇，好厉害哦，真是让我大开眼界呢。' }
        ],
        tags: ['无语', '翻白眼', '阴阳怪气', '日常']
      },
      {
        title: '元气点赞',
        description: '一只卡通小动物竖起大拇指，眼睛弯成月牙，周围点缀着几颗闪光符号，画面色调明亮。',
        meme: '泰裤辣',
        captions: [
          { tone: '可爱', text: '好耶！给你比一个大大的心～' },
          { tone: '吐槽', text: '可以可以，这波我勉强认可。' },
          { tone: '阴阳', text: '不错不错，继续保持，别骄傲。' }
        ],
        tags: ['点赞', '开心', '加油', '鼓励']
      }
    ]
    const picked = examples[variant]
    return {
      ...picked,
      captions: picked.captions.map((item) => ({ ...item })),
      tags: [...picked.tags],
      model: this.captionModel
    }
  }
}
