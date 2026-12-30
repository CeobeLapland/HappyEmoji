#!/usr/bin/env node
// 管理员维护脚本（直接读写服务端 SQLite）：
//   node scripts/admin.mjs --list                 查看所有用户与角色
//   node scripts/admin.mjs <username>             把指定用户设为管理员
//   node scripts/admin.mjs <username> --demote    取消管理员
//   node scripts/admin.mjs <username> --disable   停用账号并踢下线（清理测试账号用）
//   node scripts/admin.mjs <username> --enable    恢复被停用的账号
//   node scripts/admin.mjs <username> --official  设为官方账号 / --unofficial 取消
// 可在服务端根目录执行；DATA_DIR 环境变量 / server/.env 与服务端保持一致。
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
try {
  process.loadEnvFile(path.join(serverRoot, '.env'))
} catch {
  // 没有 .env 时使用默认路径
}

const dataDir = path.resolve(serverRoot, process.env.DATA_DIR ?? 'data')
const dbPath = path.join(dataDir, 'happyemoji.db')
if (!existsSync(dbPath)) {
  console.error(`找不到数据库：${dbPath}`)
  console.error('请确认在服务端机器上执行，或通过 DATA_DIR 指定服务端数据目录。')
  process.exit(1)
}

const args = process.argv.slice(2)
const flags = new Set(args.filter((item) => item.startsWith('--')))
const username = args.find((item) => !item.startsWith('--'))?.trim().toLowerCase()

const db = new DatabaseSync(dbPath)
db.exec('PRAGMA busy_timeout = 5000')
const userColumns = db.prepare('PRAGMA table_info(users)').all()
if (!userColumns.some((column) => column.name === 'role')) {
  console.error('数据库结构异常：users 表缺少 role 列')
  process.exit(1)
}

function listUsers() {
  const rows = db
    .prepare(
      'SELECT username, display_name, role, disabled, official FROM users ORDER BY created_at ASC'
    )
    .all()
  if (rows.length === 0) {
    console.log('（还没有用户）')
    return
  }
  for (const row of rows) {
    const tags = [
      row.role === 'admin' ? '管理员' : '普通用户',
      Number(row.official) === 1 ? '官方账号' : '',
      Number(row.disabled) === 1 ? '已停用' : ''
    ]
      .filter(Boolean)
      .join(' / ')
    console.log(`@${row.username}\t${row.display_name}\t${tags}`)
  }
}

if (flags.has('--list') || !username) {
  listUsers()
  console.log(
    '\n用法：node scripts/admin.mjs <username> [--demote | --disable | --enable | --official | --unofficial]；--list 查看用户列表'
  )
  process.exit(0)
}

const target = db
  .prepare('SELECT id, username, display_name, role, disabled, official FROM users WHERE username = ?')
  .get(username)
if (!target) {
  console.error(`找不到用户 @${username}`)
  listUsers()
  process.exit(1)
}

if (flags.has('--disable')) {
  db.prepare('UPDATE users SET disabled = 1, token_version = token_version + 1 WHERE id = ?').run(
    target.id
  )
  console.log(`已停用 @${target.username}（${target.display_name}），其所有登录会话立即失效。`)
  db.close()
  process.exit(0)
}
if (flags.has('--enable')) {
  db.prepare('UPDATE users SET disabled = 0 WHERE id = ?').run(target.id)
  console.log(`已恢复 @${target.username}（${target.display_name}）。`)
  db.close()
  process.exit(0)
}
if (flags.has('--official') || flags.has('--unofficial')) {
  const nextOfficial = flags.has('--official') ? 1 : 0
  db.prepare('UPDATE users SET official = ? WHERE id = ?').run(nextOfficial, target.id)
  console.log(
    `已将 @${target.username}（${target.display_name}）${nextOfficial ? '设为官方账号' : '取消官方账号'}。`
  )
  db.close()
  process.exit(0)
}

const nextRole = flags.has('--demote') || flags.has('--revoke') ? 'user' : 'admin'
db.prepare('UPDATE users SET role = ? WHERE id = ?').run(nextRole, target.id)
console.log(
  `已将 @${target.username}（${target.display_name}）设为${nextRole === 'admin' ? '管理员' : '普通用户'}，重新进入应用或刷新后生效。`
)
console.log('提示：管理员身份由服务端按角色表判定；当前管理员可在「社区 → 管理 → 用户管理」里继续调整其他用户。')
db.close()
