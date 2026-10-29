import { useEffect, useState } from 'react'
import { Database, Download, Upload, X } from 'lucide-react'
import { useLibrary } from '../lib/library'

type Props = {
  onClose: () => void
}

export default function SettingsPanel({ onClose }: Props) {
  const assets = useLibrary((state) => state.assets)
  const trash = useLibrary((state) => state.trash)
  const collections = useLibrary((state) => state.collections)
  const exportLibrary = useLibrary((state) => state.exportLibrary)
  const importLibrary = useLibrary((state) => state.importLibrary)

  const [busy, setBusy] = useState<'export' | 'import' | null>(null)
  const [clipboardWatch, setClipboardWatch] = useState(
    () => window.localStorage.getItem('happyemoji:clipboard-watch') === '1'
  )

  useEffect(() => {
    window.localStorage.setItem(
      'happyemoji:clipboard-watch',
      clipboardWatch ? '1' : '0'
    )
    void window.happy?.setClipboardWatch?.(clipboardWatch)
  }, [clipboardWatch])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  async function handleExport() {
    if (busy) return
    setBusy('export')
    try {
      await exportLibrary()
    } finally {
      setBusy(null)
    }
  }

  async function handleImport() {
    if (busy) return
    setBusy('import')
    try {
      await importLibrary()
    } finally {
      setBusy(null)
    }
  }

  return (
    <div
      className="settings-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="settings-panel">
        <div className="settings-head">
          <div>
            <h2>设置</h2>
            <p>备份、迁移与本地数据</p>
          </div>
          <button className="icon-button" type="button" onClick={onClose} title="关闭设置">
            <X size={16} />
          </button>
        </div>

        <section className="settings-section">
          <h5>快速收集</h5>
          <div className="settings-row">
            <div>
              <strong>剪贴板自动入库</strong>
              <p>
                复制图片后自动收进图库，只读取图片，不读取文字内容，也不会上传。
                按 Ctrl+Shift+E 可随时把剪贴板里的图片收下并切换到前台。
              </p>
            </div>
            <button
              className={`settings-btn ${clipboardWatch ? 'active' : ''}`}
              type="button"
              onClick={() => setClipboardWatch((value) => !value)}
              aria-pressed={clipboardWatch}
            >
              {clipboardWatch ? '已开启' : '已关闭'}
            </button>
          </div>
          <p className="settings-note">
            关闭时仍可用右上角剪贴板按钮或 Ctrl+Shift+E 手动收集。
          </p>
        </section>

        <section className="settings-section">
          <h5>数据管理</h5>
          <div className="settings-row">
            <div>
              <strong>导出整库</strong>
              <p>
                {assets.length} 张表情包、{collections.length} 个合集，连同标签与备注，会打包成一个
                zip。
              </p>
            </div>
            <button
              className="settings-btn"
              type="button"
              onClick={() => void handleExport()}
              disabled={busy !== null}
            >
              <Download size={14} />
              {busy === 'export' ? '导出中…' : '导出'}
            </button>
          </div>

          <div className="settings-row">
            <div>
              <strong>导入整库</strong>
              <p>从备份 zip 合并到当前库，重复图片会跳过，合集按名称合并。</p>
            </div>
            <button
              className="settings-btn"
              type="button"
              onClick={() => void handleImport()}
              disabled={busy !== null}
            >
              <Upload size={14} />
              {busy === 'import' ? '导入中…' : '导入'}
            </button>
          </div>

          <p className="settings-note">
            回收站里的 {trash.length} 张不会进入备份。备份包含原图与缩略图。
          </p>
        </section>

        <section className="settings-section">
          <h5>关于</h5>
          <div className="settings-about">
            <Database size={18} />
            <p>
              HappyEmoji v0.0.1 · 桌面端
              <br />
              本地优先，图片和文字不会上传。
            </p>
          </div>
        </section>
      </div>
    </div>
  )
}
