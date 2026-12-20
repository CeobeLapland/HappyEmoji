// 把网页端 OCR 需要的 worker / wasm core / 中英模型复制到 out/renderer/ocr
// 由 npm run web:build 调用；这些文件只给网页端用，不进入桌面安装包和 APK
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const webOut = path.join(root, 'out', 'renderer')
if (!existsSync(path.join(webOut, 'index.html'))) {
  console.error('缺少 out/renderer/index.html：请先运行 npm run build')
  process.exit(1)
}

const outDir = path.join(webOut, 'ocr')
mkdirSync(path.join(outDir, 'core'), { recursive: true })
mkdirSync(path.join(outDir, 'tessdata'), { recursive: true })

const copies = [
  ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
  [
    'node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js',
    'core/tesseract-core-relaxedsimd-lstm.wasm.js'
  ],
  [
    'node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
    'core/tesseract-core-simd-lstm.wasm.js'
  ],
  [
    'node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js',
    'core/tesseract-core-lstm.wasm.js'
  ],
  ['resources/tessdata/chi_sim.traineddata.gz', 'tessdata/chi_sim.traineddata.gz'],
  ['resources/tessdata/eng.traineddata.gz', 'tessdata/eng.traineddata.gz']
]

let total = 0
for (const [from, to] of copies) {
  const source = path.join(root, from)
  if (!existsSync(source)) {
    console.error(`缺少文件：${from}`)
    process.exit(1)
  }
  const target = path.join(outDir, to)
  copyFileSync(source, target)
  total += statSync(target).size
}
console.log(`网页端 OCR 资源已复制到 out/renderer/ocr（${(total / 1024 / 1024).toFixed(1)} MB）`)
