import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const studioDir = path.join(root, 'pixel-studio')
const outputDir = path.join(root, 'src', 'renderer', 'public', 'pixel-studio')
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx'

function run(args) {
  execFileSync(npx, args, { cwd: studioDir, stdio: 'inherit', shell: true })
}

run(['tsc', '--noEmit', '-p', 'tsconfig.json'])
run(['vite', 'build', '--mode', 'offline'])

const builtDir = path.join(studioDir, 'dist-offline')
if (!existsSync(builtDir)) throw new Error('像素工坊没有生成 dist-offline')

rmSync(outputDir, { recursive: true, force: true })
mkdirSync(outputDir, { recursive: true })
cpSync(builtDir, outputDir, { recursive: true })

console.log(`像素工坊已复制到 ${path.relative(root, outputDir)}`)
