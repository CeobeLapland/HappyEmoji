import { randomUUID } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import type { FastifyInstance } from 'fastify'
import { config } from '../config.js'
import { db, type PostItemRow } from '../db.js'
import {
  escapeHtml,
  getPost,
  getPostItems,
  guestCommentSchema,
  mimeForFormat,
  notifyUser,
  parseStringArray,
  parseZod,
  postAuthor,
  publicComments,
  sendError
} from '../helpers.js'
import { allowRequest } from '../rateLimit.js'

export function registerShareRoutes(app: FastifyInstance): void {
  app.get('/share/:id/comments', async (request, reply) => {
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post || post.status !== 'published') {
      return sendError(reply, 404, 'SHARE_NOT_FOUND', '分享不存在或已隐藏')
    }
    reply.header('Cache-Control', 'no-store')
    return { ok: true, items: publicComments(post.id) }
  })

  app.post('/share/:id/comments', async (request, reply) => {
    const post = getPost(String((request.params as { id?: string }).id ?? ''))
    if (!post || post.status !== 'published') {
      return sendError(reply, 404, 'SHARE_NOT_FOUND', '分享不存在或已隐藏')
    }
    const body = parseZod(guestCommentSchema, request.body, reply)
    if (!body) return
    if (!allowRequest(`guest-comment:${request.ip}`, 20, 10 * 60 * 1000)) {
      return sendError(reply, 429, 'RATE_LIMITED', '评论太频繁，请稍后再试')
    }

    const id = randomUUID()
    const now = Date.now()
    db.prepare(
      `INSERT INTO comments (id, post_id, user_id, author_name, content, status, created_at)
       VALUES (?, ?, '', ?, ?, 'visible', ?)`
    ).run(id, post.id, body.name, body.content, now)
    db.prepare('UPDATE posts SET comment_count = comment_count + 1 WHERE id = ?').run(post.id)

    const preview = body.content.length > 60 ? `${body.content.slice(0, 60)}…` : body.content
    notifyUser({
      userId: post.user_id,
      type: 'comment',
      actorName: body.name,
      postId: post.id,
      commentId: id,
      text: `${body.name} 在你的分享页评论了《${post.title}》：${preview}`
    })

    return {
      ok: true,
      comment: { id, content: body.content, createdAt: now, authorName: body.name }
    }
  })

  app.get('/share/:id', async (request, reply) => {
    const postId = String((request.params as { id?: string }).id ?? '')
    const post = getPost(postId)
    if (!post || post.status !== 'published') {
      reply.header('Content-Type', 'text/html; charset=utf-8')
      return reply
        .code(404)
        .send(
          '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>分享不存在</title><body style="font-family:system-ui,sans-serif;padding:48px;text-align:center;color:#c45c4a"><h1>分享不存在或已隐藏</h1></body></html>'
        )
    }

    const items = getPostItems(post.id).filter((item) => existsSync(item.blob_path))
    const author = postAuthor(post)
    const tags = parseStringArray(post.tags)
    const base = `${request.protocol}://${request.headers.host ?? ''}`
    const imageBase = config.cdnBaseUrl || base
    // 版本参数：帖子编辑 / 隐藏恢复后 updated_at 变化，图片与 OG 链接随之更新，起到 CDN 缓存刷新的效果
    const version = Number(post.updated_at) || Number(post.created_at)
    const first = items[0]
    const imageUrl = first
      ? `${imageBase}/share/${post.id}/image/${first.id}?v=${version}`
      : ''
    const pageUrl = `${base}/share/${post.id}`
    const date = new Date(Number(post.created_at)).toLocaleString('zh-CN')
    const figures = items
      .map(
        (item) =>
          `<figure><img src="${imageBase}/share/${post.id}/image/${item.id}?v=${version}" alt="${escapeHtml(
            item.name
          )}" loading="lazy" /></figure>`
      )
      .join('')
    const tagHtml = tags.map((tag) => `<span>${escapeHtml(tag)}</span>`).join('')
    const comments = publicComments(post.id)
    const commentHtml = comments.length
      ? comments
          .map(
            (comment) =>
              `<div class="comment"><div class="comment-meta"><strong>${escapeHtml(
                comment.authorName
              )}</strong><span>${escapeHtml(
                new Date(comment.createdAt).toLocaleString('zh-CN')
              )}</span></div><p>${
                comment.replyToName
                  ? `<span class="reply-to">回复 @${escapeHtml(comment.replyToName)}</span>`
                  : ''
              }${escapeHtml(comment.content)}</p></div>`
          )
          .join('')
      : '<p class="comment-empty">还没有评论，来抢沙发。</p>'

    reply.header('Cache-Control', 'no-store')
    reply.header('Content-Type', 'text/html; charset=utf-8')
    return reply.send(`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(post.title)} · HappyEmoji</title>
<link rel="canonical" href="${escapeHtml(pageUrl)}" />
<meta name="description" content="${escapeHtml(post.description || '来自 HappyEmoji 社区的表情分享')}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="HappyEmoji" />
<meta property="og:url" content="${escapeHtml(pageUrl)}" />
<meta property="og:title" content="${escapeHtml(post.title)}" />
<meta property="og:description" content="${escapeHtml(post.description || '来自 HappyEmoji 社区的表情分享')}" />
${imageUrl ? `<meta property="og:image" content="${escapeHtml(imageUrl)}" />` : ''}
<meta name="twitter:card" content="${imageUrl ? 'summary_large_image' : 'summary'}" />
<meta name="twitter:title" content="${escapeHtml(post.title)}" />
<meta name="twitter:description" content="${escapeHtml(post.description || '来自 HappyEmoji 社区的表情分享')}" />
${imageUrl ? `<meta name="twitter:image" content="${escapeHtml(imageUrl)}" />` : ''}
<style>
  :root { color-scheme: light; }
  body { margin: 0; padding: 32px 16px 56px; background: #f7f4ee; color: #2f2a24; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 880px; margin: 0 auto; }
  .brand { color: #c45c4a; font-size: 12px; letter-spacing: .18em; font-weight: 700; margin-bottom: 14px; }
  h1 { font-size: 28px; line-height: 1.3; margin: 0 0 8px; }
  .meta { color: #8d8578; font-size: 13px; margin-bottom: 14px; }
  .desc { color: #5b544a; line-height: 1.65; margin: 0 0 16px; white-space: pre-wrap; }
  .tags { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 22px; }
  .tags span { padding: 3px 9px; border: 1px solid #e3dccf; border-radius: 999px; background: #fffdf8; font-size: 12px; color: #6b6355; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 12px; }
  figure { margin: 0; padding: 10px; border: 1px solid #e3dccf; border-radius: 12px; background: #fffdf8; display: flex; align-items: center; justify-content: center; min-height: 160px; }
  img { max-width: 100%; max-height: 360px; object-fit: contain; }
  .comments { margin-top: 30px; padding-top: 20px; border-top: 1px solid #e3dccf; }
  .comments h2 { margin: 0 0 12px; font-size: 16px; }
  .comments h2 span { color: #a39c8f; font-weight: 400; font-size: 13px; }
  .comment { padding: 10px 0; border-bottom: 1px dashed #e7dfd2; }
  .comment-meta { display: flex; justify-content: space-between; gap: 10px; margin-bottom: 4px; color: #8d8578; font-size: 12px; }
  .comment-meta strong { color: #5b544a; }
  .comment p { margin: 0; line-height: 1.6; font-size: 13.5px; white-space: pre-wrap; word-break: break-word; }
  .reply-to { color: #c45c4a; margin-right: 4px; }
  .comment-empty { color: #a39c8f; font-size: 13px; }
  .comment-form { display: grid; gap: 8px; margin-top: 16px; }
  .comment-form input, .comment-form textarea { width: 100%; padding: 9px 11px; border: 1px solid #e3dccf; border-radius: 9px; background: #fffdf8; color: #2f2a24; font: inherit; }
  .comment-form textarea { min-height: 76px; resize: vertical; }
  .comment-form button { justify-self: start; padding: 8px 18px; border: 0; border-radius: 9px; background: #c45c4a; color: #fff; font: inherit; font-size: 13px; cursor: pointer; }
  .comment-form button:disabled { opacity: .6; cursor: default; }
  #comment-status { min-height: 16px; margin: 0; color: #a06c10; font-size: 12px; }
  footer { margin-top: 28px; color: #a39c8f; font-size: 12px; }
</style>
</head>
<body>
<main>
  <div class="brand">HAPPYEMOJI COMMUNITY</div>
  <h1>${escapeHtml(post.title)}</h1>
  <div class="meta">${escapeHtml(author.displayName)} · ${escapeHtml(date)} · ${items.length} 张</div>
  ${post.description ? `<p class="desc">${escapeHtml(post.description)}</p>` : ''}
  <div class="tags">${tagHtml}</div>
  <div class="grid">${figures}</div>
  <section class="comments">
    <h2>评论 <span>${comments.length}</span></h2>
    <div id="comment-list">${commentHtml}</div>
    <form class="comment-form" id="comment-form">
      <input id="comment-name" maxlength="20" placeholder="你的昵称" autocomplete="off" />
      <textarea id="comment-content" maxlength="500" placeholder="说点什么…"></textarea>
      <button type="submit" id="comment-submit">发表评论</button>
      <p id="comment-status"></p>
    </form>
  </section>
  <footer>这条分享来自 HappyEmoji 社区；链接公开可访问，隐藏帖子会自动失效。</footer>
</main>
<script>
(function () {
  var form = document.getElementById('comment-form')
  var nameInput = document.getElementById('comment-name')
  var contentInput = document.getElementById('comment-content')
  var status = document.getElementById('comment-status')
  var submit = document.getElementById('comment-submit')
  try { nameInput.value = localStorage.getItem('happyemoji-comment-name') || '' } catch (error) {}
  form.addEventListener('submit', function (event) {
    event.preventDefault()
    var name = nameInput.value.trim()
    var content = contentInput.value.trim()
    if (!name || !content) {
      status.textContent = '昵称和评论都不能为空'
      return
    }
    submit.disabled = true
    status.textContent = '发送中…'
    fetch(location.pathname.replace(/\\/+$/, '') + '/comments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name, content: content })
    }).then(function (response) {
      return response.json().catch(function () { return {} }).then(function (payload) {
        if (!response.ok || !payload.ok) throw new Error(payload.error || '发送失败')
        try { localStorage.setItem('happyemoji-comment-name', name) } catch (error) {}
        location.reload()
      })
    }).catch(function (error) {
      status.textContent = error && error.message ? error.message : '发送失败'
      submit.disabled = false
    })
  })
})()
</script>
</body>
</html>`)
  })

  app.get('/share/:id/image/:itemId', async (request, reply) => {
    const postId = String((request.params as { id?: string }).id ?? '')
    const itemId = String((request.params as { itemId?: string }).itemId ?? '')
    const post = getPost(postId)
    if (!post || post.status !== 'published') {
      return sendError(reply, 404, 'SHARE_NOT_FOUND', '分享不存在或已隐藏')
    }
    const item = db
      .prepare('SELECT * FROM post_items WHERE id = ? AND post_id = ?')
      .get(itemId, postId) as PostItemRow | undefined
    if (!item || !existsSync(item.blob_path)) {
      return sendError(reply, 404, 'ITEM_NOT_FOUND', '图片不存在')
    }
    reply.header('Content-Type', mimeForFormat(item.format))
    reply.header(
      'Cache-Control',
      request.query && (request.query as { v?: string }).v
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=3600'
    )
    return reply.send(createReadStream(item.blob_path))
  })
}
