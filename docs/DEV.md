# 开发手册（交接给未来的老大）

- 更新时间：2026-12-26
- 用途：恢复开发上下文：怎么跑、代码在哪、数据怎么存、关键实现与踩坑。
- 先看：已有功能见 [功能清单.md](./功能清单.md)，未完成与后续见 [待办.md](./待办.md)。

## 快速开始

```bash
npm run dev           # 开发窗口
npm run typecheck     # 主进程 + 界面类型检查
npm run build         # 构建到 out/
npm run web:build     # 构建网页端到 out/renderer 并复制 OCR 静态资源到 out/renderer/ocr（本地 npm run server:dev 后访问 http://127.0.0.1:8787/ 即可预览网页版）
npm run package:win   # NSIS 安装包，产物在 release/
npm run android:sync  # 构建 Web 并同步到 android/app/src/main/assets/public
npm run android:build # 生成 debug APK：android/app/build/outputs/apk/debug/app-debug.apk
npm run android:release # 生成自签名 release APK：android/app/build/outputs/apk/release/app-release.apk
npm run pixel:build   # 重新构建内置像素工坊并复制到 src/renderer/public/pixel-studio
npm run server:dev    # 启动本地后端（server/，默认 127.0.0.1:8787）
npm run server:smoke  # 后端冒烟测试（需先启动服务）
npm --prefix server test  # 后端自动化测试（构建后 node --test test/api.test.mjs test/ai.test.mjs，25 组，临时数据目录，无需先起服务）
bash deploy/scripts/issue-cert.sh  # 服务器首次签证书并切 HTTPS（需 Docker）
bash deploy/scripts/backup.sh      # 服务器在线备份（SQLite 快照 + blob，保留 14 份）
```

环境备忘：

- Android SDK 在 `D:\Android\Sdk`（platform 34–36），`adb` 不在 PATH；`android/local.properties` 已指向该 SDK，被 `.gitignore` 忽略。Gradle 8.14.3 包装器走腾讯云镜像；本机 JDK 24 可构建，换机装 JDK 21/24 + SDK 36。
- Android 真机安装：`& 'D:\Android\Sdk\platform-tools\adb.exe' install -r android\app\build\outputs\apk\debug\app-debug.apk`。
- 桌面 OCR 模型在 `resources/tessdata/`（`chi_sim` + `eng`，约 3.7MB，tessdata_fast，Apache-2.0），开发与安装包共用；删掉后识别提示缺少模型。Android OCR 用内置 ML Kit 中文模型（`com.google.mlkit:text-recognition-chinese:16.0.1`，随 APK 打包，无需 Google Play 服务与联网），APK 体积会增大约 43MB（当前 debug 包约 50MB）。
- 生产/安装版调试：`$env:HAPPY_DEBUG_PORT='9222'; npm run preview`，然后访问 `http://127.0.0.1:9222/json` 拿 CDP 页面目标；开发模式 `npm run dev` 同样识别 `HAPPY_DEBUG_PORT`。
- 本地后端：`cd server && npm install`，复制 `.env.example` 为 `.env`，`npm run dev`；桌面端服务器地址填 `http://127.0.0.1:8787`；Android 用 `adb reverse tcp:8787 tcp:8787` 后填 `127.0.0.1:8787`。

## 代码地图

| 模块 | 路径与职责 |
| --- | --- |
| 主进程 | `src/main/index.ts` 窗口/对话框/剪贴板/拖出/托盘/快捷键/自动备份写盘；`lan.ts` 手机互传 HTTP 服务与 `adb reverse`；`ocr.ts` tesseract.js worker；`settings.ts` `userData/settings.json`；`preload/index.ts` 白名单桥接 |
| 共享 | `src/shared/types.ts` 主进程/界面共用类型（`PickedImage`、`AppSettings`、`LanInfo` 等） |
| 界面入口 | `src/renderer/src/App.tsx` 图库/详情/批量/合集/设置/社区/我的入口与移动端导航；`main.tsx` 首屏主题；`styles.css` 全局样式（含暗色主题） |
| 图库组件 | `components/AssetGrid.tsx` 虚拟滚动 + `Thumb` + 缩略图 LRU；`AssetMenu.tsx` 右键菜单；`BatchBar.tsx` 批量栏；`BatchPanel.tsx` 批量处理；`SidebarCollections.tsx` 合集；`SimilarAssets.tsx` 详情相似推荐；`SimilarFinder.tsx` 以图搜图/整理；`HealthPanel.tsx` 表情包体检 |
| 编辑器 | `components/Editor.tsx` 全屏编辑器（画面/裁剪/文字/贴纸/画笔/马赛克/图层/导出）；`lib/editor.ts` Canvas 渲染/裁剪/导出；`lib/outline.ts` 描边与裁透明边；`lib/frameCurve.ts` 帧节奏权重；`lib/templates.ts` 文字模板；`lib/custom.ts` 自定义贴纸/笔刷 |
| 生成工具 | `NewCanvasDialog.tsx` 新建空白；`GifMakerDialog.tsx` 制作动图；`VideoGifDialog.tsx` + `lib/video.ts` 视频转 GIF；`EmojiSetDialog.tsx` 制作套图；`CollageDialog.tsx` + `lib/collage.ts` 拼图/长图 |
| 像素工坊 | `pixel-studio/` 只读上游 PixelsImage 拷贝（含宿主 `host.ts`、`emojiPresets.ts`、主题）；`components/PixelStudio.tsx` 全屏宿主；`PixelBatch.tsx` 批量像素化；`scripts/build-pixel-studio.mjs` 离线构建；`src/renderer/public/pixel-studio/` 生成产物 |
| AI 表情工坊 | 服务端 `server/src/ai/`（`types.ts` 接口与 `AiError`、`mock.ts` 纯代码占位图、`png.ts` 极简 PNG 编码、`comfyui.ts` 本地 ComfyUI 工作流注入与轮询、`openai.ts` OpenAI 兼容、`index.ts` 按 env 选 Provider）、`server/src/routes/ai.ts`；客户端 `lib/ai.ts` API 封装、`lib/aiPresets.ts` 风格/情绪/默认负面词、`lib/aiPost.ts` 去白底/裁边/描边、`components/AiStudio.tsx` 界面 |
| 数据与核心 | `lib/db.ts` IndexedDB v6；`lib/library.ts` Zustand store（导入/批量/OCR/备份/同步/编辑动作）；`lib/backup.ts` zip 备份/合并/替换；`lib/autoBackup.ts` 自动备份；`lib/prefs.ts` localStorage 偏好；`lib/grid.ts` 排序/缩略图偏好；`lib/search.ts` 搜索与语法 |
| 媒体工具 | `lib/gif.ts` GIF 解码/编码/时长；`lib/batch.ts` 批量转换；`lib/health.ts` 体检规则；`lib/webp.ts` 动画 WebP；`lib/heic.ts` HEIC；`lib/image.ts` 格式嗅探/缩略图/SHA-256；`lib/ocr.ts` OCR 预处理与候选标签；`lib/similar.ts` + `similarHash.ts` dHash |
| 发送与交互 | `lib/send.ts` 复制/分享/另存；`lib/drag.ts` 拖出资产缓存与内部 MIME；`platform/`（`index.ts`/`electron.ts`/`capacitor.ts`/`web.ts`/`types.ts`）平台适配，`web.ts` 为浏览器轻量端实现 |
| 同步与社区 | `lib/cloud.ts` 云 API/会话；`lib/cloudSync.ts` 云同步；`lib/sync.ts` 同步公共逻辑；`components/ProfilePage.tsx` 我的；`lib/community.ts` + `CommunityPage.tsx` 社区 |
| Android 原生 | `android/app/src/main/java/com/happyemoji/app/ReceiveSharePlugin.java`（系统分享）、`HappyGalleryPlugin.java`（保存相册）、`RecentGalleryPlugin.java`（微信/QQ 相册扫描）、`OcrPlugin.java`（ML Kit 文字识别） |
| 服务端 | `server/` 独立 npm 包：Fastify 5 + `node:sqlite`；`src/db.ts` 迁移与表类型；`src/auth.ts` JWT/密码/鉴权；`src/helpers.ts` 校验 schema、行转换、通知、审计、删帖/删号、孤儿 blob 清理；`src/rateLimit.ts` 进程内滑动窗口限流；`src/events.ts` SSE 连接池与推送；`src/openapi.ts` OpenAPI 规范与 `/docs` 页面；`src/static.ts` 同源托管网页端静态文件；`src/routes/`（auth/sync/community/notifications/admin/share/events）；`src/app.ts` 只做组装；`scripts/smoke.mjs` 冒烟、`test/api.test.mjs` node:test 自动化测试；`Dockerfile` 镜像 |
| 部署 | `deploy/`：`docker-compose.yml`（api + nginx + certbot）、`.env.example`、`nginx/bootstrap.conf.template`（HTTP 引导）与 `https.conf.template`、`scripts/issue-cert.sh`、`scripts/backup.sh` |
| 配置与文档 | `electron-builder.yml`、`capacitor.config.ts`、`build/icon.png`、`resources/tessdata/`、`docs/`（本手册、功能清单、待办） |

## 数据与存储

- IndexedDB 名 `happyemoji`，版本 6；对象仓库：
  - `assets`：元数据；索引 `createdAt`、`hash`（唯一）、`deletedAt`；
  - `blobs`：`{ id, original, thumb }`；`collections`：`{ id, name, createdAt }`；
  - `drafts`：编辑器草稿；`pixelDrafts`：像素 `.pixproj` 文本；
  - `tombstones`：删除墓碑 `{ hash, deletedAt }`；`conflicts`：资料冲突副本（本地/云端、`source: 'cloud' | 'lan'`）。
- `Asset` 字段：`id, name, type(static|animated), format, width, height, bytes, hash, createdAt, updatedAt?, favorite, tags[], note, ocrText?, collectionIds[], useCount?, lastUsedAt?, phash?, deletedAt?`。
- 标签与合集 id 直接内嵌在资产上，不建关联表；`ocrText` 参与搜索、备份、LAN 与云端同步。
- 永久删除走 `deleteAssetsPermanently`：删 `assets`/`blobs`/草稿并写墓碑；墓碑在永久删除后仍保留（阻止另一端复活），整库备份不导出墓碑；恢复时清 `deletedAt` 与墓碑。
- 开发版（`http://localhost`）、安装版（`file://`）、Android（`https://localhost`）三份 IndexedDB 互不共享；迁移靠整库 zip 或云同步。
- localStorage 偏好（`lib/prefs.ts`）：`happyemoji:show-card-name`、`export-preset`、`auto-draft`、`theme`、`accent`、`search-history`、`trash-retention-days`、`trash-limit-mb`、`auto-collect-gallery`、`auto-collect-screenshots`、`gallery-scan-at`、`lan-address`、`lan-pin`、`clipboard-watch`、`auto-backup`（`lib/autoBackup.ts` 读写）。默认保存位置与全局热键在主进程 `userData/settings.json`。

## 关键实现

### 导入、格式与 OCR

- 拖拽/粘贴不按 `file.type` 过滤，先收字节再按文件头嗅探：GIF87a/89a、PNG 签名、JPEG `FFD8FF`、`RIFF`+`WEBP`、HEIF `ftyp` 品牌；扩展名只兜底；后缀与实际格式不一致时能正确入库，重复导入时修正已有资产的 `type`/`format`。
- 动画 WebP 用 Chromium `ImageDecoder` 逐帧解码后重编码为 GIF；解码失败或超限退化为静态 WebP。HEIC/HEIF 用 `heic-decode`（libheif WASM）转 JPEG 0.92（透明则 PNG）；连拍/Live Photo 只取主图。
- 缩略图：`createImageBitmap` + Canvas 缩到最长边 320，输出 WebP（动图取首帧）。SHA-256 内容去重；重复命中直接跳过或修复格式提示。
- OCR 双端共用渲染层预处理（`lib/ocr.ts`：铺白底、最长边 1600、动图首帧）与候选短词提取（最多 5 个、每个 ≤12 字），结果写 `ocrText` 并接入搜索/拼音/标签：
  - 桌面：经 IPC 调主进程 `tesseract.js` worker_threads，模型在 `resources/tessdata`。
  - Android：`platform.ocrImage` 把 PNG 转 Base64 交给 `OcrPlugin`（ML Kit `ChineseTextRecognizerOptions` 内置模型，离线、无需 GMS）→ `BitmapFactory` 解码 → 逐 element 计算平均置信度 → 返回 `{ text, confidence, durationMs }`；中文模型同时能识别拉丁字符与数字，实测中文词间空格会被去掉、约 3–5 秒/张（真机）。
- 拖拽从拖动 HTML 的 `data:image/*` 兜底；微信电脑版收藏表情是私有格式，拿不到标准文件，UI 提示截图/另存。
- Apple Live Photo 自动配对：`runImport` 先按去掉扩展名的小写文件名把 HEIC/HEIF 与 MOV/MP4/M4V 配对（同批选入/拖入），每对调用 `lib/video.ts` 的 `videoBlobToGif`（10 FPS、最长 3 秒、320px、白底、桌面 ≤60 帧/手机 ≤30 帧）生成 GIF，经 `saveExport` 存为 `<原名>_LivePhoto.gif`；配对的 HEIC 与视频不再按普通图片导入，失败计入 failed；桌面选图对话框过滤器加入 `mov/mp4/m4v`。不解析 HEIC 内嵌视频。
- OCR 预处理与弹窗：`lib/ocr.ts` 的 `OcrOptions { autoCrop, rotate, rect, autoRotate }`；`preparePng` 支持按归一化 `rect` 裁剪（框选）、`rotate` 0/90/180/270 旋转、以及 `detectContentRect` 自动裁背景（把图缩到 ≤220px，用边缘像素量化主色估算背景，统计每行/列偏离背景的像素占比得到内容包围盒，加 2% padding，覆盖率在 4%–94% 才采用）；`recognizeAsset` 未指定旋转且 `autoRotate !== false` 时先正向识别，文本去空白后 <4 字或置信度 <65 再试 90/180/270，按 `字数 × (0.3 + 置信度/100)` 取最佳（提升 15% 才替换）。`components/OcrDialog.tsx`：canvas 预览（支持旋转显示与框选，选区坐标按旋转角度逆变换回原图 `toOriginalRect`）、左/右转、清除选区、自动裁背景开关、开始识别/识别选中区域、结果与置信度展示、复制文字；`library.ocrAsset(id, options)` 透传选项；详情页按钮改为打开弹窗，批量 OCR 走默认自动裁剪 + 自动方向。

### 编辑器、导出与描边

- 编辑器状态：`layers`（`text`/`sticker`/`image`/`brush` 联合类型，数组顺序即从下到上）、`mosaic`、`crop`、`rotation/flip`、`preset`、`gif` 帧数据；坐标与字号、描边、换行宽度等均按画布比例存。画笔压感：`BrushPoint.pressure?` 只在 `pointerType === 'pen'` 且 `event.pressure > 0` 时记录（映射 `0.35 + pressure*1.15` 夹到 0.25–1.6）；`drawBrush` 检测到任一点带 `pressure` 时逐段画圆 + 梯形连接（线宽 = 基础宽 × 该点压感），否则走原来的单路径描边；鼠标/手指不写 `pressure`，行为不变。
- 文字走同一套 `measureTextLayer` 测量/命中/绘制；图片贴纸 `ImageLayer.aspect` 等比绘制；自定义笔尖按点序列插值盖章（间距 `min(宽,高)×0.22`，沿方向旋转）；马赛克只作用于底图，按 `frames` 过滤。
- 马赛克/标注支持 `frames?: number[]`（缺省全部帧），预览、命中测试和导出按当前帧过滤；帧增删移动/排序时同步重映射 `frames`。
- 草稿：800ms 防抖写 `drafts`（标题/旋转翻转/裁剪/预设/图层/马赛克），重开提示恢复；不保存帧结构、时长与多选状态。
- 撤销/重做：快照含图层、马赛克、`gif`、`frameIndex`、`frameSelection`，上限 50；文字和滑块 900ms 合并。
- 导出：`renderExport` / `renderAnimatedExport` 走与原图一致的工作画布 → 裁剪 → 可选描边/裁边 → 微信规格（等比/裁切后 240×240，≤500KB；静图 PNG 超限铺白转 JPEG，GIF 交由 `encodeGif` 降色/隔帧）或原图尺寸；结果经 `saveExport` 做 SHA-256 去重并入库，名称加 `_编辑`，不修改原图。
- 描边：`lib/outline.ts` 对 alpha 做可分离最大值滤波（先横后纵）实现膨胀；先铺描边色再盖原图；裁边取 alpha 包围盒，动图取所有帧并集作为统一裁剪框，避免抖动。描边宽度按短边比例（1%–15%）；微信规格下先描边/裁边再等比放进 240×240。
- 导出页的描边/裁边只影响导出、复制、保存时的渲染，预览画布不变。自定义贴纸/笔尖在导出前通过 `custom.ts` 的 `imageCache` 预加载；`imageTick` 触发重绘。

### 动图、帧节奏与 GIF

- `lib/gif.ts`：`gifuct-js` 解码（处理 disposal 0/1/2/3、patch 合成、delay 毫秒）；解码前按逻辑屏尺寸 × 帧数检查上限（手机 80 帧/2000 万像素，桌面 400 帧/1.2 亿像素），超限抛 `GifTooLargeError` 提示、不进编辑器。
- 编码用 `gifenc`：逐帧量化 256/128/64/32 色，`rgba4444 + oneBitAlpha` 保 1 位透明；透明色换到调色板第 0 位配合背景索引 0，避免 disposal 2 出底色；`encodeGif(frames, maxBytes?)` 超预算时依次降色与隔帧采样（合并被跳过帧 delay，保留总时长）。
- 帧节奏 `lib/frameCurve.ts`：预设按归一化位置 `t` 生成权重，强度 `s` 混合：慢起 `1-s*t`、慢收 `1-s*(1-t)`、两头慢 `1-s*(1-2|t-0.5|)`、中间慢 `1+s*(1-2|t-0.5|)`；自由模式 5 个控制点 `0–1` 线性插值，权重映射 `0.2 + p*1.6`（0.5 为 1）。只重分配所选帧的当前总时长，单帧最低 20ms，未选帧不变。
- 编辑器图表：预设折线按实际帧时长归一化；自由模式折线直接连 5 个控制点，HTML 控制点用 pointer capture 纵向拖动，实时重算；应用走 `pushHistory()` + `setGif()`。
- 帧时间轴：Ctrl 多选、Shift 连选、HTML5 拖拽（自定义 MIME `application/x-happyemoji-frame`）排序、复制/删除/左右移动/逐帧时长；帧结构变化重映射所有 `frames`。
- 视频转 GIF：`components/VideoGifDialog.tsx` + `lib/video.ts`；Motion Photo 在 JPEG 字节里找可信 `ftyp` box（`isom/mp41/mp42/avc1/M4V /qt  `）切出追加 MP4；预览/抽帧用脱离文档的 `HTMLVideoElement`，逐时间点 seek 并**每帧新建画布**；FPS 5/8/10/12，帧数 2–60（手机 30），跟随视频最长边 480 或 240/320 方形，白/黑底；编码复用 `encodeGif`；HEVC/DRM/部分 MOV 解码失败给统一提示。

### 像素工坊（仅桌面）

- `pixel-studio/` 是 PixelsImage 拷贝，不改上游；`npm run pixel:build` 用 vite 单文件离线构建并复制到 `src/renderer/public/pixel-studio/`（electron-vite 与 Capacitor 都从 `out/renderer` 取）。
- 宿主 iframe：`?host=happyemoji&theme=light|dark` 开启桥接；`components/PixelStudio.tsx` 读原图 → `postMessage`；保存 Blob 交 `saveExport`。消息协议：父→iframe `happyemoji:image/theme/draft/batch`；iframe→父 `pixel-studio:ready/save/draft/batch-save/batch-progress/batch-fail/batch-done/error/close`；`ArrayBuffer` 用 transfer；宿主把任务串行排队，避免并发覆盖 store 的 source。
- 预设（`pixel-studio/src/emojiPresets.ts`）：表情包 48、微信 240（60 格 4x）、GameBoy、PICO-8；统一自动取色 16 色、去白底、透明 PNG、整数倍导出；`waitForPresetResult` 等待结果更新后再允许保存。
- 模式：`?quick=1` 一键静态像素化；`?quick=1&animated=1` 动图一键逐帧（拆帧→批量→`core/gif/encode.ts` 合成，保留每帧时长，宿主超时 60s）；`?animated=1` 逐帧编辑（批量队列 + 写回队列 + `saveBatchGifToHost`）；`?batch=1` 批量像素化；静态工坊「存草稿」把 `.pixproj` 发回宿主存 `pixelDrafts`，重开可恢复。
- 主题：`pixel-studio/src/styles/host.css` 映射浅色主题，父窗口 `--accent` 传入；画布棋盘格/选区/光标随主题。
- 限制：逐帧编辑队列不存草稿；Android 隐藏入口；`file://` 下外部 Worker 可能被拦，PixelsImage 有主线程降级。

### AI 表情工坊

- 定位：AI 是可插拔增强层，Key 只在服务端 `server/.env`，客户端统一走 `/api/ai/*`；离线核心不受影响。Provider 切换只改 `AI_PROVIDER`，客户端不用动。
- 服务端配置（`config.ts` + `.env.example`）：`AI_PROVIDER`（默认 `mock`；`comfyui` / `openai` / `openai-compatible`）、`AI_RATE_LIMIT`（默认 30 次/小时/用户）、`AI_TIMEOUT_MS`（默认 180s）、`COMFYUI_BASE_URL`（默认 `http://127.0.0.1:8188`）、`COMFYUI_CHECKPOINT`（留空自动取第一个）、`COMFYUI_WORKFLOW`（文生图自定义 API 格式工作流路径，相对 `server/` 解析）、`COMFYUI_WORKFLOW_EDIT`（参考图编辑工作流路径，留空则 `capabilities.edit=false`、客户端禁用改图页签）、`COMFYUI_SIZE`（留空按 checkpoint / 工作流自动）、`AI_BASE_URL` / `AI_API_KEY` / `AI_MODEL`（OpenAI 兼容）。
- 接口（`routes/ai.ts`，都需 Bearer 登录）：`GET /api/ai/status` 返回 `{ provider, label, model, capabilities, online, detail, limits }`（不返回 Key；ComfyUI 会带 1.8s 超时探测 `/system_stats`；`capabilities.edit` 由是否配置编辑工作流 / Provider 能力决定）；`POST /api/ai/generate` 参数 `{ prompt(1–1000), negative?(≤500), count(1–4，默认 4), size?(256–1280), seed? }`；`POST /api/ai/edit` 参数 `{ prompt(1–1000), images: [dataUrl×1–3], negative?, count(1–4，默认 1), size?, seed? }`（`data:image/(png|jpeg|jpg|webp);base64,`，单张解码后 ≤4MB，超限/格式错 400；Provider 不支持编辑返回 501 `AI_EDIT_UNSUPPORTED`）。两者先 zod 校验再共用每用户限流桶（`ai:<uid>`，429 `RATE_LIMITED`），返回 `{ ok, provider, model, seed, durationMs, images: ["data:image/png;base64,..."] }`；错误统一 `{ ok:false, code, error }`，`AiError` 映射 `COMFYUI_OFFLINE / COMFYUI_NO_CHECKPOINT / COMFYUI_WORKFLOW_ERROR / COMFYUI_FAILED / COMFYUI_UPLOAD_FAILED / AI_EDIT_UNSUPPORTED / AI_EDIT_NO_IMAGE / AI_EDIT_TOO_MANY_IMAGES / AI_TIMEOUT / AI_NOT_CONFIGURED / AI_PROVIDER_ERROR` 等。OpenAPI 与 `/docs` 已补 `ai` 标签与两条 POST。
- `mock.ts`：纯代码画贴纸风占位表情（白底 + 圆脸 + 四种嘴型 / 两种眼型 / 腮红，颜色由 seed+prompt 哈希决定），`png.ts` 用 `node:zlib` + 手写 CRC 编 RGBA PNG，不依赖 canvas；用于默认演示与测试，白底方便验证去白底链路；`edit()` 不读参考图，只按指令+参考图数量生成不同占位表情，让离线也能走通改图全流程。
- `comfyui.ts`：
  - 内置 SD1.5/SDXL 工作流：`CheckpointLoaderSimple → 2×CLIPTextEncode → EmptyLatentImage → KSampler → VAEDecode → SaveImage`；`batch_size = count` 一次出多张（同 seed 不同噪声），`width/height` 按请求或自动（checkpoint 名含 `xl/flux/sd3/qwen/hunyuan/kolors/1024` 用 1024，其余 512，夹在 256–1280 且按 8 对齐）。
  - 自定义工作流（`COMFYUI_WORKFLOW`，ComfyUI「Save (API Format)」导出的 JSON）：`applyWorkflow` 沿 `KSampler*` 的 `positive/negative` 连线递归找到带 `text` 或 `prompt` 输入的节点（兼容 `FluxGuidance` 等中间节点；同一节点同时带 `prompt` / `negative_prompt` 时如 `TextEncodeQwenImage21` 会一起替换），找不到时兜底取前两个文本节点；同时替换 `Empty*Latent*` 的宽高与 `batch_size`、`KSampler.seed` / `noise_seed`、`RandomNoise.noise_seed`、`SaveImage.filename_prefix`；仅显式配置 `COMFYUI_CHECKPOINT` 时才覆盖 `CheckpointLoaderSimple.ckpt_name`。自定义工作流不会去探测 checkpoint 列表（支持 `UNETLoader` 等无 checkpoint 的 Flux / Qwen 工作流）；「尺寸自动」时优先取工作流里 `Empty*Latent*` 的原始宽高（没有则 1024），状态与结果里的 model 显示工作流文件名。仓库自带 Qwen-Image 2.1 示例 `server/workflows/qwen-image-2.1-t2i.json`。
  - 参考图编辑（`COMFYUI_WORKFLOW_EDIT`）：仓库自带 Qwen-Image 2.1 示例 `server/workflows/qwen-image-2.1-edit.json`——`UNETLoader` + `CLIPLoader` + `VAELoader` + 2 个 `LoadImage`（节点 4/5 分别接 `TextEncodeQwenImage21` 的 `images.image_1` / `images.image_2`）+ `TextEncodeQwenImage21`（带 `vae` 与 `resolution:1024`）+ `EmptyLatentImage`（默认 768）+ `KSampler`（cfg=1/steps=25/euler/simple）+ `VAEDecode` + `SaveImage`。**同一套 Qwen-Image 2.1 模型即可做文生与参考图改图，不用另下模型**；`applyEditWorkflow` 先按节点号顺序把 `LoadImage.inputs.image` 填成上传后的文件名，参考图少于节点数时删除多余 `LoadImage` 节点并删掉所有指向它的输入（如 `images.image_2`），再复用 `applyWorkflow` 替换提示词/种子/尺寸/`batch_size`；`edit()` 提交前按 `LoadImage` 节点数校验参考图上限（超出抛 `AI_EDIT_TOO_MANY_IMAGES`，不会白上传），每张参考图走 `POST /upload/image`（multipart：`image` 文件 + `overwrite=true`，返回 `{ name }`）后把 name 填进工作流；默认尺寸取工作流 latent 宽高（768），结果 model 显示编辑工作流文件名；`capabilities.edit` 由是否配置编辑工作流决定。
  - 生成流程（`generate` 与 `edit` 共用 `executeWorkflow`）：`POST /prompt`（带 `client_id`）→ 轮询 `GET /history/<id>`（默认 600ms，单次请求 2–15s）→ 取 `outputs.*.images` 按节点号排序 → `GET /view?filename=&subfolder=&type=` 拉字节；超时会 best-effort `POST /interrupt` 并抛 `AI_TIMEOUT`；ComfyUI 拒绝工作流时拼接 `error.message` 与 `node_errors[].errors[0]`；执行失败读取 `status.messages` 里的 `execution_error.exception_message`。
  - 连不上（`ECONNREFUSED` 等）统一 `COMFYUI_OFFLINE`；`probe()` 返回 `{ online, detail }` 给状态栏显示与「重新检测」。
- `openai.ts`：OpenAI 兼容 `POST {base}/images/generations`（JSON：`{ model, prompt, n, size, response_format: "b64_json" }`）与 `POST {base}/images/edits`（multipart：`model` / `prompt` / `n` / `size` / `response_format`，单图字段 `image`、多图字段 `image[]`，文件名 `reference-N.ext`）；响应统一兼容 `data[].b64_json` 或 `data[].url`（`images[]` 也兜底）；未配 Key/Model 抛 `AI_NOT_CONFIGURED`。**尚未用真实云端 Key 验证**，接云端时按实际服务（通义万相异步任务 / 火山方舟等）调整或新增适配器。
- 客户端 `lib/ai.ts`：`fetchAiStatus` 复用 `cloud.ts` 的 `requestJson`；`generateAiImages` / `editAiImages` 共用 `postAiRequest` 直接 `fetch`（支持 `AbortSignal` 取消、解析错误 JSON、data URL 转 Blob）；`blobToReferenceDataUrl(blob, maxSide=1024)` 用 `createImageBitmap` + canvas 铺白底压成 WebP(0.9)（不支持时退回 JPEG）data URL，供参考图上传和角色卡存储；`dataUrlToBlob` 反向还原。`lib/aiPresets.ts`：9 种风格（追加英文风格词）、10 个情绪快捷词（英文，本地 SD 模型更吃英文）、4 个改图常用指令 `AI_EDIT_PRESETS`（去掉背景 / 粘土风 / 像素风 / 高清重绘）、默认负面词，`composeAiPrompt` 拼成 `<用户描述>, <风格词>, emoji sticker, single subject, centered, bold clean outlines, simple pure white background`（仅文生模式用，改图直接发用户指令）。`lib/aiCards.ts`：角色卡只存本机 localStorage `happyemoji:ai-character-cards`（最多 12 张：压缩参考图 512 WebP data URL + 名称 + 指令 + 种子 + 创建时间），`readAiCards / addAiCard / removeAiCard`。
- `lib/aiPost.ts`：`removeBorderBackground` 纯函数——取四角均值作背景色（任一角透明则跳过），从四边洪泛（Chebyshev 距离 ≤ 32，4 连通），移除比例 <1% 或 >92% 放弃；贴边非背景像素按与背景色距离做一次羽化降 alpha（`tolerance*1.8` 内，减轻白边）。`processAiImage`：去白底后 `alphaBounds` 裁透明边 → 居中放入 `side + 2×6% padding` 方画布 → 可选 `outlineCanvas`（白 `#ffffff` / 黑 `#111111`，宽 4.5% 短边，`trim:false`）→ contain 缩放到 240 或 512 透明 PNG。不去白底时不做描边（避免不透明图出现画布边框）。
- `components/AiStudio.tsx`：图库顶部「AI 工坊」入口（桌面 / Android / 网页端都显示；`App.tsx` 维护 `aiOpen`，Android 返回键可关）。未登录显示「去登录」；读取状态失败可重试；ComfyUI `online === false` 时禁用生成并显示原因与「重新检测」；mock 显示「演示模式（Mock）」徽标。顶部页签「文生表情 / 参考图改图」（`capabilities.edit=false` 时禁用改图并提示）；切换页签清空当前结果。文生模式：描述 + 情绪快捷词 + 9 风格 + 张数(默认 4) + 尺寸 + 种子 + 负面词；改图模式：参考图区（最多 2 张，点选/拖入/移除，缩略图 + 图1/图2 标签）、角色卡列表（点卡片恢复参考图/指令/种子，可删）、「把图1存为角色卡」、修改指令、情绪改图（点击自动拼「Change the facial expression to … keep the character design, pose and style unchanged」）、常用指令（追加到指令后）、张数默认 1、尺寸、种子。生成中骨架卡 + 取消（abort 客户端请求，服务端 ComfyUI 任务仍会跑完）；结果以 `rawBlobs` 保存，去白底/描边/输出尺寸变化时 useEffect 重新 `processAiImage` 并 revoke 旧 object URL（token 防竞态）；单张/全部入库调 `saveExport` + `addTag('AI')`，文件名 `AI_<指令/描述前12字>_<序号>.png`（改图模式回退标签「改图」）；「进编辑器」入库后直接打开 `Editor`。面板宽度 `min(880px, calc(100vw - 32px))`，隐藏的 file input 加 `display:none !important`（否则会被全局样式顶出来）。
- 测试：`server/test/api.test.mjs` 覆盖 AI 接口（未登录 401、status（含 `capabilities.edit`）、空 prompt 400、count>4 400、mock 生成 2 张 PNG、限流 429、改图 401/无图 400/坏图 400/成功返回 PNG、OpenAPI）；`server/test/ai.test.mjs` 覆盖 Mock PNG 与改图、`applyWorkflow`（含 FluxGuidance 与 `TextEncodeQwenImage21`）、`applyEditWorkflow`（填 LoadImage / 裁剪多余 LoadImage / 原工作流不变）、假 ComfyUI HTTP 服务端全流程（含 `/upload/image`、1 张与 2 张参考图、超上限拒绝、未配编辑工作流 501）/自定义工作流/工作流拒绝/离线、OpenAI 兼容（b64_json、鉴权头、未配置错误、`/images/edits` multipart 单图/多图字段）。`test` 脚本同时跑两个文件（25 组）。
- 本地联调已验证（2026-12-26）：`npm run web:build` 后本地起服务（`AI_PROVIDER=mock`），网页版注册登录 → AI 工坊 → 生成 4 张 mock 表情 → 去白底/白描边预览 → 入库 → 图库出现 `AI_speechlessca_1.png`（透明底 + 描边，已打 `AI` 标签）；改图流程网页版走通：参考图上传 → 情绪改图「震惊」→ 生成 1 张 → 入库 → 「把图1存为角色卡」出现角色卡缩略图；修复了窄窗口下弹窗过宽被裁切与原生 file input 露出的问题并复测通过。**真 ComfyUI 已验证**：本机 Comfy Desktop（ComfyUI 0.37.0，RTX 4060 Laptop 8G）的 Qwen-Image 2.1 工作流已整理为 API 格式示例 `server/workflows/qwen-image-2.1-t2i.json`（`UNETLoader` qwen_image_2.1_int8_convrot + `CLIPLoader` qwen3vl_8b_int8_convrot + `VAELoader` + `TextEncodeQwenImage21` + `EmptyLatentImage` + `KSampler` cfg=1/steps=25/euler/simple + `VAEDecode` + `SaveImage`），`applyWorkflow` 已支持 `TextEncodeQwenImage21`（同一节点里的 `prompt` / `negative_prompt` 一起替换）；实测 1024×1024 首张 42s、512×512 批量 2 张 26s、中文+英文混合提示词出图正常（白底贴纸风，适合去白底链路）。参考图编辑：`qwen-image-2.1-edit.json` 实测 1 张参考图 512 改表情约 53–88s、2 张参考图（模板 + 角色）512 约 122s，均成功；`/api/ai/edit` 路由实测 512 单张 86.4s 返回 237KB PNG。`server/.env` 本地配置为 `AI_PROVIDER=comfyui` + `COMFYUI_WORKFLOW=./workflows/qwen-image-2.1-t2i.json` + `COMFYUI_WORKFLOW_EDIT=./workflows/qwen-image-2.1-edit.json`（该文件被 gitignore，不提交）。**真实云端 Key 仍未验证**。
- 坑与注意：ComfyUI 默认工作流要求有 `CheckpointLoaderSimple` 且模型是 SD1.5/SDXL 类；Flux/SD3/Qwen-Image 等需自定义 API 格式工作流（`COMFYUI_WORKFLOW` / `COMFYUI_WORKFLOW_EDIT`），且若工作流不用 `Empty*Latent*` 节点则 `batch_size` 不会生效、只返回工作流实际产出张数；自定义工作流没有可识别文本节点会在提交前报 `COMFYUI_WORKFLOW_INVALID`。Qwen 编辑工作流里 `TextEncodeQwenImage21` 的参考图输入键名带点（`images.image_1`、`images.image_2`），API 格式 JSON 里必须原样写；参考图经 `/upload/image` 会留在 ComfyUI 的 input 目录（`happyemoji-ref-*.png` 会累积，暂未自动清理）。8GB 显存下 Qwen 改图较慢（512 单张约 1 分钟、2 张参考图约 2 分钟、多张批量更久），UI 改图默认 1 张，建议 512/768。角色卡只存 localStorage，不随备份/同步迁移，浏览器清存储会丢。本地 ComfyUI 必须与 `server/` 同机（服务端转发，客户端不直连，无需开 CORS）。去白底只适合纯色/近纯色背景，复杂背景残留可关掉去白底进编辑器处理。

### 生成工具与批处理

- `lib/batch.ts`：静图读原图 → `createImageBitmap` → 画布 → 编码；动图 `decodeGif` → 逐帧处理 → `encodeGif`。模式：微信规格（中心正方形裁切 240×240，超 500KB 静图转 JPEG，动图复用降色/隔帧）、缩放（最长边 32–2048 不放大）、描边（`outlineCanvas`/`outlineSequence`，后缀「描边」）；可选 `trimGifMs`（体检裁 3 秒用，按累计时长截断最后一帧）。结果新资产入库、SHA-256 去重，可选原图移入回收站。
- 体检 `lib/health.ts` + `HealthPanel.tsx`：`collectHealthIssues` 只读元数据；GIF 时长用 `gifDurationMs` 读 GCE delay，按 `id + hash` 缓存；修复全部复用 `batchConvert` / `batchAddTag`，不另建压缩管线；默认修复后原图移入回收站。
- 制作动图 `GifMakerDialog.tsx`：多选资产按顺序取首帧，画布跟随第一张（最长边 ≤1024）/240/512，背景透明/白/黑，每帧 40–2000ms，桌面 ≤60 帧/手机 ≤30 帧；`encodeGif` 后 `saveExport`。
- 制作套图 `EmojiSetDialog.tsx`：内置 4 种文字样式 + 编辑器文字模板；构造 `TextLayer` 用 `buildWorkingCanvasFromSource` + `renderExport` 批量渲染；最多 20 条文案、40 张结果；动图取首帧。
- 拼图 `CollageDialog.tsx` + `lib/collage.ts`：`collageLayout(outputWidth, columns, rows, gap)` 为方形网格与 1 列竖排长图共用，格宽 `floor((width - gap*(cols+1))/cols)`，高度由行数推导，格子居中；`coverSourceRect` 居中 cover 裁切。预览用 CSS grid + `Thumb`（不读原图），导出才 `getOriginal`；画布逐格 `clip()` 圆角绘制，底色/透明、720/1080/1440 宽；预览格子支持 HTML5 拖拽重排，下方复用 `gif-maker-list` 上下移动；长图上限 12 张。

### 搜索、网格与标签

- 搜索 `lib/search.ts`：`normalize`（NFKC/lowercase/trim）+ `tokenizeQuery` 空格分词；`parseSearchQuery` 在分词阶段解析 `tag:`/`fav:`/`gif:`/`size:`/`before:` 为 `{tokens, filters}`，失败原样落回 token；`matchesSearchFilters` 只读元数据先过滤，再 `matchesSearchTokens` 做包含 + `pinyin-pro` 全拼/首字母/顺序跳字；索引按资产签名缓存（名称/标签/备注/ocrText），拼音懒计算。搜索历史最多 8 条。
- 网格 `AssetGrid.tsx`：按行虚拟化（视口 + 上下 2 行缓冲），卡片固定正方形，列数由视口宽/缩略图尺寸算出；`rAF` 合并滚动；模块内上限 240 的 LRU 缩略图 URL 缓存；收藏星标与 GIF/回收站角标避让。
- 详情键盘导航复用 `filtered`：←/→、↑/↓ 按列跳行、Enter 编辑、Delete 移入回收站、Esc、Ctrl+F；输入框/编辑器/设置/右键菜单打开时让出按键。
- 标签面板：展示全部标签与数量、点击筛选、管理模式全局改名/删除；批量栏可加/移除标签。

### 发送、剪贴板与拖拽

- `lib/send.ts`：复制图片（主进程 `clipboard.write(ClipboardItem)`；GIF/WebP 在渲染层取首帧转 PNG）；分享（原文件写 `%TEMP%\HappyEmoji\share`，以 `text/uri-list`/CF_HDROP 写入剪贴板，GIF 保留动画）；另存为（原生保存对话框，默认落在默认保存位置）。临时分享文件启动时清理、退出时保留。
- 剪贴板收集：Electron 45 异步 `clipboard.read()` 取 `ClipboardItem`；全局热键由主进程 `globalShortcut` 注册并 `clipboard:image` 推给界面；自动监听默认关（1 秒轮询，启动时以当前内容为基线，应用内复制会刷新基线避免自收）；统一走 `importFiles`。
- 拖出：`webContents.startDrag` 原生文件拖拽，悬停/按下预读原图，`dragstart` 用同步 IPC 写 `%TEMP%\HappyEmoji\drag`；拖出前重新嗅探格式保证扩展名一致；拖拽图标用缩略图生成 64×64 PNG；原生拖拽期间用 `lib/drag.ts` 10 秒缓存记住 id，自家窗口收到 `Files` 拖放时恢复 id 并拦截导入覆盖层；Shift 拖动走自定义 MIME `application/x-happyemoji-assets`。拖拽临时文件启动与退出清理。
- 右键菜单为渲染层自定义浮层（视口收边、点外/Esc/滚动关闭），只针对单张资产。

### 备份、自动备份与回收站

- `lib/backup.ts`：`fflate` zip（`manifest.json` + `images/<id>.<format>` + `thumbs/<id>.webp`），不含回收站、不导出墓碑；合并导入按 hash 跳过、合集按名称合并；替换导入先解压校验每张资产图片存在，缺失直接报错不动本地，通过后一个事务清空 7 个仓库再恢复；替换后重置当前云会话 `lastSyncRev`/`lastSyncAt` 与合集删除记录。
- 自动备份 `lib/autoBackup.ts`：localStorage `happyemoji:auto-backup`（默认关、保留 5 份）；启动 8 秒后、窗口聚焦/页面可见、每 30 分钟检查，距上次成功 <24 小时或空库跳过；渲染层 `createBackup()` 生成 zip → `autoBackupLibrary` IPC → 主进程写到默认保存位置（或文档）下 `HappyEmoji 自动备份/HappyEmoji-自动备份-YYYYMMDD-HHmmss.zip`，按前缀清旧保留 `keep` 份；手动备份不受影响。
- 回收站：启动 `load()` 先按保留天数清 `deletedAt < cutoff`，再按容量上限从最早删除的开始删到总字节 ≤ 上限；设置修改时立即清理；`purgeTrashOverLimit` 使用元数据 `bytes` 估算、复用 `deleteAssetsPermanently`。

### 双端互传（LAN/USB）

- `src/main/lan.ts`：手动开启后监听 `0.0.0.0`（端口从 38473 顺延），6 位 PIN；接口 `GET /api/ping`、`GET /api/manifest`、`POST /api/backup`、`POST /api/library`、`POST /api/metadata`，数据接口校验 `X-Happy-Pin`；`POST /api/backup` 流式收包上限 512MB；manifest/library/metadata 通过 IPC 交渲染层处理（120 秒超时，library 60 秒），复用 `restoreBackup` / `createBackup` / `applyMetadataPatch`。
- 手机端发/收都先取电脑 manifest，按 hash 求差；资料（改名/标签/备注/收藏/合集加入）按 `updatedAt` 最近修改双向合并；删除/恢复按 `deletedAt`/`updatedAt` 与墓碑比较；冲突较旧一版写 `conflicts`（`source: 'lan'`）；无差异提示已是最新。
- USB：启动服务自动找 adb（`ADB_PATH`、`ANDROID_HOME`、`ANDROID_SDK_ROOT`、常见路径），对首台授权设备执行 `adb reverse tcp:<port> tcp:<port>`，停止时移除。
- 断点续传（2026-12-20）：上传改走 `POST /api/backup/chunk`（headers：`X-Happy-Upload-Id/Offset/Total/Final`、`X-Happy-Pin`、`X-Happy-File-Name`），`lan.ts` 用 `uploads` Map 按 offset 顺序追加分片（单片 ≤8MB，10 分钟过期），offset 小于已收字节时返回 `{ ok, received }` 让客户端对齐，final 且收齐后合并并走 `notifyBackup`；旧的 `POST /api/backup` 保留兼容。下载 `POST /api/library` 支持 `Range: bytes=start-`（返回 206 + `Content-Range`/`Accept-Ranges`），电脑端把打包结果按 hashes 缓存 60 秒避免每片重打包；客户端 `platform/capacitor.ts` 的 `sendLanBackup` 按 1MB 分片、`fetchLanBackup` 按 Range 分块，失败最多重试 4 次并从服务端/已下载 offset 继续。TLS 不做（见待办「明确不做」）。

### 云端同步与后端

- `server/`：Fastify 5 + Node 24 内置 `node:sqlite`，数据落 `server/data/`；`.env`：`PORT`、`DATA_DIR`、`JWT_SECRET`、`MAX_BLOB_BYTES`、`STORAGE_QUOTA_BYTES`（默认 512MB，仅展示用量）等。密码 `scrypt` 加盐；token 为 HMAC-SHA256 自签 JWT（7 天），payload `{ uid, ver, did?, exp }`，支持 `/api/auth/refresh`；`users.role` 为 `user/admin`，空库首个注册用户自动管理员，`ADMIN_USERNAMES`（逗号分隔不区分大小写）也会提升。
- 账号闭环：`users` 新增 `token_version`、`avatar`、`bio`、`disabled`；`devices` 新增 `revoked`。`requireUser` 校验账号存在、`disabled`、`payload.ver === token_version`、以及 `did` 对应设备未被下线，失败分别返回 `AUTH_*` / `ACCOUNT_DISABLED` / `DEVICE_REVOKED`。注册/登录可带 `deviceId` 写入 token；`POST /api/auth/logout` 下线当前设备（无 `did` 时自增 `token_version` 失效全部）；`POST /api/auth/password` 校验旧密码后 `token_version+1` 并返回当前设备新 token；`PATCH /api/me` 改昵称/头像/简介；`DELETE /api/me` 校验密码后 `deleteUserData`（事务内删帖子与 post-blobs、评论并回写计数、点赞收藏、举报、通知、设备、资产/合集/墓碑/blob 行与用户，最后删 `blobs/<uid>` 目录）。设备管理：`GET /api/devices`（含 `current`）、`DELETE /api/devices/:id`（置 `revoked=1`），被下线设备旧 token 401，重新登录时 `unrevokeDevice` 恢复。
- 自定义头像：`avatar` 字段支持空串、≤8 字符 emoji，或 `data:image/(png|jpeg|webp);base64,...`（整串 ≤80000 字符，`avatarSchema` refine 校验）；客户端 `lib/avatar.ts` 的 `fileToAvatarDataUrl` 用 `createImageBitmap` + canvas 居中裁方形并压成 96×96 WebP（0.82）data URL，个人页头像选择器 = 昵称首字 + 上传图片（实时预览）+ 16 个 emoji；`isImageAvatar` 判断后个人页、Feed 卡片、详情作者、评论、作者主页、用户管理统一渲染 `<img>` 或文字。头像随用户资料内嵌返回，不占 blob，不做独立头像文件。
- 限流（`rateLimit.ts` 进程内滑动窗口，单实例够用）：注册 20 次/小时/IP；登录 30 次/10 分钟/IP + 10 次/10 分钟/(IP+用户名)，成功后清计数；改密 10 次/10 分钟/用户；发帖 20 次/小时、评论 60 次/10 分钟、举报 30 次/小时；分享页匿名评论 20 次/10 分钟/IP；超限统一 429 `RATE_LIMITED`。
- 错误与文档：统一 `{ ok:false, error, code }`（`parseZod` → `INVALID_INPUT`、全局错误处理 → `INTERNAL_ERROR`/`PAYLOAD_TOO_LARGE`/`REQUEST_ERROR`，业务错误用 `sendError`）；`GET /api/openapi.json` 返回手写 OpenAPI 3.0.3 规范，`GET /docs` 是零依赖的自包含文档页（按标签分组、可搜索）；路由拆在 `src/routes/*`，`app.ts` 只注册插件与路由。
- 同步接口：`GET /api/sync/manifest?since=` 返回 `rev > since` 的资产与墓碑，并**始终返回完整合集小表与全量 active hash 索引**（合集按名称重映射 id，增量漏合集会导致 `collectionIds` 丢失；全量 hash 索引让客户端只上传云端没有的资产）；`PUT/GET /api/sync/blobs/:hash` 重算 SHA-256 校验；`POST /api/sync/metadata` 合并资产/合集/墓碑，收到更旧但内容不同的资料返回完整 `conflicts`；`POST /api/sync/delete` 提交墓碑并触发孤儿 blob 清理；`GET /api/sync/usage` 返回资产/墓碑/blob 数、字节与配额；`POST/GET /api/sync/logs` 记录与读取客户端同步历史（每用户保留 100 条，客户端同步成功后异步上报）。
- 孤儿 blob 清理 `purgeOrphanBlobs`：删除「已墓碑化（墓碑表或资产 `deleted_at`）且无 active 资产」的 blob，以及「无任何资产行且创建超过 24 小时」的上传残留；在 `sync/metadata`、`sync/delete` 后自动执行，另有 `POST /api/sync/gc` 手动触发。注意：永久删除后 blob 会被清掉，恢复需要客户端重新上传（客户端 hash 差集会自动补传；冒烟脚本已模拟重新上传）。
- 服务端数据模型：按 `user_id` 隔离；`assets` 带 `tags`/`collection_ids` JSON 文本、`updated_at`、`deleted_at`、`rev`、`ocr_text`；`tombstones` 存不在资产表的删除 hash；`user_state.revision` 为用户级单调修订号，每次写入 +1；新增 `notifications`（`type/actor_id/actor_name/post_id/comment_id/text/read/created_at`，每用户最多 300 条）、`admin_logs`（管理员操作审计）、`sync_logs`。旧库启动时 `PRAGMA table_info` 检测缺列并 `ALTER TABLE` 补齐，`CREATE TABLE IF NOT EXISTS` 建新表。
- 客户端 `lib/cloud.ts`（API/会话/设备/资料/改密/注销/用量/日志/通知）、`lib/cloudSync.ts`（清单/下载/上传/合并）、`lib/sync.ts`（时间戳/资料比较/冲突元数据/上传差异）。`library.ts` 的 `cloudLogout` 先调服务端下线当前设备再清本地；`cloudUpdateProfile`/`cloudChangePassword`/`cloudDeleteAccount` 同步更新本地会话；`cloudSyncNow` 成功后异步 `postSyncLog`。`ProfilePage` 改为两列 `.profile-col`：左列「当前账号 / 个人资料（头像首字 + 上传图片 + emoji、昵称、简介）/ 账号安全（改密/注销）」，右列「云端同步（状态、按钮、自动同步、用量条、最近同步历史，监听 `cloudSyncing` 结束后刷新）/ 登录设备（云端设备列表 + 本机信息）」。按 服务器+账号 存 `lastSyncRev`，只拉变更；本地空库或服务端 revision < 本地记录时回退 `since=0`；下载失败不推进 `lastSyncRev`。自动同步默认开启：启动/回前台/聚焦时静默检查，间隔至少 5 分钟。token 剩余 <48 小时先刷新；401 清会话提示重登。
- 冲突副本：云端覆盖与 LAN 跳过都写 `conflicts`，`ProfilePage` 展示「云端版本/我的版本」或「对方版本/我的版本」，可保留或恢复（恢复刷新 `updatedAt` 并立即同步）。
- 本地端到端已验证：写入 → 注册 → 上传 → 清空本地 → 下载 → 删除墓碑 → 墓碑拉回；Android 通过 `adb reverse` 验证注册、上传、自动同步与退出。新账号/通知/管理/用量/SSE 链路由 `server/test/api.test.mjs` 覆盖（13 组用例，`X-Forwarded-For` 隔离限流桶）。
- 实时推送（SSE）：`server/src/events.ts` 维护 `userId → { deviceId, res }` 连接集合，`emitToUser` / `broadcast` 写 `event: <name>\ndata: <json>`；`routes/events.ts` 的 `GET /api/events` 支持 `Authorization: Bearer` 或 `?token=`（`verifySession` 复用完整校验：禁用/版本/设备下线），`reply.hijack()` 后手写 SSE 响应头（`X-Accel-Buffering: no`）并 25 秒心跳，`request.raw.on('close')` 清理。事件：`notification`（`notifyUser` 写入/去重后带最新 `unread`）、`post`（发布/审核通过/申诉恢复时广播）、`sync`（`sync/metadata` 与 `sync/delete` 后按 `exceptDeviceId` 发给该用户其他设备）。客户端 `lib/realtime.ts` 用 fetch + ReadableStream 解析 SSE（可带 Authorization 头、AbortController 断开、2s 起指数退避重连、401/403 停止），`App.tsx` 登录后启动、监听 `sync` 触发静默同步（1.5 秒防抖）；`CommunityPage` 监听 `notification` 更新未读/刷新通知面板、监听 `post` 显示「社区有新内容」提示条；原 60 秒未读轮询降为 180 秒兜底。

### 社区

- 服务端表：`posts`、`post_items`、`post_likes`、`post_favorites`、`comments`、`comment_likes`、`post_views`、`reports`、`appeals`、`app_settings`、`notifications`、`admin_logs` 等；发布时把原图复制到 `post-blobs/<postId>/`（快照独立于用户图库），WebP 封面 `cover.webp`；`posts` 有 `view_count`/`import_count`，`comments` 有 `author_name` 与可空 `parent_id`。
- 评论点赞与 @提及：`POST /api/comments/:id/like` 切换 `comment_likes`，返回 `{ liked, likeCount }`，点赞通知评论作者（`comment_like`，按 actor+comment 去重，取消点赞删通知）；`GET /api/posts/:id/comments` 用子查询返回 `likeCount`/`liked`；评论创建时用 `/@([a-zA-Z0-9_-]{3,32})/g` 解析提及，跳过自己、帖子作者、被回复者（他们已有评论/回复通知），给其余用户发 `mention` 通知；客户端评论正文按同样正则高亮 `@xxx` 为 `.community-mention`，评论元信息加点赞按钮（`Heart` + 数量）。
- 帖子申诉：`POST /api/posts/:id/appeal`（仅作者、仅 `hidden` 帖子、同时只能有一条 `open` 申诉，限流 10 次/小时/用户）；`appeals` 表 `status: open/accepted/rejected`；`GET /api/posts/:id` 对作者附带最近一条 `appeal`；管理端 `GET /api/admin/appeals` 与 `POST /api/admin/appeals/:id/resolve`（`accept` 恢复 `published` 并广播 `post`、`reject` 保持隐藏，写审计日志并给申诉人发 `appeal_result` 通知）；`deletePostCompletely`/`deleteUserData` 同步清理 `appeals` 与 `comment_likes`；客户端被隐藏帖子详情显示申诉状态/理由输入框，管理页签新增「申诉」子视图。
- 分享页 OG 与缓存刷新：`share/:id` 输出 `og:type/og:site_name/og:url/og:title/og:description/og:image`、`twitter:card/title/description/image`、`canonical`；图片 URL 统一带 `?v=<post.updated_at>`（编辑/隐藏/恢复都会更新 `updated_at`），带 `v` 的图片响应 `Cache-Control: public, max-age=31536000, immutable`，相当于版本化 URL 刷新 CDN 缓存，不依赖 CDN API。
- 接口：`POST /api/posts` 支持 `collectionId` 或 `assetHashes`；`GET /api/feed` 支持搜索、`tag`、`before` 游标、`sort=popular`（热度 = 点赞 + 收藏×2 + 评论×3 + 导入×4，再除以 `(小时数+2)^0.6` 做时间衰减；在 JS 里算分排序后按 `offset` 分页）；详情、封面/图片、点赞/收藏、评论/回复、删除自己的帖子、`/api/my/posts`、`/api/my/favorites`（按收藏时间倒序公开帖最多 200）、`/api/tags/popular`（扫描公开帖 `tags` 计数）、`/api/posts/:id/package`（兼容整库 zip）、`PUT /api/posts/:id/cover`、举报、`GET /api/users/:id`（作者主页：资料、公开统计、公开帖子最多 30）。管理接口：`PATCH /api/posts/:id`、`GET /api/admin/posts`、`POST /api/admin/posts/:id/status`（`published/pending/hidden`）、`GET /api/admin/stats`（新增 `disabledUsers`）、`GET /api/admin/reports`、`POST /api/admin/reports/:id/resolve`、`GET/POST /api/admin/settings`（`post_review`）、`DELETE /api/admin/comments/:id`、`GET /api/admin/users`（搜索 + 资产/帖子数/最近活跃）、`POST /api/admin/users/:id/role`、`POST /api/admin/users/:id/status`（停用会 `token_version+1` 立即踢下线，不能操作自己）、`POST /api/admin/users/:id/password`、`GET /api/admin/logs`。所有管理写操作都写 `admin_logs`（`logAdmin`）。
- 评论回复：`parentId` 校验属于同一帖子且可见；返回 `parentId`/`replyToName` 与作者 `avatar`；客户端按 `parentId` 归到最近根评论只展示一层缩进；管理员删除评论用 `commentThreadIds` 递归删除子孙并按可见条数扣 `comment_count`，举报隐藏父评论同样级联隐藏。
- 通知中心：`notifyUser` 在评论（通知作者）、回复（通知被回复者，作者非同一人再通知作者）、点赞/收藏（通知作者，取消时删除对应通知）、评论点赞（通知评论作者）、@提及（`mention`，跳过已有评论/回复通知的人）、导入帖子（通知作者）、分享页匿名评论（通知作者）、举报处理结果（通知举报人，`allowSelf`）、申诉处理结果（`appeal_result`）时写入；点赞/收藏/导入用 `dedupe` 按 `type+actor+post` 去重并重新置未读，写入后 `emitToUser('notification')` 实时推送最新 `unread`。`GET /api/notifications?before=&limit=` 返回列表、未读数、`nextBefore`（附带帖子标题）；`GET /api/notifications/unread` 轻量轮询兜底；`POST /api/notifications/read` 传 `ids` 部分已读或不传全部已读。客户端 `CommunityPage` 顶部铃铛 + 未读角标（SSE 实时更新，进入页面拉取 + 180 秒兜底轮询），展开面板列表、全部已读、加载更早，点击单条标已读并跳转帖子；SSE `post` 事件触发「社区有新内容，刷新看看」提示条。
- 作者主页：`CommunityPage` 点 Feed 卡片/详情/评论里的作者名打开弹窗（头像、昵称、@用户名、角色、加入时间、简介、发布/获赞/被收藏/被导入统计、公开帖子列表，点帖子直接进详情）；Feed 封面沿用 `coverUrls` 缓存。
- 公开分享：`GET /share/:id` 自包含 HTML（标题/作者/日期/标签/图片网格/OG meta/评论区），`GET /share/:id/image/:itemId` 输出图片，`GET/POST /share/:id/comments` 匿名昵称评论（`allowRequest` 按 IP 10 分钟 20 条，通知作者）；仅 `status='published'` 可访问，隐藏/删除 404；文本 `escapeHtml`；`CDN_BASE_URL` 可替换图片前缀；图片缓存头公开 1 小时/登录态 1 天。
- 客户端：`lib/community.ts` + `CommunityPage.tsx`；页签「最新/热门/我的收藏/我的发布/管理/举报」（后两个仅管理员）；管理页签内再分「帖子审核 / 用户管理 / 审计日志」三个子视图；点标签统一回「最新」并按 `tag` 筛选；发布后自动取本地缩略图上传封面。
- 导入：`/api/posts/:id/package` 下载 zip → 客户端 `restoreBackup` 合并；多图按标题建合集，单图未分类。帖子是快照，编辑只改标题/描述/标签。
- 冒烟：`server/scripts/smoke.mjs` 覆盖注册→上传→资料→清单→冲突→下载→删除→恢复→增量→`sync/delete`→社区发布/Feed/互动/导入包/单张→编辑→分享页/评论→统计→封面→鉴权/跨账号→管理员隐藏/恢复/级联评论→举报/待审/统计；`SMOKE_USERNAME` 配合 `ADMIN_USERNAMES` 跑管理员链路。`server/test/api.test.mjs`（node:test，`npm --prefix server test`）覆盖资料修改、设备下线与重登、改密旧 token 失效、登录失败限流、互动通知/已读/去重、举报结果通知、审计日志、用户管理（角色/停用/重置密码/自操作保护）、同步用量/历史/孤儿 blob 清理、注销账号级联清理、OpenAPI 与 `/docs`。

### 网页端

- 适配层 `platform/web.ts`：`pickImages`（隐藏 `<input type=file multiple accept="image/*,.heic,.heif">`，window focus 延时判断取消）、`saveImage`/`saveLibrary`（Blob URL + `<a download>`）、`openLibrary`（选 zip 读字节）、`shareFile`（`navigator.share` 支持文件时用系统分享，否则回退下载）、`copyImage`（非 PNG 先 canvas 转 PNG，再 `navigator.clipboard.write([new ClipboardItem({'image/png': blob})])`；能力检测 `navigator.clipboard.write` + `ClipboardItem`，不支持时抛提示）、`ocrImage`（动态 `import('tesseract.js')`，单例 worker：`workerPath=/ocr/worker.min.js`、`corePath=/ocr/core`、`langPath=/ocr/tessdata`、`OEM.LSTM_ONLY`、`gzip:true`、`logger:()=>{}`，识别 Blob PNG 并返回 `{ text, confidence, durationMs }`）；其余桌面/Android 能力为空实现或抛「不支持」；`capabilities.systemDialog=true` 让 `importImages` 走文件选择，`ocr=true`，`clipboardImage` 按能力检测，`lan*`/`tray`/`autoBackup`/`galleryScan` 等 false。`platform/index.ts` 在非 Electron、非 Capacitor Native 时返回 `webPlatform`；像素工坊入口条件从「仅 desktop」放宽为「非 android」（`App.tsx` 详情按钮与像素化处理、`BatchPanel.tsx` 像素预设）。
- 云端默认地址：`lib/cloud.ts` 的 `defaultServer()` 在非 Electron/非 Capacitor Native、非 vite 开发端口（5173/5174/4173）且协议为 http(s) 时返回 `window.location.origin`，否则仍为 `http://127.0.0.1:8787`；`ProfilePage` 登录提示按 `platform.runtime === 'web'` 切换文案。
- 构建 `scripts/build-web-ocr.mjs`（`npm run web:build`）：先 `npm run build`，再把 `tesseract.js/dist/worker.min.js`、`tesseract.js-core` 的 3 个 LSTM `.wasm.js`（relaxedsimd/simd/普通，v7 按 CPU 能力自动选一个，wasm 内嵌）和 `resources/tessdata/{chi_sim,eng}.traineddata.gz` 复制到 `out/renderer/ocr/`（约 14.8MB，不进桌面安装包/APK；每次 `npm run build` 会清空 `out/renderer`，所以网页端需用 `web:build`）。
- 服务端同源托管 `server/src/static.ts`：`config.webDir` 依次取 `WEB_DIR`、`server/web`、`../out/renderer` 中第一个存在 `index.html` 的目录；`app.get('/')` 与 `app.get('/*')` 放在所有 API/`/docs`/`/share` 路由之后注册（静态/参数路由优先于通配），`/api/*` 未命中返回 JSON 404；路径 decode 后做 `path.resolve` 前缀校验防穿越；`/assets/*` 一年 immutable、`/ocr/*` 一天、`.html` no-cache，其余按扩展名给 MIME 并流式返回；无扩展名路径回退 `index.html`，缺 `index.html` 时返回 `WEB_NOT_BUILT` 提示。
- 本地验证（2026-12-20）：`npm run web:build` 后启动服务，`/`、`/assets/*`、`/ocr/worker.min.js`、`/ocr/tessdata/chi_sim.traineddata.gz`、`/api/health`、`/docs` 均 200，`/api/nope` 返回 JSON 404；用浏览器自动化验证网页版图库页渲染（导入图片按钮、图库/合集/回收站/社区/我的导航）、切到「我的」时服务器地址自动填当前 origin、切回图库无崩溃；OCR 浏览器端识别结果与像素工坊 iframe 尚未人工实测，部署后需补测。

### Android

- 平台适配：`platform/index.ts` 启动时选 `electron.ts`（包装 `window.happy`）或 `capacitor.ts`（FilePicker/Share/Filesystem + 自写插件）或 Web 兜底；组件只依赖 `platform` 与 `capabilities`，桌面专属入口隐藏。
- `ReceiveSharePlugin`：Manifest 声明 `ACTION_SEND` / `ACTION_SEND_MULTIPLE` + `image/*`，`singleTask`；冷启动 `load()` 读 `getIntent()` 存 `pending`，JS 调 `getPending()`；前台 `onNewIntent` 发 `shareReceived`；ContentResolver 读字节 Base64 交 `importFiles`，单张 ≤32MB、最多 20 张；`lastHandledIntent` 防重复。
- `HappyGalleryPlugin`：API 29+ MediaStore 写 `Pictures/HappyEmoji`（`IS_PENDING`），API ≤28 写公共 Pictures 并声明 `WRITE_EXTERNAL_STORAGE(maxSdkVersion=28)`。
- `RecentGalleryPlugin`：`READ_MEDIA_IMAGES`（≤32 用 `READ_EXTERNAL_STORAGE`）；按 `DATE_ADDED > 基线` 查 MediaStore，默认只匹配 `Pictures/WeiXin`、`WeiChat`、`MicroMsg`、`QQ`、`Tencent`（可选 `Screenshots`/`截图`），排除自己的 `HappyEmoji`；`scope` 支持 `chat` / `chat-screenshots` / 其它值（不过滤目录 = 所有相册图片）；返回元数据后按 `_ID` 读字节；JS 用 localStorage 存扫描基线，启动、`resume` 与前台每分钟（`App.tsx` 的 60 秒 interval，页面可见时）调用。扫描范围偏好 `happyemoji:auto-collect-scope`（`chat` / `chat-screenshots` / `all`，读写见 `prefs.ts` 的 `readGalleryScope`/`saveGalleryScope`，兼容旧的 `auto-collect-screenshots`），设置页用三段按钮切换。
- `SystemUiPlugin`：`setBars({ dark })` 在主线程设置 `navigationBarColor`/`statusBarColor`（浅 `#F7F4EE` / 深 `#1A1916`）与 `WindowInsetsControllerCompat` 的浅色状态栏/导航栏图标；`prefs.applyAppearance` 设置 `data-theme` 后派发 `happyemoji:appearance` 事件，`App.tsx` 监听并调用 `platform.setSystemBars?.(dark)`（`capacitor.ts` 通过 `registerPlugin('SystemUi')`，启动时也会同步一次）。Android 15+ 强制 edge-to-edge 时 `setNavigationBarColor` 可能被系统忽略，但图标深浅仍生效。
- `OcrPlugin`：`recognize({ data: base64 PNG })` 用 ML Kit 内置中文模型（`text-recognition-chinese:16.0.1`）离线识别；`MainActivity` 先注册插件；`capacitor.ts` 的 `capabilities.ocr = true` 并代理 `ocrImage`。插件依赖：`android/app/build.gradle` 的 `com.google.mlkit:text-recognition-chinese:16.0.1`。APK 增大主要来自 ML Kit 各 ABI 的 native 库；若需缩小可加 ABI 过滤/按 ABI 拆包（目前未做）。
- 五个插件（ReceiveShare / HappyGallery / RecentGallery / Ocr / SystemUi）都在 `MainActivity.onCreate` 的 `super.onCreate` 之前 `registerPlugin`。
- 构建：`capacitor.config.ts` 的 `webDir=out/renderer`；`android:sync` 先 build 再 `cap sync android`；`android:build` 出 debug APK（约 50MB，因 ML Kit 多 ABI）；`android:release` 出 `app-release.apk`（约 18MB，仅 `arm64-v8a`，v1.2 / versionCode 3）。2026-12-20 已重新构建 debug 包并 `adb install -r` 到 MAA-AN00（Android 17），冷启动正常、底部导航栏随浅色主题；release 包发版前再跑 `npm run android:release` 并复制到 `release/HappyEmoji-Android-1.2.apk`。
- Release 签名：`android/keystore/happyemoji-release.jks`（PKCS12，alias `happyemoji`，RSA 2048，有效期 10000 天）+ `android/keystore.properties`（storeFile/storePassword/keyAlias/keyPassword）；两者都被 `.gitignore` 忽略，不要提交、不要丢；丢失后将无法对同包名做覆盖升级。`android/app/build.gradle` 自动读取 properties（启动时文件缺失则 release 不签名）；当前 `minifyEnabled=false`、未开资源压缩；证书 SHA-256 `0dbefc0547be0c7cd714c0fa2988b803c0239e5861056790d42f27fbf04bebd6`（v2 签名）。`abiFilters 'arm64-v8a'` 写在 `defaultConfig`，所以 debug 包也只剩 arm64；需要老机型可在该处加 `armeabi-v7a`，或用 ABI split 分别出包。
- 限制：WebView IndexedDB 可能被回收（启动请求 `navigator.storage.persist()`，迁移仍靠 zip/云）；WebView 不能写位图剪贴板（复制图片入口隐藏）；无像素工坊；压感依赖设备手写笔与 WebView `PointerEvent.pressure`；相册自动收图只在前台每分钟 + 启动/回前台，不做后台常驻/杀进程后的定时扫描；视频转 GIF 入口在 Android 也有（Motion Photo），编解码受 WebView/Chromium 限制；Live Photo 同名 HEIC+MOV 自动配对主要在桌面端（Android 系统分享只收图片，仍可用视频转 GIF 手动选 MOV）。
- 真机回归（2026-12-18，MAA-AN00 / Android 17）：用 `npm run android:build` 同步覆盖旧版安装（原库保留，DB v6 正常）；搜索语法、体检、拼图 2×2、批量描边、GIF 编辑器与帧节奏自由控制点、回收站容量清理、设置项、保存到相册、系统分享前台/冷启动入库、详情单张 OCR 与批量 OCR 自动打标均通过（含中英混排，如「无语 打工人 收到 / OK 123 test」；置信度约 73%）。WebView 上拼图/大图处理明显慢于桌面（720×720 四图约数秒），无进度条；OCR 约 3–5 秒/张。

## 设计取舍与已知坑

- 微信规格（240×240、≤500KB、动图建议 ≤3 秒）随客户端可能变化，发版前真机实测；240×240 PNG 理论上不会超 500KB，JPEG 降级是保险但会丢透明。
- GIF 编码浏览器不原生支持，用 `gifenc`；解码 `gifuct-js` 的 delay 已是毫秒；逐帧导出会重新量化颜色；编码透明色必须挪到调色板第 0 位配合背景索引 0。
- 视频/动图抽帧**每次必须新建画布**（复用同一画布会只剩最后一帧）；GIF 解码先查帧数/像素上限，避免低端机 OOM。
- 描边不要用 Canvas `shadowBlur`/`strokeRect`；用 alpha 可分离最大值滤波两遍更稳定；动图裁透明边必须用全帧并集，否则逐帧尺寸不同会抖动；不透明图描边会得到画布边框是预期。
- 帧节奏自由模式用 5 个控制点线性插值而非任意贝塞尔：状态是一个定长数组，纯函数可测；0.5 为匀速基准，`applyFrameCurve` 预留第 6 个参数 `customPoints`；Math.round 各帧会让总时长有 ±几 ms 误差。草稿不保存帧结构/时长/曲线。
- 拼图预览只读缩略图，导出才读原图；方形网格与竖排长图共用 `collageLayout`；重排的拖拽序号就是 `order` 下标，超过容量的图只能在下方列表向前调；长图限制 12 张避免 canvas 过高。
- 搜索语法解析失败必须落回普通 token（如 `before:2026-13`、`size:abc`），不做错误弹窗；`tag:` 值不能含空格；`size` 默认字节，`before` 本地零点前；`tags` 与合集内嵌资产不建关联表。
- 替换导入复用 `restoreBackup({replace:true})`：先校验 zip 图片齐全再清空 7 个仓库；恢复后重置云端 `lastSyncRev` 与合集删除记录；它不清云端，已登录时下次同步仍可能拉回云端内容。
- 自动备份在渲染层生成 zip、主进程写盘/清理；只清理 `HappyEmoji-自动备份-*.zip`；24 小时最多一次，应用退出期间不运行。
- 回收站容量按资产 `bytes` 估算并优先删 `deletedAt` 最早的；永久删除写墓碑，墓碑不随整库备份导出。
- 同步：`lastSyncRev` 增量 + 全量 active hash 索引 + 合集全量；本地空库或服务端 revision 回退时走 `since=0`；下载失败不推进游标；云端/LAN 冲突共用 `conflicts`。
- 社区标签不建表，扫描公开帖 `tags` JSON 计数；收藏直接复用 `post_favorites`；评论 `parent_id` 支持多层但 UI 只显示一层缩进，删/隐藏父评论需级联。
- 自定义贴纸/笔尖存 data URL（贴纸 320px / 笔尖 128px），库在 localStorage（约 5MB 配额）不随备份/同步迁移；导出前必须等 `imageCache` 加载完成。
- 像素工坊 iframe 消息用 transfer 传 ArrayBuffer，宿主串行排队避免并发覆盖 source；单文件在 `file://` 下外部 Worker 可能被拦，已有主线程降级。
- 详情面板是纵向 flex + `overflow-y: auto`，子项需 `flex-shrink: 0`，预览高度 `clamp(120px, 34vh, 300px)`、`object-fit: contain`，否则长图会被压扁。
- Electron 45 剪贴板用异步 `clipboard.read()`；全局热键冲突时保留旧值；拖出前重新嗅探格式并重写扩展名，临时目录启动/退出清理；分享临时文件退出保留（剪贴板文件句柄失效问题）。
- 编辑器撤销只在当前内存；文字输入 900ms 合并；马赛克预览每次重建低分辨率画布，笔刷/图层多时略慢。
- 已知限制的完整清单见 [功能清单.md](./功能清单.md#已知限制)。

## 验证与调试

- 必过：`npm run typecheck`、`npm run build`；改服务端跑 `npm --prefix server run typecheck`、`npm --prefix server test`（构建 + node:test 自动化测试 25 组，自带临时数据目录）、`npm run server:smoke`（需先启动服务）。Android 改动跑 `npm run android:build` 并用 `adb install -r android/app/build/outputs/apk/debug/app-debug.apk` 验证启动（`adb logcat -d | grep FATAL` 无崩溃）。
- 纯函数（`lib/collage.ts`、`frameCurve.ts`、`outline.ts`、`health.ts`、`search.ts` 等）可直接用 `npx tsc <file> --ignoreConfig --outDir <tmp> --module commonjs --target es2020 --lib es2020,dom --skipLibCheck` 编译后 Node 断言；`outline.ts` 的 `dilateAlpha`/`alphaBounds` 可脱离 DOM 测。
- 真实 Electron：`$env:HAPPY_DEBUG_PORT='9225'; npx electron . --user-data-dir=<独立临时 profile>`（生产预览用 `npm run preview`），用 Node 内置 `WebSocket` 连 CDP；注入种数据时**先在事务外准备好 Blob**（在 IDB 事务里 `await canvas.toBlob` 会让事务失效报 `TransactionInactiveError`），`assets` 与 `blobs` 同一事务 put。
- UI 回归优先覆盖：
  - 拼图：3×3/1080 白底间隔 12 检查格心颜色、间隔与圆角色；拖拽/上下按钮重排后颜色顺序变化；竖排长图 720 宽 9 张应为 720×6384；2×2 网格 720×720。
  - 描边/裁边：批量 240×240 → 260×260（宽度 4%）；动图各帧尺寸一致；编辑器导出勾选后原图尺寸变化、微信规格仍 240×240。
  - 帧曲线：自由模式 5 个控制点、向上拖中间点后折线抬高、应用提示「已把「自由」应用到 N 帧」。
  - 体检：六类计数、GIF 超 3 秒修复后实测 ≤3000ms、修复原图进回收站、无标签批量打标。
  - 回收站：3×100MB 资产在上限 200MB 时启动自动清到 2 张；设置行显示当前张数/占用。
  - 搜索语法：`tag:猫`、`fav:`/`fav:false`、`gif:`、`size:>500k`、`before:2026-01` 及组合，无效值回退普通关键词。
  - 账号与通知：个人页改昵称/头像/简介后社区帖子与评论作者名同步；改密后另一设备同步被踢（401 清会话提示重登）；设备列表下线非本机设备后该设备失效、下线本机触发退出；注销账号需密码且本地图库保留；B 点赞/评论/回复/收藏/导入 A 的帖子后 A 铃铛出现未读，点开标已读并跳到帖子；点作者名打开主页弹窗；管理员在「用户管理」停用/重置密码后对方掉线、在「审计日志」看到对应记录；`/docs` 可搜索并列出全部接口。
- Android 真机：用 `adb shell am start -a android.intent.action.SEND -t image/png --eu android.intent.extra.STREAM content://media/external/images/media/<id> -n com.happyemoji.app/.MainActivity -f 0x1` 模拟系统分享时，需先 `adb shell pm grant com.happyemoji.app android.permission.READ_MEDIA_IMAGES`（真实应用分享会自带 URI 授权）；验证完记得清理测试资产、相册/Download 文件与 localStorage 偏好。
- 服务端：`npm run server:smoke`；需要管理员链路时设 `SMOKE_USERNAME` 并让服务端 `ADMIN_USERNAMES` 包含同名账号。
- 端到端手工：桌面备份往返（导出→清空→导入/替换）、云同步（清本地→拉回墓碑）、社区发布/导入、Android 真机分享/相册自动收图/保存相册/`adb reverse` 云同步。
- 调试小技巧：Electron CDP 用 `Input.dispatchMouseEvent` 可验证普通拖动与指针捕获；HTML5 拖拽在 CDP 下可能不触发 `drop`，可用 `new DataTransfer()` + 合成 `DragEvent('dragstart'/'dragover'/'drop')` 验证 handler，并用真实鼠标验证指针拖动（如曲线控制点）。
- 手工验证完关闭后台 Electron 进程并清理临时 `--user-data-dir`；测试数据不要写进用户真实 profile。

## 部署（测试机已上线，正式 HTTPS 待做）

- 当前测试环境（2026-12-20）：阿里云 ECS 华北2（北京），Ubuntu 22.04，2 核 2G，公网 IP `123.57.180.21`；代码在 `/opt/happyemoji`（`release/happyemoji-server-test.zip` 的 `dist` + `src` + `package*.json`），Node 24（nodesource），`npm ci --omit=dev --registry=https://registry.npmmirror.com`，`.env` 里 `PORT=8787`、`DATA_DIR=/opt/happyemoji/data`、随机 `JWT_SECRET`；systemd 单元 `happyemoji.service`（`Restart=always`、`journalctl -u happyemoji`），备份脚本 `/opt/happyemoji/backup.sh` + crontab 每天 03:30，数据在 `/opt/happyemoji/data`。客户端服务器地址填 `http://123.57.180.21:8787`（公网 IP + 非 80/443 端口，大陆地域不需要备案；客户端 `normalizeServer` 允许 http，Android 清单 `usesCleartextTraffic=true` 所以能直连）。桌面 dev 已走通注册、上传、同步。**仅测试用**：明文 HTTP、无域名/证书。FinalShell 终端一次粘多行会被吞行，需一行一行粘。
- 测试机更新到新版本（2026-12-20 最新包：账号/通知/管理 + 自定义头像 + SSE + 评论点赞/@提及/申诉 + OG 版本缓存 + 网页端同源托管）：新包 `release/happyemoji-server-update.zip`（38 个文件，递归含 `dist`、`dist/routes`、`src`、`test`、`package*.json`）；上传后逐行执行 `unzip -o ~/happyemoji-server-update.zip -d /opt/happyemoji` → `cd /opt/happyemoji && npm ci --omit=dev --registry=https://registry.npmmirror.com`（依赖未变可跳过）→ `systemctl restart happyemoji` → `curl http://127.0.0.1:8787/api/health`。网页端：把本地 `npm run web:build` 生成的整个 `out/renderer` 目录传到 `/opt/happyemoji/web`（`config.webDir` 默认 `server/web` 即 `/opt/happyemoji/web`），访问 `http://<服务器>:8787/` 即可。旧库启动会自动 `ALTER TABLE` 补列并 `CREATE TABLE IF NOT EXISTS` 建 `comment_likes`/`appeals` 等新表，无需手动迁移；旧 token 无 `ver`/`did` 仍按版本 0 有效。**打 zip 时注意递归打包 `dist/routes/` 与 `src/routes/`，漏了会启动报 ERR_MODULE_NOT_FOUND 并循环重启（`activating`）。**
- 测试机运维（文件在 `deploy/systemd/happyemoji.service`、`deploy/scripts/backup-node.sh`，打包为 `release/happyemoji-ops.zip`，解压到 `/opt/happyemoji/ops`）：systemd 单元 `WorkingDirectory=/opt/happyemoji`、`ExecStart=/usr/bin/node dist/index.js`、`Restart=always`，日志走 `journalctl -u happyemoji`；备份脚本（无 Docker 版，`APP_DIR` 默认 `/opt/happyemoji`）用 `VACUUM INTO` 出快照 + `cp -a` 复制 `blobs`/`post-blobs` 到 `/opt/happyemoji/backups/<时间戳>/`，保留最近 14 份；crontab 每天 03:30 跑一次，日志追加到 `/opt/happyemoji/backup.log`。已在本地复制开发库干跑通过（快照可读、表数据完整）。
- 组成：`server/Dockerfile`（node:24-alpine 多阶段构建，`npm prune --omit=dev`，内置 `HEALTHCHECK` 打 `/api/health`）；`deploy/docker-compose.yml` 起 `api`（构建 `../server`）、`nginx:1.27-alpine`（80/443）、`certbot/certbot`（续期循环）。
- 目录与数据：宿主机 `deploy/data` 挂容器 `/data`（`happyemoji.db`、`blobs/`、`post-blobs/`）；SQLite 里 blob 存的是容器内绝对路径 `/data/...`，**卷挂载点不要改**。容器内固定 `HOST=0.0.0.0`、`PORT=8787`、`DATA_DIR=/data`，其余变量（`JWT_SECRET`、`TOKEN_TTL_SECONDS`、`MAX_BLOB_BYTES`、`ADMIN_USERNAMES`、`CDN_BASE_URL`）与 `DOMAIN`、`CERTBOT_EMAIL` 都写在 `deploy/.env`（模板 `deploy/.env.example`，已被 `.gitignore` 忽略）。api 不对宿主机暴露端口，只走 nginx。
- Nginx 两套模板：`bootstrap.conf.template` 仅 80（ACME 校验 + 反代，证书未签发时用）；`https.conf.template` 80 校验并 301 跳 443 + 443 反代。nginx 启动命令按 `/etc/letsencrypt/live/$DOMAIN/fullchain.pem` 是否存在自动选模板并 `envsubst` 渲染；每 6 小时 `nginx -s reload` 一次加载续期后的证书。`client_max_body_size 64m`（≥ 单文件 50MB 与 JSON 12MB；调大 `MAX_BLOB_BYTES` 时同步调大）。
- 反代真实 IP：`server/src/app.ts` 的 Fastify 开了 `trustProxy: true`，匿名评论限流（`request.ip`）按 `X-Forwarded-For` 计，不再全站共用 nginx 容器 IP 一个桶。
- 上线步骤（Linux 服务器，装 Docker + compose 插件；安全组放行 22/80/443；域名 A 记录指到服务器；大陆地域需先 ICP 备案）：
  1. 拉代码到服务器，`cp deploy/.env.example deploy/.env`，改 `DOMAIN`、`CERTBOT_EMAIL`、`JWT_SECRET`、`ADMIN_USERNAMES`。
  2. `cd deploy && docker compose up -d api nginx`（先以 HTTP 引导配置跑起来）。
  3. `bash deploy/scripts/issue-cert.sh`：确认 api/nginx 已起 → `docker compose run --rm --entrypoint certbot certbot certonly --webroot` 签证书 → 重启 nginx 自动切 HTTPS。
  4. `docker compose up -d` 把 certbot 续期容器也拉起来；桌面/Android 的服务器地址填 `https://<DOMAIN>`。
- 备份：`bash deploy/scripts/backup.sh`（api 在跑也可执行）：在 api 容器里用 `node:sqlite` 的 `VACUUM INTO` 生成一致性快照（WAL 模式安全）→ 移到 `deploy/backups/<时间戳>/happyemoji.db`，再 `cp -a` 复制 `blobs`、`post-blobs`；默认保留最近 14 份（`KEEP` 可覆盖），放服务器 crontab 每天跑一次。恢复：停 api，把备份的 `happyemoji.db`、`blobs`、`post-blobs` 覆盖回 `deploy/data` 再起。脚本默认以有权限写 `deploy/data`（root/sudo）的账号执行。
- 资源：2 核 2G 单机足够；不跑 Redis/MinIO/Postgres/K8s。仅 LAN 保留 `usesCleartextTraffic`，云端全 HTTPS；之后需要多实例再迁 Postgres。
- 网页端部署：本地 `npm run web:build` 生成 `out/renderer`（含 `ocr/`）；测试机/正式服务器把整个 `out/renderer` 目录上传到 `/opt/happyemoji/web`（或 `deploy/data` 同级并设 `WEB_DIR`），服务端启动即自动托管（`config.webDir` 默认找 `server/web`，部署时 serverRoot 是 `/opt/happyemoji`，所以 `/opt/happyemoji/web` 直接生效，无需改 `.env`）；`http://<服务器>:8787/` 即网页版，`/docs`、`/share/:id`、`/api/*` 同域。正式对外建议走 HTTPS（剪贴板/持久存储需要安全上下文）。
- 验证状态：本机没有 Docker，`deploy/` 的容器未实跑；已验证 `server` typecheck/build、冒烟全通过（含 trustProxy 改动）、`VACUUM INTO` 快照脚本在本地 Node 24 跑通、compose YAML 可解析、两个 shell 脚本 `bash -n` 通过、nginx 启动命令 `$$` 转义核对。测试机（直跑 Node，不经过 nginx）已验证公网 `/api/health` 与桌面 dev 注册/同步。正式上线后还需补做：systemd 开机自启与日志、每日备份 cron 与恢复演练、证书签发/续期、`https://<DOMAIN>/api/health`、桌面与 Android 真机连云端同步/社区/分享页。
- Android 已配置自签名 release APK（arm64-v8a，约 18MB，v1.1 / versionCode 2），可直接侧载分给同学朋友；上架商店、发布签名密钥保管、32 位老机型兼容与整库导入/视频转 GIF 真机回归按需再补。

## 文档约定

- 只维护三份：`功能清单.md`（产品视角：有什么、限制）、`待办.md`（产品视角：还要做什么）、`DEV.md`（老大视角：怎么实现、怎么跑、坑与决策）。
- 功能变化先更新 `功能清单.md`；完成待办把它从 `待办.md` 移走；实现细节/踩坑更新 `DEV.md` 对应小节。不写按日期堆叠的长记录，不重复维护清单。
