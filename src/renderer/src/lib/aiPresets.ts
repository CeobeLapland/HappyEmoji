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

// 改图玩法：选中后决定「参考图的角色标签 + 指令框提示 + 需要几张参考图」，并把玩法指令填进指令框
// （只是预填指令的快捷方式，不锁死，用户仍可自由改写 / 混合）
export type AiEditPlay = {
  id: string
  label: string
  // 该玩法下图1 / 图2 / 图3… 的角色标签
  refLabels: string[]
  // 点击玩法时填入 / 追加的指令模板；空字符串表示只切标签和提示、不改指令
  prompt: string
  // 至少需要几张参考图
  minRefs: number
  // 该玩法下指令框的占位提示
  placeholder: string
}

export const AI_EDIT_PLAYS: AiEditPlay[] = [
  {
    id: 'free',
    label: '自由',
    refLabels: ['底图 / 模板', '角色', '参考'],
    prompt: '',
    minRefs: 1,
    placeholder:
      '例如：把表情改成震惊，保持角色和画风不变；或「把图1的角色换成图2的角色，保留构图」'
  },
  {
    id: 'expression',
    label: '改表情',
    refLabels: ['角色 / 底图', '参考', '参考'],
    prompt: '',
    minRefs: 1,
    placeholder: '点下面的情绪快捷词（开心 / 无语 / 震惊…），或自己写：把表情改成…，保持角色和画风不变'
  },
  {
    id: 'clay',
    label: '粘土风',
    refLabels: ['角色 / 底图', '参考', '参考'],
    prompt: '改成手工粘土玩偶风格，保持角色设计、姿势和纯白背景',
    minRefs: 1,
    placeholder: '已填「粘土风」指令，可直接点开始改图；也可补充：保持表情、加小配件…'
  },
  {
    id: 'pixel',
    label: '像素风',
    refLabels: ['角色 / 底图', '参考', '参考'],
    prompt: '改成像素画风格，像素清晰，保持角色设计和构图',
    minRefs: 1,
    placeholder: '已填「像素风」指令，可直接点开始改图'
  },
  {
    id: 'redraw',
    label: '高清重绘',
    refLabels: ['角色 / 底图', '参考', '参考'],
    prompt: '重绘得更干净：线条更清晰、细节更精细、形状更平滑，保持角色和构图',
    minRefs: 1,
    placeholder: '已填「高清重绘」指令，可直接点开始改图'
  },
  {
    id: 'change-bg',
    label: '换背景',
    refLabels: ['角色 / 底图', '参考', '参考'],
    prompt: '把背景换成……，保持角色和姿势不变',
    minRefs: 1,
    placeholder: '把上面指令里的「……」改成你想要的背景，例如：海边日落 / 纯色浅蓝 / 便利店货架'
  },
  {
    id: 'remove-bg',
    label: '去背景',
    refLabels: ['角色 / 底图', '参考', '参考'],
    prompt: '去掉背景，只保留主体在纯白背景上，角色保持不变',
    minRefs: 1,
    placeholder: '已填「去背景」指令，可直接点开始改图'
  },
  {
    id: 'replace-role',
    label: '模板换角色 · 2图',
    refLabels: ['模板（构图 / 文字）', '角色', '参考'],
    prompt: '把图1里的角色换成图2的角色，保留图1的构图、文字位置和画风',
    minRefs: 2,
    placeholder: '图1 放模板、图2 放角色（可点角色卡选「作为图2」）；还可补充：保留文字位置 / 表情一起换…'
  },
  {
    id: 'blend',
    label: '双图融合 · 2图',
    refLabels: ['主体', '参考 / 风格', '参考'],
    prompt: '把图1和图2融合成一个角色：以图1为主体，结合图2的元素和风格，保持贴纸风格和纯白背景',
    minRefs: 2,
    placeholder: '图1 主体、图2 参考；可写清以谁为主、保留谁的配色 / 表情'
  }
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

// AI 换字第一步：抹掉图上所有文字，保留主体 / 背景 / 画风（不要求去白底、不描边，方便进编辑器重新配字）
export const AI_SWAP_TEXT_PROMPT =
  '移除图片中所有的文字、字母、数字和文字气泡，把被文字遮挡的背景与主体自然补全；完整保留角色外形、表情、动作、构图与画风，输出干净的空白底图，不要出现任何新的文字、符号或水印。'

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
