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

// 情绪快捷词：直接插入中文短句（Qwen / Kolors 等中文模型理解好；本地 SD 用户可自行改英文）
export const AI_MOODS: { label: string; prompt: string }[] = [
  { label: '开心', prompt: '开心地笑' },
  { label: '无语', prompt: '无语的表情，翻白眼' },
  { label: '震惊', prompt: '震惊的表情，眼睛睁大、嘴巴张开' },
  { label: '生气', prompt: '生气的表情，鼓起腮帮' },
  { label: '委屈', prompt: '委屈的表情，眼含泪光' },
  { label: '摸鱼中', prompt: '摸鱼中，懒洋洋地坏笑' },
  { label: '收到', prompt: '收到，比出 OK 手势' },
  { label: '谢谢', prompt: '谢谢，感激地双手合十' },
  { label: '晚安', prompt: '晚安，困困地打哈欠' },
  { label: '问号', prompt: '疑惑的表情，头上飘着问号' }
]

// 参考图改图的常用指令（点击追加到指令后面）
export const AI_EDIT_PRESETS: { label: string; prompt: string }[] = [
  { label: '去掉背景', prompt: '去掉背景，只保留主体在纯白背景上，角色保持不变' },
  { label: '粘土风', prompt: '改成手工粘土玩偶风格，保持角色设计、姿势和纯白背景' },
  { label: '像素风', prompt: '改成像素画风格，像素清晰，保持角色设计和构图' },
  { label: '高清重绘', prompt: '重绘得更干净：线条更清晰、细节更精细、形状更平滑，保持角色和构图' }
]

// 文生空状态的示例（点一下填入描述和风格）
export const AI_EXAMPLES: { label: string; text: string; styleId: string }[] = [
  { label: '震惊猫猫', text: '一只震惊的橘猫，眼睛瞪大、嘴巴张开', styleId: 'cat' },
  { label: '无语熊猫头', text: '一只无语的熊猫头，翻白眼', styleId: 'panda' },
  { label: '摸鱼打工人', text: '一个摸鱼坏笑的打工人，简笔表情包', styleId: 'auto' },
  { label: '谢谢老板', text: '感激地双手合十道谢的小人', styleId: 'auto' }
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
