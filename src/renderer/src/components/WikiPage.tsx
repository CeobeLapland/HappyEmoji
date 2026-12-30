import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  BookOpen,
  Check,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  History,
  Layers,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Shield,
  Tag,
  Trash2,
  Unlock,
  X
} from 'lucide-react'
import { avatarInitial, isImageAvatar } from '../lib/avatar'
import { restoreBackup } from '../lib/backup'
import {
  downloadCommunityPackage,
  fetchCommunityCover,
  fetchCommunityFeed,
  type CommunityPost
} from '../lib/community'
import type { CloudSession } from '../lib/cloud'
import { useLibrary } from '../lib/library'
import {
  createWikiEntry,
  deleteWikiEntry,
  fetchWikiEntries,
  fetchWikiEntry,
  fetchWikiEntryRevisions,
  lockWikiEntry,
  revertWikiEntry,
  setWikiEntryVisibility,
  updateWikiEntry,
  type WikiCategory,
  type WikiEntry,
  type WikiEntryDetail,
  type WikiEntryInput,
  type WikiRevision,
  type WikiSort,
  type WikiTag
} from '../lib/wiki'

export type WikiLaunch = {
  query?: string
  entryId?: string
  tag?: string
  nonce: number
}

type Props = {
  launch?: WikiLaunch | null
  onLaunchHandled?: () => void
  onOpenProfile?: () => void
  onOpenPost?: (postId: string) => void
}

type PickedPost = {
  id: string
  title: string
  authorName: string
  itemCount: number
  coverItemId?: string | null
}

function formatWhen(value: number): string {
  if (!value) return ''
  return new Date(value).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

function formatFull(value: number): string {
  if (!value) return ''
  return new Date(value).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

function splitList(value: string): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of value.split(/[,，\s]+/)) {
    const item = raw.trim()
    if (!item) continue
    const key = item.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(item)
  }
  return result
}

function postToPicked(post: CommunityPost): PickedPost {
  return {
    id: post.id,
    title: post.title,
    authorName: post.author.displayName,
    itemCount: post.itemCount,
    coverItemId: post.coverItemId
  }
}

function wikiScrollElement(): HTMLElement | null {
  return document.querySelector('.content.wiki-content') as HTMLElement | null
}

function scrollWikiTop(): void {
  window.requestAnimationFrame(() => {
    const container = wikiScrollElement()
    if (container) container.scrollTop = 0
  })
}

function WikiAvatar({
  author,
  size = 'md'
}: {
  author: { displayName: string; avatar?: string }
  size?: 'sm' | 'md'
}) {
  const initial = avatarInitial(author.displayName)
  return (
    <span className={`wiki-avatar ${size === 'sm' ? 'sm' : ''}`} aria-hidden="true">
      {isImageAvatar(author.avatar) ? <img src={author.avatar} alt="" /> : author.avatar || initial}
    </span>
  )
}

function RelatedPostCard({
  session,
  post,
  importing,
  onOpenPost,
  onImport
}: {
  session: CloudSession
  post: CommunityPost
  importing: boolean
  onOpenPost?: (postId: string) => void
  onImport: (post: CommunityPost) => void
}) {
  const [coverUrl, setCoverUrl] = useState('')

  useEffect(() => {
    let alive = true
    let objectUrl = ''
    setCoverUrl('')
    if (!post.coverItemId) return
    void fetchCommunityCover(session, post.id)
      .then((blob) => {
        if (!alive) return
        objectUrl = URL.createObjectURL(blob)
        setCoverUrl(objectUrl)
      })
      .catch(() => {
        // 封面失败保留占位图
      })
    return () => {
      alive = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [session, post.id, post.coverItemId])

  return (
    <article className="wiki-post-card">
      <button
        className="wiki-post-cover"
        type="button"
        title={onOpenPost ? `查看帖子《${post.title}》` : post.title}
        onClick={() => onOpenPost?.(post.id)}
        disabled={!onOpenPost}
      >
        {coverUrl ? (
          <img src={coverUrl} alt="" loading="lazy" />
        ) : (
          <span className="wiki-post-cover-placeholder" aria-hidden="true">
            <BookOpen size={22} />
          </span>
        )}
        <span className="wiki-post-count">{post.itemCount} 张</span>
      </button>
      <div className="wiki-post-body">
        <button
          className="wiki-post-title"
          type="button"
          onClick={() => onOpenPost?.(post.id)}
          disabled={!onOpenPost}
        >
          {post.title}
        </button>
        <span className="wiki-post-meta">
          {post.author.displayName} · {formatWhen(post.updatedAt)}
        </span>
        {post.tags.length > 0 && (
          <div className="wiki-post-tags">
            {post.tags.slice(0, 3).map((tag) => (
              <span key={tag}>#{tag}</span>
            ))}
          </div>
        )}
        <div className="wiki-post-actions">
          {onOpenPost && (
            <button
              className="wiki-btn sm"
              type="button"
              onClick={() => onOpenPost(post.id)}
            >
              <ExternalLink size={13} />
              查看帖子
            </button>
          )}
          <button
            className="wiki-btn sm primary"
            type="button"
            disabled={importing}
            onClick={() => onImport(post)}
          >
            <Download size={13} />
            {importing ? '导入中…' : '导入图库'}
          </button>
        </div>
      </div>
    </article>
  )
}

export default function WikiPage({ launch, onLaunchHandled, onOpenProfile, onOpenPost }: Props) {
  const cloudSession = useLibrary((state) => state.cloudSession)
  const refreshLibrary = useLibrary((state) => state.refreshLibrary)
  const notify = useLibrary((state) => state.notify)

  const [items, setItems] = useState<WikiEntry[]>([])
  const [total, setTotal] = useState(0)
  const [nextOffset, setNextOffset] = useState<number | null>(null)
  const [categories, setCategories] = useState<WikiCategory[]>([])
  const [tags, setTags] = useState<WikiTag[]>([])
  const [listLoading, setListLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [listError, setListError] = useState('')
  const [query, setQuery] = useState('')
  const [activeQuery, setActiveQuery] = useState('')
  const [activeCategory, setActiveCategory] = useState('')
  const [activeTag, setActiveTag] = useState('')
  const [sort, setSort] = useState<WikiSort>('updated')
  const [includeHidden, setIncludeHidden] = useState(false)

  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null)
  const [entry, setEntry] = useState<WikiEntryDetail | null>(null)
  const [revisions, setRevisions] = useState<WikiRevision[]>([])
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [moderating, setModerating] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmRevertId, setConfirmRevertId] = useState<string | null>(null)
  const [revertBusy, setRevertBusy] = useState(false)
  const [importingPostId, setImportingPostId] = useState<string | null>(null)

  const [editorOpen, setEditorOpen] = useState(false)
  const [editorMode, setEditorMode] = useState<'create' | 'edit'>('create')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editorName, setEditorName] = useState('')
  const [editorAliases, setEditorAliases] = useState('')
  const [editorDefinition, setEditorDefinition] = useState('')
  const [editorOrigin, setEditorOrigin] = useState('')
  const [editorUsage, setEditorUsage] = useState('')
  const [editorCategory, setEditorCategory] = useState('')
  const [editorTags, setEditorTags] = useState('')
  const [editorSummary, setEditorSummary] = useState('')
  const [editorPosts, setEditorPosts] = useState<PickedPost[]>([])
  const [editorError, setEditorError] = useState('')
  const [saving, setSaving] = useState(false)
  const [postQuery, setPostQuery] = useState('')
  const [postResults, setPostResults] = useState<CommunityPost[]>([])
  const [postSearchLoading, setPostSearchLoading] = useState(false)
  const [postSearchError, setPostSearchError] = useState('')

  const listRequestRef = useRef(0)
  const detailRequestRef = useRef(0)
  const postSearchRequestRef = useRef(0)

  const isManager = Boolean(
    cloudSession && (cloudSession.user.role === 'admin' || cloudSession.user.official)
  )

  async function fetchListPage(offsetValue: number, append: boolean): Promise<void> {
    const session = cloudSession
    if (!session) return
    const requestId = listRequestRef.current + 1
    listRequestRef.current = requestId
    if (append) {
      setLoadingMore(true)
    } else {
      setListLoading(true)
      setListError('')
    }
    try {
      const result = await fetchWikiEntries(session, {
        q: activeQuery.trim() || undefined,
        category: activeCategory || undefined,
        tag: activeTag || undefined,
        sort,
        offset: offsetValue,
        limit: 20,
        includeHidden: isManager && includeHidden
      })
      if (requestId !== listRequestRef.current) return
      setItems((current) =>
        append
          ? [
              ...current,
              ...result.items.filter(
                (item) => !current.some((existing) => existing.id === item.id)
              )
            ]
          : result.items
      )
      setTotal(result.total)
      setNextOffset(result.nextOffset)
      setCategories(result.categories)
      setTags(result.tags)
    } catch (error) {
      if (requestId !== listRequestRef.current) return
      const message = error instanceof Error ? error.message : '词条加载失败'
      if (append) notify(message)
      else setListError(message)
    } finally {
      if (requestId === listRequestRef.current) {
        setListLoading(false)
        setLoadingMore(false)
      }
    }
  }

  useEffect(() => {
    if (!cloudSession) {
      setItems([])
      setTotal(0)
      setNextOffset(null)
      setCategories([])
      setTags([])
      setListError('')
      return
    }
    void fetchListPage(0, false)
    // 列表筛选变化时重新加载；cloudSession 切换账号也重新加载
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    cloudSession?.server,
    cloudSession?.token,
    cloudSession?.user.id,
    activeQuery,
    activeCategory,
    activeTag,
    sort,
    includeHidden
  ])

  useEffect(() => {
    const timer = window.setTimeout(() => setActiveQuery(query.trim()), 320)
    return () => window.clearTimeout(timer)
  }, [query])

  useEffect(() => {
    if (!editorOpen || !cloudSession) return
    const timer = window.setTimeout(() => {
      void searchEditorPosts(postQuery)
    }, 280)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorOpen, postQuery, cloudSession?.server, cloudSession?.token, cloudSession?.user.id])

  useEffect(() => {
    const current = launch
    if (!current) return
    const launchEntryId = current.entryId
    const launchKeyword = current.query?.trim() ?? ''
    const launchTag = current.tag?.trim() ?? ''
    let cancelled = false
    async function applyLaunch(): Promise<void> {
      const session = cloudSession
      if (!session) return
      if (launchEntryId) {
        await openEntry(launchEntryId)
        return
      }
      if (launchKeyword) {
        setQuery(launchKeyword)
        setActiveQuery(launchKeyword)
        setActiveCategory('')
        setActiveTag(launchTag)
        setSelectedEntryId(null)
        setEntry(null)
        setRevisions([])
        setEditorOpen(false)
        try {
          const result = await fetchWikiEntries(session, { q: launchKeyword, limit: 10 })
          if (cancelled) return
          const lower = launchKeyword.toLowerCase()
          const exact = result.items.find(
            (item) =>
              item.name.toLowerCase() === lower ||
              item.aliases.some((alias) => alias.toLowerCase() === lower)
          )
          if (exact) await openEntry(exact.id)
        } catch {
          // 精确匹配失败时保留搜索列表，由列表请求展示结果
        }
        return
      }
      if (launchTag) {
        setQuery('')
        setActiveQuery('')
        setActiveCategory('')
        setActiveTag(launchTag)
        setSelectedEntryId(null)
        setEntry(null)
        setRevisions([])
        setEditorOpen(false)
      }
    }
    void applyLaunch().finally(() => {
      if (!cancelled) onLaunchHandled?.()
    })
    return () => {
      cancelled = true
    }
    // 只在新的跳转请求到来时处理
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launch?.nonce])

  async function searchEditorPosts(keyword: string): Promise<void> {
    const session = cloudSession
    if (!session) return
    const requestId = postSearchRequestRef.current + 1
    postSearchRequestRef.current = requestId
    setPostSearchLoading(true)
    setPostSearchError('')
    try {
      const result = await fetchCommunityFeed(session, {
        q: keyword.trim() || undefined,
        limit: 8,
        sort: 'latest'
      })
      if (postSearchRequestRef.current !== requestId) return
      setPostResults(result.items)
    } catch (error) {
      if (postSearchRequestRef.current !== requestId) return
      setPostResults([])
      setPostSearchError(error instanceof Error ? error.message : '搜索帖子失败')
    } finally {
      if (postSearchRequestRef.current === requestId) setPostSearchLoading(false)
    }
  }

  async function openEntry(entryId: string): Promise<void> {
    const session = cloudSession
    if (!session) return
    const requestId = detailRequestRef.current + 1
    detailRequestRef.current = requestId
    setSelectedEntryId(entryId)
    setEditorOpen(false)
    setEditingId(null)
    setEntry(null)
    setRevisions([])
    setDetailError('')
    setDetailLoading(true)
    setConfirmDelete(false)
    setConfirmRevertId(null)
    setRevertBusy(false)
    scrollWikiTop()
    try {
      const [detail, revisionList] = await Promise.all([
        fetchWikiEntry(session, entryId),
        fetchWikiEntryRevisions(session, entryId).catch(() => [] as WikiRevision[])
      ])
      if (detailRequestRef.current !== requestId) return
      setEntry(detail)
      setRevisions(revisionList)
    } catch (error) {
      if (detailRequestRef.current !== requestId) return
      setDetailError(error instanceof Error ? error.message : '词条加载失败')
    } finally {
      if (detailRequestRef.current === requestId) setDetailLoading(false)
    }
  }

  function leaveDetail(): void {
    setSelectedEntryId(null)
    setEntry(null)
    setRevisions([])
    setDetailError('')
    setEditorOpen(false)
    setEditingId(null)
    setConfirmDelete(false)
    setConfirmRevertId(null)
  }

  function backToList(): void {
    leaveDetail()
    void fetchListPage(0, false)
    scrollWikiTop()
  }

  function browseCategory(category: string): void {
    leaveDetail()
    setActiveCategory(category)
    setActiveTag('')
    setActiveQuery('')
    setQuery('')
    if (!category && !activeCategory && !activeTag && !activeQuery) void fetchListPage(0, false)
    scrollWikiTop()
  }

  function browseTag(tag: string): void {
    leaveDetail()
    setActiveTag(tag)
    setActiveCategory('')
    setActiveQuery('')
    setQuery('')
    if (!tag && !activeTag && !activeCategory && !activeQuery) void fetchListPage(0, false)
    scrollWikiTop()
  }

  function resetFilters(): void {
    setQuery('')
    setActiveQuery('')
    setActiveCategory('')
    setActiveTag('')
  }

  async function importRelatedPost(post: CommunityPost): Promise<void> {
    const session = cloudSession
    if (!session || importingPostId) return
    setImportingPostId(post.id)
    try {
      const data = await downloadCommunityPackage(session, post.id)
      const result = await restoreBackup(data)
      await refreshLibrary()
      if (post.author.id !== session.user.id) {
        setEntry((current) =>
          current
            ? {
                ...current,
                relatedPosts: current.relatedPosts.map((item) =>
                  item.id === post.id ? { ...item, importCount: item.importCount + 1 } : item
                )
              }
            : current
        )
      }
      const parts = [`新增 ${result.added} 张`]
      if (result.restored > 0) parts.push(`恢复 ${result.restored} 张`)
      if (result.skipped > 0) parts.push(`跳过 ${result.skipped} 张重复`)
      if (result.failed > 0) parts.push(`失败 ${result.failed} 张`)
      notify(`已导入关联表情包：${parts.join('，')}`)
    } catch (error) {
      notify(error instanceof Error ? error.message : '导入失败')
    } finally {
      setImportingPostId(null)
    }
  }

  async function toggleLock(): Promise<void> {
    const session = cloudSession
    if (!session || !entry || moderating) return
    setModerating(true)
    try {
      const locked = await lockWikiEntry(session, entry.id, !entry.locked)
      setEntry((current) => (current ? { ...current, locked } : current))
      notify(locked ? '词条已锁定，普通用户暂时无法编辑' : '已解除锁定')
    } catch (error) {
      notify(error instanceof Error ? error.message : '操作失败')
    } finally {
      setModerating(false)
    }
  }

  async function toggleHidden(): Promise<void> {
    const session = cloudSession
    if (!session || !entry || moderating) return
    setModerating(true)
    try {
      const hidden = await setWikiEntryVisibility(session, entry.id, !entry.hidden)
      setEntry((current) => (current ? { ...current, hidden } : current))
      notify(hidden ? '词条已隐藏，仅管理员 / 官方账号可见' : '词条已恢复公开')
    } catch (error) {
      notify(error instanceof Error ? error.message : '操作失败')
    } finally {
      setModerating(false)
    }
  }

  async function removeEntry(): Promise<void> {
    const session = cloudSession
    if (!session || !entry || moderating) return
    if (!confirmDelete) {
      setConfirmDelete(true)
      window.setTimeout(() => setConfirmDelete(false), 4000)
      return
    }
    setModerating(true)
    try {
      await deleteWikiEntry(session, entry.id)
      notify('词条已删除')
      backToList()
    } catch (error) {
      notify(error instanceof Error ? error.message : '删除失败')
      setConfirmDelete(false)
    } finally {
      setModerating(false)
    }
  }

  async function handleRevert(revisionId: string): Promise<void> {
    const session = cloudSession
    if (!session || !entry || revertBusy) return
    if (confirmRevertId !== revisionId) {
      setConfirmRevertId(revisionId)
      window.setTimeout(
        () => setConfirmRevertId((current) => (current === revisionId ? null : current)),
        3500
      )
      return
    }
    setRevertBusy(true)
    try {
      const detail = await revertWikiEntry(session, entry.id, revisionId)
      setEntry(detail)
      const revisionList = await fetchWikiEntryRevisions(session, entry.id).catch(() => revisions)
      setRevisions(revisionList)
      setConfirmRevertId(null)
      notify('已回滚到历史版本，并记录新的修订')
    } catch (error) {
      notify(error instanceof Error ? error.message : '回滚失败')
    } finally {
      setRevertBusy(false)
    }
  }

  function resetEditorFields(): void {
    setEditorName('')
    setEditorAliases('')
    setEditorDefinition('')
    setEditorOrigin('')
    setEditorUsage('')
    setEditorCategory('')
    setEditorTags('')
    setEditorSummary('')
    setEditorPosts([])
    setEditorError('')
    setPostQuery('')
    setPostResults([])
    setPostSearchError('')
  }

  function openCreate(): void {
    setEditorMode('create')
    setEditingId(null)
    resetEditorFields()
    setSelectedEntryId(null)
    setEntry(null)
    setRevisions([])
    setEditorOpen(true)
    scrollWikiTop()
  }

  function openEdit(): void {
    if (!entry) return
    setEditorMode('edit')
    setEditingId(entry.id)
    setEditorName(entry.name)
    setEditorAliases(entry.aliases.join(' '))
    setEditorDefinition(entry.definition)
    setEditorOrigin(entry.origin)
    setEditorUsage(entry.usageText)
    setEditorCategory(entry.category)
    setEditorTags(entry.tags.join(' '))
    setEditorSummary('')
    setEditorPosts(entry.relatedPosts.map(postToPicked))
    setEditorError('')
    setPostQuery('')
    setPostResults([])
    setPostSearchError('')
    setEditorOpen(true)
    scrollWikiTop()
  }

  function closeEditor(): void {
    if (saving) return
    setEditorOpen(false)
    setEditorError('')
    setPostResults([])
    setPostQuery('')
    setPostSearchError('')
  }

  function toggleEditorPost(post: CommunityPost): void {
    setEditorPosts((current) =>
      current.some((item) => item.id === post.id)
        ? current.filter((item) => item.id !== post.id)
        : current.length >= 20
          ? current
          : [...current, postToPicked(post)]
    )
  }

  async function saveEditor(): Promise<void> {
    const session = cloudSession
    if (!session || saving) return
    const name = editorName.trim()
    const definition = editorDefinition.trim()
    if (!name) {
      setEditorError('词条名不能为空')
      return
    }
    if (!definition) {
      setEditorError('释义不能为空')
      return
    }
    const payload: WikiEntryInput = {
      name,
      aliases: splitList(editorAliases).slice(0, 10),
      definition,
      origin: editorOrigin.trim(),
      usageText: editorUsage.trim(),
      category: editorCategory.trim(),
      tags: splitList(editorTags).slice(0, 10),
      postIds: editorPosts.map((post) => post.id)
    }
    setSaving(true)
    setEditorError('')
    try {
      const saved =
        editorMode === 'create'
          ? await createWikiEntry(session, payload)
          : await updateWikiEntry(session, editingId ?? '', {
              ...payload,
              summary: editorSummary.trim() || undefined
            })
      const revisionList = await fetchWikiEntryRevisions(session, saved.id).catch(
        () => [] as WikiRevision[]
      )
      setSelectedEntryId(saved.id)
      setEntry(saved)
      setRevisions(revisionList)
      setEditorOpen(false)
      setEditingId(null)
      notify(editorMode === 'create' ? '词条已创建' : '词条已更新')
      scrollWikiTop()
    } catch (error) {
      setEditorError(error instanceof Error ? error.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  if (!cloudSession) {
    return (
      <div className="wiki-page">
        <div className="community-login">
          <div className="community-login-mark">
            <BookOpen size={28} />
          </div>
          <h2>登录后逛梗百科</h2>
          <p>梗百科词条属于云端社区内容。先在「我的」登录，再来查梗、贡献词条和关联表情包。</p>
          <button className="profile-btn primary" type="button" onClick={onOpenProfile}>
            去「我的」登录
          </button>
        </div>
      </div>
    )
  }

  if (editorOpen) {
    return (
      <div className="wiki-page">
        <div className="wiki-detail-head">
          <button
            className="community-back"
            type="button"
            disabled={saving}
            onClick={closeEditor}
          >
            <ArrowLeft size={15} />
            {editorMode === 'create' ? '返回词条列表' : '返回词条'}
          </button>
        </div>

        <section className="wiki-editor">
          <header className="wiki-editor-head">
            <div>
              <span className="wiki-eyebrow">
                {editorMode === 'create' ? 'NEW ENTRY' : 'EDIT ENTRY'}
              </span>
              <h1>{editorMode === 'create' ? '新建词条' : '编辑词条'}</h1>
              <p>
                把梗的释义、出处和用法写清楚，再关联对应的表情包帖子，其他人就能顺着词条找到图。
              </p>
            </div>
            <div className="wiki-editor-policy">
              <Shield size={14} />
              <span>每人每小时最多新建 5 个词条，每 10 分钟最多编辑 20 次；每次修改都会保留修订历史。</span>
            </div>
          </header>

          {editorMode === 'edit' && entry?.locked && isManager && (
            <div className="wiki-notice">
              <Lock size={14} />
              该词条已锁定，你当前以管理员 / 官方账号身份编辑，修改仍会记入修订历史。
            </div>
          )}
          {editorError && <div className="community-error">{editorError}</div>}

          <div className="wiki-form-grid">
            <label className="wiki-field">
              <span>
                词条名 <em>*</em>
              </span>
              <input
                value={editorName}
                maxLength={40}
                placeholder="例如：猫猫震惊"
                disabled={saving}
                onChange={(event) => setEditorName(event.target.value)}
              />
            </label>
            <label className="wiki-field">
              <span>分类</span>
              <input
                value={editorCategory}
                list="wiki-category-list"
                maxLength={20}
                placeholder="例如：猫猫梗 / 弹幕梗"
                disabled={saving}
                onChange={(event) => setEditorCategory(event.target.value)}
              />
            </label>
            <label className="wiki-field wide">
              <span>
                别名 <small>空格或逗号分隔，最多 10 个</small>
              </span>
              <input
                value={editorAliases}
                placeholder="例如：震惊猫 猫猫呆住"
                disabled={saving}
                onChange={(event) => setEditorAliases(event.target.value)}
              />
            </label>
            <label className="wiki-field wide">
              <span>
                标签 <small>空格或逗号分隔，最多 10 个</small>
              </span>
              <input
                value={editorTags}
                placeholder="例如：猫 震惊 无语"
                disabled={saving}
                onChange={(event) => setEditorTags(event.target.value)}
              />
            </label>
            <label className="wiki-field wide">
              <span>
                释义 <em>*</em>
                <small>
                  {editorDefinition.length}/2000
                </small>
              </span>
              <textarea
                value={editorDefinition}
                rows={5}
                maxLength={2000}
                placeholder="这个梗是什么意思？在什么情绪或场景下使用？"
                disabled={saving}
                onChange={(event) => setEditorDefinition(event.target.value)}
              />
            </label>
            <label className="wiki-field wide">
              <span>
                出处
                <small>{editorOrigin.length}/1000</small>
              </span>
              <textarea
                value={editorOrigin}
                rows={3}
                maxLength={1000}
                placeholder="这个梗最早来自哪里？哪条帖子 / 哪个作品 / 哪句话？"
                disabled={saving}
                onChange={(event) => setEditorOrigin(event.target.value)}
              />
            </label>
            <label className="wiki-field wide">
              <span>
                用法示例
                <small>{editorUsage.length}/1000</small>
              </span>
              <textarea
                value={editorUsage}
                rows={3}
                maxLength={1000}
                placeholder="举一两句对话或场景，让别人知道怎么用这个梗。"
                disabled={saving}
                onChange={(event) => setEditorUsage(event.target.value)}
              />
            </label>
            {editorMode === 'edit' && (
              <label className="wiki-field wide">
                <span>
                  修订说明 <small>可选，说明这次改了什么</small>
                </span>
                <input
                  value={editorSummary}
                  maxLength={120}
                  placeholder="例如：补充出处，关联新的表情包"
                  disabled={saving}
                  onChange={(event) => setEditorSummary(event.target.value)}
                />
              </label>
            )}
          </div>
          <datalist id="wiki-category-list">
            {categories.map((item) => (
              <option key={item.category} value={item.category} />
            ))}
          </datalist>

          <section className="wiki-picker">
            <div className="wiki-section-head">
              <div>
                <span className="wiki-eyebrow">RELATED MEMES</span>
                <h2>
                  关联表情包 <em>{editorPosts.length}</em>
                </h2>
              </div>
              <span className="wiki-manager-hint">最多 20 个社区公开帖子</span>
            </div>

            {editorPosts.length > 0 && (
              <div className="wiki-picked-posts">
                {editorPosts.map((post) => (
                  <div className="wiki-picked-post" key={post.id}>
                    <span className="wiki-picked-icon" aria-hidden="true">
                      <BookOpen size={14} />
                    </span>
                    <div>
                      <strong>{post.title}</strong>
                      <small>
                        {post.authorName} · {post.itemCount} 张
                      </small>
                    </div>
                    <button
                      className="wiki-icon-btn"
                      type="button"
                      title="移除关联"
                      disabled={saving}
                      onClick={() =>
                        setEditorPosts((current) =>
                          current.filter((item) => item.id !== post.id)
                        )
                      }
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="wiki-picker-search">
              <Search size={14} />
              <input
                value={postQuery}
                placeholder="搜索社区公开帖子并添加关联表情包"
                disabled={saving}
                onChange={(event) => setPostQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    void searchEditorPosts(postQuery)
                  }
                }}
              />
              <button
                className="wiki-btn sm"
                type="button"
                disabled={postSearchLoading || saving}
                onClick={() => void searchEditorPosts(postQuery)}
              >
                <RefreshCw size={13} />
                {postSearchLoading ? '搜索中…' : '搜索'}
              </button>
            </div>
            {postSearchError && <p className="wiki-picker-hint error">{postSearchError}</p>}
            <div className="wiki-picker-results">
              {postResults.map((post) => {
                const selected = editorPosts.some((item) => item.id === post.id)
                return (
                  <button
                    key={post.id}
                    className={`wiki-picker-result ${selected ? 'selected' : ''}`}
                    type="button"
                    onClick={() => toggleEditorPost(post)}
                  >
                    <span className="wiki-picker-result-copy">
                      <strong>{post.title}</strong>
                      <small>
                        {post.author.displayName} · {post.itemCount} 张 · 更新于{' '}
                        {formatWhen(post.updatedAt)}
                      </small>
                    </span>
                    <span className="wiki-picker-action">
                      {selected ? (
                        <>
                          <Check size={13} />
                          已关联
                        </>
                      ) : (
                        <>
                          <Plus size={13} />
                          关联
                        </>
                      )}
                    </span>
                  </button>
                )
              })}
              {!postSearchLoading && postResults.length === 0 && !postSearchError && (
                <p className="wiki-picker-hint">
                  {postQuery.trim()
                    ? '没有找到匹配的公开帖子，换个关键词试试。'
                    : '还没有可显示的公开帖子，先去社区发布一条吧。'}
                </p>
              )}
            </div>
            <p className="wiki-picker-hint">
              关联后词条详情会展示对应表情包；其他用户可以顺着词条查看帖子或一键导入图库。
            </p>
          </section>

          <div className="wiki-editor-actions">
            <button className="wiki-btn" type="button" disabled={saving} onClick={closeEditor}>
              取消
            </button>
            <button
              className="wiki-btn primary"
              type="button"
              disabled={saving}
              onClick={() => void saveEditor()}
            >
              <Save size={14} />
              {saving ? '保存中…' : editorMode === 'create' ? '创建词条' : '保存修改'}
            </button>
          </div>
        </section>
      </div>
    )
  }

  if (selectedEntryId) {
    const canEdit = Boolean(entry && (isManager || !entry.locked))
    return (
      <div className="wiki-page">
        <div className="wiki-detail-head">
          <button className="community-back" type="button" onClick={backToList}>
            <ArrowLeft size={15} />
            返回词条列表
          </button>
          {entry && (
            <div className="wiki-detail-actions">
              {canEdit ? (
                <button className="community-action" type="button" onClick={openEdit}>
                  <Pencil size={15} />
                  编辑词条
                </button>
              ) : (
                <button
                  className="community-action"
                  type="button"
                  disabled
                  title="词条已锁定，仅管理员或官方账号可编辑"
                >
                  <Lock size={15} />
                  已锁定
                </button>
              )}
              {isManager && (
                <>
                  <button
                    className="community-action"
                    type="button"
                    disabled={moderating}
                    onClick={() => void toggleLock()}
                  >
                    {entry.locked ? <Unlock size={15} /> : <Lock size={15} />}
                    {entry.locked ? '解除锁定' : '锁定'}
                  </button>
                  <button
                    className="community-action"
                    type="button"
                    disabled={moderating}
                    onClick={() => void toggleHidden()}
                  >
                    {entry.hidden ? <Eye size={15} /> : <EyeOff size={15} />}
                    {entry.hidden ? '恢复公开' : '隐藏'}
                  </button>
                  <button
                    className={`community-action danger ${confirmDelete ? 'confirm' : ''}`}
                    type="button"
                    disabled={moderating}
                    onClick={() => void removeEntry()}
                  >
                    <Trash2 size={15} />
                    {confirmDelete ? '确认删除' : '删除'}
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {detailLoading ? (
          <div className="hint">正在读取词条…</div>
        ) : detailError ? (
          <div className="community-error">
            {detailError}
            <button className="wiki-btn sm" type="button" onClick={backToList}>
              返回词条列表
            </button>
          </div>
        ) : entry ? (
          <>
            {entry.hidden && (
              <div className="wiki-notice">
                <EyeOff size={14} />
                该词条已隐藏，普通用户无法在列表中看到或打开；管理员 / 官方账号仍可查看和回滚。
              </div>
            )}

            <article className="wiki-article">
              <header className="wiki-article-head">
                <div className="wiki-article-kicker">
                  {entry.category ? (
                    <button
                      className="wiki-category-badge"
                      type="button"
                      title={`按分类「${entry.category}」筛选`}
                      onClick={() => browseCategory(entry.category)}
                    >
                      {entry.category}
                    </button>
                  ) : (
                    <span className="wiki-category-badge muted">未分类</span>
                  )}
                  {entry.locked && (
                    <span className="wiki-state-badge">
                      <Lock size={12} />
                      已锁定
                    </span>
                  )}
                  {entry.hidden && (
                    <span className="wiki-state-badge danger">
                      <EyeOff size={12} />
                      已隐藏
                    </span>
                  )}
                </div>
                <h1>{entry.name}</h1>
                {entry.aliases.length > 0 && (
                  <p className="wiki-aliases">又名：{entry.aliases.join(' / ')}</p>
                )}
                <div className="wiki-article-meta">
                  {entry.updatedBy && (
                    <span className="wiki-meta-author">
                      <WikiAvatar
                        author={{
                          displayName: entry.updatedBy.displayName,
                          avatar: entry.updatedBy.avatar
                        }}
                        size="sm"
                      />
                      最后由 {entry.updatedBy.displayName} 更新
                    </span>
                  )}
                  <span>{formatFull(entry.updatedAt)}</span>
                  <span>创建于 {formatWhen(entry.createdAt)}</span>
                  <span>{entry.revisionCount} 次修订</span>
                </div>
              </header>

              <section className="wiki-article-section">
                <h2>释义</h2>
                <p className="wiki-prose">{entry.definition}</p>
              </section>
              {entry.origin && (
                <section className="wiki-article-section">
                  <h2>出处</h2>
                  <p className="wiki-prose">{entry.origin}</p>
                </section>
              )}
              {entry.usageText && (
                <section className="wiki-article-section">
                  <h2>用法示例</h2>
                  <p className="wiki-prose">{entry.usageText}</p>
                </section>
              )}
              {entry.tags.length > 0 && (
                <div className="wiki-article-tags">
                  {entry.tags.map((tag) => (
                    <button
                      className="wiki-tag-link"
                      type="button"
                      key={tag}
                      onClick={() => browseTag(tag)}
                    >
                      <Tag size={12} />#{tag}
                    </button>
                  ))}
                </div>
              )}
            </article>

            <section className="wiki-related">
              <div className="wiki-section-head">
                <div>
                  <span className="wiki-eyebrow">RELATED MEMES</span>
                  <h2>
                    关联表情包 <em>{entry.relatedPosts.length}</em>
                  </h2>
                </div>
                {canEdit && (
                  <button className="wiki-btn" type="button" onClick={openEdit}>
                    <Plus size={14} />
                    关联表情包
                  </button>
                )}
              </div>
              {entry.relatedPosts.length === 0 ? (
                <div className="wiki-empty-inline">
                  <BookOpen size={20} />
                  <p>
                    {canEdit
                      ? '这个词条还没有关联表情包。点「关联表情包」挑选社区公开帖子，大家就能顺着词条找图。'
                      : '这个词条还没有关联表情包。'}
                  </p>
                </div>
              ) : (
                <div className="wiki-post-grid">
                  {entry.relatedPosts.map((post) => (
                    <RelatedPostCard
                      key={post.id}
                      session={cloudSession}
                      post={post}
                      importing={importingPostId === post.id}
                      onOpenPost={onOpenPost}
                      onImport={(item) => void importRelatedPost(item)}
                    />
                  ))}
                </div>
              )}
            </section>

            <section className="wiki-revisions">
              <div className="wiki-section-head">
                <div>
                  <span className="wiki-eyebrow">HISTORY</span>
                  <h2>
                    修订历史 <em>{entry.revisionCount}</em>
                  </h2>
                </div>
                {isManager && (
                  <span className="wiki-manager-hint">
                    <Shield size={13} />
                    管理员 / 官方账号可回滚到历史版本
                  </span>
                )}
              </div>
              <div className="wiki-revision-list">
                {revisions.map((revision, index) => (
                  <div
                    className={`wiki-revision ${index === 0 ? 'latest' : ''}`}
                    key={revision.id}
                  >
                    <span className="wiki-revision-dot" aria-hidden="true" />
                    <div className="wiki-revision-body">
                      <div className="wiki-revision-head">
                        <WikiAvatar
                          author={{
                            displayName: revision.editor.name,
                            avatar: revision.editor.avatar
                          }}
                          size="sm"
                        />
                        <strong>{revision.editor.name}</strong>
                        <span className="wiki-revision-summary">
                          {revision.summary || '编辑词条'}
                        </span>
                        {index === 0 && <span className="wiki-revision-current">当前版本</span>}
                        <span className="wiki-revision-time">
                          {formatWhen(revision.createdAt)}
                        </span>
                        {isManager && index > 0 && (
                          <button
                            className={`wiki-btn sm ${
                              confirmRevertId === revision.id ? 'danger-confirm' : ''
                            }`}
                            type="button"
                            disabled={revertBusy}
                            onClick={() => void handleRevert(revision.id)}
                          >
                            <RotateCcw size={13} />
                            {confirmRevertId === revision.id ? '确认回滚' : '回滚到此版本'}
                          </button>
                        )}
                      </div>
                      <p className="wiki-revision-snippet">{revision.snapshot.definition}</p>
                      {revision.snapshot.name && revision.snapshot.name !== entry.name && (
                        <span className="wiki-revision-name">
                          当时词条名：{revision.snapshot.name}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </>
        ) : null}
      </div>
    )
  }

  const hasFilters = Boolean(activeQuery || activeCategory || activeTag)

  return (
    <div className="wiki-page">
      <header className="wiki-hero">
        <div className="wiki-hero-mark" aria-hidden="true">
          梗
        </div>
        <div className="wiki-hero-copy">
          <span className="wiki-eyebrow">MEME WIKI</span>
          <h1>梗百科</h1>
          <p>协作共建的表情包梗词典：查释义、出处和用法，再顺着词条找到对应的表情包。</p>
        </div>
        <div className="wiki-hero-side">
          <span>
            <strong>{total}</strong>
            个词条
          </span>
          <span>
            <strong>{categories.length}</strong>
            个分类
          </span>
          <span className="wiki-hero-note">
            <History size={14} />
            开放编辑 · 修订可回滚
          </span>
        </div>
      </header>

      <div className="wiki-toolbar">
        <div className="community-search wiki-search">
          <Search size={15} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                setActiveQuery(query.trim())
              }
            }}
            placeholder="搜词条名、别名、释义、出处、用法或标签"
            aria-label="搜索梗百科"
          />
          {(query || activeQuery) && (
            <button
              className="community-search-clear"
              type="button"
              title="清除搜索"
              onClick={() => {
                setQuery('')
                setActiveQuery('')
              }}
            >
              <X size={13} />
            </button>
          )}
        </div>
        <select
          className="wiki-sort"
          value={sort}
          aria-label="词条排序"
          onChange={(event) => setSort(event.target.value as WikiSort)}
        >
          <option value="updated">最近更新</option>
          <option value="created">最新创建</option>
          <option value="name">按名称</option>
        </select>
        {isManager && (
          <label className="wiki-hidden-toggle" title="管理员 / 官方账号可查看已隐藏词条">
            <input
              type="checkbox"
              checked={includeHidden}
              onChange={(event) => setIncludeHidden(event.target.checked)}
            />
            显示已隐藏
          </label>
        )}
        <button className="profile-btn primary wiki-create-btn" type="button" onClick={openCreate}>
          <Plus size={15} />
          新建词条
        </button>
      </div>

      <div className="wiki-filter-panel">
        <div className="wiki-filter-row">
          <span className="wiki-filter-label">
            <Layers size={13} />
            分类
          </span>
          <div className="wiki-chip-scroll">
            <button
              className={`wiki-chip ${!activeCategory ? 'active' : ''}`}
              type="button"
              onClick={() => browseCategory('')}
            >
              全部
            </button>
            {categories.map((item) => (
              <button
                className={`wiki-chip ${activeCategory === item.category ? 'active' : ''}`}
                type="button"
                key={item.category}
                onClick={() =>
                  browseCategory(activeCategory === item.category ? '' : item.category)
                }
              >
                {item.category}
                <em>{item.count}</em>
              </button>
            ))}
          </div>
        </div>
        {tags.length > 0 && (
          <div className="wiki-filter-row">
            <span className="wiki-filter-label">
              <Tag size={13} />
              标签
            </span>
            <div className="wiki-chip-scroll">
              {tags.slice(0, 18).map((item) => (
                <button
                  className={`wiki-chip subtle ${activeTag === item.tag ? 'active' : ''}`}
                  type="button"
                  key={item.tag}
                  onClick={() => {
                    const next = activeTag === item.tag ? '' : item.tag
                    setActiveTag(next)
                    if (next) setActiveCategory('')
                  }}
                >
                  #{item.tag}
                  <em>{item.count}</em>
                </button>
              ))}
            </div>
          </div>
        )}
        {hasFilters && (
          <div className="wiki-filter-active">
            <span>
              筛选结果：{total} 条
              {activeQuery ? ` · 搜索「${activeQuery}」` : ''}
              {activeCategory ? ` · 分类「${activeCategory}」` : ''}
              {activeTag ? ` · 标签「#${activeTag}」` : ''}
            </span>
            <button type="button" onClick={resetFilters}>
              清除筛选
            </button>
          </div>
        )}
      </div>

      {listError && (
        <div className="community-error">
          {listError}
          <button className="wiki-btn sm" type="button" onClick={() => void fetchListPage(0, false)}>
            重试
          </button>
        </div>
      )}

      {listLoading && items.length === 0 ? (
        <div className="hint">正在读取词条…</div>
      ) : items.length === 0 ? (
        <div className="wiki-empty">
          <div className="wiki-empty-mark">
            <BookOpen size={26} />
          </div>
          <h2>{hasFilters ? '没有找到符合条件的词条' : '梗百科还没有词条'}</h2>
          <p>
            {hasFilters
              ? '换个关键词或清除筛选试试；也可以直接为这个梗新建一个词条。'
              : '成为第一个贡献者：写下第一条梗的释义、出处和用法，并关联对应的表情包。'}
          </p>
          <div className="wiki-empty-actions">
            {hasFilters && (
              <button className="wiki-btn" type="button" onClick={resetFilters}>
                清除筛选
              </button>
            )}
            <button className="wiki-btn primary" type="button" onClick={openCreate}>
              <Plus size={14} />
              新建词条
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="wiki-grid">
            {items.map((item) => (
              <button
                className={`wiki-card ${item.hidden ? 'is-hidden' : ''}`}
                type="button"
                key={item.id}
                onClick={() => void openEntry(item.id)}
              >
                <div className="wiki-card-top">
                  {item.category ? (
                    <span className="wiki-category-badge">{item.category}</span>
                  ) : (
                    <span className="wiki-category-badge muted">未分类</span>
                  )}
                  <span className="wiki-card-badges">
                    {item.locked && (
                      <span className="wiki-state-badge" title="已锁定">
                        <Lock size={11} />
                      </span>
                    )}
                    {item.hidden && <span className="wiki-state-badge danger">已隐藏</span>}
                  </span>
                </div>
                <strong className="wiki-card-title">{item.name}</strong>
                {item.aliases.length > 0 && (
                  <span className="wiki-card-aliases">又名：{item.aliases.join(' / ')}</span>
                )}
                <p className="wiki-card-def">{item.definition}</p>
                {item.tags.length > 0 && (
                  <div className="wiki-card-tags">
                    {item.tags.slice(0, 4).map((tag) => (
                      <span key={tag}>#{tag}</span>
                    ))}
                  </div>
                )}
                <div className="wiki-card-foot">
                  <span>
                    {item.updatedBy?.displayName ?? '未知用户'} · {formatWhen(item.updatedAt)}
                  </span>
                  <span className="wiki-card-counts">
                    <span title={`${item.revisionCount} 次修订`}>
                      <History size={12} />
                      {item.revisionCount}
                    </span>
                    <span title={`${item.postCount} 个关联表情包`}>
                      <FileText size={12} />
                      {item.postCount}
                    </span>
                  </span>
                </div>
              </button>
            ))}
          </div>
          {nextOffset !== null && (
            <div className="wiki-more">
              <button
                className="community-more"
                type="button"
                disabled={loadingMore}
                onClick={() => void fetchListPage(nextOffset, true)}
              >
                {loadingMore ? '加载中…' : `加载更多词条（已显示 ${items.length} / ${total}）`}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
