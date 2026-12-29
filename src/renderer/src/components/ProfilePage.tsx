import { useEffect, useRef, useState } from 'react'
import {
  Camera,
  Check,
  Clock,
  CloudCheck,
  CloudOff,
  HardDrive,
  KeyRound,
  Layers,
  LogIn,
  LogOut,
  Monitor,
  RefreshCw,
  Server,
  Settings,
  Smartphone,
  Sparkles,
  Trash2,
  UserPlus,
  X
} from 'lucide-react'
import { avatarInitial, fileToAvatarDataUrl, isImageAvatar } from '../lib/avatar'
import {
  fetchCloudDevices,
  fetchSyncLogs,
  fetchSyncUsage,
  readCloudAutoSync,
  readCloudServer,
  readLastCloudSync,
  revokeCloudDevice,
  saveCloudAutoSync,
  saveCloudServer,
  type CloudDevice,
  type CloudSyncLog,
  type CloudSyncUsage
} from '../lib/cloud'
import { useLibrary } from '../lib/library'
import { platform } from '../platform'
import type { ConflictAssetMeta } from '../lib/types'

type Props = {
  onOpenSettings: () => void
}

const AVATAR_CHOICES = [
  '😺',
  '😎',
  '🐱',
  '🐶',
  '🐼',
  '🦊',
  '🐸',
  '🐧',
  '🤖',
  '👻',
  '🌟',
  '🍀',
  '🎨',
  '🔥',
  '👑',
  '🍉'
]

function formatSyncTime(value: number): string {
  if (!value) return '尚未同步'
  return new Date(value).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

function formatBytes(bytes: number): string {
  if (!bytes) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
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

function AvatarFace({ avatar, fallback }: { avatar: string; fallback: string }) {
  if (isImageAvatar(avatar)) return <img src={avatar} alt="" />
  return <>{avatar || fallback}</>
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
  const cloudUpdateProfile = useLibrary((state) => state.cloudUpdateProfile)
  const cloudChangePassword = useLibrary((state) => state.cloudChangePassword)
  const cloudDeleteAccount = useLibrary((state) => state.cloudDeleteAccount)
  const cloudSyncNow = useLibrary((state) => state.cloudSyncNow)
  const conflicts = useLibrary((state) => state.conflicts)
  const dismissConflict = useLibrary((state) => state.dismissConflict)
  const restoreConflict = useLibrary((state) => state.restoreConflict)
  const notify = useLibrary((state) => state.notify)

  const [server, setServer] = useState(readCloudServer)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [busy, setBusy] = useState<'login' | 'register' | null>(null)
  const [autoSync, setAutoSync] = useState(readCloudAutoSync)

  const [editName, setEditName] = useState('')
  const [editAvatar, setEditAvatar] = useState('')
  const [editBio, setEditBio] = useState('')
  const [profileBusy, setProfileBusy] = useState(false)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const avatarInputRef = useRef<HTMLInputElement>(null)

  const [pwdOpen, setPwdOpen] = useState(false)
  const [currentPwd, setCurrentPwd] = useState('')
  const [newPwd, setNewPwd] = useState('')
  const [confirmPwd, setConfirmPwd] = useState('')
  const [pwdBusy, setPwdBusy] = useState(false)

  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deletePwd, setDeletePwd] = useState('')
  const [deleteBusy, setDeleteBusy] = useState(false)

  const [devices, setDevices] = useState<CloudDevice[]>([])
  const [deviceBusy, setDeviceBusy] = useState<string | null>(null)
  const [usage, setUsage] = useState<CloudSyncUsage | null>(null)
  const [logs, setLogs] = useState<CloudSyncLog[]>([])

  const loggedIn = Boolean(cloudSession)
  const displayName = cloudSession?.user.displayName ?? ''
  const initial = avatarInitial(displayName)
  const savedAvatar = cloudSession?.user.avatar ?? ''
  const lastSync = cloudSession ? readLastCloudSync(cloudSession) : 0
  const syncText = cloudError
    ? '上次同步失败'
    : cloudSyncing
      ? '正在与云端合并…'
      : lastSync > 0
        ? `上次同步 ${formatSyncTime(lastSync)}`
        : '还没有同步过'

  useEffect(() => {
    if (!cloudSession) {
      setEditName('')
      setEditAvatar('')
      setEditBio('')
      return
    }
    setEditName(cloudSession.user.displayName)
    setEditAvatar(cloudSession.user.avatar ?? '')
    setEditBio(cloudSession.user.bio ?? '')
  }, [
    cloudSession?.user.id,
    cloudSession?.user.displayName,
    cloudSession?.user.avatar,
    cloudSession?.user.bio
  ])

  useEffect(() => {
    if (!loggedIn || !cloudSession) {
      setDevices([])
      setUsage(null)
      setLogs([])
      return
    }
    let cancelled = false
    const session = cloudSession
    async function loadCloudInfo(): Promise<void> {
      try {
        const [deviceItems, usageData, logItems] = await Promise.all([
          fetchCloudDevices(session),
          fetchSyncUsage(session),
          fetchSyncLogs(session, 6)
        ])
        if (cancelled) return
        setDevices(deviceItems)
        setUsage(usageData)
        setLogs(logItems)
      } catch {
        // 设备 / 用量拉取失败不阻塞页面
      }
    }
    void loadCloudInfo()
    return () => {
      cancelled = true
    }
  }, [loggedIn, cloudSyncing, cloudSession?.server, cloudSession?.token])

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
      else await cloudRegister(address, account, password, inviteCode)
      setPassword('')
      setInviteCode('')
    } finally {
      setBusy(null)
    }
  }

  async function logout(): Promise<void> {
    await cloudLogout()
    setPassword('')
    setServer(readCloudServer())
    setPwdOpen(false)
    setDeleteOpen(false)
  }

  async function pickAvatarFile(file: File): Promise<void> {
    if (avatarBusy) return
    if (!file.type.startsWith('image/')) {
      notify('请选择图片文件')
      return
    }
    if (file.size > 8 * 1024 * 1024) {
      notify('图片不要超过 8MB')
      return
    }
    setAvatarBusy(true)
    try {
      setEditAvatar(await fileToAvatarDataUrl(file))
    } catch {
      notify('头像处理失败，换一张图片试试')
    } finally {
      setAvatarBusy(false)
    }
  }

  async function saveProfile(): Promise<void> {
    if (profileBusy || !cloudSession) return
    const name = editName.trim()
    if (!name) {
      notify('昵称不能为空')
      return
    }
    setProfileBusy(true)
    try {
      await cloudUpdateProfile({
        displayName: name,
        avatar: editAvatar,
        bio: editBio.trim()
      })
    } catch (error) {
      notify(error instanceof Error ? error.message : '保存资料失败')
    } finally {
      setProfileBusy(false)
    }
  }

  async function changePassword(): Promise<void> {
    if (pwdBusy || !cloudSession) return
    if (newPwd.length < 6) {
      notify('新密码至少 6 位')
      return
    }
    if (newPwd !== confirmPwd) {
      notify('两次输入的新密码不一致')
      return
    }
    setPwdBusy(true)
    try {
      await cloudChangePassword(currentPwd, newPwd)
      setCurrentPwd('')
      setNewPwd('')
      setConfirmPwd('')
      setPwdOpen(false)
    } catch (error) {
      notify(error instanceof Error ? error.message : '修改密码失败')
    } finally {
      setPwdBusy(false)
    }
  }

  async function removeAccount(): Promise<void> {
    if (deleteBusy || !cloudSession) return
    if (!deletePwd) {
      notify('请输入登录密码确认注销')
      return
    }
    setDeleteBusy(true)
    try {
      await cloudDeleteAccount(deletePwd)
      setDeletePwd('')
      setDeleteOpen(false)
    } catch (error) {
      notify(error instanceof Error ? error.message : '注销失败')
    } finally {
      setDeleteBusy(false)
    }
  }

  async function revokeDevice(device: CloudDevice): Promise<void> {
    if (deviceBusy || !cloudSession) return
    setDeviceBusy(device.id)
    try {
      await revokeCloudDevice(cloudSession, device.id)
      if (device.current) {
        await cloudLogout()
      } else {
        setDevices((list) => list.filter((item) => item.id !== device.id))
        notify(`已下线「${device.name}」`)
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : '下线设备失败')
    } finally {
      setDeviceBusy(null)
    }
  }

  const usagePercent =
    usage && usage.quotaBytes > 0
      ? Math.min(100, Math.round((usage.blobBytes / usage.quotaBytes) * 100))
      : 0

  return (
    <div className="profile-page">
      <section className="profile-hero">
        <div className={`profile-avatar ${isImageAvatar(savedAvatar) ? 'has-image' : ''}`}>
          <AvatarFace avatar={savedAvatar} fallback={initial} />
        </div>
        <div className="profile-identity">
          <h1>{loggedIn ? displayName : '我的 HappyEmoji'}</h1>
          <p>
            {loggedIn
              ? `@${cloudSession?.user.username} · ${cloudSession?.server}`
              : '本地优先的私人表情包库。登录后可把自己的库同步到自己的服务器。'}
          </p>
          {loggedIn && cloudSession?.user.bio && (
            <p className="profile-hero-bio">{cloudSession.user.bio}</p>
          )}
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
        <div className="profile-col">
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
                  <div
                    className={`profile-account-avatar ${
                      isImageAvatar(savedAvatar) ? 'has-image' : ''
                    }`}
                  >
                    <AvatarFace avatar={savedAvatar} fallback={initial} />
                  </div>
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
                  <button
                    className="profile-btn danger-ghost"
                    type="button"
                    onClick={() => void logout()}
                  >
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
                <label className="profile-field">
                  <span>邀请码（需要时填写）</span>
                  <input
                    className="profile-input"
                    value={inviteCode}
                    onChange={(event) => setInviteCode(event.target.value)}
                    placeholder="服务器开启邀请注册时填写"
                    spellCheck={false}
                    aria-label="邀请码"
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
                  {platform.runtime === 'web'
                    ? '网页版同源部署时默认连接当前站点（已自动填入），也可以改成自己的云端地址；本地开发可填 http://127.0.0.1:8787。'
                    : '本地后端默认 http://127.0.0.1:8787，在项目目录运行 npm run server:dev 即可。手机 USB 模式先执行 adb reverse tcp:8787 tcp:8787，再填 127.0.0.1:8787。'}
                </p>
              </form>
            )}
          </section>

          {loggedIn && (
            <section className="profile-card profile-profile">
              <div className="profile-card-head">
                <span className="profile-card-kicker">PROFILE</span>
                <h2>个人资料</h2>
                <p>昵称、头像和简介会显示在社区帖子、评论和作者主页里。</p>
              </div>
              <div className="profile-form">
                <div className="profile-field">
                  <span>头像</span>
                  <div className="profile-avatar-picker">
                    <div
                      className={`profile-avatar-preview ${
                        isImageAvatar(editAvatar) ? 'has-image' : ''
                      }`}
                    >
                      <AvatarFace avatar={editAvatar} fallback={initial} />
                    </div>
                    <div className="profile-avatar-grid">
                      <button
                        type="button"
                        className={`profile-avatar-option ${
                          editAvatar === '' ? 'active' : ''
                        }`}
                        title="使用昵称首字"
                        onClick={() => setEditAvatar('')}
                      >
                        {initial}
                      </button>
                      <button
                        type="button"
                        className={`profile-avatar-option upload ${
                          isImageAvatar(editAvatar) ? 'active' : ''
                        }`}
                        title="上传自定义头像（自动裁成正方形）"
                        disabled={avatarBusy}
                        onClick={() => avatarInputRef.current?.click()}
                      >
                        {isImageAvatar(editAvatar) ? (
                          <img src={editAvatar} alt="" />
                        ) : (
                          <Camera size={16} />
                        )}
                      </button>
                      {AVATAR_CHOICES.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          className={`profile-avatar-option ${
                            editAvatar === emoji ? 'active' : ''
                          }`}
                          onClick={() => setEditAvatar(emoji)}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    ref={avatarInputRef}
                    className="profile-file-input"
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={(event) => {
                      const file = event.target.files?.[0]
                      event.target.value = ''
                      if (file) void pickAvatarFile(file)
                    }}
                  />
                  <p className="profile-form-hint">
                    支持 emoji 或上传自己的图片（PNG/JPG/WebP/GIF，自动裁成 96×96 方形）。
                  </p>
                </div>
                <label className="profile-field">
                  <span>昵称</span>
                  <input
                    className="profile-input"
                    value={editName}
                    maxLength={32}
                    onChange={(event) => setEditName(event.target.value)}
                    placeholder="1-32 个字"
                  />
                </label>
                <label className="profile-field">
                  <span>简介</span>
                  <textarea
                    className="profile-input profile-textarea"
                    value={editBio}
                    maxLength={120}
                    rows={2}
                    onChange={(event) => setEditBio(event.target.value)}
                    placeholder="一句话介绍自己（最多 120 字）"
                  />
                </label>
                <div className="profile-form-actions">
                  <button
                    className="profile-btn primary"
                    type="button"
                    disabled={profileBusy || avatarBusy}
                    onClick={() => void saveProfile()}
                  >
                    <Check size={14} />
                    {profileBusy ? '保存中…' : '保存资料'}
                  </button>
                </div>
              </div>
            </section>
          )}

          {loggedIn && (
            <section className="profile-card profile-security">
              <div className="profile-card-head">
                <span className="profile-card-kicker">SECURITY</span>
                <h2>账号安全</h2>
                <p>改密码后其他设备的登录会立即失效，当前设备自动续上。</p>
              </div>

              <div className="profile-form-actions profile-security-actions">
                <button
                  className="profile-btn ghost"
                  type="button"
                  onClick={() => {
                    setPwdOpen((value) => !value)
                    setDeleteOpen(false)
                  }}
                >
                  <KeyRound size={14} />
                  {pwdOpen ? '收起改密' : '修改密码'}
                </button>
                <button
                  className="profile-btn danger-ghost"
                  type="button"
                  onClick={() => {
                    setDeleteOpen((value) => !value)
                    setPwdOpen(false)
                  }}
                >
                  <Trash2 size={14} />
                  {deleteOpen ? '收起注销' : '注销账号'}
                </button>
              </div>

              {pwdOpen && (
                <form
                  className="profile-form profile-subform"
                  onSubmit={(event) => {
                    event.preventDefault()
                    void changePassword()
                  }}
                >
                  <label className="profile-field">
                    <span>当前密码</span>
                    <input
                      className="profile-input"
                      type="password"
                      value={currentPwd}
                      onChange={(event) => setCurrentPwd(event.target.value)}
                      autoComplete="current-password"
                    />
                  </label>
                  <label className="profile-field">
                    <span>新密码</span>
                    <input
                      className="profile-input"
                      type="password"
                      value={newPwd}
                      onChange={(event) => setNewPwd(event.target.value)}
                      autoComplete="new-password"
                      placeholder="至少 6 位"
                    />
                  </label>
                  <label className="profile-field">
                    <span>确认新密码</span>
                    <input
                      className="profile-input"
                      type="password"
                      value={confirmPwd}
                      onChange={(event) => setConfirmPwd(event.target.value)}
                      autoComplete="new-password"
                    />
                  </label>
                  <div className="profile-form-actions">
                    <button className="profile-btn primary" type="submit" disabled={pwdBusy}>
                      <Check size={14} />
                      {pwdBusy ? '提交中…' : '确认修改'}
                    </button>
                    <button
                      className="profile-btn ghost"
                      type="button"
                      onClick={() => {
                        setPwdOpen(false)
                        setCurrentPwd('')
                        setNewPwd('')
                        setConfirmPwd('')
                      }}
                    >
                      <X size={14} />
                      取消
                    </button>
                  </div>
                </form>
              )}

              {deleteOpen && (
                <form
                  className="profile-form profile-subform profile-danger"
                  onSubmit={(event) => {
                    event.preventDefault()
                    void removeAccount()
                  }}
                >
                  <p>
                    注销会删除云端账号、云端图库、发布过的帖子和评论，且不可恢复；本地图库不受影响。
                  </p>
                  <label className="profile-field">
                    <span>输入登录密码确认</span>
                    <input
                      className="profile-input"
                      type="password"
                      value={deletePwd}
                      onChange={(event) => setDeletePwd(event.target.value)}
                      autoComplete="current-password"
                    />
                  </label>
                  <div className="profile-form-actions">
                    <button
                      className="profile-btn danger-ghost"
                      type="submit"
                      disabled={deleteBusy}
                    >
                      <Trash2 size={14} />
                      {deleteBusy ? '注销中…' : '确认注销账号'}
                    </button>
                    <button
                      className="profile-btn ghost"
                      type="button"
                      onClick={() => {
                        setDeleteOpen(false)
                        setDeletePwd('')
                      }}
                    >
                      <X size={14} />
                      取消
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}
        </div>

        <div className="profile-col">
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

            {loggedIn && usage && (
              <div className="profile-usage">
                <div className="profile-usage-head">
                  <strong>云端用量</strong>
                  <span>
                    {formatBytes(usage.blobBytes)} / {formatBytes(usage.quotaBytes)}
                  </span>
                </div>
                <div className="profile-usage-bar" aria-hidden="true">
                  <span style={{ width: `${usagePercent}%` }} />
                </div>
                <p className="profile-usage-meta">
                  {usage.assets} 张表情 · {usage.blobs} 个文件 · {usage.posts} 条帖子
                  {usage.tombstones > 0 ? ` · ${usage.tombstones} 条删除记录` : ''}
                </p>
              </div>
            )}

            {loggedIn && logs.length > 0 && (
              <div className="profile-log-list">
                <strong className="profile-log-title">
                  <Clock size={13} />
                  最近同步
                </strong>
                {logs.map((log) => (
                  <div className="profile-log-row" key={log.id}>
                    <span>{formatSyncTime(log.createdAt)}</span>
                    <span className="profile-log-summary">
                      {[
                        log.downloaded > 0 ? `下载 ${log.downloaded}` : '',
                        log.uploaded > 0 ? `上传 ${log.uploaded}` : '',
                        log.updated > 0 ? `资料 ${log.updated}` : '',
                        log.deleted > 0 ? `删除 ${log.deleted}` : '',
                        log.conflicts > 0 ? `冲突 ${log.conflicts}` : '',
                        log.failed > 0 ? `失败 ${log.failed}` : ''
                      ]
                        .filter(Boolean)
                        .join(' · ') || '无变化'}
                    </span>
                    <span className="profile-log-duration">
                      {(log.durationMs / 1000).toFixed(1)}s
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="profile-card profile-device">
            <div className="profile-card-head">
              <span className="profile-card-kicker">DEVICES</span>
              <h2>登录设备</h2>
              <p>查看哪些设备登录着这个账号；下线后那台设备需要重新登录。</p>
            </div>

            {loggedIn && (
              <div className="profile-cloud-devices">
                {devices.length === 0 ? (
                  <p className="profile-empty">还没有设备记录，同步一次后会出现。</p>
                ) : (
                  devices.map((device) => (
                    <div className="profile-cloud-device" key={device.id}>
                      <span className="profile-cloud-device-icon">
                        {device.platform === 'android' ? (
                          <Smartphone size={15} />
                        ) : (
                          <Monitor size={15} />
                        )}
                      </span>
                      <div className="profile-cloud-device-copy">
                        <strong>
                          {device.name}
                          {device.current && <em>本机</em>}
                        </strong>
                        <span>最近活跃 {formatSyncTime(device.lastSeenAt ?? 0)}</span>
                      </div>
                      <button
                        className="profile-link"
                        type="button"
                        disabled={deviceBusy === device.id}
                        onClick={() => void revokeDevice(device)}
                      >
                        {deviceBusy === device.id
                          ? '处理中…'
                          : device.current
                            ? '退出并下线'
                            : '下线'}
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}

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
    </div>
  )
}
