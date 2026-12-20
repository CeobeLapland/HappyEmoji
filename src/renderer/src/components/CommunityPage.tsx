import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Bell,
  Check,
  Compass,
  Download,
  Eye,
  EyeOff,
  FileText,
  Flag,
  Heart,
  Link,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Shield,
  Star,
  Tag,
  Trash2,
  Users,
  X
} from 'lucide-react'
import { avatarInitial, isImageAvatar } from '../lib/avatar'
import { restoreBackup } from '../lib/backup'
import {
  addCommunityComment,
  appealCommunityPost,
  createCommunityPost,
  deleteCommunityComment,
  deleteCommunityPost,
  downloadCommunityPackage,
  fetchAdminAppeals,
  fetchAdminCommunityPosts,
  fetchAdminLogs,
  fetchAdminReports,
  fetchAdminSettings,
  fetchAdminStats,
  fetchAdminUsers,
  fetchCommunityComments,
  fetchCommunityCover,
  fetchCommunityFeed,
  fetchCommunityItem,
  fetchCommunityNotifications,
  fetchCommunityPost,
  fetchCommunityUnread,
  fetchCommunityUser,
  fetchMyCommunityFavorites,
  fetchMyCommunityPosts,
  fetchPopularCommunityTags,
  markCommunityNotificationsRead,
  reportCommunityComment,
  reportCommunityPost,
  resetAdminUserPassword,
  resolveAdminAppeal,
  resolveAdminReport,
  setAdminUserDisabled,
  setAdminUserRole,
  setCommunityPostStatus,
  toggleCommunityCommentLike,
  toggleCommunityFavorite,
  toggleCommunityLike,
  updateAdminSettings,
  updateCommunityPost,
  uploadCommunityCover,
  type CommunityAdminAppeal,
  type CommunityAdminLog,
  type CommunityAdminUser,
  type CommunityComment,
  type CommunityNotification,
  type CommunityPost,
  type CommunityPostDetail,
  type CommunityReport,
  type CommunityReportReason,
  type CommunityAdminStats,
  type CommunityTag,
  type CommunityUserProfile
} from '../lib/community'
import { getThumb } from '../lib/db'
import { useLibrary } from '../lib/library'
import { subscribeRealtime } from '../lib/realtime'

type Props = {
  onOpenProfile: () => void
}

function formatWhen(value: number): string {
  return new Date(value).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

function renderCommentContent(content: string) {
  const parts = content.split(/(@[a-zA-Z0-9_-]{3,32})/g)
  return parts.map((part, index) =>
    /^@[a-zA-Z0-9_-]{3,32}$/.test(part) ? (
      <span className="community-mention" key={index}>
        {part}
      </span>
    ) : (
      <span key={index}>{part}</span>
    )
  )
}

const REPORT_REASONS: { value: CommunityReportReason; label: string }[] = [
  { value: 'illegal', label: '违法违规' },
  { value: 'adult', label: '色情低俗' },
  { value: 'ads', label: '广告引流' },
  { value: 'copyright', label: '侵权盗用' },
  { value: 'other', label: '其他' }
]

function reportReasonLabel(reason: string): string {
  return REPORT_REASONS.find((item) => item.value === reason)?.label ?? reason
}

function formatSize(bytes: number): string {
  if (!bytes) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
}

function AuthorAvatar({
  author
}: {
  author: { displayName: string; avatar?: string }
}) {
  const initial = avatarInitial(author.displayName)
  return (
    <span className="community-inline-avatar" aria-hidden="true">
      {isImageAvatar(author.avatar) ? <img src={author.avatar} alt="" /> : author.avatar || initial}
    </span>
  )
}

function AssetPickThumb({ assetId }: { assetId: string }) {
  const [url, setUrl] = useState('')

  useEffect(() => {
    let alive = true
    let objectUrl = ''
    void getThumb(assetId).then((blob) => {
      if (!blob || !alive) return
      objectUrl = URL.createObjectURL(blob)
      setUrl(objectUrl)
    })
    return () => {
      alive = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [assetId])

  return (
    <span className="community-asset-thumb">
      {url ? <img src={url} alt="" /> : <Compass size={14} />}
    </span>
  )
}

export default function CommunityPage({ onOpenProfile }: Props) {
  const cloudSession = useLibrary((state) => state.cloudSession)
  const assets = useLibrary((state) => state.assets)
  const collections = useLibrary((state) => state.collections)
  const refreshLibrary = useLibrary((state) => state.refreshLibrary)
  const notify = useLibrary((state) => state.notify)

  const [feed, setFeed] = useState<CommunityPost[]>([])
  const [nextBefore, setNextBefore] = useState<number | null>(null)
  const [nextOffset, setNextOffset] = useState<number | null>(null)
  const [loadingFeed, setLoadingFeed] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [activeQuery, setActiveQuery] = useState('')
  const [feedTab, setFeedTab] = useState<
    'latest' | 'popular' | 'favorites' | 'mine' | 'admin' | 'reports'
  >('latest')
  const [activeTag, setActiveTag] = useState('')
  const [popularTags, setPopularTags] = useState<CommunityTag[]>([])
  const [coverUrls, setCoverUrls] = useState<Record<string, string>>({})
  const isAdmin = cloudSession?.user.role === 'admin'

  const [adminStatus, setAdminStatus] = useState<
    'all' | 'published' | 'pending' | 'hidden'
  >('all')
  const [postReview, setPostReview] = useState(false)
  const [adminSettingsBusy, setAdminSettingsBusy] = useState(false)
  const [adminStats, setAdminStats] = useState<CommunityAdminStats | null>(null)
  const [reports, setReports] = useState<CommunityReport[]>([])
  const [reportsOffset, setReportsOffset] = useState<number | null>(null)
  const [loadingReports, setLoadingReports] = useState(false)
  const [reportBusy, setReportBusy] = useState<string | null>(null)
  const [reportOpen, setReportOpen] = useState(false)
  const [reportTarget, setReportTarget] = useState<{
    type: 'post' | 'comment'
    id: string
    label: string
  } | null>(null)
  const [reportReason, setReportReason] = useState<CommunityReportReason>('illegal')
  const [reportDetail, setReportDetail] = useState('')
  const [reportSubmitting, setReportSubmitting] = useState(false)

  const [selectedPostId, setSelectedPostId] = useState<string | null>(null)
  const [post, setPost] = useState<CommunityPostDetail | null>(null)
  const [postImageUrls, setPostImageUrls] = useState<Record<string, string>>({})
  const [loadingPost, setLoadingPost] = useState(false)
  const [comments, setComments] = useState<CommunityComment[]>([])
  const [commentText, setCommentText] = useState('')
  const [replyTo, setReplyTo] = useState<{ id: string; name: string } | null>(null)
  const commentInputRef = useRef<HTMLInputElement>(null)
  const [commentBusy, setCommentBusy] = useState(false)
  const [referencing, setReferencing] = useState(false)
  const [importing, setImporting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [statusBusy, setStatusBusy] = useState(false)
  const [shareBusy, setShareBusy] = useState(false)
  const [commentDeleting, setCommentDeleting] = useState<string | null>(null)
  const [commentLiking, setCommentLiking] = useState<string | null>(null)
  const [appealOpen, setAppealOpen] = useState(false)
  const [appealReason, setAppealReason] = useState('')
  const [appealBusy, setAppealBusy] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [editTitle, setEditTitle] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editTags, setEditTags] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)

  const [publishOpen, setPublishOpen] = useState(false)
  const [publishMode, setPublishMode] = useState<'collection' | 'assets'>('collection')
  const [publishCollectionId, setPublishCollectionId] = useState('')
  const [publishAssetHashes, setPublishAssetHashes] = useState<string[]>([])
  const [assetQuery, setAssetQuery] = useState('')
  const [publishTitle, setPublishTitle] = useState('')
  const [publishDescription, setPublishDescription] = useState('')
  const [publishTags, setPublishTags] = useState('')
  const [publishing, setPublishing] = useState(false)

  const [unreadCount, setUnreadCount] = useState(0)
  const [notifyOpen, setNotifyOpen] = useState(false)
  const [notifications, setNotifications] = useState<CommunityNotification[]>([])
  const [notifyLoading, setNotifyLoading] = useState(false)
  const [notifyNextBefore, setNotifyNextBefore] = useState<number | null>(null)
  const [feedNotice, setFeedNotice] = useState(false)

  const [authorView, setAuthorView] = useState<{
    user: CommunityUserProfile
    posts: CommunityPost[]
  } | null>(null)

  const [adminView, setAdminView] = useState<'overview' | 'users' | 'logs' | 'appeals'>('overview')
  const [adminAppeals, setAdminAppeals] = useState<CommunityAdminAppeal[]>([])
  const [adminAppealsLoading, setAdminAppealsLoading] = useState(false)
  const [adminAppealBusy, setAdminAppealBusy] = useState<string | null>(null)
  const [adminUsers, setAdminUsers] = useState<CommunityAdminUser[]>([])
  const [adminUsersTotal, setAdminUsersTotal] = useState(0)
  const [adminUserQuery, setAdminUserQuery] = useState('')
  const [adminUsersLoading, setAdminUsersLoading] = useState(false)
  const [adminUserBusy, setAdminUserBusy] = useState<string | null>(null)
  const [resetPwdFor, setResetPwdFor] = useState<string | null>(null)
  const [resetPwdValue, setResetPwdValue] = useState('')
  const [adminLogs, setAdminLogs] = useState<CommunityAdminLog[]>([])
  const [adminLogsLoading, setAdminLogsLoading] = useState(false)

  const coverUrlsRef = useRef(new Map<string, string>())
  const postImageUrlsRef = useRef(new Map<string, string>())

  const publishableCollections = collections.filter((collection) =>
    assets.some((asset) => asset.collectionIds.includes(collection.id))
  )
  const assetKeyword = assetQuery.trim().toLowerCase()
  const filteredPublishAssets = assets
    .filter(
      (asset) =>
        !assetKeyword ||
        asset.name.toLowerCase().includes(assetKeyword) ||
        asset.tags.some((tag) => tag.toLowerCase().includes(assetKeyword))
    )
    .slice(0, 40)
  const selectedAssetCount = publishAssetHashes.length

  const commentThreads = useMemo(() => {
    const byId = new Map(comments.map((comment) => [comment.id, comment]))
    const rootOf = (comment: CommunityComment): CommunityComment => {
      let current = comment
      const seen = new Set<string>([comment.id])
      while (current.parentId) {
        const parent = byId.get(current.parentId)
        if (!parent || seen.has(parent.id)) break
        seen.add(parent.id)
        current = parent
      }
      return current
    }
    const roots: CommunityComment[] = []
    const replies = new Map<string, CommunityComment[]>()
    for (const comment of comments) {
      const root = rootOf(comment)
      if (root.id === comment.id) {
        roots.push(comment)
      } else {
        const list = replies.get(root.id) ?? []
        list.push(comment)
        replies.set(root.id, list)
      }
    }
    return { roots, replies }
  }, [comments])

  async function loadPopularTags(): Promise<void> {
    const session = cloudSession
    if (!session) {
      setPopularTags([])
      return
    }
    try {
      setPopularTags(await fetchPopularCommunityTags(session))
    } catch {
      // 热门标签失败不影响 Feed
    }
  }

  useEffect(() => {
    if (!cloudSession) {
      setFeed([])
      setNextBefore(null)
      setNextOffset(null)
      setPopularTags([])
      setActiveTag('')
      return
    }
    void loadFeed(true)
    void loadPopularTags()
    return () => {
      for (const url of coverUrlsRef.current.values()) URL.revokeObjectURL(url)
      coverUrlsRef.current.clear()
      for (const url of postImageUrlsRef.current.values()) URL.revokeObjectURL(url)
      postImageUrlsRef.current.clear()
    }
    // 只在进入社区或账号切换时加载首屏
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudSession?.server, cloudSession?.user.id])

  useEffect(() => {
    if (feedTab === 'admin' && isAdmin) {
      void loadAdminSettings()
      void loadAdminStats()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feedTab, isAdmin, cloudSession?.server])

  useEffect(() => {
    const session = cloudSession
    if (!session) {
      setUnreadCount(0)
      return
    }
    let alive = true
    const refresh = async (): Promise<void> => {
      try {
        const count = await fetchCommunityUnread(session)
        if (alive) setUnreadCount(count)
      } catch {
        // 轮询失败静默忽略
      }
    }
    void refresh()
    // SSE 实时推送为主；这里保留低频兜底轮询
    const timer = window.setInterval(() => void refresh(), 180000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [cloudSession?.server, cloudSession?.token, cloudSession?.user.id])

  useEffect(() => {
    return subscribeRealtime((event, data) => {
      if (event === 'notification') {
        const payload = data as { unread?: number }
        if (typeof payload.unread === 'number') setUnreadCount(payload.unread)
        if (notifyOpen) void loadNotificationsPage(true)
      } else if (event === 'post') {
        setFeedNotice(true)
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notifyOpen, cloudSession?.server, cloudSession?.token])

  useEffect(() => {
    if (feedTab !== 'admin' || !isAdmin) return
    if (adminView === 'users') void loadAdminUsers()
    if (adminView === 'logs') void loadAdminLogs()
    if (adminView === 'appeals') void loadAdminAppeals()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feedTab, isAdmin, adminView])

  async function loadFeed(
    reset: boolean,
    keyword = activeQuery,
    tab = feedTab,
    adminFilter: 'all' | 'published' | 'pending' | 'hidden' = adminStatus,
    tag = activeTag
  ): Promise<void> {
    if (tab === 'reports') return
    const session = cloudSession
    if (!session) return
    if (reset) {
      setLoadingFeed(true)
      setError('')
      setFeedNotice(false)
    } else {
      setLoadingMore(true)
    }

    try {
      let items: CommunityPost[]
      let next: number | null
      let nextOffsetValue: number | null = null
      if (tab === 'mine' || tab === 'favorites') {
        items =
          tab === 'mine'
            ? await fetchMyCommunityPosts(session)
            : await fetchMyCommunityFavorites(session)
        if (keyword) {
          const value = keyword.toLowerCase()
          items = items.filter(
            (item) =>
              item.title.toLowerCase().includes(value) ||
              item.description.toLowerCase().includes(value) ||
              item.tags.some((tagValue) => tagValue.toLowerCase().includes(value))
          )
        }
        if (tag) items = items.filter((item) => item.tags.includes(tag))
        next = null
      } else if (tab === 'admin') {
        const result = await fetchAdminCommunityPosts(session, {
          q: keyword,
          status: adminFilter === 'all' ? undefined : adminFilter,
          before: reset ? undefined : nextBefore ?? undefined,
          limit: 20
        })
        items = tag
          ? result.items.filter((item) => item.tags.includes(tag))
          : result.items
        next = result.nextBefore
      } else {
        const result = await fetchCommunityFeed(session, {
          q: keyword,
          tag: tag || undefined,
          before: tab === 'latest' ? (reset ? undefined : nextBefore ?? undefined) : undefined,
          offset: tab === 'popular' ? (reset ? undefined : nextOffset ?? undefined) : undefined,
          limit: 12,
          sort: tab === 'popular' ? 'popular' : 'latest'
        })
        items = result.items
        next = result.nextBefore
        nextOffsetValue = result.nextOffset
      }

      if (reset) {
        setFeed(items)
        for (const url of coverUrlsRef.current.values()) URL.revokeObjectURL(url)
        coverUrlsRef.current.clear()
        setCoverUrls({})
      } else {
        setFeed((current) => [...current, ...items])
      }
      setNextBefore(next)
      setNextOffset(nextOffsetValue)
      void loadCovers(items)
    } catch (loadError) {
      const message = loadError instanceof Error ? loadError.message : '社区加载失败'
      setError(message)
    } finally {
      setLoadingFeed(false)
      setLoadingMore(false)
    }
  }

  function chooseFeedTab(
    tab: 'latest' | 'popular' | 'favorites' | 'mine' | 'admin' | 'reports'
  ): void {
    setFeedTab(tab)
    setError('')
    setNotifyOpen(false)
    if (tab === 'admin') setAdminView('overview')
    if (tab === 'reports') {
      void loadReports(true)
      return
    }
    void loadFeed(true, activeQuery, tab)
  }

  function browseTag(tag: string): void {
    const value = tag.trim()
    if (!value) return
    if (selectedPostId) closePost()
    setActiveTag(value)
    setQuery('')
    setActiveQuery('')
    setFeedTab('latest')
    setError('')
    void loadFeed(true, '', 'latest', adminStatus, value)
  }

  function clearTag(): void {
    setActiveTag('')
    if (feedTab === 'reports') return
    void loadFeed(true, activeQuery, feedTab, adminStatus, '')
  }

  async function loadReports(reset: boolean): Promise<void> {
    const session = cloudSession
    if (!session) return
    if (reset) {
      setLoadingReports(true)
      setError('')
    } else {
      setLoadingMore(true)
    }
    try {
      const result = await fetchAdminReports(session, {
        status: 'open',
        offset: reset ? undefined : reportsOffset ?? undefined,
        limit: 20
      })
      setReports((current) => (reset ? result.items : [...current, ...result.items]))
      setReportsOffset(result.nextOffset)
    } catch (reportError) {
      setError(reportError instanceof Error ? reportError.message : '举报加载失败')
    } finally {
      setLoadingReports(false)
      setLoadingMore(false)
    }
  }

  async function loadAdminSettings(): Promise<void> {
    const session = cloudSession
    if (!session || !isAdmin) return
    try {
      const settings = await fetchAdminSettings(session)
      setPostReview(settings.postReview)
    } catch {
      // 设置读取失败不阻塞管理列表
    }
  }

  async function loadAdminStats(): Promise<void> {
    const session = cloudSession
    if (!session || !isAdmin) return
    try {
      setAdminStats(await fetchAdminStats(session))
    } catch {
      // 统计读取失败不阻塞管理列表
    }
  }

  async function togglePostReview(): Promise<void> {
    const session = cloudSession
    if (!session || adminSettingsBusy) return
    const next = !postReview
    setAdminSettingsBusy(true)
    try {
      await updateAdminSettings(session, next)
      setPostReview(next)
      notify(next ? '新帖将先审核后公开' : '新帖发布后直接公开')
    } catch (settingsError) {
      notify(settingsError instanceof Error ? settingsError.message : '设置失败')
    } finally {
      setAdminSettingsBusy(false)
    }
  }

  function chooseAdminStatus(
    status: 'all' | 'published' | 'pending' | 'hidden'
  ): void {
    setAdminStatus(status)
    void loadFeed(true, activeQuery, 'admin', status)
  }

  async function changePostStatus(status: 'published' | 'hidden'): Promise<void> {
    const session = cloudSession
    if (!session || !post || statusBusy) return
    setStatusBusy(true)
    try {
      await setCommunityPostStatus(session, post.id, status)
      setPost((current) => (current ? { ...current, status } : current))
      setFeed((current) => {
        if (feedTab === 'admin' && adminStatus !== 'all' && adminStatus !== status) {
          return current.filter((item) => item.id !== post.id)
        }
        return current.map((item) =>
          item.id === post.id ? { ...item, status } : item
        )
      })
      notify(status === 'published' ? '帖子已通过审核' : '帖子已拒绝公开')
    } catch (statusError) {
      notify(statusError instanceof Error ? statusError.message : '操作失败')
    } finally {
      setStatusBusy(false)
    }
  }

  function openReport(type: 'post' | 'comment', id: string, label: string): void {
    setReportTarget({ type, id, label })
    setReportReason('illegal')
    setReportDetail('')
    setReportOpen(true)
  }

  function closeReport(): void {
    if (reportSubmitting) return
    setReportOpen(false)
    setReportTarget(null)
    setReportDetail('')
  }

  async function submitReport(): Promise<void> {
    const session = cloudSession
    if (!session || !reportTarget || reportSubmitting) return
    setReportSubmitting(true)
    try {
      if (reportTarget.type === 'post') {
        await reportCommunityPost(session, reportTarget.id, reportReason, reportDetail.trim())
      } else {
        await reportCommunityComment(
          session,
          reportTarget.id,
          reportReason,
          reportDetail.trim()
        )
      }
      setReportOpen(false)
      setReportTarget(null)
      setReportDetail('')
      notify('举报已提交，管理员会处理')
    } catch (reportError) {
      notify(reportError instanceof Error ? reportError.message : '举报失败')
    } finally {
      setReportSubmitting(false)
    }
  }

  async function resolveReport(
    report: CommunityReport,
    action: 'dismiss' | 'hide'
  ): Promise<void> {
    const session = cloudSession
    if (!session || reportBusy) return
    setReportBusy(report.id)
    try {
      await resolveAdminReport(session, report.id, action)
      setReports((current) =>
        current.filter((item) =>
          action === 'hide'
            ? !(item.targetType === report.targetType && item.targetId === report.targetId)
            : item.id !== report.id
        )
      )
      notify(action === 'hide' ? '内容已隐藏' : '举报已忽略')
    } catch (reportError) {
      notify(reportError instanceof Error ? reportError.message : '处理举报失败')
    } finally {
      setReportBusy(null)
    }
  }

  async function loadCovers(posts: CommunityPost[]): Promise<void> {
    const session = cloudSession
    if (!session) return
    for (const item of posts) {
      if (!item.coverItemId || coverUrlsRef.current.has(item.id)) continue
      try {
        const blob = await fetchCommunityCover(session, item.id)
        const url = URL.createObjectURL(blob)
        coverUrlsRef.current.set(item.id, url)
        setCoverUrls((current) => ({ ...current, [item.id]: url }))
      } catch {
        // 封面失败不影响 Feed
      }
    }
  }

  async function loadNotificationsPage(reset: boolean): Promise<void> {
    const session = cloudSession
    if (!session || notifyLoading) return
    setNotifyLoading(true)
    try {
      const result = await fetchCommunityNotifications(session, {
        before: reset ? undefined : notifyNextBefore ?? undefined,
        limit: 20
      })
      setNotifications((current) => (reset ? result.items : [...current, ...result.items]))
      setUnreadCount(result.unread)
      setNotifyNextBefore(result.nextBefore)
    } catch (notifyError) {
      notify(notifyError instanceof Error ? notifyError.message : '通知加载失败')
    } finally {
      setNotifyLoading(false)
    }
  }

  async function openNotifications(): Promise<void> {
    const session = cloudSession
    if (!session) return
    if (notifyOpen) {
      setNotifyOpen(false)
      return
    }
    setNotifyOpen(true)
    await loadNotificationsPage(true)
  }

  async function loadMoreNotifications(): Promise<void> {
    if (notifyLoading || !notifyNextBefore) return
    await loadNotificationsPage(false)
  }

  async function markAllRead(): Promise<void> {
    const session = cloudSession
    if (!session) return
    try {
      const unread = await markCommunityNotificationsRead(session)
      setUnreadCount(unread)
      setNotifications((list) => list.map((item) => ({ ...item, read: true })))
    } catch (readError) {
      notify(readError instanceof Error ? readError.message : '操作失败')
    }
  }

  async function clickNotification(note: CommunityNotification): Promise<void> {
    const session = cloudSession
    if (!session) return
    if (!note.read) {
      try {
        const unread = await markCommunityNotificationsRead(session, [note.id])
        setUnreadCount(unread)
        setNotifications((list) =>
          list.map((item) => (item.id === note.id ? { ...item, read: true } : item))
        )
      } catch {
        // 已读失败不阻塞跳转
      }
    }
    setNotifyOpen(false)
    if (note.postId) {
      setAuthorView(null)
      await openPost(note.postId)
    } else {
      notify('原帖子已删除')
    }
  }

  async function openAuthor(userId: string): Promise<void> {
    const session = cloudSession
    if (!session || !userId) return
    try {
      const result = await fetchCommunityUser(session, userId)
      setAuthorView(result)
      void loadCovers(result.posts)
    } catch (authorError) {
      notify(authorError instanceof Error ? authorError.message : '作者主页加载失败')
    }
  }

  async function loadAdminUsers(keyword = adminUserQuery): Promise<void> {
    const session = cloudSession
    if (!session || !isAdmin) return
    setAdminUsersLoading(true)
    try {
      const result = await fetchAdminUsers(session, { q: keyword, limit: 30 })
      setAdminUsers(result.items)
      setAdminUsersTotal(result.total)
    } catch (usersError) {
      notify(usersError instanceof Error ? usersError.message : '用户列表加载失败')
    } finally {
      setAdminUsersLoading(false)
    }
  }

  async function loadAdminLogs(): Promise<void> {
    const session = cloudSession
    if (!session || !isAdmin) return
    setAdminLogsLoading(true)
    try {
      const result = await fetchAdminLogs(session, { limit: 40 })
      setAdminLogs(result.items)
    } catch (logsError) {
      notify(logsError instanceof Error ? logsError.message : '审计日志加载失败')
    } finally {
      setAdminLogsLoading(false)
    }
  }

  async function toggleUserRole(user: CommunityAdminUser): Promise<void> {
    const session = cloudSession
    if (!session || adminUserBusy) return
    const nextRole = user.role === 'admin' ? 'user' : 'admin'
    setAdminUserBusy(user.id)
    try {
      await setAdminUserRole(session, user.id, nextRole)
      setAdminUsers((list) =>
        list.map((item) => (item.id === user.id ? { ...item, role: nextRole } : item))
      )
      notify(`@${user.username} 已设为${nextRole === 'admin' ? '管理员' : '普通用户'}`)
    } catch (roleError) {
      notify(roleError instanceof Error ? roleError.message : '修改角色失败')
    } finally {
      setAdminUserBusy(null)
    }
  }

  async function toggleUserDisabled(user: CommunityAdminUser): Promise<void> {
    const session = cloudSession
    if (!session || adminUserBusy) return
    const nextDisabled = !user.disabled
    setAdminUserBusy(user.id)
    try {
      await setAdminUserDisabled(session, user.id, nextDisabled)
      setAdminUsers((list) =>
        list.map((item) => (item.id === user.id ? { ...item, disabled: nextDisabled } : item))
      )
      notify(nextDisabled ? `@${user.username} 已停用并下线` : `@${user.username} 已恢复`)
    } catch (statusError) {
      notify(statusError instanceof Error ? statusError.message : '操作失败')
    } finally {
      setAdminUserBusy(null)
    }
  }

  async function toggleCommentLike(comment: CommunityComment): Promise<void> {
    const session = cloudSession
    if (!session || commentLiking) return
    setCommentLiking(comment.id)
    try {
      const result = await toggleCommunityCommentLike(session, comment.id)
      setComments((list) =>
        list.map((item) =>
          item.id === comment.id
            ? { ...item, liked: result.liked, likeCount: result.likeCount }
            : item
        )
      )
    } catch (likeError) {
      notify(likeError instanceof Error ? likeError.message : '点赞失败')
    } finally {
      setCommentLiking(null)
    }
  }

  async function submitAppeal(): Promise<void> {
    const session = cloudSession
    if (!session || !post || appealBusy) return
    const reason = appealReason.trim()
    if (!reason) {
      notify('请填写申诉理由')
      return
    }
    setAppealBusy(true)
    try {
      await appealCommunityPost(session, post.id, reason)
      const detail = await fetchCommunityPost(session, post.id)
      setPost(detail)
      setAppealOpen(false)
      setAppealReason('')
      notify('申诉已提交，等待管理员处理')
    } catch (appealError) {
      notify(appealError instanceof Error ? appealError.message : '申诉提交失败')
    } finally {
      setAppealBusy(false)
    }
  }

  async function loadAdminAppeals(): Promise<void> {
    const session = cloudSession
    if (!session || !isAdmin) return
    setAdminAppealsLoading(true)
    try {
      const result = await fetchAdminAppeals(session, { status: 'open', limit: 30 })
      setAdminAppeals(result.items)
    } catch (appealError) {
      notify(appealError instanceof Error ? appealError.message : '申诉列表加载失败')
    } finally {
      setAdminAppealsLoading(false)
    }
  }

  async function resolveAppeal(
    appeal: CommunityAdminAppeal,
    action: 'accept' | 'reject'
  ): Promise<void> {
    const session = cloudSession
    if (!session || adminAppealBusy) return
    setAdminAppealBusy(appeal.id)
    try {
      await resolveAdminAppeal(session, appeal.id, action)
      setAdminAppeals((list) => list.filter((item) => item.id !== appeal.id))
      notify(action === 'accept' ? `已通过申诉并恢复《${appeal.postTitle}》` : '已驳回申诉')
    } catch (resolveError) {
      notify(resolveError instanceof Error ? resolveError.message : '处理申诉失败')
    } finally {
      setAdminAppealBusy(null)
    }
  }

  async function submitResetPassword(user: CommunityAdminUser): Promise<void> {
    const session = cloudSession
    if (!session || adminUserBusy) return
    if (resetPwdValue.length < 6) {
      notify('新密码至少 6 位')
      return
    }
    setAdminUserBusy(user.id)
    try {
      await resetAdminUserPassword(session, user.id, resetPwdValue)
      setResetPwdFor(null)
      setResetPwdValue('')
      notify(`已重置 @${user.username} 的密码，对方需重新登录`)
    } catch (resetError) {
      notify(resetError instanceof Error ? resetError.message : '重置密码失败')
    } finally {
      setAdminUserBusy(null)
    }
  }

  function submitSearch(): void {
    const keyword = query.trim()
    setActiveQuery(keyword)
    if (feedTab === 'reports') {
      setFeedTab('latest')
      void loadFeed(true, keyword, 'latest')
      return
    }
    void loadFeed(true, keyword)
  }

  async function openPost(postId: string): Promise<void> {
    const session = cloudSession
    if (!session) return
    setSelectedPostId(postId)
    setPost(null)
    setComments([])
    setCommentText('')
    setReplyTo(null)
    setConfirmDelete(false)
    setEditOpen(false)
    setStatusBusy(false)
    setShareBusy(false)
    setCommentDeleting(null)
    setAppealOpen(false)
    setAppealReason('')
    setError('')
    setLoadingPost(true)
    clearPostImages()

    try {
      const detail = await fetchCommunityPost(session, postId)
      setPost(detail)
      const urls: Record<string, string> = {}
      for (const item of detail.items) {
        try {
          const blob = await fetchCommunityItem(session, detail.id, item.id)
          const url = URL.createObjectURL(blob)
          postImageUrlsRef.current.set(item.id, url)
          urls[item.id] = url
        } catch {
          // 单张图片失败不影响详情
        }
      }
      setPostImageUrls(urls)
      setComments(await fetchCommunityComments(session, postId))
    } catch (detailError) {
      setError(detailError instanceof Error ? detailError.message : '帖子加载失败')
    } finally {
      setLoadingPost(false)
    }
  }

  function clearPostImages(): void {
    for (const url of postImageUrlsRef.current.values()) URL.revokeObjectURL(url)
    postImageUrlsRef.current.clear()
    setPostImageUrls({})
    setPost(null)
  }

  function closePost(): void {
    setSelectedPostId(null)
    clearPostImages()
    setComments([])
    setCommentText('')
    setReplyTo(null)
    setConfirmDelete(false)
    setEditOpen(false)
    setStatusBusy(false)
    setShareBusy(false)
    setCommentDeleting(null)
    setAppealOpen(false)
    setAppealReason('')
    setError('')
  }

  async function toggleLike(): Promise<void> {
    const session = cloudSession
    if (!session || !post || referencing) return
    setReferencing(true)
    try {
      const result = await toggleCommunityLike(session, post.id)
      const next = { ...post, liked: result.liked, likeCount: result.likeCount }
      setPost(next)
      setFeed((current) =>
        current.map((item) =>
          item.id === post.id
            ? { ...item, liked: result.liked, likeCount: result.likeCount }
            : item
        )
      )
    } catch (likeError) {
      notify(likeError instanceof Error ? likeError.message : '点赞失败')
    } finally {
      setReferencing(false)
    }
  }

  async function toggleFavorite(): Promise<void> {
    const session = cloudSession
    if (!session || !post || referencing) return
    setReferencing(true)
    try {
      const result = await toggleCommunityFavorite(session, post.id)
      const next = {
        ...post,
        favorited: result.favorited,
        favoriteCount: result.favoriteCount
      }
      setPost(next)
      setFeed((current) =>
        feedTab === 'favorites' && !result.favorited
          ? current.filter((item) => item.id !== post.id)
          : current.map((item) =>
              item.id === post.id
                ? {
                    ...item,
                    favorited: result.favorited,
                    favoriteCount: result.favoriteCount
                  }
                : item
            )
      )
    } catch (favoriteError) {
      notify(favoriteError instanceof Error ? favoriteError.message : '收藏失败')
    } finally {
      setReferencing(false)
    }
  }

  async function submitComment(): Promise<void> {
    const session = cloudSession
    const content = commentText.trim()
    if (!session || !post || !content || commentBusy) return
    setCommentBusy(true)
    try {
      const comment = await addCommunityComment(
        session,
        post.id,
        content,
        replyTo?.id
      )
      setComments((current) => [...current, comment])
      setCommentText('')
      setReplyTo(null)
      setPost((current) =>
        current ? { ...current, commentCount: current.commentCount + 1 } : current
      )
      setFeed((current) =>
        current.map((item) =>
          item.id === post.id
            ? { ...item, commentCount: item.commentCount + 1 }
            : item
        )
      )
    } catch (commentError) {
      notify(commentError instanceof Error ? commentError.message : '评论失败')
    } finally {
      setCommentBusy(false)
    }
  }

  function startReply(comment: CommunityComment): void {
    setReplyTo({ id: comment.id, name: comment.author.displayName })
    window.requestAnimationFrame(() => commentInputRef.current?.focus())
  }

  function renderComment(comment: CommunityComment, isReply = false) {
    return (
      <div
        className={`community-comment ${isReply ? 'is-reply' : ''}`}
        key={comment.id}
      >
        <div className="community-comment-meta">
          {comment.author.id ? (
            <button
              className="community-author-link"
              type="button"
              title={`查看 ${comment.author.displayName} 的主页`}
              onClick={() => void openAuthor(comment.author.id)}
            >
              <AuthorAvatar author={comment.author} />
              {comment.author.displayName}
            </button>
          ) : (
            <strong>
              <AuthorAvatar author={comment.author} />
              {comment.author.displayName}
            </strong>
          )}
          {comment.replyToName && (
            <span className="community-reply-label">回复 @{comment.replyToName}</span>
          )}
          <span className="community-comment-time">
            {formatWhen(comment.createdAt)}
          </span>
          <button
            className={`community-comment-like ${comment.liked ? 'active' : ''}`}
            type="button"
            title={comment.liked ? '取消点赞' : '点赞这条评论'}
            disabled={commentLiking === comment.id}
            onClick={() => void toggleCommentLike(comment)}
          >
            <Heart size={12} fill={comment.liked ? 'currentColor' : 'none'} />
            {comment.likeCount > 0 ? comment.likeCount : ''}
          </button>
          <button
            className="community-comment-reply"
            type="button"
            title="回复这条评论"
            onClick={() => startReply(comment)}
          >
            <MessageCircle size={12} />
            回复
          </button>
          {comment.author.id !== cloudSession?.user.id && (
            <button
              className="community-comment-delete"
              type="button"
              title="举报评论"
              onClick={() =>
                openReport('comment', comment.id, comment.content.slice(0, 40))
              }
            >
              <Flag size={13} />
            </button>
          )}
          {isAdmin && (
            <button
              className="community-comment-delete"
              type="button"
              title="删除评论（含回复）"
              disabled={commentDeleting === comment.id}
              onClick={() => void removeComment(comment.id)}
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
        <p>{renderCommentContent(comment.content)}</p>
      </div>
    )
  }

  async function importPost(): Promise<void> {
    const session = cloudSession
    if (!session || !post || importing) return
    setImporting(true)
    try {
      const data = await downloadCommunityPackage(session, post.id)
      const result = await restoreBackup(data)
      await refreshLibrary()
      if (post.author.id !== session.user.id) {
        setPost((current) =>
          current ? { ...current, importCount: current.importCount + 1 } : current
        )
        setFeed((current) =>
          current.map((item) =>
            item.id === post.id ? { ...item, importCount: item.importCount + 1 } : item
          )
        )
      }
      const parts = [`新增 ${result.added} 张`]
      if (result.restored > 0) parts.push(`恢复 ${result.restored} 张`)
      if (result.skipped > 0) parts.push(`跳过 ${result.skipped} 张重复`)
      if (result.failed > 0) parts.push(`失败 ${result.failed} 张`)
      notify(`已导入社区合集：${parts.join('，')}`)
    } catch (importError) {
      notify(importError instanceof Error ? importError.message : '导入失败')
    } finally {
      setImporting(false)
    }
  }

  async function removePost(): Promise<void> {
    const session = cloudSession
    if (!session || !post) return
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    try {
      await deleteCommunityPost(session, post.id)
      setFeed((current) => current.filter((item) => item.id !== post.id))
      closePost()
      notify('帖子已删除')
    } catch (deleteError) {
      notify(deleteError instanceof Error ? deleteError.message : '删除失败')
      setConfirmDelete(false)
    }
  }

  function openEditPost(): void {
    if (!post) return
    setEditTitle(post.title)
    setEditDescription(post.description)
    setEditTags(post.tags.join(' '))
    setEditOpen(true)
  }

  async function saveEditPost(): Promise<void> {
    const session = cloudSession
    if (!session || !post || savingEdit) return
    const title = editTitle.trim().slice(0, 80)
    if (!title) {
      notify('标题不能为空')
      return
    }
    const description = editDescription.trim().slice(0, 2000)
    const tags = Array.from(
      new Set(editTags.split(/[,，\s]+/).map((tag) => tag.trim()).filter(Boolean))
    ).slice(0, 10)

    setSavingEdit(true)
    try {
      await updateCommunityPost(session, post.id, { title, description, tags })
      const detail = await fetchCommunityPost(session, post.id)
      setPost(detail)
      setFeed((current) =>
        current.map((item) =>
          item.id === post.id
            ? { ...item, title, description, tags, updatedAt: Date.now() }
            : item
        )
      )
      setEditOpen(false)
      notify('帖子已更新')
    } catch (editError) {
      notify(editError instanceof Error ? editError.message : '编辑失败')
    } finally {
      setSavingEdit(false)
    }
  }

  async function togglePostVisibility(): Promise<void> {
    const session = cloudSession
    if (!session || !post || statusBusy) return
    const nextStatus = post.status === 'hidden' ? 'published' : 'hidden'
    setStatusBusy(true)
    try {
      await setCommunityPostStatus(session, post.id, nextStatus)
      setPost((current) => (current ? { ...current, status: nextStatus } : current))
      setFeed((current) => {
        if (feedTab !== 'admin' && nextStatus === 'hidden') {
          return current.filter((item) => item.id !== post.id)
        }
        if (feedTab === 'admin' && adminStatus !== 'all' && adminStatus !== nextStatus) {
          return current.filter((item) => item.id !== post.id)
        }
        return current.map((item) =>
          item.id === post.id ? { ...item, status: nextStatus } : item
        )
      })
      notify(nextStatus === 'hidden' ? '帖子已隐藏' : '帖子已恢复公开')
    } catch (statusError) {
      notify(statusError instanceof Error ? statusError.message : '操作失败')
    } finally {
      setStatusBusy(false)
    }
  }

  async function sharePost(): Promise<void> {
    const session = cloudSession
    if (!session || !post || shareBusy) return
    const url = `${session.server}/share/${post.id}`
    setShareBusy(true)
    try {
      await navigator.clipboard.writeText(url)
      notify('分享链接已复制')
    } catch {
      notify(`分享链接：${url}`)
    } finally {
      setShareBusy(false)
    }
  }

  async function removeComment(commentId: string): Promise<void> {
    const session = cloudSession
    if (!session || !post || commentDeleting) return
    setCommentDeleting(commentId)
    try {
      const commentCount = await deleteCommunityComment(session, commentId)
      const remove = new Set([commentId])
      let changed = true
      while (changed) {
        changed = false
        for (const comment of comments) {
          if (
            comment.parentId &&
            remove.has(comment.parentId) &&
            !remove.has(comment.id)
          ) {
            remove.add(comment.id)
            changed = true
          }
        }
      }
      setComments((current) =>
        current.filter((comment) => !remove.has(comment.id))
      )
      if (replyTo && remove.has(replyTo.id)) setReplyTo(null)
      setPost((current) => (current ? { ...current, commentCount } : current))
      setFeed((current) =>
        current.map((item) => (item.id === post.id ? { ...item, commentCount } : item))
      )
      notify('评论已删除')
    } catch (commentError) {
      notify(commentError instanceof Error ? commentError.message : '删除评论失败')
    } finally {
      setCommentDeleting(null)
    }
  }

  function openPublish(): void {
    const first = publishableCollections[0]
    setPublishMode('collection')
    setPublishCollectionId(first?.id ?? '')
    setPublishAssetHashes([])
    setAssetQuery('')
    setPublishTitle(first?.name ?? '')
    setPublishDescription('')
    setPublishTags('')
    setPublishOpen(true)
  }

  function choosePublishMode(mode: 'collection' | 'assets'): void {
    setPublishMode(mode)
    setPublishAssetHashes([])
    setAssetQuery('')
    if (mode === 'collection') {
      const first = publishableCollections[0]
      setPublishCollectionId(first?.id ?? '')
      setPublishTitle(first?.name ?? '')
    } else {
      setPublishCollectionId('')
      setPublishTitle('')
    }
  }

  function choosePublishCollection(id: string): void {
    setPublishCollectionId(id)
    const collection = publishableCollections.find((item) => item.id === id)
    if (collection) setPublishTitle(collection.name)
  }

  function togglePublishAsset(asset: { hash: string; name: string }): void {
    const selected = publishAssetHashes.includes(asset.hash)
    const next = selected
      ? publishAssetHashes.filter((hash) => hash !== asset.hash)
      : [...publishAssetHashes, asset.hash]
    setPublishAssetHashes(next)
    if (!selected && publishAssetHashes.length === 0 && !publishTitle.trim()) {
      setPublishTitle(asset.name)
    }
  }

  async function submitPublish(): Promise<void> {
    const session = cloudSession
    if (!session || publishing) return
    const title = publishTitle.trim()

    if (publishMode === 'collection' && !publishCollectionId) {
      notify('先在图库里建一个带图片的合集')
      return
    }
    if (publishMode === 'assets' && selectedAssetCount === 0) {
      notify('至少选一张图片')
      return
    }
    if (!title) {
      notify(publishMode === 'collection' ? '给合集起个标题' : '给图片起个标题')
      return
    }

    const tags = Array.from(
      new Set(
        publishTags
          .split(/[,，\s]+/)
          .map((tag) => tag.trim())
          .filter(Boolean)
      )
    ).slice(0, 10)
    setPublishing(true)
    try {
      const created = await createCommunityPost(session, {
        title: title.slice(0, 80),
        description: publishDescription.trim().slice(0, 2000),
        tags,
        ...(publishMode === 'collection'
          ? { collectionId: publishCollectionId }
          : { assetHashes: publishAssetHashes })
      })
      try {
        const detail = await fetchCommunityPost(session, created.id)
        const coverItem = detail.items.find((item) => item.id === detail.coverItemId)
        const coverAsset = coverItem
          ? assets.find((asset) => asset.hash === coverItem.hash)
          : undefined
        if (coverAsset) {
          const thumb = await getThumb(coverAsset.id)
          if (thumb) await uploadCommunityCover(session, created.id, thumb)
        }
      } catch {
        // 封面上传失败不影响发布，Feed 会回退到原图
      }
      setPublishOpen(false)
      notify(
        created.status === 'pending'
          ? '已提交，等待管理员审核'
          : publishMode === 'collection'
            ? '合集已发布到社区'
            : '图片已发布到社区'
      )
      await loadFeed(true, activeQuery, feedTab === 'reports' ? 'latest' : feedTab)
      void loadPopularTags()
      void openPost(created.id)
    } catch (publishError) {
      notify(publishError instanceof Error ? publishError.message : '发布失败')
    } finally {
      setPublishing(false)
    }
  }

  if (!cloudSession) {
    return (
      <div className="community-page">
        <div className="community-login">
          <div className="community-login-mark">
            <Compass size={28} />
          </div>
          <h2>登录后逛社区</h2>
          <p>社区帖子属于云端账号。先在「我的」登录，再来浏览、点赞和导入别人的合集。</p>
          <button className="profile-btn primary" type="button" onClick={onOpenProfile}>
            去「我的」登录
          </button>
        </div>
      </div>
    )
  }

  if (selectedPostId) {
    return (
      <div className="community-page">
        <div className="community-detail-head">
          <button className="community-back" type="button" onClick={closePost}>
            <ArrowLeft size={15} />
            返回社区
          </button>
          {post && (
            <div className="community-detail-actions">
              <button
                className="community-action"
                type="button"
                disabled={shareBusy}
                onClick={() => void sharePost()}
              >
                <Link size={15} />
                {shareBusy ? '复制中…' : '分享链接'}
              </button>
              <button
                className={`community-action ${post.liked ? 'active' : ''}`}
                type="button"
                disabled={referencing}
                onClick={() => void toggleLike()}
              >
                <Heart size={15} fill={post.liked ? 'currentColor' : 'none'} />
                {post.likeCount}
              </button>
              <button
                className={`community-action ${post.favorited ? 'active' : ''}`}
                type="button"
                disabled={referencing}
                onClick={() => void toggleFavorite()}
              >
                <Star size={15} fill={post.favorited ? 'currentColor' : 'none'} />
                {post.favoriteCount}
              </button>
              {post.author.id !== cloudSession.user.id && (
                <button
                  className="community-action"
                  type="button"
                  onClick={() => openReport('post', post.id, post.title)}
                >
                  <Flag size={15} />
                  举报
                </button>
              )}
              <button
                className="community-action primary"
                type="button"
                disabled={importing}
                onClick={() => void importPost()}
              >
                <Download size={15} />
                {importing ? '导入中…' : '导入到我的图库'}
              </button>
              {(post.author.id === cloudSession.user.id || isAdmin) && (
                <button className="community-action" type="button" onClick={openEditPost}>
                  <Pencil size={15} />
                  编辑
                </button>
              )}
              {isAdmin && post.status === 'pending' && (
                <>
                  <button
                    className="community-action primary"
                    type="button"
                    disabled={statusBusy}
                    onClick={() => void changePostStatus('published')}
                  >
                    <Check size={15} />
                    {statusBusy ? '处理中…' : '通过审核'}
                  </button>
                  <button
                    className="community-action danger"
                    type="button"
                    disabled={statusBusy}
                    onClick={() => void changePostStatus('hidden')}
                  >
                    <EyeOff size={15} />
                    拒绝
                  </button>
                </>
              )}
              {isAdmin && post.status !== 'pending' && (
                <button
                  className="community-action"
                  type="button"
                  disabled={statusBusy}
                  onClick={() => void togglePostVisibility()}
                >
                  {post.status === 'hidden' ? <Eye size={15} /> : <EyeOff size={15} />}
                  {statusBusy
                    ? '处理中…'
                    : post.status === 'hidden'
                      ? '恢复公开'
                      : '隐藏帖子'}
                </button>
              )}
              {(post.author.id === cloudSession.user.id || isAdmin) && (
                <button
                  className={`community-action danger ${confirmDelete ? 'confirm' : ''}`}
                  type="button"
                  onClick={() => void removePost()}
                >
                  <Trash2 size={15} />
                  {confirmDelete ? '确认删除' : '删除'}
                </button>
              )}
            </div>
          )}
        </div>

        {loadingPost ? (
          <div className="hint">正在读取帖子…</div>
        ) : post ? (
          <>
            {editOpen && (
              <section className="community-edit-card">
                <div className="community-section-head">
                  <Pencil size={15} />
                  <strong>编辑帖子</strong>
                </div>
                <label>
                  标题
                  <input
                    value={editTitle}
                    maxLength={80}
                    onChange={(event) => setEditTitle(event.target.value)}
                    disabled={savingEdit}
                  />
                </label>
                <label>
                  描述
                  <textarea
                    value={editDescription}
                    maxLength={2000}
                    onChange={(event) => setEditDescription(event.target.value)}
                    disabled={savingEdit}
                  />
                </label>
                <label>
                  标签
                  <input
                    value={editTags}
                    placeholder="空格或逗号分隔，最多 10 个"
                    onChange={(event) => setEditTags(event.target.value)}
                    disabled={savingEdit}
                  />
                </label>
                <div className="community-edit-actions">
                  <button
                    className="community-action"
                    type="button"
                    disabled={savingEdit}
                    onClick={() => setEditOpen(false)}
                  >
                    取消
                  </button>
                  <button
                    className="community-action primary"
                    type="button"
                    disabled={savingEdit}
                    onClick={() => void saveEditPost()}
                  >
                    {savingEdit ? '保存中…' : '保存修改'}
                  </button>
                </div>
              </section>
            )}
            <section className="community-detail-card">
              <div className="community-detail-title">
                <h1>
                  {post.title}
                  {post.status === 'hidden' && (
                    <span className="community-status-badge">已隐藏</span>
                  )}
                  {post.status === 'pending' && (
                    <span className="community-status-badge pending">待审核</span>
                  )}
                </h1>
                <span>
                  <button
                    className="community-author-link"
                    type="button"
                    title={`查看 ${post.author.displayName} 的主页`}
                    onClick={() => void openAuthor(post.author.id)}
                  >
                    <AuthorAvatar author={post.author} />
                    {post.author.displayName}
                  </button>{' '}
                  · {formatWhen(post.createdAt)} · {post.itemCount} 张 · 浏览 {post.viewCount} ·
                  导入 {post.importCount}
                </span>
              </div>
              {post.description && <p className="community-detail-desc">{post.description}</p>}
              {post.tags.length > 0 && (
                <div className="community-tags">
                  {post.tags.map((tag) => (
                    <span
                      className="community-tag"
                      key={tag}
                      role="button"
                      tabIndex={0}
                      title={`查看标签「${tag}」`}
                      onClick={() => browseTag(tag)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          browseTag(tag)
                        }
                      }}
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              <div className="community-detail-grid">
                {post.items.map((item) => (
                  <div className="community-detail-image" key={item.id}>
                    {postImageUrls[item.id] ? (
                      <img src={postImageUrls[item.id]} alt={item.name} />
                    ) : (
                      <div className="community-image-placeholder">
                        <Compass size={18} />
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {post.status === 'hidden' && post.author.id === cloudSession.user.id && (
                <div className="community-appeal-box">
                  {post.appeal?.status === 'open' ? (
                    <p>
                      <strong>申诉处理中</strong>
                      {post.appeal.reason}（{formatWhen(post.appeal.createdAt)} 提交）
                    </p>
                  ) : (
                    <>
                      {post.appeal?.status === 'rejected' && (
                        <p className="community-appeal-rejected">
                          上次申诉未通过（
                          {formatWhen(post.appeal.resolvedAt ?? post.appeal.createdAt)}
                          ），可以补充理由后重新申诉。
                        </p>
                      )}
                      {!appealOpen ? (
                        <button
                          className="community-action"
                          type="button"
                          onClick={() => setAppealOpen(true)}
                        >
                          <Flag size={14} />
                          申诉恢复帖子
                        </button>
                      ) : (
                        <div className="community-appeal-form">
                          <textarea
                            className="profile-input community-textarea"
                            value={appealReason}
                            maxLength={500}
                            rows={3}
                            placeholder="说明为什么帖子应当恢复公开（最多 500 字）"
                            disabled={appealBusy}
                            onChange={(event) => setAppealReason(event.target.value)}
                          />
                          <div className="community-edit-actions">
                            <button
                              className="community-action"
                              type="button"
                              disabled={appealBusy}
                              onClick={() => {
                                setAppealOpen(false)
                                setAppealReason('')
                              }}
                            >
                              取消
                            </button>
                            <button
                              className="community-action primary"
                              type="button"
                              disabled={appealBusy}
                              onClick={() => void submitAppeal()}
                            >
                              {appealBusy ? '提交中…' : '提交申诉'}
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </section>

            <section className="community-comments">
              <div className="community-section-head">
                <MessageCircle size={15} />
                <strong>评论 · {post.commentCount}</strong>
              </div>
              {comments.length === 0 ? (
                <p className="community-empty-line">还没有评论，来说两句吧。</p>
              ) : (
                <div className="community-comment-list">
                  {commentThreads.roots.map((root) => (
                    <div className="community-comment-thread" key={root.id}>
                      {renderComment(root)}
                      {(commentThreads.replies.get(root.id) ?? []).map((reply) =>
                        renderComment(reply, true)
                      )}
                    </div>
                  ))}
                </div>
              )}
              <div className="community-comment-form">
                {replyTo && (
                  <div className="community-reply-hint">
                    <span>回复 @{replyTo.name}</span>
                    <button type="button" onClick={() => setReplyTo(null)}>
                      <X size={12} />
                      取消
                    </button>
                  </div>
                )}
                <input
                  ref={commentInputRef}
                  value={commentText}
                  onChange={(event) => setCommentText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      void submitComment()
                    }
                  }}
                  maxLength={500}
                  placeholder={
                    replyTo ? `回复 ${replyTo.name}…` : '写一条评论…（用 @用户名 可以提及对方）'
                  }
                  aria-label="社区评论"
                />
                <button
                  className="profile-btn primary"
                  type="button"
                  disabled={commentBusy || !commentText.trim()}
                  onClick={() => void submitComment()}
                >
                  {commentBusy ? '发送中…' : '发送'}
                </button>
              </div>
            </section>
          </>
        ) : (
          <div className="hint">帖子不存在或已删除</div>
        )}

        {error && <div className="community-error">{error}</div>}
      </div>
    )
  }

  return (
    <div className="community-page">
      <div className="community-toolbar">
        <div className="community-search">
          <Search size={15} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                submitSearch()
              }
            }}
            placeholder="搜帖子标题、描述或标签"
            aria-label="搜索社区"
          />
          {activeQuery && (
            <button
              className="community-search-clear"
              type="button"
              title="清除搜索"
              onClick={() => {
                setQuery('')
                setActiveQuery('')
                if (feedTab === 'reports') {
                  setFeedTab('latest')
                  void loadFeed(true, '', 'latest')
                } else {
                  void loadFeed(true, '')
                }
              }}
            >
              <X size={13} />
            </button>
          )}
        </div>
        <button
          className={`community-bell ${notifyOpen ? 'active' : ''}`}
          type="button"
          title="社区通知"
          aria-label={`社区通知${unreadCount > 0 ? `，${unreadCount} 条未读` : ''}`}
          onClick={() => void openNotifications()}
        >
          <Bell size={16} />
          {unreadCount > 0 && (
            <span className="community-bell-badge">{unreadCount > 99 ? '99+' : unreadCount}</span>
          )}
        </button>
        <button
          className="profile-btn primary community-publish"
          type="button"
          onClick={openPublish}
        >
          <Plus size={15} />
          发布内容
        </button>
      </div>

      {notifyOpen && (
        <div className="community-notify-panel">
          <div className="community-notify-head">
            <strong>
              <Bell size={14} />
              通知{unreadCount > 0 ? ` · ${unreadCount} 条未读` : ''}
            </strong>
            <div className="community-notify-head-actions">
              {unreadCount > 0 && (
                <button type="button" onClick={() => void markAllRead()}>
                  全部已读
                </button>
              )}
              <button type="button" title="关闭通知" onClick={() => setNotifyOpen(false)}>
                <X size={13} />
              </button>
            </div>
          </div>
          {notifyLoading && notifications.length === 0 ? (
            <p className="community-notify-empty">正在加载通知…</p>
          ) : notifications.length === 0 ? (
            <p className="community-notify-empty">
              还没有通知。别人评论、回复、点赞、收藏或导入你的帖子时会出现在这里。
            </p>
          ) : (
            <div className="community-notify-list">
              {notifications.map((note) => (
                <button
                  type="button"
                  key={note.id}
                  className={`community-notify-item ${note.read ? '' : 'unread'}`}
                  onClick={() => void clickNotification(note)}
                >
                  <span className="community-notify-dot" aria-hidden="true" />
                  <span className="community-notify-text">
                    <strong>{note.text}</strong>
                    <em>
                      {formatWhen(note.createdAt)}
                      {note.postTitle ? ` · 《${note.postTitle}》` : ''}
                    </em>
                  </span>
                </button>
              ))}
              {notifyNextBefore && (
                <button
                  className="community-more"
                  type="button"
                  disabled={notifyLoading}
                  onClick={() => void loadMoreNotifications()}
                >
                  {notifyLoading ? '加载中…' : '加载更早'}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <div className="community-tabs">
        <button
          className={feedTab === 'latest' ? 'active' : ''}
          type="button"
          onClick={() => chooseFeedTab('latest')}
        >
          最新
        </button>
        <button
          className={feedTab === 'popular' ? 'active' : ''}
          type="button"
          onClick={() => chooseFeedTab('popular')}
        >
          热门
        </button>
        <button
          className={feedTab === 'favorites' ? 'active' : ''}
          type="button"
          onClick={() => chooseFeedTab('favorites')}
        >
          <Star size={13} />
          我的收藏
        </button>
        <button
          className={feedTab === 'mine' ? 'active' : ''}
          type="button"
          onClick={() => chooseFeedTab('mine')}
        >
          我的发布
        </button>
        {isAdmin && (
          <button
            className={feedTab === 'admin' ? 'active' : ''}
            type="button"
            onClick={() => chooseFeedTab('admin')}
          >
            <Shield size={13} />
            管理
          </button>
        )}
        {isAdmin && (
          <button
            className={feedTab === 'reports' ? 'active' : ''}
            type="button"
            onClick={() => chooseFeedTab('reports')}
          >
            <Flag size={13} />
            举报
          </button>
        )}
      </div>

      {popularTags.length > 0 && feedTab !== 'admin' && feedTab !== 'reports' && (
        <div className="community-tag-strip">
          <Tag size={14} />
          <span>热门标签</span>
          {popularTags.map((item) => (
            <button
              className={`community-tag-chip ${
                activeTag === item.tag ? 'active' : ''
              }`}
              key={item.tag}
              type="button"
              onClick={() => browseTag(item.tag)}
            >
              {item.tag}
              <em>{item.count}</em>
            </button>
          ))}
        </div>
      )}

      {activeTag && feedTab !== 'admin' && feedTab !== 'reports' && (
        <div className="community-active-tag">
          正在看「{activeTag}」相关帖子
          <button type="button" onClick={clearTag}>
            <X size={12} />
            清除标签
          </button>
        </div>
      )}

      {feedTab === 'admin' && (
        <div className="community-admin-subtabs">
          <button
            className={adminView === 'overview' ? 'active' : ''}
            type="button"
            onClick={() => setAdminView('overview')}
          >
            <Shield size={13} />
            帖子审核
          </button>
          <button
            className={adminView === 'users' ? 'active' : ''}
            type="button"
            onClick={() => setAdminView('users')}
          >
            <Users size={13} />
            用户管理
          </button>
          <button
            className={adminView === 'appeals' ? 'active' : ''}
            type="button"
            onClick={() => setAdminView('appeals')}
          >
            <Flag size={13} />
            申诉
          </button>
          <button
            className={adminView === 'logs' ? 'active' : ''}
            type="button"
            onClick={() => setAdminView('logs')}
          >
            <FileText size={13} />
            审计日志
          </button>
        </div>
      )}

      {feedTab === 'admin' && adminView === 'overview' && (
        <div className="community-admin-bar">
          <div className="community-admin-filters">
            {(
              [
                { value: 'all', label: '全部' },
                { value: 'published', label: '公开' },
                { value: 'pending', label: '待审核' },
                { value: 'hidden', label: '已隐藏' }
              ] as const
            ).map((item) => (
              <button
                className={adminStatus === item.value ? 'active' : ''}
                type="button"
                key={item.value}
                onClick={() => chooseAdminStatus(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <label className="community-review-toggle">
            <input
              type="checkbox"
              checked={postReview}
              disabled={adminSettingsBusy}
              onChange={() => void togglePostReview()}
            />
            新帖先审后发
          </label>
        </div>
      )}

      {feedTab === 'admin' && adminView === 'overview' && adminStats && (
        <div className="community-admin-stats">
          <span>用户 {adminStats.users}</span>
          <span>资产 {adminStats.assets}</span>
          <span>
            帖子 {adminStats.posts}
            {adminStats.pendingPosts > 0 ? ` · 待审 ${adminStats.pendingPosts}` : ''}
            {adminStats.hiddenPosts > 0 ? ` · 隐藏 ${adminStats.hiddenPosts}` : ''}
          </span>
          <span>评论 {adminStats.comments}</span>
          <span>举报 {adminStats.reports}</span>
          <span>存储 {formatSize(adminStats.blobBytes)}</span>
        </div>
      )}

      {feedNotice && (feedTab === 'latest' || feedTab === 'popular') && (
        <div className="community-feed-notice">
          <span>社区有新内容</span>
          <button
            type="button"
            onClick={() => {
              setFeedNotice(false)
              void loadFeed(true, activeQuery, feedTab, adminStatus, activeTag)
            }}
          >
            刷新看看
          </button>
        </div>
      )}

      {error && <div className="community-error">{error}</div>}

      {feedTab === 'reports' ? (
        loadingReports ? (
          <div className="hint">正在加载举报…</div>
        ) : reports.length === 0 ? (
          <div className="community-empty">
            <div className="empty-mark">
              <Flag size={24} />
            </div>
            <h2>暂无待处理举报</h2>
            <p>被举报的帖子和评论会出现在这里，可以忽略或直接隐藏内容。</p>
          </div>
        ) : (
          <>
            <div className="community-report-list">
              {reports.map((report) => (
                <div className="community-report-card" key={report.id}>
                  <div className="community-report-head">
                    <span className="community-report-kind">
                      {report.targetType === 'post' ? '帖子' : '评论'}
                    </span>
                    <strong>{report.target?.postTitle || '内容已删除'}</strong>
                    <span>{formatWhen(report.createdAt)}</span>
                  </div>
                  {report.target ? (
                    <p className="community-report-target">
                      {report.targetType === 'post'
                        ? `作者：${report.target.authorName}`
                        : `评论：${report.target.commentContent} · ${report.target.authorName}`}
                    </p>
                  ) : (
                    <p className="community-report-target">原内容已删除</p>
                  )}
                  <p className="community-report-reason">
                    举报原因：{reportReasonLabel(report.reason)} ·{' '}
                    {report.reporter.displayName}
                    {report.detail ? ` · ${report.detail}` : ''}
                  </p>
                  <div className="community-report-actions">
                    <button
                      className="community-action"
                      type="button"
                      disabled={reportBusy === report.id}
                      onClick={() => void resolveReport(report, 'dismiss')}
                    >
                      忽略
                    </button>
                    <button
                      className="community-action danger"
                      type="button"
                      disabled={reportBusy === report.id}
                      onClick={() => void resolveReport(report, 'hide')}
                    >
                      <EyeOff size={14} />
                      隐藏内容
                    </button>
                    {report.target?.postId && (
                      <button
                        className="community-action"
                        type="button"
                        onClick={() => void openPost(report.target!.postId!)}
                      >
                        查看帖子
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {reportsOffset && (
              <button
                className="community-more"
                type="button"
                disabled={loadingMore}
                onClick={() => void loadReports(false)}
              >
                {loadingMore ? '加载中…' : '加载更多'}
              </button>
            )}
          </>
        )
      ) : feedTab === 'admin' && adminView === 'users' ? (
        <>
          <div className="community-admin-user-search">
            <div className="community-search">
              <Search size={15} />
              <input
                value={adminUserQuery}
                onChange={(event) => setAdminUserQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    void loadAdminUsers()
                  }
                }}
                placeholder="搜用户名或昵称，回车搜索"
                aria-label="搜索用户"
              />
            </div>
            <button
              className="community-action"
              type="button"
              disabled={adminUsersLoading}
              onClick={() => void loadAdminUsers()}
            >
              {adminUsersLoading ? '搜索中…' : '搜索'}
            </button>
            <span className="community-admin-user-total">共 {adminUsersTotal} 位用户</span>
          </div>
          {adminUsers.length === 0 ? (
            <div className="hint">{adminUsersLoading ? '正在加载用户…' : '没有匹配的用户'}</div>
          ) : (
            <div className="community-user-list">
              {adminUsers.map((user) => (
                <div
                  className={`community-user-card ${user.disabled ? 'disabled' : ''}`}
                  key={user.id}
                >
                  <span
                    className={`community-user-avatar ${
                      isImageAvatar(user.avatar) ? 'has-image' : ''
                    }`}
                  >
                    {isImageAvatar(user.avatar) ? (
                      <img src={user.avatar} alt="" />
                    ) : (
                      user.avatar || avatarInitial(user.displayName)
                    )}
                  </span>
                  <div className="community-user-copy">
                    <strong>
                      {user.displayName}
                      {user.isSelf && <em className="community-user-self">我</em>}
                      <span className={`community-user-role ${user.role === 'admin' ? 'admin' : ''}`}>
                        {user.role === 'admin' ? '管理员' : '普通用户'}
                      </span>
                      {user.disabled && <span className="community-user-disabled">已停用</span>}
                    </strong>
                    <span>
                      @{user.username} · {user.assetCount} 张表情 · {user.postCount} 条帖子 · 最近活跃{' '}
                      {user.lastSeenAt ? formatWhen(user.lastSeenAt) : '—'}
                    </span>
                  </div>
                  {!user.isSelf && (
                    <div className="community-user-actions">
                      <button
                        className="community-action"
                        type="button"
                        disabled={adminUserBusy === user.id}
                        onClick={() => void toggleUserRole(user)}
                      >
                        {user.role === 'admin' ? '设为普通' : '设为管理员'}
                      </button>
                      <button
                        className="community-action"
                        type="button"
                        disabled={adminUserBusy === user.id}
                        onClick={() => {
                          setResetPwdFor(resetPwdFor === user.id ? null : user.id)
                          setResetPwdValue('')
                        }}
                      >
                        重置密码
                      </button>
                      <button
                        className={`community-action ${user.disabled ? '' : 'danger'}`}
                        type="button"
                        disabled={adminUserBusy === user.id}
                        onClick={() => void toggleUserDisabled(user)}
                      >
                        {user.disabled ? '恢复账号' : '停用账号'}
                      </button>
                    </div>
                  )}
                  {resetPwdFor === user.id && (
                    <form
                      className="community-user-reset"
                      onSubmit={(event) => {
                        event.preventDefault()
                        void submitResetPassword(user)
                      }}
                    >
                      <input
                        className="profile-input"
                        type="password"
                        value={resetPwdValue}
                        onChange={(event) => setResetPwdValue(event.target.value)}
                        placeholder="新密码（至少 6 位）"
                        aria-label="重置后的新密码"
                      />
                      <button
                        className="community-action primary"
                        type="submit"
                        disabled={adminUserBusy === user.id}
                      >
                        {adminUserBusy === user.id ? '提交中…' : '确认重置'}
                      </button>
                      <button
                        className="community-action"
                        type="button"
                        onClick={() => {
                          setResetPwdFor(null)
                          setResetPwdValue('')
                        }}
                      >
                        取消
                      </button>
                    </form>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      ) : feedTab === 'admin' && adminView === 'appeals' ? (
        <>
          <div className="community-admin-user-search">
            <span className="community-admin-user-total">待处理申诉</span>
            <button
              className="community-action"
              type="button"
              disabled={adminAppealsLoading}
              onClick={() => void loadAdminAppeals()}
            >
              {adminAppealsLoading ? '刷新中…' : '刷新'}
            </button>
          </div>
          {adminAppeals.length === 0 ? (
            <div className="hint">{adminAppealsLoading ? '正在加载申诉…' : '暂无待处理申诉'}</div>
          ) : (
            <div className="community-report-list">
              {adminAppeals.map((appeal) => (
                <div className="community-report-card" key={appeal.id}>
                  <div className="community-report-head">
                    <span className="community-report-kind">申诉</span>
                    <strong>{appeal.postTitle}</strong>
                    <span>{formatWhen(appeal.createdAt)}</span>
                  </div>
                  <p className="community-report-target">
                    申诉人：{appeal.user.displayName}（@{appeal.user.username}） · 当前状态：
                    {appeal.postStatus === 'hidden'
                      ? '已隐藏'
                      : appeal.postStatus ?? '未知'}
                  </p>
                  <p className="community-report-reason">理由：{appeal.reason}</p>
                  <div className="community-report-actions">
                    <button
                      className="community-action danger"
                      type="button"
                      disabled={adminAppealBusy === appeal.id}
                      onClick={() => void resolveAppeal(appeal, 'reject')}
                    >
                      驳回
                    </button>
                    <button
                      className="community-action primary"
                      type="button"
                      disabled={adminAppealBusy === appeal.id}
                      onClick={() => void resolveAppeal(appeal, 'accept')}
                    >
                      <Check size={14} />
                      通过并恢复公开
                    </button>
                    {appeal.postId && (
                      <button
                        className="community-action"
                        type="button"
                        onClick={() => void openPost(appeal.postId)}
                      >
                        查看帖子
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      ) : feedTab === 'admin' && adminView === 'logs' ? (
        <>
          <div className="community-admin-user-search">
            <span className="community-admin-user-total">最近的管理操作</span>
            <button
              className="community-action"
              type="button"
              disabled={adminLogsLoading}
              onClick={() => void loadAdminLogs()}
            >
              {adminLogsLoading ? '刷新中…' : '刷新'}
            </button>
          </div>
          {adminLogs.length === 0 ? (
            <div className="hint">{adminLogsLoading ? '正在加载日志…' : '还没有审计日志'}</div>
          ) : (
            <div className="community-log-list">
              {adminLogs.map((log) => (
                <div className="community-log-row" key={log.id}>
                  <span className="community-log-time">{formatWhen(log.createdAt)}</span>
                  <strong>{log.admin.name}</strong>
                  <span className="community-log-action">{log.action}</span>
                  <span className="community-log-detail">{log.detail || log.targetId}</span>
                </div>
              ))}
            </div>
          )}
        </>
      ) : loadingFeed ? (
        <div className="hint">正在加载社区…</div>
      ) : feed.length === 0 ? (
        <div className="community-empty">
          <div className="empty-mark">
            <Compass size={24} />
          </div>
          <h2>
            {activeTag
              ? '这个标签下还没有帖子'
              : activeQuery
                ? '没有找到相关帖子'
                : feedTab === 'favorites'
                  ? '你还没有收藏过帖子'
                  : feedTab === 'mine'
                    ? '你还没有发布过帖子'
                    : feedTab === 'admin'
                      ? '还没有可管理的帖子'
                      : feedTab === 'popular'
                        ? '还没有热门帖子'
                        : '社区还没有内容'}
          </h2>
          <p>
            {activeTag
              ? '换个标签，或者点上面的「清除标签」看看其他内容。'
              : activeQuery
                ? '换个关键词，或者清除搜索再试。'
                : feedTab === 'favorites'
                  ? '在帖子详情点收藏，之后就能在这里快速找到。'
                  : feedTab === 'mine'
                    ? '点右上角「发布内容」，可以发布一个合集、一张或多张表情。'
                    : feedTab === 'admin'
                      ? '这里会列出全部帖子（包括已隐藏的），可以编辑、隐藏或删除。'
                      : '在「图库」里整理一个合集或选中一张表情，然后点右上角「发布内容」分享出来。'}
          </p>
        </div>
      ) : (
        <>
          <div className="community-feed">
            {feed.map((item) => (
              <button
                className="community-card"
                type="button"
                key={item.id}
                onClick={() => void openPost(item.id)}
              >
                <div className="community-cover">
                  {coverUrls[item.id] ? (
                    <img src={coverUrls[item.id]} alt="" />
                  ) : (
                    <div className="community-image-placeholder">
                      <Compass size={22} />
                    </div>
                  )}
                  <span className="community-count">{item.itemCount} 张</span>
                </div>
                <div className="community-card-body">
                  <div className="community-card-title">
                    <strong>{item.title}</strong>
                    {item.status === 'hidden' && (
                      <span className="community-status-badge">已隐藏</span>
                    )}
                    {item.status === 'pending' && (
                      <span className="community-status-badge pending">待审核</span>
                    )}
                  </div>
                  <span
                    className="community-card-author community-author-link"
                    role="button"
                    tabIndex={0}
                    title={`查看 ${item.author.displayName} 的主页`}
                    onClick={(event) => {
                      event.stopPropagation()
                      void openAuthor(item.author.id)
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        event.stopPropagation()
                        void openAuthor(item.author.id)
                      }
                    }}
                  >
                    <AuthorAvatar author={item.author} />
                    {item.author.displayName} · {formatWhen(item.createdAt)}
                  </span>
                  {item.tags.length > 0 && (
                    <div className="community-tags">
                      {item.tags.slice(0, 4).map((tag) => (
                        <span
                          className="community-tag"
                          key={tag}
                          role="button"
                          tabIndex={0}
                          title={`查看标签「${tag}」`}
                          onClick={(event) => {
                            event.stopPropagation()
                            browseTag(tag)
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault()
                              event.stopPropagation()
                              browseTag(tag)
                            }
                          }}
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="community-card-stats">
                    <span>
                      <Heart size={12} fill={item.liked ? 'currentColor' : 'none'} />
                      {item.likeCount}
                    </span>
                    <span>
                      <MessageCircle size={12} />
                      {item.commentCount}
                    </span>
                    <span>
                      <Star size={12} fill={item.favorited ? 'currentColor' : 'none'} />
                      {item.favoriteCount}
                    </span>
                    <span>
                      <Eye size={12} />
                      {item.viewCount}
                    </span>
                    <span>
                      <Download size={12} />
                      {item.importCount}
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>
          {nextBefore || nextOffset ? (
            <button
              className="community-more"
              type="button"
              disabled={loadingMore}
              onClick={() => void loadFeed(false)}
            >
              {loadingMore ? '加载中…' : '加载更多'}
            </button>
          ) : null}
        </>
      )}

      {authorView && (
        <div
          className="community-modal-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setAuthorView(null)
          }}
        >
          <div className="community-modal community-author-modal">
            <div className="community-modal-head">
              <div className="community-author-head">
                <span
                  className={`community-author-avatar ${
                    isImageAvatar(authorView.user.avatar) ? 'has-image' : ''
                  }`}
                >
                  {isImageAvatar(authorView.user.avatar) ? (
                    <img src={authorView.user.avatar} alt="" />
                  ) : (
                    authorView.user.avatar || avatarInitial(authorView.user.displayName)
                  )}
                </span>
                <div>
                  <h2>{authorView.user.displayName}</h2>
                  <p>
                    @{authorView.user.username} ·{' '}
                    {authorView.user.role === 'admin' ? '管理员' : '社区成员'} ·{' '}
                    {formatWhen(authorView.user.createdAt)} 加入
                  </p>
                </div>
              </div>
              <button
                className="icon-button"
                type="button"
                title="关闭作者主页"
                onClick={() => setAuthorView(null)}
              >
                <X size={16} />
              </button>
            </div>
            {authorView.user.bio && (
              <p className="community-author-bio">{authorView.user.bio}</p>
            )}
            <div className="community-author-stats">
              <span>
                <strong>{authorView.user.stats.posts}</strong> 发布
              </span>
              <span>
                <strong>{authorView.user.stats.likes}</strong> 获赞
              </span>
              <span>
                <strong>{authorView.user.stats.favorites}</strong> 被收藏
              </span>
              <span>
                <strong>{authorView.user.stats.imports}</strong> 被导入
              </span>
            </div>
            {authorView.posts.length === 0 ? (
              <p className="community-modal-empty">还没有公开的帖子。</p>
            ) : (
              <div className="community-author-posts">
                {authorView.posts.map((item) => (
                  <button
                    className="community-author-post"
                    type="button"
                    key={item.id}
                    onClick={() => {
                      setAuthorView(null)
                      void openPost(item.id)
                    }}
                  >
                    <span className="community-author-post-cover">
                      {coverUrls[item.id] ? (
                        <img src={coverUrls[item.id]} alt="" />
                      ) : (
                        <Compass size={16} />
                      )}
                    </span>
                    <span className="community-author-post-copy">
                      <strong>{item.title}</strong>
                      <em>
                        {formatWhen(item.createdAt)} · 赞 {item.likeCount} · 导入 {item.importCount}
                      </em>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {publishOpen && (
        <div
          className="community-modal-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPublishOpen(false)
          }}
        >
          <div className="community-modal">
            <div className="community-modal-head">
              <div>
                <h2>发布内容到社区</h2>
                <p>发布的是当前快照，之后的修改不会自动更新到帖子。</p>
              </div>
              <button
                className="icon-button"
                type="button"
                title="关闭发布"
                onClick={() => setPublishOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="community-mode-tabs">
              <button
                className={publishMode === 'collection' ? 'active' : ''}
                type="button"
                onClick={() => choosePublishMode('collection')}
              >
                合集
              </button>
              <button
                className={publishMode === 'assets' ? 'active' : ''}
                type="button"
                onClick={() => choosePublishMode('assets')}
              >
                单张或自选
              </button>
            </div>

            {publishMode === 'collection' && publishableCollections.length === 0 && (
              <div className="community-modal-empty">
                还没有带图片的合集。可以切到「单张或自选」直接发布一张表情，或先去「图库」整理合集。
              </div>
            )}

            {publishMode === 'collection' && publishableCollections.length > 0 && (
              <label className="profile-field">
                <span>选择合集</span>
                <select
                  className="community-select"
                  value={publishCollectionId}
                  onChange={(event) => choosePublishCollection(event.target.value)}
                >
                  {publishableCollections.map((collection) => {
                    const count = assets.filter((asset) =>
                      asset.collectionIds.includes(collection.id)
                    ).length
                    return (
                      <option value={collection.id} key={collection.id}>
                        {collection.name} · {count} 张
                      </option>
                    )
                  })}
                </select>
              </label>
            )}

            {publishMode === 'assets' && assets.length === 0 && (
              <div className="community-modal-empty">图库还是空的，先导入一张表情。</div>
            )}

            {publishMode === 'assets' && assets.length > 0 && (
              <div className="community-asset-picker">
                <div className="community-search community-asset-search">
                  <Search size={14} />
                  <input
                    value={assetQuery}
                    onChange={(event) => setAssetQuery(event.target.value)}
                    placeholder="搜索图片名称或标签"
                    aria-label="搜索要发布的图片"
                  />
                </div>
                <div className="community-asset-list">
                  {filteredPublishAssets.map((asset) => {
                    const checked = publishAssetHashes.includes(asset.hash)
                    return (
                      <label
                        className={`community-asset-row ${checked ? 'selected' : ''}`}
                        key={asset.id}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePublishAsset(asset)}
                        />
                        <AssetPickThumb assetId={asset.id} />
                        <span className="community-asset-name">{asset.name}</span>
                      </label>
                    )
                  })}
                  {filteredPublishAssets.length === 0 && (
                    <p className="community-asset-empty">没有匹配的图片</p>
                  )}
                </div>
                <p className="community-asset-note">
                  已选 {selectedAssetCount} 张。单张发布会导入为未分类图片；多张会按标题建成合集。
                </p>
              </div>
            )}

            {((publishMode === 'collection' && publishableCollections.length > 0) ||
              (publishMode === 'assets' && assets.length > 0)) && (
              <>
                <label className="profile-field">
                  <span>标题</span>
                  <input
                    className="profile-input"
                    value={publishTitle}
                    onChange={(event) => setPublishTitle(event.target.value)}
                    maxLength={80}
                    placeholder="例如：猫猫日常"
                  />
                </label>
                <label className="profile-field">
                  <span>描述</span>
                  <textarea
                    className="profile-input community-textarea"
                    value={publishDescription}
                    onChange={(event) => setPublishDescription(event.target.value)}
                    maxLength={2000}
                    rows={3}
                    placeholder="简单介绍一下内容…"
                  />
                </label>
                <label className="profile-field">
                  <span>标签</span>
                  <input
                    className="profile-input"
                    value={publishTags}
                    onChange={(event) => setPublishTags(event.target.value)}
                    placeholder="用逗号或空格分隔，例如 猫猫 日常"
                  />
                </label>

                <div className="community-modal-actions">
                  <button
                    className="profile-btn ghost"
                    type="button"
                    onClick={() => setPublishOpen(false)}
                  >
                    取消
                  </button>
                  <button
                    className="profile-btn primary"
                    type="button"
                    disabled={publishing}
                    onClick={() => void submitPublish()}
                  >
                    {publishing ? '发布中…' : '发布'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {reportOpen && reportTarget && (
        <div
          className="community-modal-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeReport()
          }}
        >
          <div className="community-modal">
            <div className="community-modal-head">
              <div>
                <h2>举报{reportTarget.type === 'post' ? '帖子' : '评论'}</h2>
                <p>{reportTarget.label}</p>
              </div>
              <button
                className="icon-button"
                type="button"
                title="关闭举报"
                onClick={closeReport}
              >
                <X size={16} />
              </button>
            </div>
            <label className="profile-field">
              <span>原因</span>
              <select
                className="community-select"
                value={reportReason}
                disabled={reportSubmitting}
                onChange={(event) =>
                  setReportReason(event.target.value as CommunityReportReason)
                }
              >
                {REPORT_REASONS.map((item) => (
                  <option value={item.value} key={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="profile-field">
              <span>补充说明（可选）</span>
              <textarea
                className="profile-input community-textarea"
                value={reportDetail}
                maxLength={500}
                rows={3}
                disabled={reportSubmitting}
                onChange={(event) => setReportDetail(event.target.value)}
                placeholder="说明具体问题，方便管理员判断"
              />
            </label>
            <div className="community-modal-actions">
              <button
                className="profile-btn ghost"
                type="button"
                disabled={reportSubmitting}
                onClick={closeReport}
              >
                取消
              </button>
              <button
                className="profile-btn primary"
                type="button"
                disabled={reportSubmitting}
                onClick={() => void submitReport()}
              >
                {reportSubmitting ? '提交中…' : '提交举报'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
