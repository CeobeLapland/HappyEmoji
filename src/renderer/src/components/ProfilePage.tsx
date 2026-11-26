import { useState } from 'react'
import {
  CloudCheck,
  CloudOff,
  HardDrive,
  Layers,
  LogIn,
  LogOut,
  RefreshCw,
  Server,
  Settings,
  Sparkles,
  Trash2,
  UserPlus
} from 'lucide-react'
import {
  readCloudAutoSync,
  readCloudServer,
  readLastCloudSync,
  saveCloudAutoSync,
  saveCloudServer
} from '../lib/cloud'
import { useLibrary } from '../lib/library'
import { platform } from '../platform'
import type { ConflictAssetMeta } from '../lib/types'

type Props = {
  onOpenSettings: () => void
}

function formatSyncTime(value: number): string {
  if (!value) return '尚未同步'
  return new Date(value).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

function conflictSummary(meta: ConflictAssetMeta): string {
  const parts: string[] = [`名称「${meta.name}」`]
  if (meta.favorite) parts.push('已收藏')
  if (meta.tags.length > 0) parts.push(`标签 ${meta.tags.join('、')}`)
  if (meta.note) {
    const note = meta.note.length > 60 ? `${meta.note.slice(0, 60)}…` : meta.note
    parts.push(`备注「${note}」`)
  }
  if (meta.collectionIds.length > 0) parts.push(`合集 ${meta.collectionIds.length} 个`)
  return parts.join(' · ')
}

export default function ProfilePage({ onOpenSettings }: Props) {
  const assets = useLibrary((state) => state.assets)
  const trash = useLibrary((state) => state.trash)
  const collections = useLibrary((state) => state.collections)
  const cloudSession = useLibrary((state) => state.cloudSession)
  const cloudSyncing = useLibrary((state) => state.cloudSyncing)
  const cloudError = useLibrary((state) => state.cloudError)
  const cloudLogin = useLibrary((state) => state.cloudLogin)
  const cloudRegister = useLibrary((state) => state.cloudRegister)
  const cloudLogout = useLibrary((state) => state.cloudLogout)
  const cloudSyncNow = useLibrary((state) => state.cloudSyncNow)
  const conflicts = useLibrary((state) => state.conflicts)
  const dismissConflict = useLibrary((state) => state.dismissConflict)
  const restoreConflict = useLibrary((state) => state.restoreConflict)
  const notify = useLibrary((state) => state.notify)

  const [server, setServer] = useState(readCloudServer)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState<'login' | 'register' | null>(null)
  const [autoSync, setAutoSync] = useState(readCloudAutoSync)

  const loggedIn = Boolean(cloudSession)
  const displayName = cloudSession?.user.displayName ?? ''
  const initial = (Array.from(displayName)[0] ?? 'H').toUpperCase()
  const lastSync = cloudSession ? readLastCloudSync(cloudSession) : 0
  const syncText = cloudError
    ? '上次同步失败'
    : cloudSyncing
      ? '正在与云端合并…'
      : lastSync > 0
        ? `上次同步 ${formatSyncTime(lastSync)}`
        : '还没有同步过'

  function persistServer(): void {
    try {
      saveCloudServer(server)
    } catch {
      // 空地址或格式错误在提交时提示
    }
  }

  async function submit(mode: 'login' | 'register'): Promise<void> {
    if (busy || cloudSyncing) return
    const address = server.trim()
    const account = username.trim()
    if (!address) {
      notify('先填服务器地址')
      return
    }
    if (!/^[a-zA-Z0-9_-]{3,32}$/.test(account)) {
      notify('用户名需为 3-32 位字母、数字、下划线或短横线')
      return
    }
    if (password.length < 6) {
      notify('密码至少 6 位')
      return
    }

    try {
      saveCloudServer(address)
    } catch {
      notify('服务器地址不合法')
      return
    }

    setBusy(mode)
    try {
      if (mode === 'login') await cloudLogin(address, account, password)
      else await cloudRegister(address, account, password)
      setPassword('')
    } finally {
      setBusy(null)
    }
  }

  function logout(): void {
    cloudLogout()
    setPassword('')
    setServer(readCloudServer())
  }

  return (
    <div className="profile-page">
      <section className="profile-hero">
        <div className="profile-hero-glow" aria-hidden="true" />
        <div className="profile-hero-mark" aria-hidden="true">
          我
        </div>

        <div className="profile-avatar">{initial}</div>
        <div className="profile-identity">
          <span className="profile-eyebrow">PERSONAL · 个人中心</span>
          <h1>{loggedIn ? displayName : '我的 HappyEmoji'}</h1>
          <p>
            {loggedIn
              ? `@${cloudSession?.user.username} · ${cloudSession?.server}`
              : '本地优先的私人表情包库。登录后可把自己的库同步到自己的服务器。'}
          </p>
        </div>
        <span className={`profile-status ${loggedIn ? 'online' : ''}`}>
          <i aria-hidden="true" />
          {loggedIn ? '云端已登录' : '本地模式'}
        </span>
      </section>

      <section className="profile-stats" aria-label="图库概览">
        <div className="profile-stat">
          <span className="profile-stat-icon">
            <Sparkles size={15} />
          </span>
          <strong>{assets.length}</strong>
          <span>本地表情</span>
        </div>
        <div className="profile-stat">
          <span className="profile-stat-icon">
            <Layers size={15} />
          </span>
          <strong>{collections.length}</strong>
          <span>合集</span>
        </div>
        <div className="profile-stat">
          <span className="profile-stat-icon">
            <Trash2 size={15} />
          </span>
          <strong>{trash.length}</strong>
          <span>回收站</span>
        </div>
        <div className="profile-stat">
          <span className="profile-stat-icon">
            {loggedIn ? <CloudCheck size={15} /> : <CloudOff size={15} />}
          </span>
          <strong className="profile-stat-text">{loggedIn ? '已登录' : '未登录'}</strong>
          <span>云端状态</span>
        </div>
      </section>

      {conflicts.length > 0 && (
        <section className="profile-card profile-conflicts" aria-label="资料冲突">
          <div className="profile-card-head">
            <span className="profile-card-kicker">CONFLICTS</span>
            <h2>资料冲突 · {conflicts.length}</h2>
            <p>
              两端同时改动同一张表情时，会保留较新的版本；这里保留了被覆盖的另一端版本，
              确认后可以继续用我的版本，或改用对方版本。
            </p>
          </div>
          <div className="profile-conflict-list">
            {conflicts.map((conflict) => {
              const isLan = conflict.source === 'lan'
              return (
                <div className="profile-conflict-item" key={conflict.hash}>
                  <div className="profile-conflict-title">
                    <strong>{conflict.client.name}</strong>
                    <span>{new Date(conflict.detectedAt).toLocaleString('zh-CN')}</span>
                  </div>
                  <div className="profile-conflict-grid">
                    <div className="profile-conflict-version">
                      <span>{isLan ? '对方版本' : '云端版本'}</span>
                      <p>{conflictSummary(conflict.server)}</p>
                    </div>
                    <div className="profile-conflict-version mine">
                      <span>我的版本</span>
                      <p>{conflictSummary(conflict.client)}</p>
                    </div>
                  </div>
                  <div className="profile-conflict-actions">
                    <button
                      className="profile-btn ghost"
                      type="button"
                      onClick={() => void dismissConflict(conflict.hash)}
                    >
                      {isLan ? '改用对方版本' : '保留云端'}
                    </button>
                    <button
                      className="profile-btn primary"
                      type="button"
                      disabled={cloudSyncing}
                      onClick={() => void restoreConflict(conflict.hash)}
                    >
                      用我的版本
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      <div className="profile-layout">
        <section className="profile-card profile-account">
          <div className="profile-card-head">
            <span className="profile-card-kicker">ACCOUNT</span>
            <h2>{loggedIn ? '当前账号' : '连接云端账号'}</h2>
            <p>
              {loggedIn
                ? '这台设备上的表情包、合集与资料会与账号里的云端库合并。'
                : '同一账号可以在电脑和手机上同步同一份表情包库；不登录也能正常使用本地功能。'}
            </p>
          </div>

          {loggedIn ? (
            <>
              <div className="profile-account-row">
                <div className="profile-account-avatar">{initial}</div>
                <div className="profile-account-copy">
                  <strong>{displayName}</strong>
                  <span>@{cloudSession?.user.username}</span>
                </div>
                <span className="profile-account-role">
                  {cloudSession?.user.role === 'admin' ? '管理员' : '普通用户'}
                </span>
              </div>

              <div className="profile-account-server">
                <Server size={14} />
                <span>{cloudSession?.server}</span>
              </div>

              <div className="profile-account-actions">
                <button className="profile-btn danger-ghost" type="button" onClick={logout}>
                  <LogOut size={14} />
                  退出账号
                </button>
              </div>
            </>
          ) : (
            <form
              className="profile-form"
              onSubmit={(event) => {
                event.preventDefault()
                void submit('login')
              }}
            >
              <label className="profile-field">
                <span>服务器地址</span>
                <input
                  className="profile-input"
                  value={server}
                  onChange={(event) => setServer(event.target.value)}
                  onBlur={persistServer}
                  placeholder="http://127.0.0.1:8787"
                  spellCheck={false}
                  aria-label="云端服务器地址"
                />
              </label>
              <label className="profile-field">
                <span>用户名</span>
                <input
                  className="profile-input"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  autoComplete="username"
                  placeholder="3-32 位字母、数字、下划线或短横线"
                  spellCheck={false}
                  aria-label="云端用户名"
                />
              </label>
              <label className="profile-field">
                <span>密码</span>
                <input
                  className="profile-input"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  placeholder="至少 6 位"
                  aria-label="云端密码"
                />
              </label>

              <div className="profile-form-actions">
                <button
                  className="profile-btn primary"
                  type="submit"
                  disabled={busy !== null || cloudSyncing}
                >
                  <LogIn size={14} />
                  {busy === 'login' ? '登录中…' : '登录'}
                </button>
                <button
                  className="profile-btn ghost"
                  type="button"
                  disabled={busy !== null || cloudSyncing}
                  onClick={() => void submit('register')}
                >
                  <UserPlus size={14} />
                  {busy === 'register' ? '注册中…' : '注册'}
                </button>
              </div>

              <p className="profile-form-hint">
                本地后端默认 http://127.0.0.1:8787，在项目目录运行 npm run server:dev
                即可。手机 USB 模式先执行 adb reverse tcp:8787 tcp:8787，再填
                127.0.0.1:8787。
              </p>
            </form>
          )}
        </section>

        <section className="profile-card profile-sync">
          <div className="profile-card-head">
            <span className="profile-card-kicker">SYNC</span>
            <h2>云端同步</h2>
            <p>
              先拉取云端新增，再上传本地新增；改名、标签、备注、收藏、合集与删除都会合并。
            </p>
          </div>

          <div className={`profile-sync-state ${loggedIn ? 'ready' : ''}`}>
            <span className="profile-sync-icon">
              {loggedIn ? <CloudCheck size={18} /> : <CloudOff size={18} />}
            </span>
            <div>
              <strong>{loggedIn ? syncText : '登录后开启云端同步'}</strong>
              <p className={cloudError ? 'profile-sync-error' : undefined}>
                {cloudError
                  ? cloudError
                  : loggedIn
                    ? '图片按 SHA-256 去重，只传缺失文件；本地删除会同步到其他设备。'
                    : '当前所有内容只保存在这台设备，不会上传。'}
              </p>
            </div>
          </div>

          <button
            className="profile-btn primary profile-sync-btn"
            type="button"
            disabled={!loggedIn || cloudSyncing}
            onClick={() => void cloudSyncNow()}
          >
            <RefreshCw size={15} className={cloudSyncing ? 'profile-spin' : ''} />
            {cloudSyncing ? '同步中…' : '立即同步'}
          </button>

          {loggedIn && (
            <div className="profile-auto-sync">
              <div>
                <strong>自动同步</strong>
                <p>打开应用或从后台回来时静默检查一次，最多每 5 分钟。</p>
              </div>
              <button
                className={`profile-toggle ${autoSync ? 'on' : ''}`}
                type="button"
                role="switch"
                aria-checked={autoSync}
                aria-label="自动同步"
                onClick={() => {
                  const next = !autoSync
                  setAutoSync(next)
                  saveCloudAutoSync(next)
                  if (next) void cloudSyncNow()
                }}
              >
                <span />
              </button>
            </div>
          )}
        </section>

        <section className="profile-card profile-device">
          <div className="profile-card-head">
            <span className="profile-card-kicker">DEVICE</span>
            <h2>这台设备</h2>
            <p>数据先落在本机；登录并同步时才会写入自己的服务器。</p>
          </div>

          <div className="profile-device-list">
            <div className="profile-device-row">
              <span>
                <Server size={14} />
                当前端
              </span>
              <strong>{platform.label}</strong>
            </div>
            <div className="profile-device-row">
              <span>
                <HardDrive size={14} />
                本地库
              </span>
              <strong>IndexedDB</strong>
            </div>
            <div className="profile-device-row profile-device-settings">
              <span>
                <Settings size={14} />
                应用设置
              </span>
              <button className="profile-link" type="button" onClick={onOpenSettings}>
                外观、收集、备份
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
