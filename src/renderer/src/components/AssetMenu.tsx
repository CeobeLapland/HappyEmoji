import { useEffect, useRef, useState } from 'react'
import { Copy, Layers, Pencil, RotateCcw, Save, Share2, Sparkles, Star, Trash2 } from 'lucide-react'
import { useLibrary } from '../lib/library'
import type { Asset } from '../lib/types'
import {
  copyImageToClipboard,
  payloadFromAsset,
  savedMessage,
  savePayloadAs,
  shareDoneMessage,
  sharePayload
} from '../lib/send'
import { platform } from '../platform'

type Props = {
  asset: Asset
  x: number
  y: number
  inTrash: boolean
  onClose: () => void
  onEdit: (id: string) => void
  onSendToAi?: (id: string) => void
  onDelete: (id: string) => void
  onRestore: (id: string) => void
  onMultiSelect?: (id: string) => void
}

export default function AssetMenu({
  asset,
  x,
  y,
  inTrash,
  onClose,
  onEdit,
  onSendToAi,
  onDelete,
  onRestore,
  onMultiSelect
}: Props) {
  const toggleFavorite = useLibrary((state) => state.toggleFavorite)
  const recordUsage = useLibrary((state) => state.recordUsage)
  const notify = useLibrary((state) => state.notify)
  const menuRef = useRef<HTMLDivElement>(null)
  const [busy, setBusy] = useState<'copy' | 'save' | 'share' | null>(null)

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (!(event.target instanceof Node)) return
      if (menuRef.current?.contains(event.target)) return
      onClose()
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }

    window.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('scroll', onClose, true)
    return () => {
      window.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('scroll', onClose, true)
    }
  }, [onClose])

  async function handleCopy() {
    if (busy) return
    setBusy('copy')
    try {
      await copyImageToClipboard(await payloadFromAsset(asset))
      if (!inTrash) void recordUsage(asset.id)
      notify(
        asset.type === 'animated'
          ? '已复制首帧；动图建议用「分享」或「另存为」'
          : '已复制图片，去聊天窗口粘贴即可'
      )
    } catch {
      notify('复制失败，请重试')
    } finally {
      setBusy(null)
      onClose()
    }
  }

  async function handleSave() {
    if (busy) return
    setBusy('save')
    try {
      const path = await savePayloadAs(await payloadFromAsset(asset))
      notify(savedMessage(path))
      if (path && !inTrash) void recordUsage(asset.id)
    } catch {
      notify('保存失败，请重试')
    } finally {
      setBusy(null)
      onClose()
    }
  }

  async function handleShare() {
    if (busy) return
    setBusy('share')
    try {
      await sharePayload(await payloadFromAsset(asset))
      if (!inTrash) void recordUsage(asset.id)
      notify(shareDoneMessage(asset.type === 'animated'))
    } catch {
      notify('分享失败，请重试')
    } finally {
      setBusy(null)
      onClose()
    }
  }

  return (
    <div
      className="context-menu"
      ref={menuRef}
      style={{ left: x, top: y }}
      role="menu"
      onContextMenu={(event) => event.preventDefault()}
    >
      {!inTrash && (
        <button type="button" role="menuitem" onClick={() => { onClose(); onEdit(asset.id) }}>
          <Pencil size={13} />
          编辑
        </button>
      )}
      {!inTrash && onSendToAi && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose()
            onSendToAi(asset.id)
          }}
        >
          <Sparkles size={13} />
          用作 AI 参考图
        </button>
      )}
      {platform.capabilities.clipboardImage && (
        <button
          type="button"
          role="menuitem"
          onClick={() => void handleCopy()}
          disabled={busy !== null}
        >
          <Copy size={13} />
          {busy === 'copy' ? '复制中…' : '复制图片'}
        </button>
      )}
      <button
        type="button"
        role="menuitem"
        onClick={() => void handleShare()}
        disabled={busy !== null}
      >
        <Share2 size={13} />
        {busy === 'share'
          ? '分享中…'
          : platform.capabilities.systemShare
            ? '分享'
            : '分享（复制文件）'}
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={() => void handleSave()}
        disabled={busy !== null}
      >
        <Save size={13} />
        {busy === 'save'
          ? '保存中…'
          : platform.capabilities.saveToAlbum
            ? '保存到相册'
            : '另存为'}
      </button>

      {!inTrash && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            void toggleFavorite(asset.id)
            onClose()
          }}
          disabled={busy !== null}
        >
          <Star size={13} fill={asset.favorite ? 'currentColor' : 'none'} />
          {asset.favorite ? '取消收藏' : '收藏'}
        </button>
      )}

      {!inTrash && onMultiSelect && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose()
            onMultiSelect(asset.id)
          }}
        >
          <Layers size={13} />
          多选 / 批量操作
        </button>
      )}

      {inTrash ? (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose()
            onRestore(asset.id)
          }}
        >
          <RotateCcw size={13} />
          恢复
        </button>
      ) : (
        <button
          type="button"
          role="menuitem"
          className="danger"
          onClick={() => {
            onClose()
            onDelete(asset.id)
          }}
        >
          <Trash2 size={13} />
          移入回收站
        </button>
      )}
    </div>
  )
}
