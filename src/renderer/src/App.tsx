import {
  FolderOpen,
  Image as ImageIcon,
  Search,
  Settings,
  Sparkles,
  Trash2
} from 'lucide-react'

export default function App() {
  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">H</span>
          <span className="brand-text">
            <strong>HappyEmoji</strong>
            <small>私人表情包库</small>
          </span>
        </div>

        <nav className="nav">
          <button className="nav-item active" type="button">
            <ImageIcon size={16} />
            图库
            <span className="nav-count">0</span>
          </button>
          <button className="nav-item" type="button">
            <FolderOpen size={16} />
            合集
          </button>
          <button className="nav-item" type="button">
            <Trash2 size={16} />
            回收站
          </button>
        </nav>

        <div className="sidebar-foot">
          <button className="nav-item" type="button">
            <Settings size={16} />
            设置
          </button>
          <span className="version">v0.0.1 · 桌面端</span>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="search">
            <Search size={15} />
            <input placeholder="搜文字、标签、备注" disabled />
          </div>
          <button className="primary" type="button" disabled title="下一阶段接入">
            <FolderOpen size={15} />
            导入图片
          </button>
        </header>

        <section className="content">
          <div className="empty">
            <div className="empty-mark">
              <Sparkles size={24} />
            </div>
            <h1>骨架已经搭好</h1>
            <p>下一阶段接入导入与图库。之后你把图拖进来，它就会出现在这里。</p>
            <span className="stage">阶段 0 / 4</span>
          </div>
        </section>
      </main>
    </div>
  )
}
