export type AiStyle = {
  id: string
  label: string
  prompt: string
}

export const AI_STYLES: AiStyle[] = [
  { id: 'auto', label: '自动', prompt: '' },
  { id: 'cat', label: '猫猫', prompt: 'cute cat character, flat illustration' },
  { id: 'panda', label: '熊猫头', prompt: 'panda head meme character, black and white cartoon' },
  { id: 'shiba', label: '柴犬', prompt: 'shiba inu dog character, cute cartoon' },
  { id: 'anime', label: '二次元', prompt: 'chibi anime character, expressive face, clean line art' },
  { id: '3d', label: '3D', prompt: '3d render character, soft clay-like material, studio lighting' },
  { id: 'pixel', label: '像素', prompt: 'pixel art style, crisp pixels, 32x32' },
  { id: 'clay', label: '粘土', prompt: 'handmade clay figurine, clay texture, cute' },
  { id: 'emoji', label: 'Emoji 合体', prompt: 'cute emoji mashup character, glossy, vibrant' }
]

// 本地 SD 模型对英文提示词更敏感，情绪快捷词直接给英文
export const AI_MOODS: { label: string; prompt: string }[] = [
  { label: '开心', prompt: 'happy smiling expression' },
  { label: '无语', prompt: 'speechless deadpan expression, half-closed annoyed eyes' },
  { label: '震惊', prompt: 'shocked expression, wide eyes, open mouth' },
  { label: '生气', prompt: 'angry expression, puffed cheeks' },
  { label: '委屈', prompt: 'aggrieved teary eyes, sad pout' },
  { label: '摸鱼中', prompt: 'lazy slacking off, relaxed smug face' },
  { label: '收到', prompt: 'confident salute, ok gesture' },
  { label: '谢谢', prompt: 'grateful thankful expression, hands together' },
  { label: '晚安', prompt: 'sleepy expression, yawning' },
  { label: '问号', prompt: 'confused expression, question marks floating' }
]

// 参考图改图的常用指令（点击追加到指令后面）
export const AI_EDIT_PRESETS: { label: string; prompt: string }[] = [
  {
    label: '去掉背景',
    prompt: 'Remove the background and keep only the main subject on a pure white background, keep the character unchanged'
  },
  {
    label: '粘土风',
    prompt: 'Transform into handmade clay figurine style, keep the same character design and pose, pure white background'
  },
  {
    label: '像素风',
    prompt: 'Transform into pixel art style, crisp pixels, keep the same character design and composition'
  },
  {
    label: '高清重绘',
    prompt: 'Redraw with cleaner lines, sharper details and smoother shapes, keep the same character and composition'
  }
]

export const AI_DEFAULT_NEGATIVE =
  'low quality, blurry, watermark, text, letters, ugly, deformed, extra limbs, bad anatomy, cluttered background'

export function aiStyleLabel(styleId: string): string {
  return AI_STYLES.find((style) => style.id === styleId)?.label ?? '自动'
}

export function composeAiPrompt(text: string, styleId: string): string {
  const style = AI_STYLES.find((item) => item.id === styleId)
  const parts = [
    text.trim(),
    style?.prompt ?? '',
    'emoji sticker, single subject, centered, bold clean outlines, simple pure white background'
  ].filter(Boolean)
  return parts.join(', ')
}
