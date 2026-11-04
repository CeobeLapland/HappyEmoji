/**
 * 表情包专用预设。
 *
 * 这些预设只在 HappyEmoji 宿主模式里使用；独立打开 PixelsImage 时仍然
 * 使用原来的默认参数。
 */

import {
  makeDefaultSettings,
  resolveTargetSize,
  type ConvertSettings,
  type PixelGrid,
} from '@/core/types';
import { resolvePalette } from '@/palettes/builtin';
import { useApp } from '@/state/store';

export type EmojiPresetId = 'emoji48' | 'wechat240' | 'gameboy' | 'pico8';

export interface EmojiPreset {
  id: EmojiPresetId;
  label: string;
  hint: string;
  settings: Partial<ConvertSettings>;
  /** 导出 PNG 时的整数倍 */
  scale: number;
}

const base = makeDefaultSettings();

const emojiPreprocess = {
  ...base.preprocess,
  removeBackground: 'edges' as const,
  bgColor: '#ffffff',
  bgTolerance: 28,
  bgSoftEdge: true,
};

const autoColor = {
  sampling: 'area' as const,
  quantize: 'kmeans' as const,
  maxColors: 16,
  distance: 'weighted' as const,
  dither: 'floyd' as const,
  ditherStrength: 0.6,
  trimTransparent: false,
  pixelPerfect: false,
  preprocess: emojiPreprocess,
};

export const EMOJI_PRESETS: readonly EmojiPreset[] = [
  {
    id: 'emoji48',
    label: '表情包 48',
    hint: '48 格自动取色，5x 导出',
    settings: { ...autoColor, targetW: 48, targetH: 'auto' },
    scale: 5,
  },
  {
    id: 'wechat240',
    label: '微信 240',
    hint: '60 格自动取色，4x 放大到 240',
    settings: { ...autoColor, targetW: 60, targetH: 'auto' },
    scale: 4,
  },
  {
    id: 'gameboy',
    label: 'GameBoy',
    hint: 'GameBoy 四阶绿，64 格',
    settings: {
      ...autoColor,
      targetW: 64,
      targetH: 'auto',
      quantize: 'palette',
      paletteId: 'gameboy',
      dither: 'none',
      preprocess: { ...emojiPreprocess, removeBackground: 'none' },
    },
    scale: 4,
  },
  {
    id: 'pico8',
    label: 'PICO-8',
    hint: 'PICO-8 16 色，64 格',
    settings: {
      ...autoColor,
      targetW: 64,
      targetH: 'auto',
      quantize: 'palette',
      paletteId: 'pico8',
      dither: 'bayer4',
      preprocess: { ...emojiPreprocess, removeBackground: 'none' },
    },
    scale: 4,
  },
];

export function getEmojiPreset(id: EmojiPresetId): EmojiPreset | undefined {
  return EMOJI_PRESETS.find((preset) => preset.id === id);
}

function buildSettings(preset: EmojiPreset): ConvertSettings {
  return {
    ...makeDefaultSettings(),
    ...preset.settings,
    preprocess: {
      ...makeDefaultSettings().preprocess,
      ...(preset.settings.preprocess ?? {}),
    },
  };
}

/**
 * 套用预设。参数直接写入 store，转换流水线会按新参数重新计算。
 * 导出器固定为 PNG，并把倍数与透明底设好，点一次保存就是表情包尺寸。
 */
export function applyEmojiPreset(id: EmojiPresetId): EmojiPreset | null {
  const preset = getEmojiPreset(id);
  if (!preset) return null;

  const settings = buildSettings(preset);
  useApp.setState({ settings });

  const store = useApp.getState();
  store.setPalette(resolvePalette(settings.paletteId));
  store.setExporter('png');
  store.patchExportOptions({ scale: preset.scale, background: 'transparent' });
  return preset;
}

/** 动图批量用的参数：只写 batchSettings，不碰当前单图编辑器 */
export function applyEmojiBatchPreset(id: EmojiPresetId): EmojiPreset | null {
  const preset = getEmojiPreset(id);
  if (!preset) return null;
  useApp.setState({ batchSettings: buildSettings(preset) });
  return preset;
}

function expectedSize(): { w: number; h: number } | null {
  const source = useApp.getState().source;
  if (!source) return null;
  return resolveTargetSize(
    useApp.getState().settings,
    source.imageData.width,
    source.imageData.height,
  );
}

/** 等流水线产出与预设目标尺寸一致的结果 */
export async function waitForPresetResult(
  preset: EmojiPreset,
  beforeGrid: PixelGrid | null = null,
  timeoutMs = 8000,
): Promise<boolean> {
  const expected = expectedSize();
  if (!expected) return false;

  const expectsKmeans = preset.settings.quantize === 'kmeans';
  const expectedPaletteId = preset.settings.paletteId;

  const started = performance.now();
  while (performance.now() - started < timeoutMs) {
    const state = useApp.getState();
    const info = state.info;
    const paletteMatches = expectsKmeans
      ? state.palette.id.startsWith('kmeans-')
      : state.palette.id === expectedPaletteId;
    if (
      !state.converting &&
      state.baseGrid !== null &&
      state.baseGrid !== beforeGrid &&
      info !== null &&
      info.targetW === expected.w &&
      info.targetH === expected.h &&
      paletteMatches
    ) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return false;
}
