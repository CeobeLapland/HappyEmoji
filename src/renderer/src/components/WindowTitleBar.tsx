import { useEffect, useState } from 'react'
import { Copy, Minus, Square, X } from 'lucide-react'

export default function WindowTitleBar() {
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    const api = window.happy
    if (!api?.isWindowMaximized) return
    void api.isWindowMaximized().then(setMaximized)
    return api.onWindowMaximized?.(setMaximized)
  }, [])

  const api = window.happy
  if (!api?.minimizeWindow) return null

  async function toggleMaximize(): Promise<void> {
    const next = await api.toggleMaximizeWindow()
    setMaximized(Boolean(next))
  }

  return (
    <header
      className="window-titlebar"
      onDoubleClick={(event) => {
        if ((event.target as HTMLElement).closest('.window-titlebar-controls')) return
        void toggleMaximize()
      }}
    >
      <div className="window-titlebar-brand">
        <span className="window-titlebar-mark">H</span>
        <span>HappyEmoji</span>
      </div>
      <div className="window-titlebar-controls">
        <button type="button" onClick={() => void api.minimizeWindow()} title="最小化">
          <Minus size={14} />
        </button>
        <button type="button" onClick={() => void toggleMaximize()} title={maximized ? '还原' : '最大化'}>
          {maximized ? <Copy size={12} /> : <Square size={12} />}
        </button>
        <button
          type="button"
          className="close"
          onClick={() => void api.closeWindow()}
          title="关闭"
        >
          <X size={14} />
        </button>
      </div>
    </header>
  )
}
