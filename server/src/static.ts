import { createReadStream, existsSync, statSync } from 'node:fs'
import path from 'node:path'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { config } from './config.js'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.gz': 'application/gzip'
}

function resolveSafe(webDir: string, requestPath: string): string | null {
  let decoded: string
  try {
    decoded = decodeURIComponent(requestPath)
  } catch {
    return null
  }
  if (decoded.includes('\0')) return null
  const root = path.resolve(webDir)
  const candidate = path.resolve(root, decoded.replace(/^\/+/, ''))
  if (candidate !== root && !candidate.startsWith(root + path.sep)) return null
  return candidate
}

function sendFile(
  reply: FastifyReply,
  filePath: string,
  requestPath: string
): FastifyReply {
  const extension = path.extname(filePath).toLowerCase()
  const cacheControl =
    extension === '.html'
      ? 'no-cache'
      : requestPath.startsWith('/assets/')
        ? 'public, max-age=31536000, immutable'
        : requestPath.startsWith('/ocr/')
          ? 'public, max-age=86400'
          : 'public, max-age=3600'
  reply.header('Content-Type', MIME[extension] ?? 'application/octet-stream')
  reply.header('Cache-Control', cacheControl)
  return reply.send(createReadStream(filePath))
}

// 同源托管网页端：/、静态资源、/ocr 资源；未匹配的 /api/* 返回 JSON 404
export function registerWebRoutes(app: FastifyInstance): void {
  const handler = async (request: FastifyRequest, reply: FastifyReply) => {
    const rawUrl = request.raw.url ?? '/'
    const pathname = rawUrl.split('?')[0]

    if (pathname === '/api' || pathname.startsWith('/api/')) {
      return reply.code(404).send({ ok: false, code: 'NOT_FOUND', error: '接口不存在' })
    }

    const webDir = config.webDir
    if (!webDir || !existsSync(path.join(webDir, 'index.html'))) {
      return reply.code(404).send({
        ok: false,
        code: 'WEB_NOT_BUILT',
        error: '网页端未构建：本地运行 npm run web:build；服务器把 out/renderer 放到 WEB_DIR（默认 ./web）'
      })
    }

    let filePath = resolveSafe(webDir, pathname)
    if (!filePath) {
      return reply.code(400).send({ ok: false, code: 'BAD_PATH', error: '路径不合法' })
    }
    try {
      if (existsSync(filePath) && statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, 'index.html')
      }
      if (existsSync(filePath) && statSync(filePath).isFile()) {
        return sendFile(reply, filePath, pathname)
      }
    } catch {
      // 下面走 404 / SPA 回退
    }

    // 没有扩展名的页面路径回退到 index.html
    if (!path.extname(pathname)) {
      return sendFile(reply, path.join(webDir, 'index.html'), '/index.html')
    }
    return reply.code(404).send({ ok: false, code: 'NOT_FOUND', error: '文件不存在' })
  }

  app.get('/', handler)
  app.get('/*', handler)
}
