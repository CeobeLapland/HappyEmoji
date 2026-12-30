import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  ArrowLeft,
  BadgeCheck,
  Bell,
  BookOpen,
  BellOff,
  BellRing,
  CalendarClock,
  CalendarRange,
  Check,
  CheckSquare,
  ChevronDown,
  Clock,
  Compass,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Filter,
  Flag,
  Heart,
  LayoutGrid,
  Layers,
  Link,
  List,
  MessageCircle,
  Pencil,
  Pin,
  PinOff,
  Plus,
  QrCode,
  RefreshCw,
  Rows3,
  Save,
  Search,
  Send,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  Tag,
  Trash2,
  Users,
  X,
  ZoomIn
} from 'lucide-react'
import qrcode from 'qrcode-generator'
import { avatarInitial, isImageAvatar } from '../lib/avatar'
import { restoreBackup } from '../lib/backup'
import {
  addCommunityComment,
  appealCommunityPost,
  batchAdminCommunityPosts,
  buildCommunityShareText,
  createCommunityPost,
  createFollowGroup,
  deleteCommunityComment,
  deleteCommunityPost,
  deleteFollowGroup,
  downloadCommunityPackage,
  fetchAdminAppeals,
  fetchAdminCommunityPosts,
  fetchAdminLogs,
  fetchAdminReports,
  fetchAdminSettings,
  fetchAdminStats,
  fetchAdminUsers,
  fetchCommunityComments,
  fetchCommunityConnections,
  fetchCommunityCover,
  fetchCommunityDiscover,
  fetchCommunityFeed,
  fetchCommunityItem,
  fetchCommunityNotificationPrefs,
  fetchCommunityNotifications,
  fetchCommunityPost,
  fetchCommunityUnread,
  fetchCommunityUser,
  fetchFollowGroups,
  EMPTY_NOTIFICATION_UNREAD,
  DEFAULT_NOTIFICATION_PREFS,
  fetchMyCommunityFavorites,
  fetchMyCommunityPosts,
  fetchPopularCommunityTags,
  followCommunityUser,
  markCommunityNotificationsRead,
  pinAdminCommunityPost,
  publishCommunityDraft,
  reportCommunityComment,
  reportCommunityPost,
  resetAdminUserPassword,
  resolveAdminAppeal,
  resolveAdminReport,
  saveCommunityNotificationPrefs,
  scheduleCommunityPost,
  searchCommunityUsers,
  setAdminUserDisabled,
  setAdminUserOfficial,
  setAdminUserQuota,
  setAdminUserRole,
  setCommunityPostStatus,
  toggleCommunityCommentLike,
  toggleCommunityFavorite,
  toggleCommunityLike,
  updateAdminSettings,
  updateCommunityFollowPrefs,
  updateCommunityPost,
  uploadCommunityCover,
  type CommunityAdminAppeal,
  type CommunityAdminLog,
  type CommunityAdminSettings,
  type CommunityAdminUser,
  type CommunityComment,
  type CommunityDiscover,
  type CommunityFollowGroup,
  type CommunityNotification,
  type CommunityNotificationGroup,
  type CommunityNotificationPrefs,
  type CommunityNotificationUnread,
  type CommunityPost,
  type CommunityPostDetail,
  type CommunityReport,
  type CommunityReportReason,
  type CommunityAdminStats,
  type CommunityTag,
  type CommunityUserProfile,
  type CommunityUserSummary
} from '../lib/community'
import { getThumb } from '../lib/db'
import { fetchWikiEntries } from '../lib/wiki'
import { useLibrary } from '../lib/library'
import {
  COMMUNITY_CARD_SIZE_MAX,
  COMMUNITY_CARD_SIZE_MIN,
  COMMUNITY_COVER_RATIO_OPTIONS,
  communityCoverRatioCss,
  readCommunityCardSize,
  readCommunityCoverRatio,
  readCommunityViewMode,
  saveCommunityCardSize,
  saveCommunityCoverRatio,
  saveCommunityViewMode,
  type CommunityCoverRatio,
  type CommunityViewMode
} from '../lib/prefs'
import { subscribeRealtime } from '../lib/realtime'
import CommunityAssetPicker from './CommunityAssetPicker'

type Props = {
  onOpenProfile: () => void
  onOpenWiki?: (params: { query?: string; entryId?: string; tag?: string }) => void
  openPostId?: string | null
  onOpenPostHandled?: () => void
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

const NOTIFY_FILTERS: { value: 'all' | CommunityNotificationGroup; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'comments', label: '评论回复' },
  { value: 'likes', label: '赞与收藏' },
  { value: 'follows', label: '关注' },
  { value: 'system', label: '系统' }
]

function notificationGroupOf(type: string): CommunityNotificationGroup {
  if (type === 'comment' || type === 'reply' || type === 'mention') return 'comments'
  if (type === 'follow' || type === 'follow_post') return 'follows'
  if (type === 'report_result' || type === 'appeal_result' || type === 'system') return 'system'
  return 'likes'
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

function dateInputValue(timestamp: number): string {
  const date = new Date(timestamp)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function parseDateBoundary(value: string, endOfDay = false): number {
  if (!value) return 0
  const parsed = new Date(
    `${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}`
  ).getTime()
  return Number.isFinite(parsed) ? parsed : 0
}

function formatDateRange(from: number, to: number): string {
  if (!from && !to) return ''
  const start = from ? dateInputValue(from) : '最早'
  const end = to ? dateInputValue(to) : '至今'
  return `${start} ~ ${end}`
}

function groupNameOf(groups: CommunityFollowGroup[], groupId?: string | null): string {
  if (!groupId) return ''
  return groups.find((group) => group.id === groupId)?.name ?? ''
}

function toDateTimeLocal(timestamp: number): string {
  const date = new Date(timestamp)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`
}

function fromDateTimeLocal(value: string): number {
  if (!value) return 0
  const parsed = new Date(value).getTime()
  return Number.isFinite(parsed) ? parsed : 0
}

function makeQrSvg(text: string): string {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  return qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true })
}

function AuthorBadges({ author }: { author: { role?: string; official?: boolean } }) {
  if (author.official) {
    return (
      <span className="community-official-badge" title="官方账号">
        <BadgeCheck size={11} />
        官方
      </span>
    )
  }
  if (author.role === 'admin') {
    return <span className="community-role-badge">管理员</span>
  }
  return null
}

type CommentSort = 'oldest' | 'newest' | 'hot'

const COMMENT_SORT_OPTIONS: { value: CommentSort; label: string }[] = [
  { value: 'oldest', label: '最早' },
  { value: 'newest', label: '最新' },
  { value: 'hot', label: '最热' }
]

const MINE_STATUS_OPTIONS: {
  value: 'all' | 'published' | 'pending' | 'hidden' | 'draft' | 'scheduled'
  label: string
}[] = [
  { value: 'all', label: '全部' },
  { value: 'published', label: '公开' },
  { value: 'pending', label: '待审核' },
  { value: 'hidden', label: '已隐藏' },
  { value: 'draft', label: '草稿' },
  { value: 'scheduled', label: '定时发布' }
]

type MineStatusFilter = 'all' | 'published' | 'pending' | 'hidden' | 'draft' | 'scheduled'

type FeedTab =
  | 'latest'
  | 'popular'
  | 'official'
  | 'discover'
  | 'following'
  | 'favorites'
  | 'mine'
  | 'admin'
  | 'reports'

type FeedFilterExtra = {
  author?: string
  from?: number
  to?: number
  group?: string
  series?: string
  mineStatus?: MineStatusFilter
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

function communityScrollElement(): HTMLElement | null {
  return document.querySelector('.content.community-content') as HTMLElement | null
}

function ReportDialog({
  open,
  target,
  reason,
  detail,
  submitting,
  onReason,
  onDetail,
  onClose,
  onSubmit
}: {
  open: boolean
  target: { type: 'post' | 'comment'; id: string; label: string } | null
  reason: CommunityReportReason
  detail: string
  submitting: boolean
  onReason: (value: CommunityReportReason) => void
  onDetail: (value: string) => void
  onClose: () => void
  onSubmit: () => void
}) {
  if (!open || !target) return null
  return (
    <div
      className="community-modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="community-modal">
        <div className="community-modal-head">
          <div>
            <h2>举报{target.type === 'post' ? '帖子' : '评论'}</h2>
            <p>{target.label}</p>
          </div>
          <button className="icon-button" type="button" title="关闭举报" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <label className="profile-field">
          <span>原因</span>
          <select
            className="community-select"
            value={reason}
            disabled={submitting}
            onChange={(event) => onReason(event.target.value as CommunityReportReason)}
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
            value={detail}
            maxLength={500}
            rows={3}
            disabled={submitting}
            onChange={(event) => onDetail(event.target.value)}
            placeholder="说明具体问题，方便管理员判断"
          />
        </label>
        <div className="community-modal-actions">
          <button
            className="profile-btn ghost"
            type="button"
            disabled={submitting}
            onClick={onClose}
          >
            取消
          </button>
          <button
            className="profile-btn primary"
            type="button"
            disabled={submitting}
            onClick={onSubmit}
          >
            {submitting ? '提交中…' : '提交举报'}
          </button>
        </div>
      </div>
    </div>
  )
}

function ImageLightbox({
  image,
  onClose
}: {
  image: { url: string; name: string } | null
  onClose: () => void
}) {
  if (!image) return null
  return (
    <div
      className="community-lightbox-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <button
        className="community-lightbox-close"
        type="button"
        title="关闭预览"
        onClick={onClose}
      >
        <X size={18} />
      </button>
      <img src={image.url} alt={image.name} />
      <div className="community-lightbox-caption">{image.name}</div>
    </div>
  )
}

export default function CommunityPage({
  onOpenProfile,
  onOpenWiki,
  openPostId,
  onOpenPostHandled
}: Props) {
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
  const [feedTab, setFeedTab] = useState<FeedTab>('latest')
  const [activeTag, setActiveTag] = useState('')
  const [activeSeries, setActiveSeries] = useState('')
  const [authorFilter, setAuthorFilter] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [filterPanelOpen, setFilterPanelOpen] = useState(false)
  const [mineStatus, setMineStatus] = useState<MineStatusFilter>('all')
  const [discover, setDiscover] = useState<CommunityDiscover | null>(null)
  const [discoverLoading, setDiscoverLoading] = useState(false)
  const [activeGroup, setActiveGroup] = useState('')
  const [followGroups, setFollowGroups] = useState<CommunityFollowGroup[]>([])
  const [groupPanelOpen, setGroupPanelOpen] = useState(false)
  const [newGroupName, setNewGroupName] = useState('')
  const [groupBusy, setGroupBusy] = useState(false)
  const [popularTags, setPopularTags] = useState<CommunityTag[]>([])
  const [coverUrls, setCoverUrls] = useState<Record<string, string>>({})
  const [brokenCovers, setBrokenCovers] = useState<Record<string, boolean>>({})
  const [brokenPostImages, setBrokenPostImages] = useState<Record<string, boolean>>({})
  const [previewImage, setPreviewImage] = useState<{ url: string; name: string } | null>(null)
  const [authorLoading, setAuthorLoading] = useState(false)
  const [communityView, setCommunityView] = useState<CommunityViewMode>(() => readCommunityViewMode())
  const [cardMinWidth, setCardMinWidth] = useState(() => readCommunityCardSize())
  const [coverRatio, setCoverRatio] = useState<CommunityCoverRatio>(() => readCommunityCoverRatio())
  const [tagPanelOpen, setTagPanelOpen] = useState(false)
  const [tagSearch, setTagSearch] = useState('')
  const [cardDeleteConfirm, setCardDeleteConfirm] = useState<string | null>(null)
  const [cardBusyId, setCardBusyId] = useState<string | null>(null)
  const [cardImportId, setCardImportId] = useState<string | null>(null)
  const [selectedAdminIds, setSelectedAdminIds] = useState<string[]>([])
  const [adminBulkBusy, setAdminBulkBusy] = useState(false)
  const [adminBulkConfirmDelete, setAdminBulkConfirmDelete] = useState(false)
  const isAdmin = cloudSession?.user.role === 'admin'

  const [adminStatus, setAdminStatus] = useState<
    'all' | 'published' | 'pending' | 'hidden'
  >('all')
  const [postReview, setPostReview] = useState(false)
  const [adminSettings, setAdminSettings] = useState<CommunityAdminSettings>({
    postReview: false,
    registrationOpen: true,
    registrationInvite: '',
    registrationLimit: 0,
    newUserQuotaBytes: 0,
    defaultQuotaBytes: 0
  })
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
  const [commentSort, setCommentSort] = useState<CommentSort>('oldest')
  const [expandedThreads, setExpandedThreads] = useState<Record<string, boolean>>({})
  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({})
  const commentInputRef = useRef<HTMLInputElement>(null)
  const [commentBusy, setCommentBusy] = useState(false)
  const [referencing, setReferencing] = useState(false)
  const [importing, setImporting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [statusBusy, setStatusBusy] = useState(false)
  const [shareBusy, setShareBusy] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [scheduleInput, setScheduleInput] = useState('')
  const [scheduleBusy, setScheduleBusy] = useState(false)
  const [commentDeleting, setCommentDeleting] = useState<string | null>(null)
  const [commentLiking, setCommentLiking] = useState<string | null>(null)
  const [appealOpen, setAppealOpen] = useState(false)
  const [appealReason, setAppealReason] = useState('')
  const [appealBusy, setAppealBusy] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [editTitle, setEditTitle] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editTags, setEditTags] = useState('')
  const [editSeries, setEditSeries] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)
  const [publishingDraft, setPublishingDraft] = useState(false)

  const [publishOpen, setPublishOpen] = useState(false)
  const [publishMode, setPublishMode] = useState<'collection' | 'assets'>('collection')
  const [publishCollectionId, setPublishCollectionId] = useState('')
  const [publishAssetHashes, setPublishAssetHashes] = useState<string[]>([])
  const [publishTitle, setPublishTitle] = useState('')
  const [publishDescription, setPublishDescription] = useState('')
  const [publishTags, setPublishTags] = useState('')
  const [publishSeries, setPublishSeries] = useState('')
  const [publishScheduleAt, setPublishScheduleAt] = useState('')
  const [publishing, setPublishing] = useState(false)

  const [unreadCount, setUnreadCount] = useState(0)
  const [notifyOpen, setNotifyOpen] = useState(false)
  const [notifications, setNotifications] = useState<CommunityNotification[]>([])
  const [notifyLoading, setNotifyLoading] = useState(false)
  const [notifyNextBefore, setNotifyNextBefore] = useState<number | null>(null)
  const [notifyFilter, setNotifyFilter] = useState<'all' | CommunityNotificationGroup>('all')
  const [notifyUnreadOnly, setNotifyUnreadOnly] = useState(false)
  const [notifyUnreadByGroup, setNotifyUnreadByGroup] =
    useState<CommunityNotificationUnread>(EMPTY_NOTIFICATION_UNREAD)
  const [notifyPrefs, setNotifyPrefs] = useState<CommunityNotificationPrefs>(
    DEFAULT_NOTIFICATION_PREFS
  )
  const [notifyPrefsDraft, setNotifyPrefsDraft] = useState<CommunityNotificationPrefs>(
    DEFAULT_NOTIFICATION_PREFS
  )
  const [notifyPrefsOpen, setNotifyPrefsOpen] = useState(false)
  const [notifyPrefsBusy, setNotifyPrefsBusy] = useState(false)
  const [feedNotice, setFeedNotice] = useState(false)

  const [authorView, setAuthorView] = useState<{
    user: CommunityUserProfile
    posts: CommunityPost[]
    nextBefore: number | null
  } | null>(null)
  const [profileTab, setProfileTab] = useState<'posts' | 'followers' | 'following'>('posts')
  const [profileConnections, setProfileConnections] = useState<CommunityUserSummary[]>([])
  const [profileConnectionsLoading, setProfileConnectionsLoading] = useState(false)
  const [profileFollowingBusy, setProfileFollowingBusy] = useState(false)
  const [profilePrefBusy, setProfilePrefBusy] = useState(false)
  const [profileConnectionBusy, setProfileConnectionBusy] = useState<string | null>(null)
  const [profileLoadingMore, setProfileLoadingMore] = useState(false)
  const [userSearchResults, setUserSearchResults] = useState<CommunityUserSummary[]>([])
  const [userSearchLoading, setUserSearchLoading] = useState(false)

  const [adminView, setAdminView] = useState<
    'overview' | 'users' | 'appeals' | 'logs' | 'settings'
  >('overview')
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
  const [quotaEditFor, setQuotaEditFor] = useState<string | null>(null)
  const [quotaEditValue, setQuotaEditValue] = useState('')
  const [adminLogs, setAdminLogs] = useState<CommunityAdminLog[]>([])
  const [adminLogsLoading, setAdminLogsLoading] = useState(false)

  const coverUrlsRef = useRef(new Map<string, string>())
  const coverLoadingRef = useRef(new Set<string>())
  const postImageUrlsRef = useRef(new Map<string, string>())
  const feedScrollRef = useRef(0)
  const notifyScrollRef = useRef(0)
  const notifyReturnRef = useRef(false)
  const notifyRequestRef = useRef(0)
  const authorRequestRef = useRef(0)
  const connectionsRequestRef = useRef(0)
  const profileReturnRef = useRef<{
    view: { user: CommunityUserProfile; posts: CommunityPost[]; nextBefore: number | null }
    tab: 'posts' | 'followers' | 'following'
  } | null>(null)

  const publishableCollections = collections.filter((collection) =>
    assets.some((asset) => asset.collectionIds.includes(collection.id))
  )
  const selectedAssetCount = publishAssetHashes.length
  const showFeedControls =
    feedTab === 'latest' ||
    feedTab === 'popular' ||
    feedTab === 'official' ||
    feedTab === 'following' ||
    feedTab === 'favorites' ||
    feedTab === 'mine' ||
    (feedTab === 'admin' && adminView === 'overview')
  const filteredPopularTags = useMemo(() => {
    const keyword = tagSearch.trim().toLowerCase()
    if (!keyword) return popularTags
    return popularTags.filter((item) => item.tag.toLowerCase().includes(keyword))
  }, [popularTags, tagSearch])
  const adminAllSelected =
    feed.length > 0 && feed.every((item) => selectedAdminIds.includes(item.id))
  const notifyMuteCount = (
    ['comments', 'likes', 'follows', 'system'] as CommunityNotificationGroup[]
  ).filter((group) => notifyPrefs.muted[group]).length
  const hasNotifyPrefs = notifyMuteCount > 0 || notifyPrefs.dnd.enabled
  const hasAuthorTimeFilter = Boolean(authorFilter.trim() || fromDate || toDate || activeSeries)
  const shareUrl = cloudSession && post ? `${cloudSession.server}/share/${post.id}` : ''
  const shareQrSvg = useMemo(
    () => (shareOpen && shareUrl ? makeQrSvg(shareUrl) : ''),
    [shareOpen, shareUrl]
  )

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
    roots.sort((a, b) => {
      if (commentSort === 'newest') return b.createdAt - a.createdAt
      if (commentSort === 'hot') {
        return b.likeCount - a.likeCount || a.createdAt - b.createdAt
      }
      return a.createdAt - b.createdAt
    })
    for (const list of replies.values()) {
      list.sort((a, b) => a.createdAt - b.createdAt)
    }
    return { roots, replies }
  }, [comments, commentSort])

  async function loadPopularTags(): Promise<void> {
    const session = cloudSession
    if (!session) {
      setPopularTags([])
      return
    }
    try {
      setPopularTags(await fetchPopularCommunityTags(session, 100))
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
      coverLoadingRef.current.clear()
      for (const url of postImageUrlsRef.current.values()) URL.revokeObjectURL(url)
      postImageUrlsRef.current.clear()
    }
    // 只在进入社区或账号切换时加载首屏
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudSession?.server, cloudSession?.user.id])

  useEffect(() => {
    if (!cloudSession || !openPostId) return
    const postId = openPostId
    onOpenPostHandled?.()
    void openPost(postId)
    // 从梗百科等页面跳转过来时直接打开指定帖子
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openPostId, cloudSession?.server, cloudSession?.token, cloudSession?.user.id])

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
  }, [notifyOpen, notifyFilter, notifyUnreadOnly, cloudSession?.server, cloudSession?.token])

  useEffect(() => {
    if (feedTab !== 'admin' || !isAdmin) return
    if (adminView === 'users') void loadAdminUsers()
    if (adminView === 'logs') void loadAdminLogs()
    if (adminView === 'appeals') void loadAdminAppeals()
    if (adminView === 'settings') void loadAdminSettings()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feedTab, isAdmin, adminView])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (previewImage) {
        setPreviewImage(null)
        return
      }
      if (notifyOpen) {
        closeNotifications()
        return
      }
      if (reportOpen) {
        if (!reportSubmitting) closeReport()
        return
      }
      if (authorView || authorLoading) {
        closeAuthor()
        return
      }
      if (publishOpen) {
        if (!publishing) setPublishOpen(false)
        return
      }
      if (tagPanelOpen) setTagPanelOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    previewImage,
    notifyOpen,
    reportOpen,
    reportSubmitting,
    authorView,
    authorLoading,
    publishOpen,
    publishing,
    tagPanelOpen
  ])

  async function loadFeed(
    reset: boolean,
    keyword = activeQuery,
    tab: FeedTab = feedTab,
    adminFilter: 'all' | 'published' | 'pending' | 'hidden' = adminStatus,
    tag = activeTag,
    extra: FeedFilterExtra = {}
  ): Promise<void> {
    if (tab === 'reports' || tab === 'discover') return
    const session = cloudSession
    if (!session) return
    const author = (extra.author ?? authorFilter).trim()
    const from = extra.from ?? parseDateBoundary(fromDate)
    const to = extra.to ?? parseDateBoundary(toDate, true)
    const group = extra.group ?? activeGroup
    const series = (extra.series ?? activeSeries).trim()
    const statusFilter = extra.mineStatus ?? mineStatus
    if (reset) {
      setLoadingFeed(true)
      setError('')
      setFeedNotice(false)
      setSelectedAdminIds([])
      setAdminBulkConfirmDelete(false)
      setCardDeleteConfirm(null)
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
        if (tab === 'mine' && statusFilter !== 'all') {
          items = items.filter((item) => (item.status ?? 'published') === statusFilter)
        }
        if (author) {
          const needle = author.toLowerCase()
          items = items.filter(
            (item) =>
              item.author.id === author ||
              item.author.displayName.toLowerCase().includes(needle)
          )
        }
        if (from > 0) items = items.filter((item) => item.createdAt >= from)
        if (to > 0) items = items.filter((item) => item.createdAt <= to)
        if (series) items = items.filter((item) => (item.series ?? '') === series)
        next = null
      } else if (tab === 'admin') {
        const result = await fetchAdminCommunityPosts(session, {
          q: keyword,
          tag: tag || undefined,
          status: adminFilter === 'all' ? undefined : adminFilter,
          author: author || undefined,
          series: series || undefined,
          from: from > 0 ? from : undefined,
          to: to > 0 ? to : undefined,
          before: reset ? undefined : nextBefore ?? undefined,
          limit: 20
        })
        items = result.items
        next = result.nextBefore
      } else {
        const result = await fetchCommunityFeed(session, {
          q: keyword,
          tag: tag || undefined,
          scope:
            tab === 'following' ? 'following' : tab === 'official' ? 'official' : undefined,
          group: tab === 'following' && group ? group : undefined,
          author: author || undefined,
          series: series || undefined,
          from: from > 0 ? from : undefined,
          to: to > 0 ? to : undefined,
          before:
            tab === 'latest' || tab === 'following'
              ? reset
                ? undefined
                : nextBefore ?? undefined
              : undefined,
          offset:
            tab === 'popular' || tab === 'official'
              ? reset
                ? undefined
                : nextOffset ?? undefined
              : undefined,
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
        coverLoadingRef.current.clear()
        setCoverUrls({})
        setBrokenCovers({})
      } else {
        setFeed((current) => {
          const existing = new Set(current.map((item) => item.id))
          return [...current, ...items.filter((item) => !existing.has(item.id))]
        })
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

  function chooseFeedTab(tab: FeedTab): void {
    setFeedTab(tab)
    setError('')
    setNotifyOpen(false)
    setTagPanelOpen(false)
    if (tab === 'admin') setAdminView('overview')
    if (tab === 'following') void loadFollowGroups()
    if (tab === 'discover') {
      void loadDiscover()
      return
    }
    if (tab === 'reports') {
      void loadReports(true)
      return
    }
    void loadFeed(true, activeQuery, tab, adminStatus, activeTag)
  }

  async function loadDiscover(): Promise<void> {
    const session = cloudSession
    if (!session) {
      setDiscover(null)
      return
    }
    setDiscoverLoading(true)
    try {
      setDiscover(await fetchCommunityDiscover(session, 12))
    } catch (discoverError) {
      notify(discoverError instanceof Error ? discoverError.message : '社区发现加载失败')
    } finally {
      setDiscoverLoading(false)
    }
  }

  function browseSeries(series: string): void {
    const value = series.trim()
    if (!value) return
    if (selectedPostId) closePost()
    setActiveSeries(value)
    setTagPanelOpen(false)
    setFilterPanelOpen(false)
    const targetTab: FeedTab =
      feedTab === 'reports' || feedTab === 'discover' || feedTab === 'admin'
        ? 'latest'
        : feedTab
    setFeedTab(targetTab)
    setError('')
    void loadFeed(true, activeQuery, targetTab, adminStatus, activeTag, { series: value })
  }

  function clearSeries(): void {
    setActiveSeries('')
    if (feedTab === 'reports' || feedTab === 'discover') return
    void loadFeed(true, activeQuery, feedTab, adminStatus, activeTag, { series: '' })
  }

  function browseTag(tag: string): void {
    const value = tag.trim()
    if (!value) return
    if (selectedPostId) closePost()
    setActiveTag(value)
    setQuery('')
    setActiveQuery('')
    setTagPanelOpen(false)
    const targetTab: FeedTab =
      feedTab === 'reports' || feedTab === 'discover' ? 'latest' : feedTab
    setFeedTab(targetTab)
    setError('')
    void loadFeed(true, '', targetTab, adminStatus, value)
  }

  function clearTag(): void {
    setActiveTag('')
    if (feedTab === 'reports') return
    void loadFeed(true, activeQuery, feedTab, adminStatus, '')
  }

  function clearAllFilters(): void {
    setQuery('')
    setActiveQuery('')
    setUserSearchResults([])
    setUserSearchLoading(false)
    setActiveTag('')
    setActiveSeries('')
    setTagPanelOpen(false)
    setAuthorFilter('')
    setFromDate('')
    setToDate('')
    setFilterPanelOpen(false)
    if (feedTab === 'mine') setMineStatus('all')
    const targetTab: FeedTab =
      feedTab === 'reports' || feedTab === 'discover' ? 'latest' : feedTab
    setFeedTab(targetTab)
    setError('')
    void loadFeed(true, '', targetTab, adminStatus, '', {
      author: '',
      from: 0,
      to: 0,
      series: '',
      mineStatus: 'all'
    })
  }

  function chooseCommunityView(mode: CommunityViewMode): void {
    setCommunityView(mode)
    saveCommunityViewMode(mode)
  }

  function chooseCommunityCardSize(size: number): void {
    const next = Math.min(COMMUNITY_CARD_SIZE_MAX, Math.max(COMMUNITY_CARD_SIZE_MIN, size))
    setCardMinWidth(next)
    saveCommunityCardSize(next)
  }

  function chooseCommunityCoverRatio(value: CommunityCoverRatio): void {
    setCoverRatio(value)
    saveCommunityCoverRatio(value)
  }

  function applyFeedFilters(): void {
    setFilterPanelOpen(false)
    const targetTab = feedTab === 'reports' ? 'latest' : feedTab
    if (feedTab === 'reports') setFeedTab('latest')
    void loadFeed(true, activeQuery, targetTab)
  }

  function clearAuthorTimeFilters(): void {
    setAuthorFilter('')
    setFromDate('')
    setToDate('')
    const targetTab = feedTab === 'reports' ? 'latest' : feedTab
    if (feedTab === 'reports') setFeedTab('latest')
    void loadFeed(true, activeQuery, targetTab, adminStatus, activeTag, {
      author: '',
      from: 0,
      to: 0
    })
  }

  function applyQuickRange(days: number): void {
    if (days <= 0) {
      setFromDate('')
      setToDate('')
      const targetTab = feedTab === 'reports' ? 'latest' : feedTab
      if (feedTab === 'reports') setFeedTab('latest')
      void loadFeed(true, activeQuery, targetTab, adminStatus, activeTag, { from: 0, to: 0 })
      return
    }
    const fromTs = Date.now() - days * 24 * 60 * 60 * 1000
    setFromDate(dateInputValue(fromTs))
    setToDate('')
    const targetTab = feedTab === 'reports' ? 'latest' : feedTab
    if (feedTab === 'reports') setFeedTab('latest')
    void loadFeed(true, activeQuery, targetTab, adminStatus, activeTag, {
      from: fromTs,
      to: 0
    })
  }

  function chooseMineStatus(status: MineStatusFilter): void {
    setMineStatus(status)
    if (feedTab === 'mine') {
      void loadFeed(true, activeQuery, 'mine', adminStatus, activeTag, { mineStatus: status })
    }
  }

  async function loadFollowGroups(): Promise<void> {
    const session = cloudSession
    if (!session) {
      setFollowGroups([])
      return
    }
    try {
      const groups = await fetchFollowGroups(session)
      setFollowGroups(groups)
      if (activeGroup && !groups.some((group) => group.id === activeGroup)) {
        setActiveGroup('')
      }
    } catch {
      // 分组加载失败不阻塞关注流
    }
  }

  function chooseFollowGroup(groupId: string): void {
    setActiveGroup(groupId)
    if (feedTab === 'following') {
      void loadFeed(true, activeQuery, 'following', adminStatus, activeTag, { group: groupId })
    }
  }

  async function submitCreateGroup(): Promise<void> {
    const session = cloudSession
    const name = newGroupName.trim()
    if (!session || groupBusy) return
    if (!name) {
      notify('请输入分组名称')
      return
    }
    setGroupBusy(true)
    try {
      const created = await createFollowGroup(session, name)
      setFollowGroups((current) => [...current, created])
      setNewGroupName('')
      notify(`已创建分组「${created.name}」`)
    } catch (groupError) {
      notify(groupError instanceof Error ? groupError.message : '创建分组失败')
    } finally {
      setGroupBusy(false)
    }
  }

  async function removeFollowGroup(group: CommunityFollowGroup): Promise<void> {
    const session = cloudSession
    if (!session || groupBusy) return
    setGroupBusy(true)
    try {
      await deleteFollowGroup(session, group.id)
      setFollowGroups((current) => current.filter((item) => item.id !== group.id))
      setProfileConnections((current) =>
        current.map((item) => (item.groupId === group.id ? { ...item, groupId: null } : item))
      )
      setAuthorView((current) =>
        current && current.user.groupId === group.id
          ? { ...current, user: { ...current.user, groupId: null } }
          : current
      )
      if (activeGroup === group.id) {
        setActiveGroup('')
        if (feedTab === 'following') {
          void loadFeed(true, activeQuery, 'following', adminStatus, activeTag, { group: '' })
        }
      }
      notify(`已删除分组「${group.name}」，里面的关注已移到未分组`)
    } catch (groupError) {
      notify(groupError instanceof Error ? groupError.message : '删除分组失败')
    } finally {
      setGroupBusy(false)
    }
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
      setAdminSettings(settings)
      setPostReview(settings.postReview)
    } catch {
      // 设置读取失败不阻塞管理列表
    }
  }

  async function saveAdminSettings(): Promise<void> {
    const session = cloudSession
    if (!session || adminSettingsBusy) return
    setAdminSettingsBusy(true)
    try {
      const saved = await updateAdminSettings(session, {
        postReview: adminSettings.postReview,
        registrationOpen: adminSettings.registrationOpen,
        registrationInvite: adminSettings.registrationInvite.trim(),
        registrationLimit: Math.max(0, Math.floor(adminSettings.registrationLimit || 0)),
        newUserQuotaBytes: Math.max(0, Math.floor(adminSettings.newUserQuotaBytes || 0))
      })
      setAdminSettings(saved)
      setPostReview(saved.postReview)
      notify('社区设置已保存')
    } catch (settingsError) {
      notify(settingsError instanceof Error ? settingsError.message : '设置保存失败')
    } finally {
      setAdminSettingsBusy(false)
    }
  }

  async function submitUserQuota(user: CommunityAdminUser): Promise<void> {
    const session = cloudSession
    if (!session || adminUserBusy) return
    const mb = Number(quotaEditValue)
    if (quotaEditValue.trim() && (!Number.isFinite(mb) || mb < 0)) {
      notify('请输入不小于 0 的配额（MB）')
      return
    }
    const quotaBytes = quotaEditValue.trim() ? Math.round(mb * 1024 * 1024) : 0
    setAdminUserBusy(user.id)
    try {
      const saved = await setAdminUserQuota(session, user.id, quotaBytes)
      setAdminUsers((current) =>
        current.map((item) => (item.id === user.id ? { ...item, quotaBytes: saved } : item))
      )
      setQuotaEditFor(null)
      setQuotaEditValue('')
      notify(
        saved > 0
          ? `已将 @${user.username} 的云端配额设为 ${formatSize(saved)}`
          : `已恢复 @${user.username} 的默认云端配额`
      )
    } catch (quotaError) {
      notify(quotaError instanceof Error ? quotaError.message : '配额保存失败')
    } finally {
      setAdminUserBusy(null)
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
      const saved = await updateAdminSettings(session, { postReview: next })
      setPostReview(saved.postReview)
      setAdminSettings(saved)
      notify(saved.postReview ? '新帖将先审核后公开' : '新帖发布后直接公开')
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
    void loadFeed(true, activeQuery, 'admin', status, activeTag)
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
      setAuthorView((current) =>
        current
          ? {
              ...current,
              posts: current.posts.map((item) =>
                item.id === post.id ? { ...item, status } : item
              )
            }
          : current
      )
      notify(status === 'published' ? '帖子已通过审核' : '帖子已拒绝公开')
      if (isAdmin) {
        void loadAdminStats()
        void loadPopularTags()
      }
    } catch (statusError) {
      notify(statusError instanceof Error ? statusError.message : '操作失败')
    } finally {
      setStatusBusy(false)
    }
  }

  function patchPostEverywhere(postId: string, patch: Partial<CommunityPost>): void {
    setPost((current) => (current && current.id === postId ? { ...current, ...patch } : current))
    setFeed((current) =>
      current.map((item) => (item.id === postId ? { ...item, ...patch } : item))
    )
    setAuthorView((current) =>
      current
        ? {
            ...current,
            posts: current.posts.map((item) =>
              item.id === postId ? { ...item, ...patch } : item
            )
          }
        : current
    )
  }

  async function setPostStatusFromCard(
    item: CommunityPost,
    status: 'published' | 'hidden'
  ): Promise<void> {
    const session = cloudSession
    if (!session || cardBusyId) return
    setCardBusyId(item.id)
    try {
      await setCommunityPostStatus(session, item.id, status)
      if (
        (feedTab === 'admin' && adminStatus !== 'all' && adminStatus !== status) ||
        (feedTab !== 'admin' && status === 'hidden')
      ) {
        setFeed((current) => current.filter((postItem) => postItem.id !== item.id))
        setSelectedAdminIds((current) => current.filter((id) => id !== item.id))
        if (feedTab !== 'admin') {
          setAuthorView((current) =>
            current
              ? {
                  ...current,
                  posts: current.posts.filter((postItem) => postItem.id !== item.id)
                }
              : current
          )
        }
      } else {
        patchPostEverywhere(item.id, { status })
      }
      notify(status === 'published' ? '帖子已公开' : '帖子已隐藏')
      if (isAdmin) {
        void loadAdminStats()
        void loadPopularTags()
      }
    } catch (statusError) {
      notify(statusError instanceof Error ? statusError.message : '操作失败')
    } finally {
      setCardBusyId(null)
    }
  }

  async function removePostFromCard(item: CommunityPost): Promise<void> {
    const session = cloudSession
    if (!session || cardBusyId) return
    if (cardDeleteConfirm !== item.id) {
      setCardDeleteConfirm(item.id)
      window.setTimeout(() => {
        setCardDeleteConfirm((current) => (current === item.id ? null : current))
      }, 4000)
      return
    }
    setCardDeleteConfirm(null)
    setCardBusyId(item.id)
    try {
      await deleteCommunityPost(session, item.id)
      setFeed((current) => current.filter((postItem) => postItem.id !== item.id))
      setAuthorView((current) =>
        current
          ? { ...current, posts: current.posts.filter((postItem) => postItem.id !== item.id) }
          : current
      )
      setSelectedAdminIds((current) => current.filter((id) => id !== item.id))
      notify('帖子已删除')
      if (isAdmin) {
        void loadAdminStats()
        void loadPopularTags()
      }
    } catch (deleteError) {
      notify(deleteError instanceof Error ? deleteError.message : '删除失败')
    } finally {
      setCardBusyId(null)
    }
  }

  function toggleAdminSelect(id: string): void {
    setAdminBulkConfirmDelete(false)
    setSelectedAdminIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    )
  }

  function toggleAdminSelectAll(): void {
    setAdminBulkConfirmDelete(false)
    setSelectedAdminIds(adminAllSelected ? [] : feed.map((item) => item.id))
  }

  async function runAdminBulk(action: 'published' | 'hidden' | 'delete'): Promise<void> {
    const session = cloudSession
    if (!session || adminBulkBusy || selectedAdminIds.length === 0) return
    if (action === 'delete' && !adminBulkConfirmDelete) {
      setAdminBulkConfirmDelete(true)
      window.setTimeout(() => setAdminBulkConfirmDelete(false), 4000)
      return
    }
    setAdminBulkBusy(true)
    try {
      // 服务端单次上限 1000 条，这里按 500 条自动分批，选得再多也能处理完
      const BATCH_CHUNK = 500
      let count = 0
      let notFound = 0
      for (let index = 0; index < selectedAdminIds.length; index += BATCH_CHUNK) {
        const chunk = selectedAdminIds.slice(index, index + BATCH_CHUNK)
        const result = await batchAdminCommunityPosts(session, chunk, action)
        count += action === 'delete' ? result.deleted : result.updated
        notFound += result.notFound
      }
      notify(
        (action === 'delete'
          ? `已删除 ${count} 条帖子`
          : action === 'published'
            ? `已公开 ${count} 条帖子`
            : `已隐藏 ${count} 条帖子`) + (notFound > 0 ? `（${notFound} 条已不存在）` : '')
      )
      setSelectedAdminIds([])
      setAdminBulkConfirmDelete(false)
      await loadFeed(true, activeQuery, 'admin', adminStatus, activeTag)
      void loadAdminStats()
      void loadPopularTags()
    } catch (bulkError) {
      notify(bulkError instanceof Error ? bulkError.message : '批量操作失败')
    } finally {
      setAdminBulkBusy(false)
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
    const tasks = posts.filter((item) => {
      if (!item.coverItemId) return false
      if (coverUrlsRef.current.has(item.id) || coverLoadingRef.current.has(item.id)) return false
      coverLoadingRef.current.add(item.id)
      return true
    })
    await Promise.all(
      tasks.map(async (item) => {
        try {
          const blob = await fetchCommunityCover(session, item.id)
          const url = URL.createObjectURL(blob)
          coverUrlsRef.current.set(item.id, url)
          setCoverUrls((current) => ({ ...current, [item.id]: url }))
        } catch {
          // 封面失败不影响 Feed
        } finally {
          coverLoadingRef.current.delete(item.id)
        }
      })
    )
  }

  async function loadNotificationsPage(
    reset: boolean,
    options: { filter?: 'all' | CommunityNotificationGroup; unreadOnly?: boolean } = {}
  ): Promise<void> {
    const session = cloudSession
    if (!session) return
    if (!reset && notifyLoading) return
    const requestId = notifyRequestRef.current + 1
    notifyRequestRef.current = requestId
    const filter = options.filter ?? notifyFilter
    const unreadOnly = options.unreadOnly ?? notifyUnreadOnly
    setNotifyLoading(true)
    if (reset) setNotifications([])
    try {
      const result = await fetchCommunityNotifications(session, {
        before: reset ? undefined : notifyNextBefore ?? undefined,
        limit: 30,
        group: filter === 'all' ? undefined : filter,
        unreadOnly
      })
      if (notifyRequestRef.current !== requestId) return
      setNotifications((current) => {
        if (reset) return result.items
        const existing = new Set(current.map((item) => item.id))
        return [...current, ...result.items.filter((item) => !existing.has(item.id))]
      })
      setUnreadCount(result.unread)
      setNotifyUnreadByGroup(result.unreadByGroup)
      setNotifyNextBefore(result.nextBefore)
    } catch (notifyError) {
      if (notifyRequestRef.current !== requestId) return
      notify(notifyError instanceof Error ? notifyError.message : '通知加载失败')
    } finally {
      if (notifyRequestRef.current === requestId) setNotifyLoading(false)
    }
  }

  async function loadNotificationPrefs(syncDraft = false): Promise<void> {
    const session = cloudSession
    if (!session) return
    try {
      const prefs = await fetchCommunityNotificationPrefs(session)
      setNotifyPrefs(prefs)
      if (syncDraft) setNotifyPrefsDraft(prefs)
    } catch {
      // 读取失败时沿用默认偏好
    }
  }

  function toggleNotifyPrefsPanel(): void {
    const next = !notifyPrefsOpen
    setNotifyPrefsOpen(next)
    if (next) {
      setNotifyPrefsDraft({
        muted: { ...notifyPrefs.muted },
        dnd: { ...notifyPrefs.dnd }
      })
      void loadNotificationPrefs(true)
    }
  }

  async function saveNotifyPrefs(): Promise<void> {
    const session = cloudSession
    if (!session || notifyPrefsBusy) return
    const { start, end } = notifyPrefsDraft.dnd
    if (!/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) {
      notify('免打扰时间格式应为 HH:MM')
      return
    }
    if (notifyPrefsDraft.dnd.enabled && start === end) {
      notify('免打扰开始和结束时间不能相同')
      return
    }
    setNotifyPrefsBusy(true)
    try {
      const saved = await saveCommunityNotificationPrefs(session, notifyPrefsDraft)
      setNotifyPrefs(saved)
      setNotifyPrefsDraft(saved)
      notify('通知偏好已保存')
    } catch (prefsError) {
      notify(prefsError instanceof Error ? prefsError.message : '通知偏好保存失败')
    } finally {
      setNotifyPrefsBusy(false)
    }
  }

  async function openNotifications(): Promise<void> {
    const session = cloudSession
    if (!session) return
    const scrollElement = communityScrollElement()
    if (scrollElement) notifyScrollRef.current = scrollElement.scrollTop
    setNotifyFilter('all')
    setNotifyUnreadOnly(false)
    setNotifyPrefsOpen(false)
    setNotifyOpen(true)
    void loadNotificationsPage(true, { filter: 'all', unreadOnly: false })
    void loadNotificationPrefs(true)
    window.requestAnimationFrame(() => {
      const container = communityScrollElement()
      if (container) container.scrollTop = 0
    })
  }

  function closeNotifications(): void {
    setNotifyOpen(false)
    window.requestAnimationFrame(() => {
      const container = communityScrollElement()
      if (container) container.scrollTop = notifyScrollRef.current
    })
  }

  function chooseNotifyFilter(filter: 'all' | CommunityNotificationGroup): void {
    setNotifyFilter(filter)
    setNotifyNextBefore(null)
    void loadNotificationsPage(true, { filter })
  }

  function toggleNotifyUnreadOnly(): void {
    const next = !notifyUnreadOnly
    setNotifyUnreadOnly(next)
    setNotifyNextBefore(null)
    void loadNotificationsPage(true, { unreadOnly: next })
  }

  async function loadMoreNotifications(): Promise<void> {
    if (notifyLoading || !notifyNextBefore) return
    await loadNotificationsPage(false)
  }

  async function markAllRead(): Promise<void> {
    const session = cloudSession
    if (!session) return
    try {
      const result = await markCommunityNotificationsRead(session)
      setUnreadCount(result.unread)
      setNotifyUnreadByGroup(result.unreadByGroup)
      if (notifyUnreadOnly) {
        void loadNotificationsPage(true)
        return
      }
      setNotifications((list) => list.map((item) => ({ ...item, read: true })))
      notify('全部通知已标为已读')
    } catch (readError) {
      notify(readError instanceof Error ? readError.message : '操作失败')
    }
  }

  async function markNotifyGroupRead(): Promise<void> {
    const session = cloudSession
    if (!session || notifyFilter === 'all') {
      await markAllRead()
      return
    }
    try {
      const result = await markCommunityNotificationsRead(session, undefined, notifyFilter)
      setUnreadCount(result.unread)
      setNotifyUnreadByGroup(result.unreadByGroup)
      if (notifyUnreadOnly) {
        void loadNotificationsPage(true)
        return
      }
      setNotifications((list) =>
        list.map((item) =>
          notificationGroupOf(item.type) === notifyFilter ? { ...item, read: true } : item
        )
      )
      notify('该分类的通知已标为已读')
    } catch (readError) {
      notify(readError instanceof Error ? readError.message : '操作失败')
    }
  }

  async function clickNotification(note: CommunityNotification): Promise<void> {
    const session = cloudSession
    if (!session) return
    if (!note.read) {
      try {
        const result = await markCommunityNotificationsRead(session, [note.id])
        setUnreadCount(result.unread)
        setNotifyUnreadByGroup(result.unreadByGroup)
        setNotifications((list) =>
          list.map((item) => (item.id === note.id ? { ...item, read: true } : item))
        )
      } catch {
        // 已读失败不阻塞跳转
      }
    }
    if (note.type === 'follow' && note.actor?.id) {
      notifyReturnRef.current = true
      setNotifyOpen(false)
      await openAuthor(note.actor.id)
      return
    }
    if (note.postId) {
      notifyReturnRef.current = true
      setNotifyOpen(false)
      setAuthorView(null)
      await openPost(note.postId)
      return
    }
    notify('原帖子已删除')
  }

  async function openAuthor(userId: string): Promise<void> {
    const session = cloudSession
    if (!session || !userId) return
    if (!selectedPostId && !authorView) {
      const scrollElement = communityScrollElement()
      if (scrollElement) feedScrollRef.current = scrollElement.scrollTop
    }
    profileReturnRef.current = null
    const requestId = authorRequestRef.current + 1
    authorRequestRef.current = requestId
    connectionsRequestRef.current += 1
    setAuthorView(null)
    setProfileTab('posts')
    setProfileConnections([])
    setProfileConnectionsLoading(false)
    setProfileFollowingBusy(false)
    setProfileLoadingMore(false)
    setAuthorLoading(true)
    try {
      const result = await fetchCommunityUser(session, userId, { limit: 24 })
      if (authorRequestRef.current !== requestId) return
      setAuthorView(result)
      void loadCovers(result.posts)
      void loadFollowGroups()
      window.requestAnimationFrame(() => {
        const container = communityScrollElement()
        if (container) container.scrollTop = 0
      })
    } catch (authorError) {
      if (authorRequestRef.current !== requestId) return
      notify(authorError instanceof Error ? authorError.message : '用户主页加载失败')
    } finally {
      if (authorRequestRef.current === requestId) setAuthorLoading(false)
    }
  }

  function closeAuthor(): void {
    authorRequestRef.current += 1
    connectionsRequestRef.current += 1
    setAuthorLoading(false)
    setAuthorView(null)
    setProfileTab('posts')
    setProfileConnections([])
    setProfileConnectionsLoading(false)
    setProfileFollowingBusy(false)
    setProfilePrefBusy(false)
    setProfileConnectionBusy(null)
    setProfileLoadingMore(false)
    if (!selectedPostId) {
      window.requestAnimationFrame(() => {
        const container = communityScrollElement()
        if (container) container.scrollTop = feedScrollRef.current
      })
    }
  }

  function backFromProfile(): void {
    profileReturnRef.current = null
    const fromNotify = notifyReturnRef.current
    notifyReturnRef.current = false
    closeAuthor()
    if (fromNotify) {
      setNotifyOpen(true)
      void loadNotificationsPage(true)
      window.requestAnimationFrame(() => {
        const container = communityScrollElement()
        if (container) container.scrollTop = 0
      })
    }
  }

  function openPostFromProfile(postId: string): void {
    if (authorView) {
      profileReturnRef.current = { view: authorView, tab: profileTab }
    }
    authorRequestRef.current += 1
    setAuthorView(null)
    setAuthorLoading(false)
    void openPost(postId, { preserveFeedScroll: true })
  }

  async function toggleProfileFollow(): Promise<void> {
    const session = cloudSession
    if (!session || !authorView || authorView.user.isSelf || profileFollowingBusy) return
    setProfileFollowingBusy(true)
    try {
      const result = await followCommunityUser(session, authorView.user.id)
      setAuthorView((current) =>
        current && current.user.id === authorView.user.id
          ? {
              ...current,
              user: {
                ...current.user,
                following: result.following,
                followersCount: result.followersCount,
                notifyPosts: result.notifyPosts,
                groupId: result.groupId
              }
            }
          : current
      )
      setProfileConnections((current) =>
        current.map((item) =>
          item.id === authorView.user.id
            ? {
                ...item,
                following: result.following,
                followersCount: result.followersCount,
                notifyPosts: result.notifyPosts,
                groupId: result.groupId
              }
            : item
        )
      )
      notify(result.following ? '已关注，可在旁边设置新帖提醒和分组' : '已取消关注')
      void loadFollowGroups()
    } catch (followError) {
      notify(followError instanceof Error ? followError.message : '操作失败')
    } finally {
      setProfileFollowingBusy(false)
    }
  }

  async function updateProfileFollowPrefs(patch: {
    notifyPosts?: boolean
    groupId?: string | null
  }): Promise<void> {
    const session = cloudSession
    if (!session || !authorView || authorView.user.isSelf || !authorView.user.following) return
    if (profilePrefBusy) return
    setProfilePrefBusy(true)
    try {
      const result = await updateCommunityFollowPrefs(session, authorView.user.id, patch)
      setAuthorView((current) =>
        current && current.user.id === authorView.user.id
          ? {
              ...current,
              user: {
                ...current.user,
                notifyPosts: result.notifyPosts,
                groupId: result.groupId
              }
            }
          : current
      )
      setProfileConnections((current) =>
        current.map((item) =>
          item.id === authorView.user.id
            ? { ...item, notifyPosts: result.notifyPosts, groupId: result.groupId }
            : item
        )
      )
      if (patch.notifyPosts !== undefined) {
        notify(result.notifyPosts ? '已开启 TA 的新帖提醒' : '已关闭 TA 的新帖提醒')
      } else {
        notify(
          result.groupId
            ? `已移到分组「${groupNameOf(followGroups, result.groupId) || '新分组'}」`
            : '已移到未分组'
        )
      }
      void loadFollowGroups()
    } catch (prefError) {
      notify(prefError instanceof Error ? prefError.message : '关注设置保存失败')
    } finally {
      setProfilePrefBusy(false)
    }
  }

  async function assignConnectionGroup(
    user: CommunityUserSummary,
    groupId: string
  ): Promise<void> {
    const session = cloudSession
    if (!session || profileConnectionBusy) return
    setProfileConnectionBusy(user.id)
    try {
      const result = await updateCommunityFollowPrefs(session, user.id, {
        groupId: groupId || null
      })
      setProfileConnections((current) =>
        current.map((item) =>
          item.id === user.id ? { ...item, groupId: result.groupId } : item
        )
      )
      void loadFollowGroups()
    } catch (groupError) {
      notify(groupError instanceof Error ? groupError.message : '分组保存失败')
    } finally {
      setProfileConnectionBusy(null)
    }
  }

  async function toggleConnectionNotify(user: CommunityUserSummary): Promise<void> {
    const session = cloudSession
    if (!session || profileConnectionBusy) return
    setProfileConnectionBusy(user.id)
    try {
      const result = await updateCommunityFollowPrefs(session, user.id, {
        notifyPosts: user.notifyPosts === false
      })
      setProfileConnections((current) =>
        current.map((item) =>
          item.id === user.id ? { ...item, notifyPosts: result.notifyPosts } : item
        )
      )
      notify(
        result.notifyPosts
          ? `已开启 @${user.username} 的新帖提醒`
          : `已关闭 @${user.username} 的新帖提醒`
      )
    } catch (prefError) {
      notify(prefError instanceof Error ? prefError.message : '关注设置保存失败')
    } finally {
      setProfileConnectionBusy(null)
    }
  }

  async function toggleConnectionFollow(target: CommunityUserSummary): Promise<void> {
    const session = cloudSession
    if (!session || profileConnectionBusy) return
    const wasFollowing = target.following
    setProfileConnectionBusy(target.id)
    try {
      const result = await followCommunityUser(session, target.id)
      setProfileConnections((current) =>
        current.map((item) =>
          item.id === target.id
            ? {
                ...item,
                following: result.following,
                followersCount: result.followersCount,
                notifyPosts: result.notifyPosts,
                groupId: result.groupId
              }
            : item
        )
      )
      setUserSearchResults((current) =>
        current.map((item) =>
          item.id === target.id
            ? {
                ...item,
                following: result.following,
                followersCount: result.followersCount,
                notifyPosts: result.notifyPosts,
                groupId: result.groupId
              }
            : item
        )
      )
      if (authorView && authorView.user.isSelf) {
        const delta = result.following === wasFollowing ? 0 : result.following ? 1 : -1
        setAuthorView((current) =>
          current && current.user.isSelf
            ? {
                ...current,
                user: {
                  ...current.user,
                  followingCount: Math.max(0, current.user.followingCount + delta)
                }
              }
            : current
        )
      }
      void loadFollowGroups()
    } catch (followError) {
      notify(followError instanceof Error ? followError.message : '操作失败')
    } finally {
      setProfileConnectionBusy(null)
    }
  }

  async function loadProfileConnections(
    userId: string,
    tab: 'followers' | 'following'
  ): Promise<void> {
    const session = cloudSession
    if (!session) return
    const requestId = connectionsRequestRef.current + 1
    connectionsRequestRef.current = requestId
    setProfileConnectionsLoading(true)
    setProfileConnections([])
    try {
      const items = await fetchCommunityConnections(session, userId, tab)
      if (connectionsRequestRef.current !== requestId) return
      setProfileConnections(items)
    } catch (connectionsError) {
      if (connectionsRequestRef.current !== requestId) return
      notify(connectionsError instanceof Error ? connectionsError.message : '列表加载失败')
    } finally {
      if (connectionsRequestRef.current === requestId) setProfileConnectionsLoading(false)
    }
  }

  function chooseProfileTab(tab: 'posts' | 'followers' | 'following'): void {
    setProfileTab(tab)
    if (tab !== 'posts' && authorView) {
      void loadProfileConnections(authorView.user.id, tab)
    }
  }

  async function loadMoreProfilePosts(): Promise<void> {
    const session = cloudSession
    if (!session || !authorView || !authorView.nextBefore || profileLoadingMore) return
    const targetId = authorView.user.id
    setProfileLoadingMore(true)
    try {
      const result = await fetchCommunityUser(session, targetId, {
        limit: 24,
        before: authorView.nextBefore
      })
      setAuthorView((current) => {
        if (!current || current.user.id !== targetId) return current
        const existing = new Set(current.posts.map((item) => item.id))
        return {
          user: {
            ...current.user,
            ...result.user,
            following: result.user.following,
            followersCount: result.user.followersCount,
            followingCount: result.user.followingCount
          },
          posts: [...current.posts, ...result.posts.filter((item) => !existing.has(item.id))],
          nextBefore: result.nextBefore
        }
      })
      void loadCovers(result.posts)
    } catch (moreError) {
      notify(moreError instanceof Error ? moreError.message : '加载更多失败')
    } finally {
      setProfileLoadingMore(false)
    }
  }

  async function loadUserSearch(keyword: string): Promise<void> {
    const session = cloudSession
    const text = keyword.trim()
    if (!session || !text) {
      setUserSearchResults([])
      setUserSearchLoading(false)
      return
    }
    setUserSearchLoading(true)
    try {
      setUserSearchResults(await searchCommunityUsers(session, text))
    } catch {
      setUserSearchResults([])
    } finally {
      setUserSearchLoading(false)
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
    void loadUserSearch(keyword)
    if (feedTab === 'reports' || feedTab === 'discover') {
      setFeedTab('latest')
      void loadFeed(true, keyword, 'latest')
      return
    }
    void loadFeed(true, keyword)
  }

  async function openPost(
    postId: string,
    options: { preserveFeedScroll?: boolean } = {}
  ): Promise<void> {
    const session = cloudSession
    if (!session) return
    const scrollElement = communityScrollElement()
    if (!selectedPostId && !options.preserveFeedScroll && scrollElement) {
      feedScrollRef.current = scrollElement.scrollTop
    }
    setPreviewImage(null)
    setSelectedPostId(postId)
    setPost(null)
    setComments([])
    setCommentText('')
    setReplyTo(null)
    setCommentSort('oldest')
    setExpandedThreads({})
    setExpandedComments({})
    setConfirmDelete(false)
    setEditOpen(false)
    setStatusBusy(false)
    setShareBusy(false)
    setShareOpen(false)
    setScheduleInput('')
    setScheduleBusy(false)
    setCommentDeleting(null)
    setAppealOpen(false)
    setAppealReason('')
    setError('')
    setLoadingPost(true)
    setBrokenPostImages({})
    clearPostImages()
    window.requestAnimationFrame(() => {
      const container = communityScrollElement()
      if (container) container.scrollTop = 0
    })

    try {
      const detail = await fetchCommunityPost(session, postId)
      setPost(detail)
      setScheduleInput(detail.scheduledAt ? toDateTimeLocal(detail.scheduledAt) : '')
      const [imageEntries, commentList] = await Promise.all([
        Promise.all(
          detail.items.map(async (item) => {
            try {
              const blob = await fetchCommunityItem(session, detail.id, item.id)
              const url = URL.createObjectURL(blob)
              postImageUrlsRef.current.set(item.id, url)
              return [item.id, url] as const
            } catch {
              // 单张图片失败不影响详情
              return null
            }
          })
        ),
        fetchCommunityComments(session, postId).catch(() => [] as CommunityComment[])
      ])
      const urls: Record<string, string> = {}
      for (const entry of imageEntries) {
        if (entry) urls[entry[0]] = entry[1]
      }
      setPostImageUrls(urls)
      setComments(commentList)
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
    setShareOpen(false)
    setScheduleInput('')
    setScheduleBusy(false)
    setCommentDeleting(null)
    setAppealOpen(false)
    setAppealReason('')
    setError('')
    setBrokenPostImages({})
    setPreviewImage(null)
    const returnProfile = profileReturnRef.current
    profileReturnRef.current = null
    if (returnProfile) {
      setAuthorView(returnProfile.view)
      setProfileTab(returnProfile.tab)
      if (returnProfile.tab !== 'posts') {
        void loadProfileConnections(returnProfile.view.user.id, returnProfile.tab)
      }
      return
    }
    if (notifyReturnRef.current) {
      notifyReturnRef.current = false
      setNotifyOpen(true)
      void loadNotificationsPage(true)
      window.requestAnimationFrame(() => {
        const container = communityScrollElement()
        if (container) container.scrollTop = 0
      })
      return
    }
    window.requestAnimationFrame(() => {
      const container = communityScrollElement()
      if (container) container.scrollTop = feedScrollRef.current
    })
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
    const collapsible =
      comment.content.length > 160 || comment.content.split('\n').length > 4
    const expanded = Boolean(expandedComments[comment.id])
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
          <AuthorBadges author={comment.author} />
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
        <p className={collapsible && !expanded ? 'clamped' : ''}>
          {renderCommentContent(comment.content)}
        </p>
        {collapsible && (
          <button
            className="community-comment-expand"
            type="button"
            onClick={() =>
              setExpandedComments((current) => ({
                ...current,
                [comment.id]: !current[comment.id]
              }))
            }
          >
            {expanded ? '收起' : '展开全文'}
          </button>
        )}
      </div>
    )
  }

  async function importPack(
    postId: string,
    authorId: string,
    options: { card?: boolean } = {}
  ): Promise<void> {
    const session = cloudSession
    if (!session) return
    if (options.card) {
      if (cardImportId) return
      setCardImportId(postId)
    } else {
      if (importing) return
      setImporting(true)
    }
    try {
      const data = await downloadCommunityPackage(session, postId)
      const result = await restoreBackup(data)
      await refreshLibrary()
      if (authorId !== session.user.id) {
        setPost((current) =>
          current && current.id === postId
            ? { ...current, importCount: current.importCount + 1 }
            : current
        )
        setFeed((current) =>
          current.map((item) =>
            item.id === postId ? { ...item, importCount: item.importCount + 1 } : item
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
      if (options.card) setCardImportId(null)
      else setImporting(false)
    }
  }

  async function importPost(): Promise<void> {
    if (!post) return
    await importPack(post.id, post.author.id)
  }

  async function importPostFromCard(item: CommunityPost): Promise<void> {
    await importPack(item.id, item.author.id, { card: true })
  }

  async function removePost(): Promise<void> {
    const session = cloudSession
    if (!session || !post) return
    if (!confirmDelete) {
      setConfirmDelete(true)
      window.setTimeout(() => setConfirmDelete(false), 4000)
      return
    }
    try {
      const removedId = post.id
      await deleteCommunityPost(session, removedId)
      setFeed((current) => current.filter((item) => item.id !== removedId))
      setAuthorView((current) =>
        current
          ? { ...current, posts: current.posts.filter((item) => item.id !== removedId) }
          : current
      )
      setSelectedAdminIds((current) => current.filter((id) => id !== removedId))
      closePost()
      notify('帖子已删除')
      if (isAdmin) {
        void loadAdminStats()
        void loadPopularTags()
      }
    } catch (deleteError) {
      notify(deleteError instanceof Error ? deleteError.message : '删除失败')
      setConfirmDelete(false)
    }
  }

  async function openWikiForPost(): Promise<void> {
    const session = cloudSession
    if (!session || !post || !onOpenWiki) return
    const postTitle = post.title
    try {
      // 帖子可能关联了多个词条，优先打开已关联词条，避免帖子标题与词条名不完全一致时搜不到
      const linked = await fetchWikiEntries(session, { postId: post.id, limit: 5 })
      if (linked.items.length > 0) {
        const lower = postTitle.toLowerCase()
        const exact = linked.items.find((item) => item.name.toLowerCase() === lower)
        onOpenWiki({ entryId: (exact ?? linked.items[0]).id })
        return
      }
    } catch {
      // 查询关联词条失败时回退到按标题搜索
    }
    onOpenWiki({ query: postTitle })
  }

  function openEditPost(): void {
    if (!post) return
    setEditTitle(post.title)
    setEditDescription(post.description)
    setEditTags(post.tags.join(' '))
    setEditSeries(post.series ?? '')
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
    const series = editSeries.trim().slice(0, 24)

    setSavingEdit(true)
    try {
      await updateCommunityPost(session, post.id, { title, description, tags, series })
      const detail = await fetchCommunityPost(session, post.id)
      setPost(detail)
      setFeed((current) =>
        current.map((item) =>
          item.id === post.id
            ? { ...item, title, description, tags, series, updatedAt: Date.now() }
            : item
        )
      )
      setEditOpen(false)
      notify('帖子已更新')
      void loadPopularTags()
    } catch (editError) {
      notify(editError instanceof Error ? editError.message : '编辑失败')
    } finally {
      setSavingEdit(false)
    }
  }

  async function publishDraft(): Promise<void> {
    const session = cloudSession
    if (!session || !post || publishingDraft) return
    setPublishingDraft(true)
    try {
      const wasScheduled = post.status === 'scheduled'
      const result = await publishCommunityDraft(session, post.id)
      const status = result.status
      patchPostEverywhere(post.id, { status, scheduledAt: null })
      if (feedTab === 'mine' && (mineStatus === 'draft' || mineStatus === 'scheduled')) {
        setFeed((current) => current.filter((item) => item.id !== post.id))
      }
      setScheduleInput('')
      if (status === 'published') {
        setFeedNotice(true)
        notify(wasScheduled ? '定时帖子已立即发布到社区' : '草稿已发布到社区')
      } else {
        notify('已提交，等待管理员审核')
      }
      void loadPopularTags()
    } catch (draftError) {
      notify(draftError instanceof Error ? draftError.message : '发布失败')
    } finally {
      setPublishingDraft(false)
    }
  }

  async function schedulePost(scheduledAt: number | null): Promise<void> {
    const session = cloudSession
    if (!session || !post || scheduleBusy) return
    if (scheduledAt !== null && scheduledAt <= Date.now()) {
      notify('定时发布时间必须晚于当前时间')
      return
    }
    setScheduleBusy(true)
    try {
      const result = await scheduleCommunityPost(session, post.id, scheduledAt)
      patchPostEverywhere(post.id, {
        status: result.status,
        scheduledAt: result.scheduledAt
      })
      if (feedTab === 'mine' && mineStatus !== 'all') {
        const nextStatus = result.status
        if (mineStatus !== nextStatus) {
          setFeed((current) => current.filter((item) => item.id !== post.id))
        }
      }
      if (result.status === 'scheduled' && result.scheduledAt) {
        setScheduleInput(toDateTimeLocal(result.scheduledAt))
        notify(`已定时发布：${formatWhen(result.scheduledAt)}`)
      } else {
        setScheduleInput('')
        notify('已取消定时发布，帖子回到草稿箱')
      }
    } catch (scheduleError) {
      notify(scheduleError instanceof Error ? scheduleError.message : '定时发布设置失败')
    } finally {
      setScheduleBusy(false)
    }
  }

  async function togglePin(target: { id: string; pinned?: boolean }): Promise<void> {
    const session = cloudSession
    if (!session || !isAdmin || cardBusyId === target.id) return
    setCardBusyId(target.id)
    try {
      const pinned = await pinAdminCommunityPost(session, target.id, !target.pinned)
      patchPostEverywhere(target.id, { pinned })
      notify(pinned ? '帖子已置顶' : '已取消置顶')
    } catch (pinError) {
      notify(pinError instanceof Error ? pinError.message : '置顶操作失败')
    } finally {
      setCardBusyId(null)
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
      setAuthorView((current) =>
        current
          ? {
              ...current,
              posts:
                nextStatus === 'hidden'
                  ? current.posts.filter((item) => item.id !== post.id)
                  : current.posts.map((item) =>
                      item.id === post.id ? { ...item, status: nextStatus } : item
                    )
            }
          : current
      )
      notify(nextStatus === 'hidden' ? '帖子已隐藏' : '帖子已恢复公开')
      if (isAdmin) {
        void loadAdminStats()
        void loadPopularTags()
      }
    } catch (statusError) {
      notify(statusError instanceof Error ? statusError.message : '操作失败')
    } finally {
      setStatusBusy(false)
    }
  }

  function openShareDialog(): void {
    if (post) setShareOpen(true)
  }

  async function copyShareContent(mode: 'link' | 'text'): Promise<void> {
    const session = cloudSession
    if (!session || !post || shareBusy) return
    const url = `${session.server}/share/${post.id}`
    const content =
      mode === 'link' ? url : buildCommunityShareText(post, url)
    setShareBusy(true)
    try {
      await navigator.clipboard.writeText(content)
      notify(mode === 'link' ? '分享链接已复制' : '分享文案已复制')
    } catch {
      notify(content)
    } finally {
      setShareBusy(false)
    }
  }

  async function toggleUserOfficial(user: CommunityAdminUser): Promise<void> {
    const session = cloudSession
    if (!session || adminUserBusy) return
    const next = !user.official
    setAdminUserBusy(user.id)
    try {
      const official = await setAdminUserOfficial(session, user.id, next)
      setAdminUsers((list) =>
        list.map((item) => (item.id === user.id ? { ...item, official } : item))
      )
      notify(
        official ? `@${user.username} 已设为官方账号` : `@${user.username} 已取消官方账号`
      )
    } catch (officialError) {
      notify(officialError instanceof Error ? officialError.message : '操作失败')
    } finally {
      setAdminUserBusy(null)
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

  const PUBLISH_ASSET_LIMIT = 50

  function openPublish(): void {
    const first = publishableCollections[0]
    setPublishMode('collection')
    setPublishCollectionId(first?.id ?? '')
    setPublishAssetHashes([])
    setPublishTitle(first?.name ?? '')
    setPublishDescription('')
    setPublishTags('')
    setPublishSeries('')
    setPublishScheduleAt('')
    setPublishOpen(true)
  }

  function choosePublishMode(mode: 'collection' | 'assets'): void {
    setPublishMode(mode)
    setPublishAssetHashes([])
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
    if (selected) {
      setPublishAssetHashes(publishAssetHashes.filter((hash) => hash !== asset.hash))
      return
    }
    if (publishAssetHashes.length >= PUBLISH_ASSET_LIMIT) {
      notify(`一次最多发布 ${PUBLISH_ASSET_LIMIT} 张图片`)
      return
    }
    setPublishAssetHashes([...publishAssetHashes, asset.hash])
    if (publishAssetHashes.length === 0 && !publishTitle.trim()) {
      setPublishTitle(asset.name)
    }
  }

  function removePublishAsset(hash: string): void {
    setPublishAssetHashes((current) => current.filter((item) => item !== hash))
  }

  async function submitPublish(draft = false): Promise<void> {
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
    const series = publishSeries.trim().slice(0, 24)
    const scheduledTs = draft ? 0 : fromDateTimeLocal(publishScheduleAt)
    if (scheduledTs && scheduledTs <= Date.now()) {
      notify('定时发布时间必须晚于当前时间')
      return
    }
    setPublishing(true)
    try {
      const created = await createCommunityPost(session, {
        title: title.slice(0, 80),
        description: publishDescription.trim().slice(0, 2000),
        tags,
        ...(series ? { series } : {}),
        ...(scheduledTs ? { scheduledAt: scheduledTs } : {}),
        ...(publishMode === 'collection'
          ? { collectionId: publishCollectionId }
          : { assetHashes: publishAssetHashes }),
        ...(draft ? { draft: true } : {})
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
      if (draft) {
        setMineStatus('all')
        notify('已存为草稿，可在「我的发布」继续发布')
        setFeedTab('mine')
        await loadFeed(true, activeQuery, 'mine', adminStatus, activeTag, { mineStatus: 'all' })
        return
      }
      if (created.status === 'scheduled') {
        setMineStatus('all')
        notify(
          `已设定时发布${scheduledTs ? `：${formatWhen(scheduledTs)}` : ''}，到点自动发布`
        )
        setFeedTab('mine')
        await loadFeed(true, activeQuery, 'mine', adminStatus, activeTag, { mineStatus: 'all' })
        return
      }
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

  if (notifyOpen) {
    const activeGroupUnread =
      notifyFilter === 'all' ? notifyUnreadByGroup.all : notifyUnreadByGroup[notifyFilter]
    return (
      <div className="community-page">
        <div className="community-detail-head">
          <button className="community-back" type="button" onClick={closeNotifications}>
            <ArrowLeft size={15} />
            返回社区
          </button>
          <span className="community-profile-page-title">通知中心</span>
        </div>
        <div className="community-notify-page">
          <div className="community-notify-page-head">
            <div>
              <h1>
                <Bell size={19} />
                通知中心
                {unreadCount > 0 && (
                  <span className="community-notify-page-unread">{unreadCount} 条未读</span>
                )}
              </h1>
              <p>
                评论回复、赞与收藏、关注和系统消息都在这里，可按分类或只看未读筛选。
                {hasNotifyPrefs && (
                  <span className="community-notify-prefs-badge">
                    {notifyMuteCount > 0 ? `已静音 ${notifyMuteCount} 类` : ''}
                    {notifyMuteCount > 0 && notifyPrefs.dnd.enabled ? ' · ' : ''}
                    {notifyPrefs.dnd.enabled
                      ? `免打扰 ${notifyPrefs.dnd.start}–${notifyPrefs.dnd.end}`
                      : ''}
                  </span>
                )}
              </p>
            </div>
            <div className="community-notify-page-actions">
              <button
                className={`community-action ${notifyPrefsOpen ? 'active' : ''}`}
                type="button"
                onClick={toggleNotifyPrefsPanel}
              >
                <SlidersHorizontal size={14} />
                免打扰设置
              </button>
              <button
                className="community-action"
                type="button"
                disabled={notifyLoading}
                onClick={() => void loadNotificationsPage(true)}
              >
                <RefreshCw size={14} />
                {notifyLoading ? '刷新中…' : '刷新'}
              </button>
              {notifyFilter !== 'all' && activeGroupUnread > 0 && (
                <button
                  className="community-action"
                  type="button"
                  onClick={() => void markNotifyGroupRead()}
                >
                  本类已读
                </button>
              )}
              {unreadCount > 0 && (
                <button
                  className="community-action primary"
                  type="button"
                  onClick={() => void markAllRead()}
                >
                  全部已读
                </button>
              )}
            </div>
          </div>

          {notifyPrefsOpen && (
            <section className="community-notify-prefs">
              <div className="community-notify-prefs-head">
                <div>
                  <strong>通知免打扰</strong>
                  <span>静音分类不再生成新通知；免打扰时段内通知仍会保存，但不做实时推送。</span>
                </div>
                <button
                  className="icon-button"
                  type="button"
                  title="收起设置"
                  onClick={() => setNotifyPrefsOpen(false)}
                >
                  <X size={14} />
                </button>
              </div>
              <div className="community-notify-prefs-grid">
                <div className="community-notify-prefs-block">
                  <span className="community-notify-prefs-label">分类静音</span>
                  <div className="community-notify-mute-list">
                    {(
                      [
                        ['comments', '评论与回复'],
                        ['likes', '赞与收藏'],
                        ['follows', '关注与新帖'],
                        ['system', '系统消息']
                      ] as [CommunityNotificationGroup, string][]
                    ).map(([group, label]) => (
                      <label className="community-settings-check" key={group}>
                        <input
                          type="checkbox"
                          checked={notifyPrefsDraft.muted[group]}
                          disabled={notifyPrefsBusy}
                          onChange={(event) =>
                            setNotifyPrefsDraft((current) => ({
                              ...current,
                              muted: { ...current.muted, [group]: event.target.checked }
                            }))
                          }
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                </div>
                <div className="community-notify-prefs-block">
                  <span className="community-notify-prefs-label">免打扰时段</span>
                  <label className="community-settings-check">
                    <input
                      type="checkbox"
                      checked={notifyPrefsDraft.dnd.enabled}
                      disabled={notifyPrefsBusy}
                      onChange={(event) =>
                        setNotifyPrefsDraft((current) => ({
                          ...current,
                          dnd: { ...current.dnd, enabled: event.target.checked }
                        }))
                      }
                    />
                    启用免打扰
                  </label>
                  <div className="community-dnd-times">
                    <label>
                      <span>开始</span>
                      <input
                        type="time"
                        value={notifyPrefsDraft.dnd.start}
                        disabled={notifyPrefsBusy || !notifyPrefsDraft.dnd.enabled}
                        onChange={(event) =>
                          setNotifyPrefsDraft((current) => ({
                            ...current,
                            dnd: { ...current.dnd, start: event.target.value }
                          }))
                        }
                      />
                    </label>
                    <span>至</span>
                    <label>
                      <span>结束</span>
                      <input
                        type="time"
                        value={notifyPrefsDraft.dnd.end}
                        disabled={notifyPrefsBusy || !notifyPrefsDraft.dnd.enabled}
                        onChange={(event) =>
                          setNotifyPrefsDraft((current) => ({
                            ...current,
                            dnd: { ...current.dnd, end: event.target.value }
                          }))
                        }
                      />
                    </label>
                  </div>
                  <p className="community-notify-prefs-note">
                    支持跨午夜（如 22:00 至 08:00）；关闭后实时推送立即恢复。
                  </p>
                </div>
              </div>
              <div className="community-edit-actions">
                <button
                  className="community-action"
                  type="button"
                  disabled={notifyPrefsBusy}
                  onClick={() => setNotifyPrefsOpen(false)}
                >
                  取消
                </button>
                <button
                  className="community-action primary"
                  type="button"
                  disabled={notifyPrefsBusy}
                  onClick={() => void saveNotifyPrefs()}
                >
                  {notifyPrefsBusy ? '保存中…' : '保存偏好'}
                </button>
              </div>
            </section>
          )}

          <div
            className="community-notify-page-filters"
            role="tablist"
            aria-label="通知分类"
          >
            {NOTIFY_FILTERS.map((item) => {
              const count = notifyUnreadByGroup[item.value]
              return (
                <button
                  key={item.value}
                  className={notifyFilter === item.value ? 'active' : ''}
                  type="button"
                  role="tab"
                  aria-selected={notifyFilter === item.value}
                  onClick={() => chooseNotifyFilter(item.value)}
                >
                  {item.label}
                  {count > 0 && <em>{count > 99 ? '99+' : count}</em>}
                </button>
              )
            })}
            <label className="community-notify-unread-toggle">
              <input
                type="checkbox"
                checked={notifyUnreadOnly}
                onChange={toggleNotifyUnreadOnly}
              />
              只看未读
            </label>
          </div>

          {notifyLoading && notifications.length === 0 ? (
            <div className="community-notify-page-empty">正在加载通知…</div>
          ) : notifications.length === 0 ? (
            <div className="community-notify-page-empty">
              {notifyUnreadOnly
                ? '没有未读通知，清静了。'
                : notifyFilter !== 'all'
                  ? `「${
                      NOTIFY_FILTERS.find((item) => item.value === notifyFilter)?.label ?? ''
                    }」分类下还没有通知。`
                  : '还没有通知。别人关注你、评论、回复、点赞、收藏或导入你的帖子时会出现在这里。'}
            </div>
          ) : (
            <div className="community-notify-page-list">
              {notifications.map((note) => {
                const group = notificationGroupOf(note.type)
                const icon =
                  group === 'comments' ? (
                    <MessageCircle size={15} />
                  ) : group === 'likes' ? (
                    <Heart size={15} />
                  ) : group === 'follows' ? (
                    <Users size={15} />
                  ) : (
                    <Shield size={15} />
                  )
                return (
                  <button
                    className={`community-notify-card ${note.read ? '' : 'unread'}`}
                    type="button"
                    key={note.id}
                    onClick={() => void clickNotification(note)}
                  >
                    <span className={`community-notify-icon ${group}`} aria-hidden="true">
                      {icon}
                    </span>
                    <span className="community-notify-card-copy">
                      <strong>{note.text}</strong>
                      <em>
                        {formatWhen(note.createdAt)}
                        {note.actor?.name ? ` · ${note.actor.name}` : ''}
                        {note.postTitle ? ` · 《${note.postTitle}》` : ''}
                      </em>
                    </span>
                    {!note.read && <span className="community-notify-unread-dot" aria-label="未读" />}
                  </button>
                )
              })}
              {notifyNextBefore && (
                <button
                  className="community-more"
                  type="button"
                  disabled={notifyLoading}
                  onClick={() => void loadMoreNotifications()}
                >
                  {notifyLoading ? '加载中…' : '加载更早的通知'}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    )
  }

  if (authorView || authorLoading) {
    const profile = authorView?.user ?? null
    const isSelfProfile = Boolean(
      profile && (profile.isSelf || profile.id === cloudSession.user.id)
    )
    return (
      <div className="community-page">
        <div className="community-detail-head">
          <button className="community-back" type="button" onClick={backFromProfile}>
            <ArrowLeft size={15} />
            返回社区
          </button>
          <span className="community-profile-page-title">用户主页</span>
        </div>
        {!profile ? (
          <div className="community-profile-loading">
            <Users size={22} />
            <span>正在加载用户主页…</span>
          </div>
        ) : (
          <>
            <section className="community-profile-hero">
              <div className="community-profile-main">
                <span
                  className={`community-profile-avatar ${
                    isImageAvatar(profile.avatar) ? 'has-image' : ''
                  }`}
                >
                  {isImageAvatar(profile.avatar) ? (
                    <img src={profile.avatar} alt="" />
                  ) : (
                    profile.avatar || avatarInitial(profile.displayName)
                  )}
                </span>
                <div className="community-profile-intro">
                  <h1>
                    {profile.displayName}
                    <AuthorBadges author={{ role: profile.role, official: profile.official }} />
                    {isSelfProfile && <span className="community-role-badge self">我自己</span>}
                  </h1>
                  <p className="community-profile-handle">
                    @{profile.username} · {formatWhen(profile.createdAt)} 加入
                  </p>
                  <p className="community-profile-bio">
                    {profile.bio || '这个人很懒，还没有写简介。'}
                  </p>
                </div>
                <div className="community-profile-actions">
                  {isSelfProfile ? (
                    <button className="profile-btn" type="button" onClick={onOpenProfile}>
                      编辑我的资料
                    </button>
                  ) : (
                    <>
                      <button
                        className={`profile-btn ${profile.following ? 'ghost' : 'primary'}`}
                        type="button"
                        disabled={profileFollowingBusy}
                        onClick={() => void toggleProfileFollow()}
                      >
                        {profileFollowingBusy ? '处理中…' : profile.following ? '已关注' : '+ 关注'}
                      </button>
                      {profile.following && (
                        <>
                          <button
                            className={`profile-btn ghost ${
                              profile.notifyPosts === false ? '' : 'active'
                            }`}
                            type="button"
                            disabled={profilePrefBusy}
                            title={
                              profile.notifyPosts === false
                                ? '开启 TA 的新帖提醒'
                                : '关闭 TA 的新帖提醒'
                            }
                            onClick={() =>
                              void updateProfileFollowPrefs({
                                notifyPosts: profile.notifyPosts === false
                              })
                            }
                          >
                            {profile.notifyPosts === false ? (
                              <BellOff size={14} />
                            ) : (
                              <BellRing size={14} />
                            )}
                            {profile.notifyPosts === false ? '新帖提醒关' : '新帖提醒开'}
                          </button>
                          <select
                            className="community-select community-profile-group-select"
                            value={profile.groupId ?? ''}
                            disabled={profilePrefBusy}
                            title="把 TA 放进关注分组"
                            onChange={(event) =>
                              void updateProfileFollowPrefs({
                                groupId: event.target.value || null
                              })
                            }
                          >
                            <option value="">未分组</option>
                            {followGroups.map((group) => (
                              <option value={group.id} key={group.id}>
                                {group.name}
                              </option>
                            ))}
                          </select>
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>
              <div className="community-profile-stats">
                <div>
                  <strong>{profile.stats.posts}</strong>
                  <span>发布</span>
                </div>
                <div>
                  <strong>{profile.stats.likes}</strong>
                  <span>获赞</span>
                </div>
                <div>
                  <strong>{profile.stats.favorites}</strong>
                  <span>被收藏</span>
                </div>
                <div>
                  <strong>{profile.stats.imports}</strong>
                  <span>被导入</span>
                </div>
              </div>
            </section>

            <div className="community-profile-tabs" role="tablist" aria-label="用户主页内容">
              <button
                className={profileTab === 'posts' ? 'active' : ''}
                type="button"
                role="tab"
                aria-selected={profileTab === 'posts'}
                onClick={() => chooseProfileTab('posts')}
              >
                公开帖子 <em>{authorView?.posts.length ?? 0}</em>
              </button>
              <button
                className={profileTab === 'following' ? 'active' : ''}
                type="button"
                role="tab"
                aria-selected={profileTab === 'following'}
                onClick={() => chooseProfileTab('following')}
              >
                关注 <em>{profile.followingCount}</em>
              </button>
              <button
                className={profileTab === 'followers' ? 'active' : ''}
                type="button"
                role="tab"
                aria-selected={profileTab === 'followers'}
                onClick={() => chooseProfileTab('followers')}
              >
                粉丝 <em>{profile.followersCount}</em>
              </button>
            </div>

            {profileTab === 'posts' ? (
              !authorView || authorView.posts.length === 0 ? (
                <div className="community-profile-empty">还没有公开的帖子。</div>
              ) : (
                <>
                  <div
                    className="community-feed community-profile-posts"
                    data-view={communityView}
                    data-cover-ratio={coverRatio}
                    style={
                      {
                        '--community-card-min': `${cardMinWidth}px`,
                        '--community-cover-ratio': communityCoverRatioCss(coverRatio)
                      } as CSSProperties
                    }
                  >
                    {authorView.posts.map((item) => {
                      const coverUrl = brokenCovers[item.id] ? '' : coverUrls[item.id]
                      return (
                        <div
                          className="community-card"
                          key={item.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => openPostFromProfile(item.id)}
                          onKeyDown={(event) => {
                            if (event.target !== event.currentTarget) return
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault()
                              openPostFromProfile(item.id)
                            }
                          }}
                        >
                          <div className="community-cover">
                            {coverUrl ? (
                              <img
                                src={coverUrl}
                                alt=""
                                loading="lazy"
                                onError={() =>
                                  setBrokenCovers((current) => ({
                                    ...current,
                                    [item.id]: true
                                  }))
                                }
                              />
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
                            </div>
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
                                      backFromProfile()
                                      browseTag(tag)
                                    }}
                                    onKeyDown={(event) => {
                                      if (event.key === 'Enter' || event.key === ' ') {
                                        event.preventDefault()
                                        event.stopPropagation()
                                        backFromProfile()
                                        browseTag(tag)
                                      }
                                    }}
                                  >
                                    {tag}
                                  </span>
                                ))}
                              </div>
                            )}
                            <span className="community-card-author">
                              {formatWhen(item.createdAt)}
                            </span>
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
                        </div>
                      )
                    })}
                  </div>
                  {authorView.nextBefore && (
                    <div className="community-profile-more">
                      <button
                        className="community-more"
                        type="button"
                        disabled={profileLoadingMore}
                        onClick={() => void loadMoreProfilePosts()}
                      >
                        {profileLoadingMore ? '加载中…' : '加载更多帖子'}
                      </button>
                    </div>
                  )}
                </>
              )
            ) : (
              <div className="community-connections">
                {profileConnectionsLoading ? (
                  <p className="community-profile-empty">正在加载列表…</p>
                ) : profileConnections.length === 0 ? (
                  <p className="community-profile-empty">
                    {profileTab === 'followers' ? '还没有粉丝。' : '还没有关注任何人。'}
                  </p>
                ) : (
                  <div className="community-connections-list">
                    {profileConnections.map((user) => (
                      <div
                        className="community-person-row"
                        key={user.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => void openAuthor(user.id)}
                        onKeyDown={(event) => {
                          if (event.target !== event.currentTarget) return
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            void openAuthor(user.id)
                          }
                        }}
                      >
                        <AuthorAvatar
                          author={{
                            displayName: user.displayName,
                            avatar: user.avatar
                          }}
                        />
                        <div className="community-person-copy">
                          <strong>
                            {user.displayName}
                            {user.isSelf && <em className="community-user-self">我</em>}
                            <AuthorBadges author={{ role: user.role, official: user.official }} />
                          </strong>
                          <span>
                            @{user.username} · {user.postsCount} 帖 · {user.followersCount} 粉丝
                            {user.following && groupNameOf(followGroups, user.groupId)
                              ? ` · 分组：${groupNameOf(followGroups, user.groupId)}`
                              : ''}
                            {user.bio ? ` · ${user.bio}` : ''}
                          </span>
                        </div>
                        {user.following &&
                          authorView?.user.isSelf &&
                          profileTab === 'following' && (
                            <select
                              className="community-select community-group-select"
                              value={user.groupId ?? ''}
                              disabled={profileConnectionBusy === user.id}
                              title={`设置 ${user.displayName} 的关注分组`}
                              onClick={(event) => event.stopPropagation()}
                              onChange={(event) =>
                                void assignConnectionGroup(user, event.target.value)
                              }
                            >
                              <option value="">未分组</option>
                              {followGroups.map((group) => (
                                <option value={group.id} key={group.id}>
                                  {group.name}
                                </option>
                              ))}
                            </select>
                          )}
                        {!user.isSelf && user.following && (
                          <button
                            className="community-action"
                            type="button"
                            title={user.notifyPosts === false ? '开启新帖提醒' : '关闭新帖提醒'}
                            disabled={profileConnectionBusy === user.id}
                            onClick={(event) => {
                              event.stopPropagation()
                              void toggleConnectionNotify(user)
                            }}
                          >
                            {user.notifyPosts === false ? (
                              <BellOff size={14} />
                            ) : (
                              <BellRing size={14} />
                            )}
                          </button>
                        )}
                        {!user.isSelf && (
                          <button
                            className={`community-action ${user.following ? '' : 'primary'}`}
                            type="button"
                            disabled={profileConnectionBusy === user.id}
                            onClick={(event) => {
                              event.stopPropagation()
                              void toggleConnectionFollow(user)
                            }}
                          >
                            {profileConnectionBusy === user.id
                              ? '处理中…'
                              : user.following
                                ? '已关注'
                                : '关注'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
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
              {post.status !== 'draft' && post.status !== 'scheduled' && (
                <>
                  {onOpenWiki && (
                    <button
                      className="community-action"
                      type="button"
                      title="查看关联词条；没有关联时在梗百科中按帖子标题搜索"
                      onClick={() => void openWikiForPost()}
                    >
                      <BookOpen size={15} />
                      查看词条
                    </button>
                  )}
                  <button
                    className="community-action"
                    type="button"
                    disabled={shareBusy}
                    onClick={openShareDialog}
                  >
                    <Link size={15} />
                    分享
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
                </>
              )}
              {(post.status === 'draft' || post.status === 'scheduled') &&
                post.author.id === cloudSession.user.id && (
                  <button
                    className="community-action primary"
                    type="button"
                    disabled={publishingDraft}
                    onClick={() => void publishDraft()}
                  >
                    <Send size={15} />
                    {publishingDraft
                      ? '发布中…'
                      : post.status === 'scheduled'
                        ? '立即发布'
                        : '发布草稿'}
                  </button>
                )}
              {isAdmin && post.status !== 'draft' && post.status !== 'scheduled' && (
                <button
                  className="community-action"
                  type="button"
                  disabled={cardBusyId === post.id}
                  onClick={() => void togglePin(post)}
                >
                  {post.pinned ? <PinOff size={15} /> : <Pin size={15} />}
                  {post.pinned ? '取消置顶' : '置顶'}
                </button>
              )}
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
              {isAdmin &&
                post.status !== 'pending' &&
                post.status !== 'draft' &&
                post.status !== 'scheduled' && (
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
                <label>
                  系列（可选）
                  <input
                    value={editSeries}
                    maxLength={24}
                    placeholder="例如：猫猫日常"
                    onChange={(event) => setEditSeries(event.target.value)}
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
            {(post.status === 'draft' || post.status === 'scheduled') &&
              post.author.id === cloudSession.user.id && (
                <section className="community-schedule-card">
                  <div className="community-section-head">
                    <CalendarClock size={15} />
                    <strong>定时发布</strong>
                  </div>
                  <div className="community-schedule-row">
                    <label className="profile-field">
                      <span>发布时间（本地时间）</span>
                      <input
                        className="profile-input"
                        type="datetime-local"
                        value={scheduleInput}
                        disabled={scheduleBusy}
                        onChange={(event) => setScheduleInput(event.target.value)}
                      />
                    </label>
                    <div className="community-schedule-actions">
                      <button
                        className="community-action primary"
                        type="button"
                        disabled={scheduleBusy || !scheduleInput}
                        onClick={() =>
                          void schedulePost(fromDateTimeLocal(scheduleInput) || null)
                        }
                      >
                        <CalendarClock size={14} />
                        {scheduleBusy
                          ? '保存中…'
                          : post.status === 'scheduled'
                            ? '修改定时'
                            : '定时发布'}
                      </button>
                      {post.status === 'scheduled' && (
                        <button
                          className="community-action"
                          type="button"
                          disabled={scheduleBusy}
                          onClick={() => void schedulePost(null)}
                        >
                          取消定时
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="community-settings-note">
                    到点后服务端会自动发布（若开启「新帖先审后发」则进入待审核）；也可以直接点上方「立即发布」。
                  </p>
                </section>
              )}
            <section className="community-detail-card">
              <div className="community-detail-title">
                <h1>
                  {post.title}
                  {post.pinned && (
                    <span className="community-status-badge pinned">
                      <Pin size={11} />
                      置顶
                    </span>
                  )}
                  {post.status === 'hidden' && (
                    <span className="community-status-badge">已隐藏</span>
                  )}
                  {post.status === 'pending' && (
                    <span className="community-status-badge pending">待审核</span>
                  )}
                  {post.status === 'draft' && (
                    <span className="community-status-badge draft">草稿</span>
                  )}
                  {post.status === 'scheduled' && (
                    <span className="community-status-badge scheduled">
                      定时发布
                      {post.scheduledAt ? ` · ${formatWhen(post.scheduledAt)}` : ''}
                    </span>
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
                  </button>
                  <AuthorBadges author={post.author} /> · {formatWhen(post.createdAt)} ·{' '}
                  {post.itemCount} 张 · 浏览 {post.viewCount} · 导入 {post.importCount}
                </span>
              </div>
              {post.description && <p className="community-detail-desc">{post.description}</p>}
              {post.series && (
                <div className="community-detail-meta">
                  <button
                    className="community-series-tag"
                    type="button"
                    title={`查看系列「${post.series}」`}
                    onClick={() => browseSeries(post.series!)}
                  >
                    <Layers size={12} />
                    系列 · {post.series}
                  </button>
                </div>
              )}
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

              <div
                className={`community-detail-grid ${
                  post.items.length === 0 ? 'empty' : post.items.length === 1 ? 'single' : ''
                }`}
              >
                {post.items.map((item) => {
                  const url = postImageUrls[item.id]
                  const broken = Boolean(brokenPostImages[item.id])
                  const previewable = Boolean(url) && !broken
                  return (
                    <div
                      className={`community-detail-image ${previewable ? 'previewable' : ''}`}
                      key={item.id}
                      role={previewable ? 'button' : undefined}
                      tabIndex={previewable ? 0 : undefined}
                      title={previewable ? '点击查看大图' : item.name}
                      onClick={() => {
                        if (previewable && url) setPreviewImage({ url, name: item.name })
                      }}
                      onKeyDown={(event) => {
                        if (!previewable || !url) return
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          setPreviewImage({ url, name: item.name })
                        }
                      }}
                    >
                      {previewable && url ? (
                        <>
                          <img
                            src={url}
                            alt={item.name}
                            onError={() =>
                              setBrokenPostImages((current) => ({
                                ...current,
                                [item.id]: true
                              }))
                            }
                          />
                          <span className="community-detail-zoom" aria-hidden="true">
                            <ZoomIn size={15} />
                          </span>
                        </>
                      ) : (
                        <div className="community-image-placeholder">
                          <Compass size={18} />
                        </div>
                      )}
                    </div>
                  )
                })}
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
                {comments.length > 0 && (
                  <div className="community-comment-sort" role="group" aria-label="评论排序">
                    {COMMENT_SORT_OPTIONS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        className={commentSort === option.value ? 'active' : ''}
                        onClick={() => setCommentSort(option.value)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {comments.length === 0 ? (
                <p className="community-empty-line">还没有评论，来说两句吧。</p>
              ) : (
                <div className="community-comment-list">
                  {commentThreads.roots.map((root) => {
                    const replies = commentThreads.replies.get(root.id) ?? []
                    const expanded = Boolean(expandedThreads[root.id])
                    const visibleReplies =
                      expanded || replies.length <= 3 ? replies : replies.slice(0, 2)
                    const hiddenCount = replies.length - visibleReplies.length
                    return (
                      <div className="community-comment-thread" key={root.id}>
                        {renderComment(root)}
                        {visibleReplies.map((reply) => renderComment(reply, true))}
                        {replies.length > 3 && (
                          <button
                            className="community-thread-toggle"
                            type="button"
                            onClick={() =>
                              setExpandedThreads((current) => ({
                                ...current,
                                [root.id]: !current[root.id]
                              }))
                            }
                          >
                            {expanded ? '收起回复' : `展开其余 ${hiddenCount} 条回复`}
                          </button>
                        )}
                      </div>
                    )
                  })}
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

        <ReportDialog
          open={reportOpen}
          target={reportTarget}
          reason={reportReason}
          detail={reportDetail}
          submitting={reportSubmitting}
          onReason={setReportReason}
          onDetail={setReportDetail}
          onClose={closeReport}
          onSubmit={() => void submitReport()}
        />
        {shareOpen && post && (
          <div
            className="community-modal-overlay"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setShareOpen(false)
            }}
          >
            <div className="community-modal community-share-modal">
              <div className="community-modal-head">
                <div>
                  <h2>分享帖子</h2>
                  <p>把二维码、链接或文案发给朋友，打开即可查看。</p>
                </div>
                <button
                  className="icon-button"
                  type="button"
                  title="关闭分享"
                  onClick={() => setShareOpen(false)}
                >
                  <X size={16} />
                </button>
              </div>
              <div className="community-share-body">
                <div
                  className="community-share-qr"
                  dangerouslySetInnerHTML={{ __html: shareQrSvg }}
                />
                <div className="community-share-info">
                  <strong>{post.title}</strong>
                  <span>
                    {post.author.displayName} · {post.itemCount} 张
                    {post.series ? ` · 系列：${post.series}` : ''}
                  </span>
                  <code className="community-share-url">{shareUrl}</code>
                  <div className="community-share-actions">
                    <button
                      className="profile-btn primary"
                      type="button"
                      disabled={shareBusy}
                      onClick={() => void copyShareContent('link')}
                    >
                      <Copy size={14} />
                      复制链接
                    </button>
                    <button
                      className="profile-btn"
                      type="button"
                      disabled={shareBusy}
                      onClick={() => void copyShareContent('text')}
                    >
                      <FileText size={14} />
                      复制文案
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
        <ImageLightbox image={previewImage} onClose={() => setPreviewImage(null)} />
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
            placeholder="搜帖子、标签或作者用户名 / 昵称"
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
                setUserSearchResults([])
                setUserSearchLoading(false)
                if (feedTab === 'reports' || feedTab === 'discover') {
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
          className="community-bell"
          type="button"
          title="通知中心"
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
          className={feedTab === 'official' ? 'active' : ''}
          type="button"
          onClick={() => chooseFeedTab('official')}
        >
          <BadgeCheck size={13} />
          官方预设
        </button>
        <button
          className={feedTab === 'discover' ? 'active' : ''}
          type="button"
          onClick={() => chooseFeedTab('discover')}
        >
          <Sparkles size={13} />
          发现
        </button>
        <button
          className={feedTab === 'following' ? 'active' : ''}
          type="button"
          onClick={() => chooseFeedTab('following')}
        >
          <Users size={13} />
          关注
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

      {activeQuery && feedTab !== 'reports' && (userSearchLoading || userSearchResults.length > 0) && (
        <div className="community-user-results">
          <div className="community-user-results-head">
            <Users size={14} />
            <span>匹配的用户</span>
            {userSearchLoading && <em>搜索中…</em>}
          </div>
          <div className="community-user-results-list">
            {userSearchResults.map((user) => (
              <button
                className="community-user-result"
                type="button"
                key={user.id}
                title={`查看 ${user.displayName} 的主页`}
                onClick={() => void openAuthor(user.id)}
              >
                <AuthorAvatar author={{ displayName: user.displayName, avatar: user.avatar }} />
                <span className="community-user-result-copy">
                  <strong>
                    {user.displayName}
                    {user.isSelf && <em className="community-user-self">我</em>}
                    <AuthorBadges author={{ role: user.role, official: user.official }} />
                  </strong>
                  <em>
                    @{user.username} · {user.postsCount} 帖 · {user.followersCount} 粉丝 ·{' '}
                    {user.following ? '已关注' : '未关注'}
                  </em>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {popularTags.length > 0 &&
        feedTab !== 'admin' &&
        feedTab !== 'reports' &&
        feedTab !== 'discover' && (
        <div className="community-tag-strip">
          <Tag size={14} />
          <span>热门标签</span>
          {popularTags.slice(0, 8).map((item) => (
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
          {popularTags.length > 8 && (
            <button
              className="community-tag-more"
              type="button"
              onClick={() => setTagPanelOpen(true)}
            >
              全部标签
              <em>{popularTags.length}</em>
            </button>
          )}
        </div>
      )}

      {activeTag && feedTab !== 'admin' && feedTab !== 'reports' && feedTab !== 'discover' && (
        <div className="community-active-tag">
          正在看「{activeTag}」相关帖子
          <button type="button" onClick={clearTag}>
            <X size={12} />
            清除标签
          </button>
        </div>
      )}

      {activeSeries && feedTab !== 'admin' && feedTab !== 'reports' && feedTab !== 'discover' && (
        <div className="community-active-tag">
          <Layers size={13} />
          正在看系列「{activeSeries}」相关帖子
          <button type="button" onClick={clearSeries}>
            <X size={12} />
            清除系列
          </button>
        </div>
      )}

      {feedTab === 'official' && (
        <div className="community-official-intro">
          <BadgeCheck size={15} />
          <span>
            官方预设专区：官方 / 管理员账号发布的预设与置顶内容，点卡片右上角的下载按钮可一键导入整套到本地图库。
          </span>
        </div>
      )}

      {feedTab === 'following' && (
        <div className="community-group-bar">
          <span className="community-group-bar-label">
            <Users size={13} />
            关注分组
          </span>
          <button
            className={`community-tag-chip ${activeGroup === '' ? 'active' : ''}`}
            type="button"
            onClick={() => chooseFollowGroup('')}
          >
            全部
          </button>
          {followGroups.map((group) => (
            <button
              className={`community-tag-chip ${activeGroup === group.id ? 'active' : ''}`}
              key={group.id}
              type="button"
              onClick={() => chooseFollowGroup(group.id)}
            >
              {group.name}
              <em>{group.count}</em>
            </button>
          ))}
          <button
            className="community-tag-more"
            type="button"
            onClick={() => {
              setGroupPanelOpen((open) => !open)
              void loadFollowGroups()
            }}
          >
            <SlidersHorizontal size={12} />
            管理分组
          </button>
          {groupPanelOpen && (
            <div className="community-group-panel">
              <div className="community-group-create">
                <input
                  className="profile-input"
                  value={newGroupName}
                  maxLength={16}
                  placeholder="新分组名称，如「好友」「画师」"
                  disabled={groupBusy}
                  onChange={(event) => setNewGroupName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      void submitCreateGroup()
                    }
                  }}
                />
                <button
                  className="community-action primary"
                  type="button"
                  disabled={groupBusy || !newGroupName.trim()}
                  onClick={() => void submitCreateGroup()}
                >
                  <Plus size={14} />
                  新建
                </button>
              </div>
              {followGroups.length === 0 ? (
                <p className="community-group-empty">
                  还没有分组。新建分组后，可在作者主页或「关注」列表把 TA 放进去，再点分组只看该组的新帖。
                </p>
              ) : (
                <div className="community-group-list">
                  {followGroups.map((group) => (
                    <span className="community-group-row" key={group.id}>
                      <strong>{group.name}</strong>
                      <em>{group.count} 人</em>
                      <button
                        type="button"
                        title={`删除分组「${group.name}」`}
                        disabled={groupBusy}
                        onClick={() => void removeFollowGroup(group)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {feedTab === 'mine' && (
        <div className="community-mine-status">
          {MINE_STATUS_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`community-tag-chip ${mineStatus === option.value ? 'active' : ''}`}
              onClick={() => chooseMineStatus(option.value)}
            >
              {option.label}
            </button>
          ))}
          <span className="community-mine-hint">
            草稿只有自己能看到，点开后可以继续编辑或发布
          </span>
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
          <button
            className={adminView === 'settings' ? 'active' : ''}
            type="button"
            onClick={() => setAdminView('settings')}
          >
            <SlidersHorizontal size={13} />
            社区设置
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
          {typeof adminStats.diskFreeBytes === 'number' && adminStats.diskFreeBytes > 0 && (
            <span className={adminStats.storageWarning ? 'warn' : ''}>
              磁盘余量 {formatSize(adminStats.diskFreeBytes)}
              {adminStats.storageWarning ? ' · 偏低' : ''}
            </span>
          )}
        </div>
      )}

      {showFeedControls && (
        <div className="community-feed-toolbar">
          <div className="community-feed-toolbar-left">
            <button
              className={`community-filter-btn ${activeTag ? 'active' : ''}`}
              type="button"
              onClick={() => setTagPanelOpen((open) => !open)}
              aria-expanded={tagPanelOpen}
            >
              <Filter size={13} />
              {activeTag ? `标签：${activeTag}` : '标签筛选'}
              <ChevronDown size={12} />
            </button>
            <button
              className={`community-filter-btn ${hasAuthorTimeFilter ? 'active' : ''}`}
              type="button"
              onClick={() => setFilterPanelOpen((open) => !open)}
              aria-expanded={filterPanelOpen}
            >
              <CalendarRange size={13} />
              {hasAuthorTimeFilter ? '作者 / 时间已筛选' : '作者 / 时间'}
              <ChevronDown size={12} />
            </button>
            {(activeTag || activeQuery || hasAuthorTimeFilter) && (
              <button className="community-filter-clear" type="button" onClick={clearAllFilters}>
                <X size={12} />
                清除筛选
              </button>
            )}
            <span className="community-feed-count">已加载 {feed.length} 条</span>
            {hasAuthorTimeFilter && (
              <span className="community-active-filters">
                {authorFilter.trim() && (
                  <button
                    type="button"
                    title="清除作者筛选"
                    onClick={() => {
                      setAuthorFilter('')
                      void loadFeed(true, activeQuery, feedTab, adminStatus, activeTag, {
                        author: ''
                      })
                    }}
                  >
                    作者：{authorFilter.trim()}
                  </button>
                )}
                {(fromDate || toDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setFromDate('')
                      setToDate('')
                      void loadFeed(true, activeQuery, feedTab, adminStatus, activeTag, {
                        from: 0,
                        to: 0
                      })
                    }}
                    title="清除时间范围"
                  >
                    <Clock size={11} />
                    {formatDateRange(
                      parseDateBoundary(fromDate),
                      parseDateBoundary(toDate, true)
                    )}
                  </button>
                )}
              </span>
            )}
          </div>
          <div className="community-feed-toolbar-right">
            {communityView !== 'list' && (
              <label className="community-ratio-control" title="自定义卡片封面比例">
                <span>封面</span>
                <select
                  className="community-select"
                  value={coverRatio}
                  onChange={(event) =>
                    chooseCommunityCoverRatio(event.target.value as CommunityCoverRatio)
                  }
                  aria-label="封面比例"
                >
                  {COMMUNITY_COVER_RATIO_OPTIONS.map((option) => (
                    <option value={option.value} key={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {communityView === 'grid' && (
              <label className="community-size-control" title="拖动调整卡片大小">
                <SlidersHorizontal size={13} />
                <input
                  type="range"
                  min={COMMUNITY_CARD_SIZE_MIN}
                  max={COMMUNITY_CARD_SIZE_MAX}
                  step={20}
                  value={cardMinWidth}
                  onChange={(event) => chooseCommunityCardSize(Number(event.target.value))}
                  aria-label="社区卡片大小"
                />
              </label>
            )}
            <div className="community-view-toggle" role="group" aria-label="社区视图切换">
              <button
                type="button"
                className={communityView === 'grid' ? 'active' : ''}
                title="网格视图"
                onClick={() => chooseCommunityView('grid')}
              >
                <LayoutGrid size={14} />
              </button>
              <button
                type="button"
                className={communityView === 'list' ? 'active' : ''}
                title="列表视图"
                onClick={() => chooseCommunityView('list')}
              >
                <List size={14} />
              </button>
              <button
                type="button"
                className={communityView === 'tile' ? 'active' : ''}
                title="平铺视图（横向长条）"
                onClick={() => chooseCommunityView('tile')}
              >
                <Rows3 size={14} />
              </button>
            </div>
          </div>
        </div>
      )}

      {showFeedControls && filterPanelOpen && (
        <div className="community-adv-filter">
          <div className="community-adv-filter-row">
            <label className="profile-field">
              <span>作者</span>
              <input
                className="profile-input"
                value={authorFilter}
                placeholder="用户名或昵称"
                onChange={(event) => setAuthorFilter(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    applyFeedFilters()
                  }
                }}
              />
            </label>
            <div className="profile-field">
              <span>发布时间</span>
              <div className="community-quick-ranges">
                {[
                  { days: 0, label: '不限' },
                  { days: 1, label: '近 24 小时' },
                  { days: 7, label: '近 7 天' },
                  { days: 30, label: '近 30 天' }
                ].map((item) => (
                  <button
                    key={item.days}
                    type="button"
                    className="community-filter-btn"
                    onClick={() => applyQuickRange(item.days)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="community-adv-filter-row">
            <label className="profile-field">
              <span>系列</span>
              <input
                className="profile-input"
                value={activeSeries}
                maxLength={24}
                placeholder="系列名称（可选）"
                onChange={(event) => setActiveSeries(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    applyFeedFilters()
                  }
                }}
              />
            </label>
            <label className="profile-field">
              <span>从日期</span>
              <input
                className="profile-input"
                type="date"
                value={fromDate}
                onChange={(event) => setFromDate(event.target.value)}
              />
            </label>
            <label className="profile-field">
              <span>到日期</span>
              <input
                className="profile-input"
                type="date"
                value={toDate}
                onChange={(event) => setToDate(event.target.value)}
              />
            </label>
            <div className="community-adv-filter-actions">
              <button className="community-action" type="button" onClick={clearAuthorTimeFilters}>
                重置
              </button>
              <button
                className="community-action primary"
                type="button"
                onClick={applyFeedFilters}
              >
                应用筛选
              </button>
            </div>
          </div>
          <p className="community-settings-note">
            作者按用户名或昵称匹配；日期包含起止当天。筛选会同时作用于关键词、标签和关注分组。
          </p>
        </div>
      )}

      {showFeedControls && tagPanelOpen && (
        <div className="community-tag-panel">
          <div className="community-search community-tag-search">
            <Search size={13} />
            <input
              value={tagSearch}
              onChange={(event) => setTagSearch(event.target.value)}
              placeholder="搜索标签…"
              aria-label="搜索社区标签"
            />
            {tagSearch && (
              <button
                className="community-search-clear"
                type="button"
                title="清除标签搜索"
                onClick={() => setTagSearch('')}
              >
                <X size={12} />
              </button>
            )}
          </div>
          <div className="community-tag-panel-list">
            {filteredPopularTags.length === 0 ? (
              <span className="community-tag-panel-empty">没有匹配的标签</span>
            ) : (
              filteredPopularTags.map((item) => (
                <button
                  className={`community-tag-chip ${activeTag === item.tag ? 'active' : ''}`}
                  type="button"
                  key={item.tag}
                  onClick={() => browseTag(item.tag)}
                >
                  {item.tag}
                  <em>{item.count}</em>
                </button>
              ))
            )}
          </div>
          <div className="community-tag-panel-foot">
            {activeTag && (
              <button type="button" onClick={clearTag}>
                清除标签筛选
              </button>
            )}
            <button type="button" onClick={() => setTagPanelOpen(false)}>
              收起
            </button>
          </div>
        </div>
      )}

      {feedTab === 'admin' && adminView === 'overview' && feed.length > 0 && (
        <div className="community-admin-bulk">
          <button
            className={`community-bulk-check ${adminAllSelected ? 'checked' : ''}`}
            type="button"
            onClick={toggleAdminSelectAll}
            disabled={adminBulkBusy}
          >
            {adminAllSelected ? <CheckSquare size={14} /> : <Square size={14} />}
            全选当前列表（{feed.length}）
          </button>
          <span className="community-bulk-count">
            已选 {selectedAdminIds.length} 条 · 单次接口上限 1000，超出自动分批
          </span>
          <div className="community-bulk-actions">
            <button
              className="community-action"
              type="button"
              disabled={adminBulkBusy || selectedAdminIds.length === 0}
              onClick={() => void runAdminBulk('published')}
            >
              <Eye size={14} />
              批量公开
            </button>
            <button
              className="community-action"
              type="button"
              disabled={adminBulkBusy || selectedAdminIds.length === 0}
              onClick={() => void runAdminBulk('hidden')}
            >
              <EyeOff size={14} />
              批量隐藏
            </button>
            <button
              className={`community-action danger ${adminBulkConfirmDelete ? 'confirm' : ''}`}
              type="button"
              disabled={adminBulkBusy || selectedAdminIds.length === 0}
              onClick={() => void runAdminBulk('delete')}
            >
              <Trash2 size={14} />
              {adminBulkConfirmDelete
                ? `确认删除 ${selectedAdminIds.length} 条`
                : '批量删除'}
            </button>
          </div>
        </div>
      )}

      {feedNotice &&
        (feedTab === 'latest' || feedTab === 'popular' || feedTab === 'following') && (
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

      {feedTab === 'discover' ? (
        discoverLoading && !discover ? (
          <div className="hint">正在加载社区发现…</div>
        ) : !discover ? (
          <div className="community-empty">
            <div className="empty-mark">
              <Sparkles size={24} />
            </div>
            <h2>社区发现暂时不可用</h2>
            <button className="community-action" type="button" onClick={() => void loadDiscover()}>
              重新加载
            </button>
          </div>
        ) : (
          <div className="community-discover">
            <section className="community-discover-card">
              <div className="community-section-head">
                <Tag size={15} />
                <strong>按标签聚合</strong>
              </div>
              {discover.tags.length === 0 ? (
                <p className="community-empty-line">还没有带标签的公开帖子。</p>
              ) : (
                <div className="community-discover-chips">
                  {discover.tags.map((item) => (
                    <button
                      className={`community-tag-chip ${activeTag === item.tag ? 'active' : ''}`}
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
            </section>
            <section className="community-discover-card">
              <div className="community-section-head">
                <Layers size={15} />
                <strong>按系列聚合</strong>
              </div>
              {discover.series.length === 0 ? (
                <p className="community-empty-line">
                  还没有设置系列；发布或编辑帖子时可以填「系列」，之后会聚合到这里。
                </p>
              ) : (
                <div className="community-discover-chips">
                  {discover.series.map((item) => (
                    <button
                      className={`community-tag-chip ${activeSeries === item.series ? 'active' : ''}`}
                      key={item.series}
                      type="button"
                      onClick={() => browseSeries(item.series)}
                    >
                      {item.series}
                      <em>{item.count}</em>
                    </button>
                  ))}
                </div>
              )}
            </section>
            <section className="community-discover-card">
              <div className="community-section-head">
                <Users size={15} />
                <strong>活跃作者</strong>
              </div>
              {discover.authors.length === 0 ? (
                <p className="community-empty-line">还没有发布公开帖的作者。</p>
              ) : (
                <div className="community-discover-author-list">
                  {discover.authors.map((author) => (
                    <button
                      className="community-discover-author"
                      type="button"
                      key={author.id}
                      onClick={() => void openAuthor(author.id)}
                    >
                      <AuthorAvatar
                        author={{ displayName: author.displayName, avatar: author.avatar }}
                      />
                      <span className="community-discover-author-copy">
                        <strong>
                          {author.displayName}
                          <AuthorBadges
                            author={{ role: author.role, official: author.official }}
                          />
                        </strong>
                        <em>
                          @{author.username} · {author.postsCount} 帖 · {author.likes} 赞 ·{' '}
                          {author.followersCount} 粉丝
                        </em>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>
        )
      ) : feedTab === 'reports' ? (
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
                      {user.official && (
                        <span className="community-official-badge">
                          <BadgeCheck size={11} />
                          官方
                        </span>
                      )}
                      {user.disabled && <span className="community-user-disabled">已停用</span>}
                    </strong>
                    <span>
                      @{user.username} · {user.assetCount} 张表情 · {user.postCount} 条帖子 · 最近活跃{' '}
                      {user.lastSeenAt ? formatWhen(user.lastSeenAt) : '—'}
                    </span>
                    <span className="community-user-quota">
                      云端配额{' '}
                      {user.quotaBytes && user.quotaBytes > 0
                        ? formatSize(user.quotaBytes)
                        : `默认（${formatSize(adminSettings.defaultQuotaBytes)}）`}{' '}
                      · 已用 {formatSize(user.usedBytes ?? 0)}
                    </span>
                  </div>
                  {!user.isSelf && (
                    <div className="community-user-actions">
                      <button
                        className={`community-action ${user.official ? '' : 'primary'}`}
                        type="button"
                        disabled={adminUserBusy === user.id}
                        onClick={() => void toggleUserOfficial(user)}
                      >
                        {user.official ? '取消官方' : '设为官方'}
                      </button>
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
                          setQuotaEditFor(quotaEditFor === user.id ? null : user.id)
                          setQuotaEditValue(
                            user.quotaBytes && user.quotaBytes > 0
                              ? String(Math.round((user.quotaBytes / (1024 * 1024)) * 100) / 100)
                              : ''
                          )
                        }}
                      >
                        修改配额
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
                  {quotaEditFor === user.id && (
                    <form
                      className="community-user-reset"
                      onSubmit={(event) => {
                        event.preventDefault()
                        void submitUserQuota(user)
                      }}
                    >
                      <input
                        className="profile-input"
                        type="number"
                        min={0}
                        step={1}
                        value={quotaEditValue}
                        onChange={(event) => setQuotaEditValue(event.target.value)}
                        placeholder="配额 MB（留空或 0 = 使用默认）"
                        aria-label="用户云端配额（MB）"
                      />
                      <button
                        className="community-action primary"
                        type="submit"
                        disabled={adminUserBusy === user.id}
                      >
                        {adminUserBusy === user.id ? '保存中…' : '保存配额'}
                      </button>
                      <button
                        className="community-action"
                        type="button"
                        onClick={() => {
                          setQuotaEditFor(null)
                          setQuotaEditValue('')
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
      ) : feedTab === 'admin' && adminView === 'settings' ? (
        <div className="community-admin-settings">
          <section className="community-settings-card">
            <div className="community-settings-head">
              <h3>内容审核</h3>
              <span>新帖发布后直接公开，或进入待审核列表等待管理员处理</span>
            </div>
            <label className="community-settings-check">
              <input
                type="checkbox"
                checked={adminSettings.postReview}
                disabled={adminSettingsBusy}
                onChange={(event) =>
                  setAdminSettings((current) => ({ ...current, postReview: event.target.checked }))
                }
              />
              新帖先审后发
            </label>
          </section>

          <section className="community-settings-card">
            <div className="community-settings-head">
              <h3>注册治理</h3>
              <span>保存后持久化到服务端 app_settings，优先级高于环境变量默认值</span>
            </div>
            <label className="community-settings-check">
              <input
                type="checkbox"
                checked={adminSettings.registrationOpen}
                disabled={adminSettingsBusy}
                onChange={(event) =>
                  setAdminSettings((current) => ({
                    ...current,
                    registrationOpen: event.target.checked
                  }))
                }
              />
              开放注册
            </label>
            <label className="profile-field">
              <span>邀请码（留空表示不需要邀请码）</span>
              <input
                className="profile-input"
                value={adminSettings.registrationInvite}
                maxLength={80}
                disabled={adminSettingsBusy}
                onChange={(event) =>
                  setAdminSettings((current) => ({
                    ...current,
                    registrationInvite: event.target.value
                  }))
                }
                placeholder="例如 happy-2026"
              />
            </label>
            <div className="community-settings-grid">
              <label className="profile-field">
                <span>注册人数上限（0 = 不限）</span>
                <input
                  className="profile-input"
                  type="number"
                  min={0}
                  max={1000000}
                  value={adminSettings.registrationLimit}
                  disabled={adminSettingsBusy}
                  onChange={(event) =>
                    setAdminSettings((current) => ({
                      ...current,
                      registrationLimit: Math.max(0, Math.floor(Number(event.target.value) || 0))
                    }))
                  }
                />
              </label>
              <label className="profile-field">
                <span>
                  新用户默认配额（MB，0 = 沿用全局默认{' '}
                  {formatSize(adminSettings.defaultQuotaBytes)}）
                </span>
                <input
                  className="profile-input"
                  type="number"
                  min={0}
                  step={1}
                  value={
                    adminSettings.newUserQuotaBytes > 0
                      ? Math.round((adminSettings.newUserQuotaBytes / (1024 * 1024)) * 100) / 100
                      : 0
                  }
                  disabled={adminSettingsBusy}
                  onChange={(event) =>
                    setAdminSettings((current) => ({
                      ...current,
                      newUserQuotaBytes: Math.max(
                        0,
                        Math.round((Number(event.target.value) || 0) * 1024 * 1024)
                      )
                    }))
                  }
                />
              </label>
            </div>
            <p className="community-settings-note">
              全局默认配额由服务端 `STORAGE_QUOTA_BYTES` 控制（当前{' '}
              {formatSize(adminSettings.defaultQuotaBytes)}）；已注册用户可在「用户管理」里单独调整。
              注册请求会依次校验关闭、邀请码和人数上限。
            </p>
          </section>

          <div className="community-settings-actions">
            <button
              className="community-action primary"
              type="button"
              disabled={adminSettingsBusy}
              onClick={() => void saveAdminSettings()}
            >
              {adminSettingsBusy ? '保存中…' : '保存设置'}
            </button>
            <button
              className="community-action"
              type="button"
              disabled={adminSettingsBusy}
              onClick={() => void loadAdminSettings()}
            >
              重新读取
            </button>
          </div>
        </div>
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
            {hasAuthorTimeFilter
              ? '当前筛选下没有帖子'
              : feedTab === 'mine' && mineStatus === 'draft'
                ? '还没有草稿'
                : activeTag
                  ? '这个标签下还没有帖子'
                  : activeQuery
                    ? '没有找到相关帖子'
                    : feedTab === 'following'
                      ? activeGroup
                        ? '这个分组里还没有新帖子'
                        : '关注的人还没有发布帖子'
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
            {hasAuthorTimeFilter
              ? '换个作者或时间范围，或者点上面的「清除筛选」看看全部内容。'
              : feedTab === 'mine' && mineStatus === 'draft'
                ? '在发布窗口底部点「存草稿」，就能先把内容保存在这里。'
                : activeTag
                  ? '换个标签，或者点上面的「清除标签」看看其他内容。'
                  : activeQuery
                    ? '换个关键词，或者清除搜索再试。'
                    : feedTab === 'following'
                      ? '去社区看看，搜索或点开喜欢的作者主页点「关注」，之后这里会显示他们的新帖子。'
                      : feedTab === 'favorites'
                        ? '在帖子详情点收藏，之后就能在这里快速找到。'
                        : feedTab === 'mine'
                          ? '点右上角「发布内容」，可以发布一个合集、一张或多张表情，也可以先存为草稿。'
                          : feedTab === 'admin'
                            ? '这里会列出全部帖子（包括已隐藏的），可以编辑、隐藏或删除。'
                            : '在「图库」里整理一个合集或选中一张表情，然后点右上角「发布内容」分享出来。'}
          </p>
        </div>
      ) : (
        <>
          <div
            className="community-feed"
            data-view={communityView}
            data-cover-ratio={coverRatio}
            style={
              {
                '--community-card-min': `${cardMinWidth}px`,
                '--community-cover-ratio': communityCoverRatioCss(coverRatio)
              } as CSSProperties
            }
          >
            {feed.map((item) => {
              const selectable = feedTab === 'admin' && adminView === 'overview'
              const selected = selectable && selectedAdminIds.includes(item.id)
              const canManage = isAdmin || item.author.id === cloudSession.user.id
              const canImportQuick =
                feedTab === 'official' ||
                Boolean(item.pinned) ||
                Boolean(item.author.official) ||
                item.author.role === 'admin'
              const coverUrl = brokenCovers[item.id] ? '' : coverUrls[item.id]
              return (
                <div
                  className={`community-card ${selected ? 'selected' : ''}`}
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => void openPost(item.id)}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      void openPost(item.id)
                    }
                  }}
                >
                  {selectable && (
                    <span
                      className="community-card-select"
                      onClick={(event) => event.stopPropagation()}
                      onKeyDown={(event) => event.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={selectedAdminIds.includes(item.id)}
                        onChange={() => toggleAdminSelect(item.id)}
                        aria-label={`选择帖子 ${item.title}`}
                      />
                    </span>
                  )}
                  <div className="community-cover">
                    {coverUrl ? (
                      <img
                        src={coverUrl}
                        alt=""
                        loading="lazy"
                        onError={() =>
                          setBrokenCovers((current) => ({ ...current, [item.id]: true }))
                        }
                      />
                    ) : (
                      <div className="community-image-placeholder">
                        <Compass size={22} />
                      </div>
                    )}
                    <span className="community-count">{item.itemCount} 张</span>
                    {(canManage || canImportQuick) && (
                      <div
                        className="community-card-quick"
                        onClick={(event) => event.stopPropagation()}
                        onKeyDown={(event) => event.stopPropagation()}
                      >
                        {canImportQuick && (
                          <button
                            type="button"
                            title="一键导入整套到我的图库"
                            disabled={cardImportId === item.id}
                            onClick={() => void importPostFromCard(item)}
                          >
                            <Download size={14} />
                          </button>
                        )}
                        {isAdmin && item.status === 'pending' && (
                          <button
                            type="button"
                            title="通过审核"
                            disabled={cardBusyId === item.id}
                            onClick={() => void setPostStatusFromCard(item, 'published')}
                          >
                            <Check size={14} />
                          </button>
                        )}
                        {isAdmin &&
                          item.status !== 'draft' &&
                          item.status !== 'scheduled' && (
                            <button
                              type="button"
                              title={item.pinned ? '取消置顶' : '置顶帖子'}
                              disabled={cardBusyId === item.id}
                              onClick={() => void togglePin(item)}
                            >
                              {item.pinned ? <PinOff size={14} /> : <Pin size={14} />}
                            </button>
                          )}
                        {isAdmin &&
                          item.status !== 'draft' &&
                          item.status !== 'scheduled' && (
                            <button
                              type="button"
                              title={item.status === 'hidden' ? '恢复公开' : '隐藏帖子'}
                              disabled={cardBusyId === item.id}
                              onClick={() =>
                                void setPostStatusFromCard(
                                  item,
                                  item.status === 'hidden' ? 'published' : 'hidden'
                                )
                              }
                            >
                              {item.status === 'hidden' ? (
                                <Eye size={14} />
                              ) : (
                                <EyeOff size={14} />
                              )}
                            </button>
                          )}
                        {canManage && (
                          <button
                            type="button"
                            className={cardDeleteConfirm === item.id ? 'confirm' : ''}
                            title={
                              cardDeleteConfirm === item.id ? '再点一次确认删除' : '删除帖子'
                            }
                            disabled={cardBusyId === item.id}
                            onClick={() => void removePostFromCard(item)}
                          >
                            <Trash2 size={14} />
                            {cardDeleteConfirm === item.id && <span>确认</span>}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="community-card-body">
                    <div className="community-card-title">
                      <strong>{item.title}</strong>
                      {item.pinned && (
                        <span className="community-status-badge pinned">
                          <Pin size={11} />
                          置顶
                        </span>
                      )}
                      {item.status === 'hidden' && (
                        <span className="community-status-badge">已隐藏</span>
                      )}
                      {item.status === 'pending' && (
                        <span className="community-status-badge pending">待审核</span>
                      )}
                      {item.status === 'draft' && (
                        <span className="community-status-badge draft">草稿</span>
                      )}
                      {item.status === 'scheduled' && (
                        <span className="community-status-badge scheduled">定时发布</span>
                      )}
                    </div>
                    {item.description && (
                      <p className="community-card-desc">{item.description}</p>
                    )}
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
                      {item.author.displayName}
                      <AuthorBadges
                        author={{ role: item.author.role, official: item.author.official }}
                      />
                      · {formatWhen(item.createdAt)}
                    </span>
                    {item.series && (
                      <button
                        className="community-series-tag"
                        type="button"
                        title={`查看系列「${item.series}」`}
                        onClick={(event) => {
                          event.stopPropagation()
                          browseSeries(item.series!)
                        }}
                      >
                        <Layers size={11} />
                        系列 · {item.series}
                      </button>
                    )}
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
                </div>
              )
            })}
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


      {publishOpen && (
        <div
          className="community-modal-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPublishOpen(false)
          }}
        >
          <div className="community-modal community-publish-modal">
            <div className="community-modal-head">
              <div>
                <h2>发布内容到社区</h2>
                <p>发布的是当前快照，之后的修改不会自动更新到帖子；也可以先存草稿，在「我的发布」里继续发布。</p>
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
                <CommunityAssetPicker
                  assets={assets}
                  selectedHashes={publishAssetHashes}
                  maxSelect={PUBLISH_ASSET_LIMIT}
                  onToggle={togglePublishAsset}
                  onRemove={removePublishAsset}
                  onClear={() => setPublishAssetHashes([])}
                />
                <p className="community-asset-note">
                  已选 {selectedAssetCount} / {PUBLISH_ASSET_LIMIT} 张。单张发布会导入为未分类图片；多张会按标题建成合集。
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
                <div className="community-publish-grid">
                  <label className="profile-field">
                    <span>系列（可选）</span>
                    <input
                      className="profile-input"
                      value={publishSeries}
                      onChange={(event) => setPublishSeries(event.target.value)}
                      maxLength={24}
                      placeholder="例如：猫猫日常"
                    />
                  </label>
                  <label className="profile-field">
                    <span>定时发布（可选）</span>
                    <input
                      className="profile-input"
                      type="datetime-local"
                      value={publishScheduleAt}
                      onChange={(event) => setPublishScheduleAt(event.target.value)}
                    />
                  </label>
                </div>
                <p className="community-asset-note">
                  定时发布到点后自动公开（开启先审后发则进入待审核）；不填则立即发布，也可以先存草稿稍后在详情里定时。
                </p>

                <div className="community-modal-actions">
                  <button
                    className="profile-btn ghost"
                    type="button"
                    onClick={() => setPublishOpen(false)}
                  >
                    取消
                  </button>
                  <button
                    className="profile-btn"
                    type="button"
                    disabled={publishing}
                    onClick={() => void submitPublish(true)}
                  >
                    <Save size={14} />
                    存草稿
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

      <ReportDialog
        open={reportOpen}
        target={reportTarget}
        reason={reportReason}
        detail={reportDetail}
        submitting={reportSubmitting}
        onReason={setReportReason}
        onDetail={setReportDetail}
        onClose={closeReport}
        onSubmit={() => void submitReport()}
      />
      <ImageLightbox image={previewImage} onClose={() => setPreviewImage(null)} />
    </div>
  )
}
