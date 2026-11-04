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
import { exportGridPng } from '@/core/exporters/png';
import {
  getExporter,
  mergeOptionValues,
  numOf,
  stemOf,
  strOf,
} from '@/core/exporters/registry';
import { useApp } from '@/state/store';

const HOST_NAME = 'happyemoji';

export function isHostMode(): boolean {
  return new URLSearchParams(window.location.search).get('host') === HOST_NAME;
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
  const data = event.data as
    | { type?: string; name?: string; mime?: string; bytes?: ArrayBuffer }
    | null;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'happyemoji:image') {
    void loadHostImage(data);
  } else if (data.type === 'happyemoji:theme') {
    applyHostTheme(data as { theme?: string; accent?: string });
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
    await store.loadSource(file, name);
    store.pushToast('info', '已载入 HappyEmoji 图片');
  } catch (err) {
    store.pushToast('error', err instanceof Error ? err.message : '载入图片失败');
  }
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

/** 把当前合成结果按 PNG 导出选项打包，发给父窗口 */
export async function saveToHost(): Promise<void> {
  const state = useApp.getState();
  if (!state.baseGrid) {
    state.pushToast('warn', '还没有转换结果，先调一下转换参数');
    return;
  }

  const pngExporter = getExporter('png');
  if (!pngExporter) {
    state.pushToast('error', '找不到 PNG 导出器');
    return;
  }

  try {
    const values = mergeOptionValues(pngExporter, state.exportOptions.png);
    const grid = composite(state.baseGrid, state.editLayer);
    const blob = await exportGridPng(grid, state.palette, {
      scale: Math.round(numOf(values, 'scale', 1)),
      background: strOf(values, 'background', 'transparent'),
    });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const buffer = bytes.buffer as ArrayBuffer;
    const name = `${stemOf(state.source?.name ?? '表情包')}_像素_${grid.w}x${grid.h}.png`;

    window.parent.postMessage(
      { type: 'pixel-studio:save', name, mime: 'image/png', bytes: buffer },
      '*',
      [buffer],
    );
    state.pushToast('info', '已发送到 HappyEmoji 图库');
  } catch (err) {
    state.pushToast('error', err instanceof Error ? err.message : '导出失败');
  }
}

export function requestClose(): void {
  const state = useApp.getState();
  if (
    state.editedCount > 0 &&
    !window.confirm('像素修改还没有保存到图库，确定返回吗？')
  ) {
    return;
  }
  window.parent.postMessage({ type: 'pixel-studio:close' }, '*');
}
