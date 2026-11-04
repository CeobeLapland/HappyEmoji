/**
 * HappyEmoji 宿主模式。
 *
 * 这个文件只在 `?host=happyemoji` 下生效：
 * - 父窗口把当前表情的图片送进来；
 * - 父窗口同步主题色；
 * - 点「保存到图库」时把 PNG 字节发回父窗口；
 * - 「返回」通知父窗口关闭。
 *
 * 原版 PixelsImage 仍然可以独立打开，这里不改变它的默认行为。
 */

import { composite } from '@/core/composite';
import { encodeGif } from '@/core/gif/encode';
import { blobToDataUrl } from '@/core/image';
import { exportGridPng } from '@/core/exporters/png';
import {
  getExporter,
  mergeOptionValues,
  numOf,
  stemOf,
  strOf,
} from '@/core/exporters/registry';
import { buildProject, serializeProject } from '@/core/project';
import type { BatchItem } from '@/core/batch/queue';
import { useApp } from '@/state/store';
import {
  applyEmojiBatchPreset,
  applyEmojiPreset,
  getEmojiPreset,
  waitForPresetResult,
  type EmojiPresetId,
} from './emojiPresets';

const HOST_NAME = 'happyemoji';

export function isHostMode(): boolean {
  return new URLSearchParams(window.location.search).get('host') === HOST_NAME;
}

function isQuickMode(): boolean {
  return new URLSearchParams(window.location.search).get('quick') === '1';
}

export function isAnimatedHostMode(): boolean {
  return new URLSearchParams(window.location.search).get('animated') === '1';
}

function isBatchHostMode(): boolean {
  return new URLSearchParams(window.location.search).get('batch') === '1';
}

interface HostBatchItem {
  id?: string;
  name?: string;
  mime?: string;
  animated?: boolean;
  bytes?: ArrayBuffer;
}

interface HostMessage {
  type?: string;
  name?: string;
  mime?: string;
  bytes?: ArrayBuffer;
  text?: string;
  theme?: string;
  accent?: string;
  preset?: string;
  items?: HostBatchItem[];
}

function postToHost(message: Record<string, unknown>, transfer?: Transferable[]): void {
  if (transfer && transfer.length > 0) {
    window.parent.postMessage(message, '*', transfer);
  } else {
    window.parent.postMessage(message, '*');
  }
}

function postError(message: string): void {
  postToHost({ type: 'pixel-studio:error', message });
}

/**
 * 串行执行宿主发来的任务。
 *
 * 父窗口可能在「载入原图」还没跑完时就把草稿或批量队列送进来；
 * 直接并发调用会互相覆盖 store 里的 source。排队能保证先图后草稿。
 */
let pending: Promise<void> = Promise.resolve();

function enqueue(task: () => Promise<void>): void {
  pending = pending.then(task).catch((err) => {
    const message = err instanceof Error ? err.message : '处理失败';
    useApp.getState().pushToast('error', message);
    if (isQuickMode() || isAnimatedHostMode() || isBatchHostMode()) postError(message);
  });
}

let started = false;

export function initHostBridge(): void {
  if (!isHostMode() || started) return;
  started = true;

  document.documentElement.dataset.host = HOST_NAME;
  window.addEventListener('message', onMessage);

  // 等 React 挂载完再告诉父窗口可以发图片了。
  // iframe 可能比父窗口的监听更早就绪，重复发几次防止丢消息。
  const announceReady = () => {
    window.parent.postMessage({ type: 'pixel-studio:ready' }, '*');
  };
  requestAnimationFrame(announceReady);
  window.setTimeout(announceReady, 300);
  window.setTimeout(announceReady, 1200);
}

function onMessage(event: MessageEvent): void {
  if (event.source !== window.parent) return;
  const data = event.data as HostMessage | null;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'happyemoji:image') {
    enqueue(() => loadHostImage(data));
  } else if (data.type === 'happyemoji:draft') {
    enqueue(() => restoreDraftFromHost(data.text));
  } else if (data.type === 'happyemoji:batch') {
    enqueue(() => pixelateBatch(data.preset, data.items));
  } else if (data.type === 'happyemoji:theme') {
    applyHostTheme(data);
  }
}

async function loadHostImage(data: {
  name?: string;
  mime?: string;
  bytes?: ArrayBuffer;
}): Promise<void> {
  if (!data.bytes) return;
  const store = useApp.getState();
  const name =
    typeof data.name === 'string' && data.name !== '' ? data.name : 'HappyEmoji 表情.png';
  const mime =
    typeof data.mime === 'string' && data.mime !== '' ? data.mime : 'image/png';

  try {
    const file = new File([data.bytes], name, { type: mime });
    if (isAnimatedHostMode()) {
      if (isQuickMode()) {
        await pixelateAnimatedFile(file, name);
      } else {
        await openAnimatedBatch(file);
      }
      return;
    }

    await store.loadSource(file, name);
    store.pushToast('info', '已载入 HappyEmoji 图片');

    if (isQuickMode()) {
      const ok = await applyPresetAndSave('wechat240', { quiet: true });
      if (!ok) postError('像素化失败，请返回后在像素工坊里重试');
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : '载入图片失败';
    store.pushToast('error', message);
    if (isQuickMode() || isAnimatedHostMode()) postError(message);
  }
}

/**
 * 把动图拆帧、套预设、跑批量，返回已完成的帧。
 * openFirst 用于逐帧编辑模式：先把第一帧送进主编辑器，用户能立刻开始改。
 */
async function prepareAnimatedBatch(
  file: File,
  openFirst: boolean,
  presetId: EmojiPresetId = 'wechat240',
): Promise<BatchItem[]> {
  const preset = applyEmojiBatchPreset(presetId);
  if (!preset) throw new Error('找不到表情包预设');

  const store = useApp.getState();
  store.clearBatch();
  await store.addBatchFiles([file]);

  const added = useApp.getState();
  if (added.batchItems.length === 0) {
    throw new Error('没有从动图里拆出可用的帧');
  }
  if (openFirst) {
    const first = added.batchItems[0];
    if (first) void useApp.getState().editBatchItem(first.id);
  }

  await useApp.getState().runBatch();

  const state = useApp.getState();
  const failed = state.batchItems.filter((item) => item.status === 'error');
  const done = state.batchItems.filter((item) => item.status === 'done' && item.result);
  if (done.length === 0) {
    throw new Error(failed[0]?.error ?? '动图帧转换失败');
  }
  if (failed.length > 0) {
    throw new Error(`有 ${failed.length} 帧转换失败`);
  }
  return done;
}

/** 把批量队列里已完成的帧合成 GIF，保留原帧时长 */
function encodeFramesAsGif(done: BatchItem[], presetId: EmojiPresetId): Uint8Array {
  const preset = getEmojiPreset(presetId);
  return encodeGif(
    done.map((item) => ({
      grid: item.result!.grid,
      palette: item.result!.palette,
      delayMs: item.delayMs,
    })),
    {
      delayMs: 100,
      loopCount: 0,
      transparent: true,
      alphaThreshold: 128,
      scale: preset?.scale ?? 4,
    },
  );
}

/**
 * 动图一键逐帧像素化：
 * 用 PixelsImage 自己的拆帧 + 批量队列，把每一帧按同一套表情包预设转换，
 * 再用它自带的 GIF 编码器合成，最后把 GIF 发给 HappyEmoji。
 */
async function pixelateAnimatedFile(file: File, name: string): Promise<void> {
  try {
    const done = await prepareAnimatedBatch(file, false);
    const bytes = encodeFramesAsGif(done, 'wechat240');
    const buffer = bytes.slice().buffer as ArrayBuffer;
    postToHost(
      {
        type: 'pixel-studio:save',
        name: `${stemOf(name)}_像素动图.gif`,
        mime: 'image/gif',
        bytes: buffer,
      },
      [buffer],
    );
  } finally {
    useApp.getState().clearBatch();
  }
}

/** 逐帧编辑模式：保留队列，先打开第一帧 */
async function openAnimatedBatch(file: File): Promise<void> {
  const done = await prepareAnimatedBatch(file, true);
  useApp.getState().pushToast(
    'info',
    `动图已拆成 ${done.length} 帧，可在「批量处理」里逐帧编辑`,
  );
}

/** 逐帧编辑完成后，把当前队列合成 GIF 发给 HappyEmoji */
export function saveBatchGifToHost(): void {
  const state = useApp.getState();
  const failed = state.batchItems.filter((item) => item.status === 'error');
  const done = state.batchItems.filter((item) => item.status === 'done' && item.result);
  if (done.length === 0) {
    state.pushToast('warn', '还没有可保存的帧');
    return;
  }
  if (failed.length > 0) {
    state.pushToast('warn', `有 ${failed.length} 帧转换失败，先处理后再保存`);
    return;
  }

  try {
    const bytes = encodeFramesAsGif(done, 'wechat240');
    const buffer = bytes.slice().buffer as ArrayBuffer;
    postToHost(
      {
        type: 'pixel-studio:save',
        name: `${stemOf(state.source?.name ?? '像素动图')}_像素动图.gif`,
        mime: 'image/gif',
        bytes: buffer,
      },
      [buffer],
    );
    state.pushToast('info', '已发送动图到 HappyEmoji 图库');
  } catch (err) {
    state.pushToast('error', err instanceof Error ? err.message : '动图合成失败');
  }
}

/* ------------------------------------------------------------ 草稿 */

/** 把当前工作序列化成 .pixproj 文本交给 HappyEmoji 保存 */
export async function saveDraftToHost(): Promise<void> {
  if (!isHostMode()) return;
  if (isAnimatedHostMode()) {
    useApp.getState().pushToast('warn', '逐帧编辑请直接保存动图，暂不支持队列草稿');
    return;
  }

  const state = useApp.getState();
  if (!state.source || !state.sourceBlob) {
    state.pushToast('warn', '还没有载入图片，没有可保存的草稿');
    return;
  }

  try {
    const dataUrl = await blobToDataUrl(state.sourceBlob);
    const project = buildProject({
      name: state.source.name,
      source: dataUrl,
      originalWidth: state.source.originalWidth,
      originalHeight: state.source.originalHeight,
      settings: state.settings,
      palette: state.palette,
      baseGrid: state.baseGrid,
      editLayer: state.editLayer,
      savedAt: Date.now(),
    });
    postToHost({
      type: 'pixel-studio:draft',
      name: state.source.name,
      savedAt: project.savedAt,
      editedCount: state.editedCount,
      text: serializeProject(project),
    });
  } catch (err) {
    state.pushToast('error', err instanceof Error ? err.message : '草稿保存失败');
  }
}

/** 恢复父窗口送来的草稿文本；失败时保留当前原图 */
async function restoreDraftFromHost(text?: string): Promise<void> {
  if (typeof text !== 'string' || text === '') {
    useApp.getState().pushToast('warn', '草稿内容为空，已保留原图');
    return;
  }

  const store = useApp.getState();
  const file = new File([text], 'happyemoji.pixproj', { type: 'application/json' });
  await store.loadProjectFile(file, { quiet: true });
  if (useApp.getState().projectSavedAt !== null) {
    useApp.getState().pushToast('info', '已恢复上次的像素草稿');
  }
}

/* ---------------------------------------------------------- 批量 */

function resolveBatchPresetId(raw: unknown): EmojiPresetId {
  return raw === 'emoji48' || raw === 'gameboy' || raw === 'pico8' ? raw : 'wechat240';
}

async function pixelateStaticForBatch(
  file: File,
  name: string,
  presetId: EmojiPresetId,
): Promise<{ name: string; mime: string; bytes: ArrayBuffer }> {
  const preset = applyEmojiBatchPreset(presetId);
  if (!preset) throw new Error('找不到表情包预设');

  // 走批量队列而不是单图编辑器：队列每张独立解码、独立转换，
  // 不会和上一张的异步结果抢 store 里的 baseGrid。
  const store = useApp.getState();
  store.clearBatch();
  await store.addBatchFiles([file]);

  try {
    const added = useApp.getState().batchItems;
    if (added.length === 0) throw new Error('没有读到图片');
    await useApp.getState().runBatch();

    const state = useApp.getState();
    const item = state.batchItems.find((entry) => entry.status === 'done' && entry.result);
    if (!item || !item.result) {
      throw new Error(state.batchItems[0]?.error ?? '转换失败');
    }

    const grid = item.result.grid;
    const blob = await exportGridPng(grid, item.result.palette, {
      scale: preset.scale,
      background: 'transparent',
    });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return {
      name: `${stemOf(name)}_像素_${grid.w * preset.scale}x${grid.h * preset.scale}.png`,
      mime: 'image/png',
      bytes: bytes.buffer as ArrayBuffer,
    };
  } finally {
    useApp.getState().clearBatch();
  }
}

async function pixelateAnimatedForBatch(
  file: File,
  name: string,
  presetId: EmojiPresetId,
): Promise<{ name: string; mime: string; bytes: ArrayBuffer }> {
  try {
    const done = await prepareAnimatedBatch(file, false, presetId);
    const bytes = encodeFramesAsGif(done, presetId);
    return {
      name: `${stemOf(name)}_像素动图.gif`,
      mime: 'image/gif',
      bytes: bytes.slice().buffer as ArrayBuffer,
    };
  } finally {
    useApp.getState().clearBatch();
  }
}

/** 逐张像素化父窗口选中的表情，每完成一张就发回一张 */
async function pixelateBatch(rawPreset?: string, rawItems?: HostBatchItem[]): Promise<void> {
  const items = Array.isArray(rawItems) ? rawItems : [];
  if (items.length === 0) {
    postError('没有收到可像素化的图片');
    return;
  }

  const presetId = resolveBatchPresetId(rawPreset);
  const total = items.length;
  let failed = 0;

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!;
    try {
      if (!item.bytes) throw new Error('图片数据缺失');
      const name =
        typeof item.name === 'string' && item.name !== '' ? item.name : `表情_${index + 1}.png`;
      const mime =
        typeof item.mime === 'string' && item.mime !== '' ? item.mime : 'image/png';
      const file = new File([item.bytes], name, { type: mime });
      const result =
        item.animated === true
          ? await pixelateAnimatedForBatch(file, name, presetId)
          : await pixelateStaticForBatch(file, name, presetId);
      postToHost(
        {
          type: 'pixel-studio:batch-save',
          id: item.id,
          name: result.name,
          mime: result.mime,
          bytes: result.bytes,
        },
        [result.bytes],
      );
    } catch (err) {
      failed += 1;
      const message = err instanceof Error ? err.message : '转换失败';
      postToHost({ type: 'pixel-studio:batch-fail', id: item.id, message });
    }
    postToHost({ type: 'pixel-studio:batch-progress', done: index + 1, total });
  }

  postToHost({ type: 'pixel-studio:batch-done', total, failed });
}

function applyHostTheme(data: { theme?: string; accent?: string }): void {
  const root = document.documentElement;
  if (data.theme === 'light' || data.theme === 'dark') {
    root.dataset.theme = data.theme;
  }
  if (typeof data.accent === 'string' && /^#[0-9a-f]{6}$/i.test(data.accent)) {
    root.style.setProperty('--accent', data.accent);
  }
}

/** 按 PNG 导出选项打包当前合成结果；批量模式直接拿字节，不发宿主 */
async function buildPngBytes(): Promise<{
  bytes: Uint8Array;
  width: number;
  height: number;
} | null> {
  const state = useApp.getState();
  if (!state.baseGrid) return null;

  const pngExporter = getExporter('png');
  if (!pngExporter) throw new Error('找不到 PNG 导出器');

  const values = mergeOptionValues(pngExporter, state.exportOptions.png);
  const grid = composite(state.baseGrid, state.editLayer);
  const blob = await exportGridPng(grid, state.palette, {
    scale: Math.round(numOf(values, 'scale', 1)),
    background: strOf(values, 'background', 'transparent'),
  });
  return {
    bytes: new Uint8Array(await blob.arrayBuffer()),
    width: grid.w,
    height: grid.h,
  };
}

/** 把当前合成结果按 PNG 导出选项打包，发给父窗口 */
export async function saveToHost(
  options: { quiet?: boolean } = {},
): Promise<boolean> {
  const state = useApp.getState();
  if (!state.baseGrid) {
    if (options.quiet) postError('还没有转换结果');
    else state.pushToast('warn', '还没有转换结果，先调一下转换参数');
    return false;
  }

  try {
    const result = await buildPngBytes();
    if (!result) throw new Error('还没有转换结果');
    const buffer = result.bytes.buffer as ArrayBuffer;
    const name = `${stemOf(state.source?.name ?? '表情包')}_像素_${result.width}x${result.height}.png`;

    postToHost({ type: 'pixel-studio:save', name, mime: 'image/png', bytes: buffer });
    if (!options.quiet) state.pushToast('info', '已发送到 HappyEmoji 图库');
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : '导出失败';
    if (options.quiet) postError(message);
    else state.pushToast('error', message);
    return false;
  }
}

/** 套用表情包预设，不立即保存 */
export function applyPreset(id: EmojiPresetId): void {
  const preset = applyEmojiPreset(id);
  if (!preset) return;
  useApp.getState().pushToast('info', `已套用「${preset.label}」`);
}

/** 套用预设，等转换完成后直接保存到图库 */
export async function applyPresetAndSave(
  id: EmojiPresetId,
  options: { quiet?: boolean } = {},
): Promise<boolean> {
  const state = useApp.getState();
  if (!state.source) {
    if (options.quiet) postError('还没有载入图片');
    else state.pushToast('warn', '还没有载入图片');
    return false;
  }

  const preset = applyEmojiPreset(id);
  if (!preset) return false;

  const beforeGrid = state.baseGrid;
  const ready = await waitForPresetResult(preset, beforeGrid);
  if (!ready) {
    const message = '转换超时，请重试';
    if (options.quiet) postError(message);
    else state.pushToast('warn', message);
    return false;
  }

  return saveToHost(options);
}

export function requestClose(): void {
  const state = useApp.getState();
  if (
    state.editedCount > 0 &&
    !window.confirm('像素修改还没有保存到图库或草稿，确定返回吗？')
  ) {
    return;
  }
  postToHost({ type: 'pixel-studio:close' });
}
