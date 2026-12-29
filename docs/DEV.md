# 开发手册（交接给未来的老大）

- 更新时间：2026-12-29
- 用途：恢复开发上下文：怎么跑、代码在哪、数据怎么存、关键实现与踩坑。
- 先看：已有功能见 [功能清单.md](./功能清单.md)，未完成待办见 [待办.md](./待办.md)，AI 工坊细节与路线见 [AI工坊.md](./AI工坊.md)。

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
npm --prefix server test  # 后端自动化测试（构建后 node --test test/api.test.mjs test/ai.test.mjs，28 组，临时数据目录，无需先起服务）
npm run server:loadtest -- --users 10 --assets-per-user 5 --asset-bytes 1024 --cleanup  # 造数压测脚本（默认小规模，大文件量需 --yes）
bash deploy/scripts/issue-cert.sh  # 服务器首次签证书并切 HTTPS（需 Docker）
bash deploy/scripts/backup.sh      # 服务器在线备份（SQLite 快照 + blob 硬链接，保留 14 份）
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
| 生成工具 | `NewCanvasDialog.tsx` 新建空白；`GifMakerDialog.tsx` 制作动图；`VideoGifDialog.tsx` + `lib/video.ts` 视频转 GIF；`EmojiSetDialog.tsx` 制作套图；`CollageDialog.tsx` + `lib/collage.ts` 拼图/长图；`EmojiStudio.tsx` + `lib/emoji.ts` + `lib/emojiCatalog.ts` + `assets/emoji/*.svg` Emoji 贴纸（Twemoji 离线素材转 PNG） |
| 像素工坊 | `pixel-studio/` 只读上游 PixelsImage 拷贝（含宿主 `host.ts`、`emojiPresets.ts`、主题）；`components/PixelStudio.tsx` 全屏宿主；`PixelBatch.tsx` 批量像素化；`scripts/build-pixel-studio.mjs` 离线构建；`src/renderer/public/pixel-studio/` 生成产物 |
| AI 表情工坊 | 服务端 `server/src/ai/`（`types.ts` 接口与 `AiError`、`mock.ts` 纯代码占位图、`png.ts` 极简 PNG 编码、`comfyui.ts` 本地 ComfyUI 工作流注入与轮询、`openai.ts` OpenAI 兼容、`index.ts` 按 env 选 Provider）、`server/src/routes/ai.ts`、`server/workflows/`（Qwen-Image 2.1 文生 / 编辑示例）；客户端 `lib/ai.ts` API 封装、`lib/aiPresets.ts` 风格/情绪/编辑预设、`lib/aiPost.ts` 去白底/裁边/描边、`lib/aiCards.ts` 角色卡、`components/AiStudio.tsx` 界面；详见 [AI工坊.md](./AI工坊.md) |
| 数据与核心 | `lib/db.ts` IndexedDB v6；`lib/library.ts` Zustand store（导入/批量/OCR/备份/同步/编辑动作）；`lib/backup.ts` zip 备份/合并/替换；`lib/autoBackup.ts` 自动备份；`lib/prefs.ts` localStorage 偏好；`lib/grid.ts` 排序/缩略图偏好；`lib/search.ts` 搜索与语法 |
| 媒体工具 | `lib/gif.ts` GIF 解码/编码/时长；`lib/batch.ts` 批量转换；`lib/health.ts` 体检规则；`lib/webp.ts` 动画 WebP；`lib/heic.ts` HEIC；`lib/image.ts` 格式嗅探/缩略图/SHA-256；`lib/ocr.ts` OCR 预处理与候选标签；`lib/similar.ts` + `similarHash.ts` dHash |
| 发送与交互 | `lib/send.ts` 复制/分享/另存；`lib/drag.ts` 拖出资产缓存与内部 MIME；`platform/`（`index.ts`/`electron.ts`/`capacitor.ts`/`web.ts`/`types.ts`）平台适配，`web.ts` 为浏览器轻量端实现 |
| 同步与社区 | `lib/cloud.ts` 云 API/会话；`lib/cloudSync.ts` 云同步；`lib/sync.ts` 同步公共逻辑；`components/ProfilePage.tsx` 我的；`lib/community.ts` + `CommunityPage.tsx` 社区 |
| Android 原生 | `android/app/src/main/java/com/happyemoji/app/ReceiveSharePlugin.java`（系统分享）、`HappyGalleryPlugin.java`（保存相册）、`RecentGalleryPlugin.java`（微信/QQ 相册扫描）、`OcrPlugin.java`（ML Kit 文字识别） |
| 服务端 | `server/` 独立 npm 包：Fastify 5 + `node:sqlite`；`src/db.ts` 迁移/事务封装/表类型与热点索引；`src/auth.ts` JWT/异步 scrypt 密码/鉴权；`src/storage.ts` 流式 blob 上传、图片文件头校验、配额与磁盘余量、原子写文件；`src/helpers.ts` 校验 schema、行转换、批量帖子摘要、注册治理设置、通知、审计、删帖/删号、孤儿 blob 清理；`src/rateLimit.ts` 进程内滑动窗口限流；`src/events.ts` SSE 连接池与推送；`src/openapi.ts` OpenAPI 规范与 `/docs` 页面；`src/static.ts` 同源托管网页端静态文件；`src/routes/`（auth/sync/community/notifications/admin/share/events）；`src/app.ts` 只做组装；`scripts/smoke.mjs` 冒烟、`scripts/loadtest.mjs` 造数压测、`test/api.test.mjs` node:test 自动化测试；`Dockerfile` 镜像 |
| 部署 | `deploy/`：`docker-compose.yml`（api + nginx + certbot）、`.env.example`、`nginx/bootstrap.conf.template`（HTTP 引导）与 `https.conf.template`、`scripts/issue-cert.sh`、`scripts/backup.sh` |
| 配置与文档 | `electron-builder.yml`、`capacitor.config.ts`、`build/icon.png`、`resources/tessdata/`、`docs/`（本手册、功能清单、待办、AI工坊） |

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
- localStorage 偏好（`lib/prefs.ts`）：`happyemoji:show-card-name`、`export-preset`、`auto-draft`、`theme`、`accent`、`font-scale`（compact / standard / large / xlarge，写入 `html[data-font-scale]`）、`overlay-blur`（`html[data-overlay-blur]`，默认开）、`layout-sidebar-width`、`layout-detail-width`、`layout-editor-width`、`editor-panel-collapsed`、`search-history`、`trash-retention-days`、`trash-limit-mb`、`auto-collect-gallery`、`auto-collect-screenshots`、`gallery-scan-at`、`lan-address`、`lan-pin`、`clipboard-watch`、`auto-backup`（`lib/autoBackup.ts` 读写）；手动排序顺序 `happyemoji:manual-order`（`lib/manualOrder.ts`，资产 id 数组，只存本机）。默认保存位置与全局热键在主进程 `userData/settings.json`。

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

- 详细记录见 [AI工坊.md](./AI工坊.md)（功能、架构、工作流、本地 ComfyUI 配置与实测、后续模型 / 云端路线、坑）。
- 速览：服务端 `server/src/ai/`（`mock` / `comfyui` / `openai` 兼容 Provider，`routes/ai.ts` 提供 `GET /api/ai/status`、`POST /api/ai/generate`、`POST /api/ai/edit`，按用户共用限流）；客户端 `lib/ai.ts`、`lib/aiPresets.ts`、`lib/aiPost.ts`、`lib/aiCards.ts`、`components/AiStudio.tsx`（文生表情 + 参考图改图 + 角色卡雏形 + 去白底 / 描边 / 入库）。
- 关键配置（`server/.env`，模板见 `.env.example`）：`AI_PROVIDER`（默认 `mock`；本地 `comfyui`；云端 `openai`）、`COMFYUI_BASE_URL`、`COMFYUI_WORKFLOW`（文生）、`COMFYUI_WORKFLOW_EDIT`（参考图编辑，留空禁用编辑）、`AI_TIMEOUT_MS`、`AI_RATE_LIMIT`。仓库自带 Qwen-Image 2.1 示例工作流 `server/workflows/qwen-image-2.1-t2i.json` 与 `qwen-image-2.1-edit.json`（同一套模型即可文生 + 改图）。
- 本地使用：保持 ComfyUI 开着（默认 8188）→ `npm run server:dev` → 网页 `http://127.0.0.1:8787/` 或桌面端服务器填 `http://127.0.0.1:8787` → 图库顶部「AI 工坊」。没 ComfyUI 时用 `AI_PROVIDER=mock` 离线演示。
- 测试：`server/test/api.test.mjs` 覆盖 AI 接口与限流；`server/test/ai.test.mjs` 覆盖 Mock、工作流替换（`applyWorkflow` / `applyEditWorkflow`）、假 ComfyUI（上传参考图 / 轮询 / 裁剪 LoadImage / 错误）、OpenAI 兼容（文生 + edits）；`npm --prefix server test` 共 28 组。

### 生成工具与批处理

- `lib/batch.ts`：静图读原图 → `createImageBitmap` → 画布 → 编码；动图 `decodeGif` → 逐帧处理 → `encodeGif`。模式：微信规格（中心正方形裁切 240×240，超 500KB 静图转 JPEG，动图复用降色/隔帧）、缩放（最长边 32–2048 不放大）、描边（`outlineCanvas`/`outlineSequence`，后缀「描边」）；可选 `trimGifMs`（体检裁 3 秒用，按累计时长截断最后一帧）。结果新资产入库、SHA-256 去重，可选原图移入回收站。
- 体检 `lib/health.ts` + `HealthPanel.tsx`：`collectHealthIssues` 只读元数据；GIF 时长用 `gifDurationMs` 读 GCE delay，按 `id + hash` 缓存；修复全部复用 `batchConvert` / `batchAddTag`，不另建压缩管线；默认修复后原图移入回收站。
- 制作动图 `GifMakerDialog.tsx`：多选资产按顺序取首帧，画布跟随第一张（最长边 ≤1024）/240/512，背景透明/白/黑，每帧 40–2000ms，桌面 ≤60 帧/手机 ≤30 帧；`encodeGif` 后 `saveExport`。
- Emoji 贴纸：素材为 Twemoji 15.1.0（`jdecked/twemoji`，CC-BY 4.0）精选 931 个 SVG，离线存放在 `src/renderer/src/assets/emoji/`；中文标签 / 关键词由 `emojibase-data@15.1.0` 的 `zh/compact.json` + `en/compact.json` 合并生成 `lib/emojiCatalog.ts`（8 类：笑脸 / 手势 / 动物 / 自然 / 美食 / 活动 / 物品 / 符号，含 168 / 156 / 153 / 28 / 135 / 85 / 155 / 51 个；全部支持 Emoji 15.1）。`lib/emoji.ts` 用 `import.meta.glob('../assets/emoji/*.svg', { query: '?raw', import: 'default', eager: true })` 把 SVG 以字符串打进渲染层，预览走 `data:image/svg+xml` 缓存（离线、无需网络）；导出时把 `<svg>` 注入 `width/height=size` 再画到 canvas（240 / 512，透明或白底 `toBlob('image/png')`），避免 file:// 跨源污染；`EmojiStudio.tsx` 页面（`ToolView='emoji'`，`PAGE_META` + 侧边栏「创作 → Emoji 贴纸」+ 移动端顶栏「Emoji」按钮）支持中英文关键词搜索（空格分词全命中）、分类、120 个分页加载、跨分类多选、全选当前 / 清空、进度与错误提示；入库走 `library.ts` 的 `saveStickerBatch(files, 'Emoji')`（复用 SHA-256 去重 / 回收站恢复 / 补齐 `Emoji` 标签，一次 `refresh()`，重复生成提示「已经生成过，直接复用」）。运行体积增加约 2MB（SVG raw 1.6MB + catalog 0.27MB），素材来源与许可写在页面底部与使用说明。
- 制作套图 `EmojiSetDialog.tsx`：内置 4 种文字样式 + 编辑器文字模板；构造 `TextLayer` 用 `buildWorkingCanvasFromSource` + `renderExport` 批量渲染；最多 20 条文案、40 张结果；动图取首帧。
- 拼图 `CollageDialog.tsx` + `lib/collage.ts`：`collageLayout(outputWidth, columns, rows, gap)` 为方形网格与 1 列竖排长图共用，格宽 `floor((width - gap*(cols+1))/cols)`，高度由行数推导，格子居中；`coverSourceRect` 居中 cover 裁切。预览用 CSS grid + `Thumb`（不读原图），导出才 `getOriginal`；画布逐格 `clip()` 圆角绘制，底色/透明、720/1080/1440 宽；预览格子支持 HTML5 拖拽重排，下方复用 `gif-maker-list` 上下移动；长图上限 12 张。

### 搜索、网格与标签

- 搜索 `lib/search.ts`：`normalize`（NFKC/lowercase/trim）+ `tokenizeQuery` 空格分词；`parseSearchQuery` 在分词阶段解析 `tag:`/`fav:`/`gif:`/`size:`/`before:` 为 `{tokens, filters}`，失败原样落回 token；`matchesSearchFilters` 只读元数据先过滤，再 `matchesSearchTokens` 做包含 + `pinyin-pro` 全拼/首字母/顺序跳字；索引按资产签名缓存（名称/标签/备注/ocrText），拼音懒计算。搜索历史最多 8 条。
- 网格 `AssetGrid.tsx`：按行虚拟化（视口 + 上下 2 行缓冲），卡片固定正方形（平铺模式为横向卡片），列数由视口宽/缩略图尺寸算出；`rAF` 合并滚动；模块内上限 240 的 LRU 缩略图 URL 缓存；收藏星标与 GIF/回收站角标避让。`layoutMode: 'icons' | 'tiles'`：`icons` 用 `tileSize`（滑杆 72–320px）算列宽与行高，`tiles` 以最小列宽 200px、行高 64px（`.card.tile-card` 内 `.tile-thumb` + `.tile-name` + `.tile-meta` 显示格式 / 体积 / 尺寸，选中 / 多选 / 收藏 / GIF / 回收站状态与拖拽逻辑复用）；`lib/grid.ts` 导出 `TILE_PRESET_XL=288`、`TILE_PRESET_SM=84`、`readGridLayoutMode/rememberGridLayoutMode`（`happyemoji:grid-layout-mode`）；`App.tsx` 在网格头部渲染 `.density-presets`「超大 / 小 / 平铺」按钮（`applyDensityPreset`，平铺再点回图标并保留原 tileSize），仅图标模式显示缩略图大小滑杆。
- 列表 `AssetList.tsx`：按行虚拟滚动（`ROW_HEIGHT=56`、上下 6 行缓冲），`ResizeObserver` 量视口高度、`resetKey` 重置滚动、选中项自动滚入视野；表头与行均用 flex 布局（列宽由 CSS 变量 `--w-<col>` 控制 flex-basis，剩余空间由 `.list-filler` 吸收，`min-width:0` 允许压缩），因此隐藏列后表头与行天然对齐；CSS container queries（`.list-wrap` 为 `inline-size` 容器）在 ≤900px 隐藏合集 / 日期、≤620px 再隐藏标签 / 尺寸 / 格式；视图偏好存 `lib/prefs.ts` 的 `happyemoji:library-view-mode`（`grid|list`）；`App.tsx` 顶部头部渲染 `.view-toggle` + 列表模式「列」菜单（`LIST_COLUMN_OPTIONS` 7 个可选列，隐藏列表存 `happyemoji:list-hidden-columns`，名称固定显示；表头与行对 dims / size / date / uses 与 tags / collections / format 一样按 `hiddenSet` 条件渲染），列表模式隐藏缩略图大小滑杆。列宽拖动在 `AssetList` 内用 window pointermove/pointerup 实现（`LIST_COLUMN_WIDTH_LIMITS` 各列最小 / 最大宽，存 `happyemoji:list-column-widths`，双击表头分隔线 `.list-resizer` 删除该列自定义宽度）。
- 列表排序与排序方向：`lib/grid.ts` 的 `SortKey` 新增 `dims`（按 `width×height` 面积降序，`SORT_OPTIONS` 同步新增「尺寸」）；`SortDir = 'asc'|'desc'`、`defaultSortDir(sort)`（名称 / 最早为 asc，其余 desc）、`sortAssets(assets, sort, manualOrder, dir)` 先按自然方向排序，若 `dir` 与自然方向相反则整体反转（`manual` 忽略方向）；`App.tsx` 维护 `sortDir` 并持久化 `happyemoji:sort-dir`（`readSortDir` / `rememberSortDir`，`manual` 固定 desc）；列表表头可排序列为 名称 / 尺寸 / 体积 / 时间（`newest`↔`oldest` 切换）/ 使用（`used` 方向切换），`handleListSort` 处理切换逻辑，列头显示 `ChevronUp / ChevronDown`。选择排序下拉时方向重置为该排序自然方向；`filtered` 与 `gridResetKey` 加入 `sortDir`。
- 智能视图：`App.tsx` 定义 `SmartView = 'recent'|'unused'|'untagged'` 与 `SMART_VIEWS`（label / hint / 空状态文案），侧边栏「图库」下方渲染 `.smart-views` 三枚紧凑芯片（带数量，`smartCounts` 从 `assets` 统计：recent = `useCount>0 || lastUsedAt!==undefined`，unused = 其补集，untagged = `tags.length === 0`）；`filtered` 按 `smartView` 过滤（仅 library），与合集 / 标签 / 搜索可叠加；`selectSmartView` 与 `selectCollection` 互斥并清理其他筛选，切到 recent 时 `setSort('used')`；再点一次或「清除筛选」取消；`switchView` / `handleSaved` / 批量创建 / 新建空白 / AI 打开编辑器时清空 `smartView`。
- 多选范围连选：`handleCardSelect` 在 `selectMode` 下用 `selectAnchorRef` 记录上次普通点击的 id；Shift + 点击时在 `filtered` 中取 anchor 到目标的区间并并入 `selectedIds`（网格 / 列表通用，收件箱同样生效）；退出多选时 `selectMode` 效应清空 anchor。
- 手动排序插入：`manualDropEnabled = view==='library' && !selectMode && pickerMode!=='pixel'`（不再限定 `sort==='manual'`，Alt 拖动在任何库内排序下都可插入）；`handleCardDragStart` 在 `event.altKey && manualDropEnabled` 时写 `ASSET_DRAG_TYPE` + `MANUAL_ORDER_DRAG_TYPE`（源 id）并设置 `.manual-order` 拖放监听，不启动原生拖出；网格卡片按 `clientX` 与中点、列表行与平铺卡片按 `clientY` / `clientX` 决定 `before/after`，`.drop-before/.drop-after` 显示插入线；`insertManualOrder` 以全局 `assets` 的 `sortAssets(assets, sort, manualOrder)` 为基准移除源后按目标下标前 / 后插入并 `saveManualOrder`，若当前不是手动排序则自动 `setSort('manual')`；`autoScrollForManualDrag` 在根 / 卡片 `dragover` 中靠近 `.grid-viewport, .list-viewport` 上下 56px 时每次滚动 22px。Shift + 点击交换逻辑保留。
- 拖拽入口行为：普通左键拖动（无修饰键）始终优先 `platform.startDrag` 原生拖出（`event.preventDefault()` 取消 HTML5 拖拽；文件未就绪时退回 `ASSET_DRAG_TYPE` 内部拖拽并提示稍后再拖）；Shift + 拖动只写 `ASSET_DRAG_TYPE` 做内部整理（不走系统拖出，可在 web / 无 dragOut 能力时使用）；Alt + 拖动做手动排序插入。侧边栏 `SidebarCollections` 与回收站导航的 dragover / drop 只接受 `hasAssetDrag / readAssetDragIds`（内部自定义 MIME），所以普通原生拖出（`Files`）不会落进合集 / 回收站；根节点仍用 `hasDraggableAsset`（含 `lib/drag.ts` 原生拖拽 10 秒缓存）拦截自家窗口对 `Files` 的默认导入覆盖层。
- 双击：网格卡片与列表行在 library、非多选、非像素选择模式下双击调用 `handleEdit(id)` 进编辑器。
- 详情键盘导航复用 `filtered`：网格 ←/→、↑/↓ 按列跳行；列表 ←/↑ 上一行、→/↓ 下一行；Enter 编辑、Delete 移入回收站、Esc、Ctrl+F；输入框/编辑器/设置/右键菜单打开时让出按键。
- 标签面板：展示全部标签与数量、点击筛选、管理模式全局改名/删除；批量栏可加/移除标签。
- 合集栏 `SidebarCollections.tsx`（桌面侧边栏与移动端合集面板共用）：标题行内联 `.collection-search` 搜索框，`query.trim().toLowerCase()` 对 `collection.name` 做 includes 过滤（不区分大小写），无匹配显示「没有匹配的合集」；`×` 按钮或 Esc 清空（Esc 在输入框内 `stopPropagation`，空值再按失焦）；新建合集成功时清空搜索。原有计数、选中筛选、拖拽加入（`hasAssetDrag`）都只作用于过滤后的行；`.collection-list` 仍固定 `max-height: 180px` 内部滚动。

### 发送、剪贴板与拖拽

- `lib/send.ts`：复制图片（主进程 `clipboard.write(ClipboardItem)`；GIF/WebP 在渲染层取首帧转 PNG）；分享（原文件写 `%TEMP%\HappyEmoji\share`，以 `text/uri-list`/CF_HDROP 写入剪贴板，GIF 保留动画）；另存为（原生保存对话框，默认落在默认保存位置）。临时分享文件启动时清理、退出时保留。
- 剪贴板收集：Electron 45 异步 `clipboard.read()` 取 `ClipboardItem`；全局热键由主进程 `globalShortcut` 注册并 `clipboard:image` 推给界面；自动监听默认关（1 秒轮询，启动时以当前内容为基线，应用内复制会刷新基线避免自收）；统一走 `importFiles`。
- 拖出：`webContents.startDrag` 原生文件拖拽，悬停/按下预读原图，`dragstart` 用同步 IPC 写 `%TEMP%\HappyEmoji\drag`；拖出前重新嗅探格式保证扩展名一致；拖拽图标用缩略图生成 64×64 PNG；原生拖拽期间用 `lib/drag.ts` 10 秒缓存记住 id，自家窗口收到 `Files` 拖放时拦截导入覆盖层；Shift 拖动只走自定义 MIME `application/x-happyemoji-assets`（内部整理合集 / 回收站）；Alt 拖动额外携带 `application/x-happyemoji-manual-order` 做内部插入（`hasManualOrderDrag` 判定）；普通拖动始终原生拖出。拖拽临时文件启动与退出清理。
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

- `server/`：Fastify 5 + Node 24 内置 `node:sqlite`，数据落 `server/data/`；`.env`：`PORT`、`DATA_DIR`、`JWT_SECRET`、`TOKEN_TTL_SECONDS`、`MAX_BLOB_BYTES`、`STORAGE_QUOTA_BYTES`、`DISK_MIN_FREE_BYTES`、`DISK_WARN_FREE_BYTES`、`REGISTRATION_OPEN`、`INVITE_CODE`、`REGISTRATION_LIMIT`、`NEW_USER_QUOTA_BYTES` 等（完整含义见 `.env.example`）。数据库启动设 `WAL + synchronous=NORMAL + busy_timeout=5000`，热点查询补了索引（assets library / comments post+status / comments parent / notifications unread / post_likes/favorites user 等）；`db.ts` 的 `transaction(fn)` 支持嵌套（内层复用外层事务），多语句写操作统一包事务。密码 `scrypt` 加盐（`crypto.scrypt` 异步走线程池，不阻塞事件循环）；token 为 HMAC-SHA256 自签 JWT（7 天），payload `{ uid, ver, did?, exp }`，支持 `/api/auth/refresh`；`users.role` 为 `user/admin`，空库首个注册用户自动管理员，`ADMIN_USERNAMES`（逗号分隔不区分大小写）也会提升。
- 存储与上传（`src/storage.ts` + `PUT /api/sync/blobs/:hash`）：`application/octet-stream` 不做整包缓冲，路由拿原始流边收边写同目录临时文件 + 增量 SHA-256，按 `MAX_BLOB_BYTES` 限量；校验图片文件头（PNG / JPG / GIF / WebP，错误返回 `INVALID_IMAGE`）、hash（`HASH_MISMATCH`）、Content-Length 一致性；超过单用户配额返回 413 `QUOTA_EXCEEDED`（`users.quota_bytes > 0` 覆盖全局 `STORAGE_QUOTA_BYTES`，默认 0 用全局）；磁盘余量低于 `DISK_MIN_FREE_BYTES` 返回 507 `STORAGE_FULL`、低于 `DISK_WARN_FREE_BYTES` 每 10 分钟写一次 warn 日志；校验通过后 rename 原子落盘（已存在则去重复用），失败清理临时文件；`GET /api/sync/blobs/:hash` 按实际文件大小返回。封面 `PUT /api/posts/:id/cover` 同样改为流式限 2MB + `atomicWriteFile`（临时文件 + rename），保证 blob 文件不可变，硬链接备份不会读到被改写的 inode。`/api/sync/usage` 返回生效配额（个人覆盖或全局默认）。
- 同步接口性能：`POST /api/sync/metadata` 整批补丁在一个事务里执行，开头一次预取用户现有 assets / tombstones / blobs / collections 到 Map，再用预编译语句批量更新，整个请求只 `bumpRevision` 一次（所有变更共用同一 revision，响应返回最新 revision）；`POST /api/sync/delete` 同样事务 + 单次修订号；`purgeOrphanBlobs` 先在事务里删记录、提交后再删文件（避免记录回滚后文件先被删）。10k 资产本地压测下 200 资产/用户的 metadata 请求 p95 ≈ 100ms（见「验证与调试」）。
- 注册治理与配额管理：`GET/POST /api/admin/settings` 支持部分更新 `postReview`、`registrationOpen`、`registrationInvite`、`registrationLimit`、`newUserQuotaBytes`（持久化到 `app_settings`，未设置时回退环境变量 `REGISTRATION_OPEN` / `INVITE_CODE` / `REGISTRATION_LIMIT` / `NEW_USER_QUOTA_BYTES`）；注册接口依次校验关闭（`REGISTRATION_CLOSED`）、邀请码（`INVITE_REQUIRED` / `INVALID_INVITE`）、人数上限（`REGISTRATION_FULL`），新用户写入默认配额（`users.quota_bytes`）。`POST /api/admin/users/:id/quota` 单独设置 / 清零用户配额；`GET /api/admin/users` 返回每人 `quotaBytes` 与 `usedBytes`，`total` 按搜索条件统计。`GET /api/admin/stats` 增加磁盘余量 / 告警（`diskFreeBytes` / `diskTotalBytes` / `storageWarning` / `storageCritical`）、进程内存（`processRssBytes` / `processHeapUsedBytes`）与运行时长。客户端「我的」登录 / 注册表单增加可选「邀请码」输入（`registerAccount(..., inviteCode?)`，为空不传）。
- 社区查询与互动：`postSummaries(posts, viewerId)` 一次批量查 items 数 / 封面、作者与当前用户点赞收藏，Feed / 我的发布 / 我的收藏 / 作者主页 / 管理帖子列表共用，消除每帖 4–5 次 N+1 查询；`GET /api/feed?sort=popular` 改为 SQLite `pow()` 表达式直接算分排序并用 `LIMIT+1` 判下一页（不再全表拉进 JS）；`GET /api/tags/popular` 用 `json_each` SQL 聚合；点赞 / 收藏 / 评论 / 评论点赞 / 发帖 / 删帖 / 删评论 / 举报与申诉处理收进事务，点赞收藏计数改为从关联表 `COUNT(*)` 重算防止漂移，通知在事务提交后发。
- 单实例边界：SQLite 单写连接 + 进程内滑动窗口限流 + 内存 SSE 连接池 / AI 限流只适合单实例；当前部署（1 个 api 进程）足够，不要直接横向多实例，否则限流、SSE 与 AI 并发会不一致。真要多机再迁 Postgres / Redis / 对象存储（当前不做）。
- 账号闭环：`users` 新增 `token_version`、`avatar`、`bio`、`disabled`；`devices` 新增 `revoked`。`requireUser` 校验账号存在、`disabled`、`payload.ver === token_version`、以及 `did` 对应设备未被下线，失败分别返回 `AUTH_*` / `ACCOUNT_DISABLED` / `DEVICE_REVOKED`。注册/登录可带 `deviceId` 写入 token；`POST /api/auth/logout` 下线当前设备（无 `did` 时自增 `token_version` 失效全部）；`POST /api/auth/password` 校验旧密码后 `token_version+1` 并返回当前设备新 token；`PATCH /api/me` 改昵称/头像/简介；`DELETE /api/me` 校验密码后 `deleteUserData`（事务内删帖子与 post-blobs、评论并回写计数、点赞收藏、举报、通知、设备、资产/合集/墓碑/blob 行与用户，最后删 `blobs/<uid>` 目录）。设备管理：`GET /api/devices`（含 `current`）、`DELETE /api/devices/:id`（置 `revoked=1`），被下线设备旧 token 401，重新登录时 `unrevokeDevice` 恢复。
- 自定义头像：`avatar` 字段支持空串、≤8 字符 emoji，或 `data:image/(png|jpeg|webp);base64,...`（整串 ≤80000 字符，`avatarSchema` refine 校验）；客户端 `lib/avatar.ts` 的 `fileToAvatarDataUrl` 用 `createImageBitmap` + canvas 居中裁方形并压成 96×96 WebP（0.82）data URL，个人页头像选择器 = 昵称首字 + 上传图片（实时预览）+ 16 个 emoji；`isImageAvatar` 判断后个人页、Feed 卡片、详情作者、评论、作者主页、用户管理统一渲染 `<img>` 或文字。头像随用户资料内嵌返回，不占 blob，不做独立头像文件。
- 限流（`rateLimit.ts` 进程内滑动窗口，单实例够用）：注册 20 次/小时/IP；登录 30 次/10 分钟/IP + 10 次/10 分钟/(IP+用户名)，成功后清计数；改密 10 次/10 分钟/用户；发帖 20 次/小时、评论 60 次/10 分钟、举报 30 次/小时；分享页匿名评论 20 次/10 分钟/IP；超限统一 429 `RATE_LIMITED`。
- 错误与文档：统一 `{ ok:false, error, code }`（`parseZod` → `INVALID_INPUT`、全局错误处理 → `INTERNAL_ERROR`/`PAYLOAD_TOO_LARGE`/`REQUEST_ERROR`、`setNotFoundHandler` 统一 JSON 404、业务错误用 `sendError`）；`GET /api/openapi.json` 返回手写 OpenAPI 3.0.3 规范，`GET /docs` 是零依赖的自包含文档页（按标签分组、可搜索）；路由拆在 `src/routes/*`，`app.ts` 只注册插件与路由；`/api/health` 返回 `uptimeSeconds`。
- 同步接口：`GET /api/sync/manifest?since=` 返回 `rev > since` 的资产与墓碑，并**始终返回完整合集小表与全量 active hash 索引**（合集按名称重映射 id，增量漏合集会导致 `collectionIds` 丢失；全量 hash 索引让客户端只上传云端没有的资产）；`PUT/GET /api/sync/blobs/:hash` 重算 SHA-256 校验；`POST /api/sync/metadata` 合并资产/合集/墓碑，收到更旧但内容不同的资料返回完整 `conflicts`；`POST /api/sync/delete` 提交墓碑并触发孤儿 blob 清理；`GET /api/sync/usage` 返回资产/墓碑/blob 数、字节与配额；`POST/GET /api/sync/logs` 记录与读取客户端同步历史（每用户保留 100 条，客户端同步成功后异步上报）。
- 孤儿 blob 清理 `purgeOrphanBlobs`：删除「已墓碑化（墓碑表或资产 `deleted_at`）且无 active 资产」的 blob，以及「无任何资产行且创建超过 24 小时」的上传残留；在 `sync/metadata`、`sync/delete` 后自动执行，另有 `POST /api/sync/gc` 手动触发。注意：永久删除后 blob 会被清掉，恢复需要客户端重新上传（客户端 hash 差集会自动补传；冒烟脚本已模拟重新上传）。
- 服务端数据模型：按 `user_id` 隔离；`users.quota_bytes`（0 表示用全局 `STORAGE_QUOTA_BYTES`，新用户可带默认配额）；`assets` 带 `tags`/`collection_ids` JSON 文本、`updated_at`、`deleted_at`、`rev`、`ocr_text`；`tombstones` 存不在资产表的删除 hash；`user_state.revision` 为用户级单调修订号；新增 `notifications`（`type/actor_id/actor_name/post_id/comment_id/text/read/created_at`，每用户最多 300 条）、`admin_logs`（管理员操作审计）、`sync_logs`。旧库启动时 `PRAGMA table_info` 检测缺列并 `ALTER TABLE` 补齐（含 `users.quota_bytes`），`CREATE TABLE IF NOT EXISTS` 建新表与 `CREATE INDEX IF NOT EXISTS` 补索引。
- 客户端 `lib/cloud.ts`（API/会话/设备/资料/改密/注销/用量/日志/通知）、`lib/cloudSync.ts`（清单/下载/上传/合并）、`lib/sync.ts`（时间戳/资料比较/冲突元数据/上传差异）。`library.ts` 的 `cloudLogout` 先调服务端下线当前设备再清本地；`cloudUpdateProfile`/`cloudChangePassword`/`cloudDeleteAccount` 同步更新本地会话；`cloudSyncNow` 成功后异步 `postSyncLog`。`ProfilePage` 改为两列 `.profile-col`：左列「当前账号 / 个人资料（头像首字 + 上传图片 + emoji、昵称、简介）/ 账号安全（改密/注销）」，右列「云端同步（状态、按钮、自动同步、用量条、最近同步历史，监听 `cloudSyncing` 结束后刷新）/ 登录设备（云端设备列表 + 本机信息）」。按 服务器+账号 存 `lastSyncRev`，只拉变更；本地空库或服务端 revision < 本地记录时回退 `since=0`；下载失败不推进 `lastSyncRev`。自动同步默认开启：启动/回前台/聚焦时静默检查，间隔至少 5 分钟。token 剩余 <48 小时先刷新；401 清会话提示重登。
- 冲突副本：云端覆盖与 LAN 跳过都写 `conflicts`，`ProfilePage` 展示「云端版本/我的版本」或「对方版本/我的版本」，可保留或恢复（恢复刷新 `updatedAt` 并立即同步）。
- 本地端到端已验证：写入 → 注册 → 上传 → 清空本地 → 下载 → 删除墓碑 → 墓碑拉回；Android 通过 `adb reverse` 验证注册、上传、自动同步与退出。新账号/通知/管理/用量/SSE、存储配额 / 上传校验 / 注册治理 / Feed 热门与标签统计链路由 `server/test/api.test.mjs` 覆盖（17 组用例，`X-Forwarded-For` 隔离限流桶；另 `ai.test.mjs` 11 组，共 28 组）。
- 实时推送（SSE）：`server/src/events.ts` 维护 `userId → { deviceId, res }` 连接集合，`emitToUser` / `broadcast` 写 `event: <name>\ndata: <json>`；`routes/events.ts` 的 `GET /api/events` 支持 `Authorization: Bearer` 或 `?token=`（`verifySession` 复用完整校验：禁用/版本/设备下线），`reply.hijack()` 后手写 SSE 响应头（`X-Accel-Buffering: no`）并 25 秒心跳，`request.raw.on('close')` 清理。事件：`notification`（`notifyUser` 写入/去重后带最新 `unread`）、`post`（发布/审核通过/申诉恢复时广播）、`sync`（`sync/metadata` 与 `sync/delete` 后按 `exceptDeviceId` 发给该用户其他设备）。客户端 `lib/realtime.ts` 用 fetch + ReadableStream 解析 SSE（可带 Authorization 头、AbortController 断开、2s 起指数退避重连、401/403 停止），`App.tsx` 登录后启动、监听 `sync` 触发静默同步（1.5 秒防抖）；`CommunityPage` 监听 `notification` 更新未读/刷新通知面板、监听 `post` 显示「社区有新内容」提示条；原 60 秒未读轮询降为 180 秒兜底。

### 社区

- 服务端表：`posts`、`post_items`、`post_likes`、`post_favorites`、`comments`、`comment_likes`、`post_views`、`reports`、`appeals`、`app_settings`、`notifications`、`admin_logs` 等；发布时把原图复制到 `post-blobs/<postId>/`（快照独立于用户图库），WebP 封面 `cover.webp`；`posts` 有 `view_count`/`import_count`，`comments` 有 `author_name` 与可空 `parent_id`。
- 评论点赞与 @提及：`POST /api/comments/:id/like` 切换 `comment_likes`，返回 `{ liked, likeCount }`，点赞通知评论作者（`comment_like`，按 actor+comment 去重，取消点赞删通知）；`GET /api/posts/:id/comments` 用子查询返回 `likeCount`/`liked`；评论创建时用 `/@([a-zA-Z0-9_-]{3,32})/g` 解析提及，跳过自己、帖子作者、被回复者（他们已有评论/回复通知），给其余用户发 `mention` 通知；客户端评论正文按同样正则高亮 `@xxx` 为 `.community-mention`，评论元信息加点赞按钮（`Heart` + 数量）。
- 帖子申诉：`POST /api/posts/:id/appeal`（仅作者、仅 `hidden` 帖子、同时只能有一条 `open` 申诉，限流 10 次/小时/用户）；`appeals` 表 `status: open/accepted/rejected`；`GET /api/posts/:id` 对作者附带最近一条 `appeal`；管理端 `GET /api/admin/appeals` 与 `POST /api/admin/appeals/:id/resolve`（`accept` 恢复 `published` 并广播 `post`、`reject` 保持隐藏，写审计日志并给申诉人发 `appeal_result` 通知）；`deletePostCompletely`/`deleteUserData` 同步清理 `appeals` 与 `comment_likes`；客户端被隐藏帖子详情显示申诉状态/理由输入框，管理页签新增「申诉」子视图。
- 分享页 OG 与缓存刷新：`share/:id` 输出 `og:type/og:site_name/og:url/og:title/og:description/og:image`、`twitter:card/title/description/image`、`canonical`；图片 URL 统一带 `?v=<post.updated_at>`（编辑/隐藏/恢复都会更新 `updated_at`），带 `v` 的图片响应 `Cache-Control: public, max-age=31536000, immutable`，相当于版本化 URL 刷新 CDN 缓存，不依赖 CDN API。
- 接口：`POST /api/posts` 支持 `collectionId` 或 `assetHashes`；`GET /api/feed` 支持搜索、`tag`、`before` 游标、`sort=popular`（热度 = 点赞 + 收藏×2 + 评论×3 + 导入×4，再除以 `(小时数+2)^0.6` 做时间衰减；直接在 SQLite 里用 `pow()` 算分排序并按 `offset` 分页）；详情、封面/图片、点赞/收藏、评论/回复、删除自己的帖子、`/api/my/posts`、`/api/my/favorites`（按收藏时间倒序公开帖最多 200）、`/api/tags/popular`（`json_each` 聚合公开帖 `tags`）、`/api/posts/:id/package`（兼容整库 zip）、`PUT /api/posts/:id/cover`（流式 2MB WebP + 原子写）、举报、`GET /api/users/:id`（作者主页：资料、公开统计、公开帖子最多 30）。管理接口：`PATCH /api/posts/:id`、`GET /api/admin/posts`、`POST /api/admin/posts/:id/status`（`published/pending/hidden`）、`GET /api/admin/stats`（`disabledUsers` + 磁盘余量 / 告警 + 进程内存 / 运行时长）、`GET /api/admin/reports`、`POST /api/admin/reports/:id/resolve`、`GET/POST /api/admin/settings`（`post_review` 与注册治理，部分更新）、`DELETE /api/admin/comments/:id`、`GET /api/admin/users`（搜索 + 资产/帖子数/最近活跃/配额/已用字节）、`POST /api/admin/users/:id/role`、`POST /api/admin/users/:id/status`（停用会 `token_version+1` 立即踢下线，不能操作自己）、`POST /api/admin/users/:id/password`、`POST /api/admin/users/:id/quota`（0 = 恢复全局默认）、`GET /api/admin/logs`。所有管理写操作都写 `admin_logs`（`logAdmin`）。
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
- 构建：`capacitor.config.ts` 的 `webDir=out/renderer`；`android:sync` 先 build 再 `cap sync android`；`android:build` 出 debug APK（约 21MB，仅 `arm64-v8a`，因 ML Kit 打包仍比普通包大）；`android:release` 出 `app-release.apk`（约 18MB，仅 `arm64-v8a`，v1.2 / versionCode 3）。2026-12-20 已重新构建 debug 包并 `adb install -r` 到 MAA-AN00（Android 17），冷启动正常、底部导航栏随浅色主题；2026-12-29 再次 `npm run android:build` + 覆盖安装到 MAA-AN00（版本号仍 v1.2 / versionCode 3），旧图库保留、冷启动无 FATAL，已包含 12-26～12-29 的桌面 UI 改造、列表 / 平铺 / 智能视图与合集搜索（移动端无 Alt / Shift 键盘修饰键，拖动排序等键鼠交互仍以桌面端为主）；release 包发版前再跑 `npm run android:release` 并复制到 `release/HappyEmoji-Android-1.2.apk`。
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
- 界面基础体验（Phase 1，2026-12-26）：`styles.css` 顶部定义 `--font-scale`（`html[data-font-scale]` 四档：compact 0.92 / standard 1 / large 1.12 / xlarge 1.25）与圆角令牌 `--radius-xs/sm/md/lg/xl`（2/4/6/8/10px）；全文件 `font-size` 已批量改为 `calc(Npx * var(--font-scale))`（最小 10.5px、正文 14px），圆角批量收敛（999px 胶囊→4px、16px→10px、12px→8px、8–10px→6px、≤7px→2–4px）；按钮高度统一加大（`.filter-btn` 34、`.primary` 38、`.icon-button` 32、`.nav-item` 36）。三栏布局用 `--sidebar-w`（默认 244，196–360）与 `--detail-w`（默认 330，270–480）CSS 变量，App 内联设置、`readPaneWidth/savePaneWidth` 持久化；`.pane-resizer` 是 `.app` 的绝对定位子元素（不要放进 `.sidebar`，否则被 `overflow:hidden` 裁掉导致拖不动），拖动用 pointer 事件 + 窗口 resize 时按「主区至少 420px」收缩；未选中资产时 `showDetail=false` 自动收起详情栏（`.app[data-detail='false']:not([data-mobile='true'])` 两栏）。侧边栏新增「创作 / 工具 / 其他」分区与像素工坊选图弹窗（`Thumb` + 静态资产过滤，点选后走 `handlePixelEdit`）；顶栏在桌面端只留搜索 / 剪贴板 / 导入，原 AI 工坊 / 新建 / 找相似 / 体检 / 视频按钮仅 `isMobile` 保留。设置面板「外观」新增界面字号四档。
- 大面板页面化（Phase 2，2026-12-26）：`AppView = 'library' | 'trash' | 'profile' | 'community' | ToolView`，`ToolView = 'settings' | 'ai' | 'health' | 'similar' | 'video-gif' | 'toolbox'`；`openPage(next)` 记录来源视图到 `pageReturnRef` 再切页，`closePage()` 返回原视图（顶栏「返回」按钮、Android 返回键都走它）；`showDetail` 只在 `library / trash` 且选中时显示，工具页不显示详情栏。五个面板组件新增 `embedded?: boolean`：外层类名由 `settings-overlay` 换成 `page-embed`、`onMouseDown` 关闭逻辑置空，内部仍用 `settings-panel`；App 在 `.content.page-content` 里渲染它们（顶栏显示返回按钮 + `PAGE_META` 标题/副标题），组件自身的 `.settings-head` 由 `.page-embed .settings-head { display:none }` 隐藏（HealthPanel 在 embedded 时把「共 N 张 · M 张需要处理」放到列表上方）。CSS `.page-embed` 宽 100% / 最大 920px 居中、`.page-embed .settings-panel` 去掉边框阴影内边距和高度限制、`.page-embed .similar-panel { outline:none }`。设置 → 外观新增「弹窗背景虚化」开关（`happyemoji:overlay-blur`，`html[data-overlay-blur='off'] .settings-overlay` 去掉 `backdrop-filter` 并降低遮罩浓度）；新建空白、OCR、像素工坊选图、批量工具弹窗和右键菜单保留弹窗。验证：Electron CDP 确认页面均无 `.settings-overlay`、有 `.page-embed` 与返回按钮、侧边栏高亮正确、返回回到来源页；虚化关闭后小弹窗 `backdrop-filter: none`、背景 `rgba(28,27,25,0.22)`。
- 批量工具页与手动排序（2026-12-27）：新增 `components/ToolboxPage.tsx`（`page-embed toolbox-page`）：内部维护 `selectedIds`（点击顺序即顺序，全选/清空）、`Thumb` 缩略图网格，四个工具卡片按选中数启用（制作动图需 ≥2 张），点开仍复用 `BatchPanel / GifMakerDialog / EmojiSetDialog / CollageDialog`，`onCreated` 回 App 走「退出多选 + 清筛选 + `handleSaved(id)`」；侧边栏「创作」新增「批量工具」入口（`ToolView` 加 `toolbox`），`PAGE_META` 补标题。可发现性：右键菜单 `AssetMenu` 加 `onMultiSelect`（「多选 / 批量操作」→ `selectMode=true` 且选中该图）；网格顶部「选择」改为「多选」；`BatchBar` 的「完成」改为带 X 的「退出多选」；键盘 Esc 在 `selectMode` 时先退出多选。手动排序：`SortKey` 加 `'manual'`（`SORT_OPTIONS` 加「手动排序」），`sortAssets(assets, sort, manualOrder)` 在 manual 时按 `happyemoji:manual-order` 的 id 顺序排，未记录的资产按入库时间倒序排在后面；`lib/manualOrder.ts` 提供 `readManualOrder / saveManualOrder / swapManualOrder`；`AssetGrid` 的 `onSelect(id, event)` 把点击事件带出，`App.handleCardSelect` 在 `Shift + 点击`（非多选、library）时走 `handleManualSwap`：第一次点击把当前排序固化为手动顺序（必要时自动切到 manual 并 `rememberSort`）、高亮 `.card.swap-source`，第二次点击交换两者位置并持久化，再点同一张取消；`AssetGrid` 新增 `swapSourceId` prop；`grid` 顶部在 manual 时显示「Shift + 点击两张图片交换顺序」提示；切换排序 / 视图 / 进多选时清空 swap 源。手动顺序只存本机 localStorage，不随备份/云同步（若要多端同步需扩展 `Asset.order` + 服务端 assets 表列 + sync/backup 字段）。验证（Electron CDP）：侧边栏 12 项在 783px 高度下无滚动；批量工具选 2 张后四个工具均启用、点拼图打开弹窗；右键菜单含多选并进入 BatchBar、Esc 退出；Shift + 点击「图0」「图1」后顺序变为 图1/图0/图2、排序切到 manual、提示与 localStorage 均正确。
- 个人页重构与自定义标题栏（Phase 3，2026-12-27）：主进程 `createWindow` 用 `frame: false`，新增 IPC `window:minimize / window:toggle-maximize / window:close / window:is-maximized`，并在 `maximize / unmaximize` 事件里 `webContents.send('window:maximized', bool)`；preload 暴露 `minimizeWindow / toggleMaximizeWindow / closeWindow / isWindowMaximized / onWindowMaximized`（`preload/index.d.ts` 同步）。渲染层 `components/WindowTitleBar.tsx` 只在 `platform.runtime === 'desktop'` 渲染：36px 固定顶栏（`-webkit-app-region: drag`，控制按钮区 `no-drag`，双击标题栏切换最大化）；`.app[data-electron-titlebar='true']` 加 `padding-top: 36px`，所有 fixed 全屏层（`.editor-overlay / .pixel-studio-overlay / .settings-overlay / .editor-confirm-backdrop / .editor-picker-backdrop / .mobile-sheet-overlay / .community-modal-overlay`）在桌面端 `top: 36px` 避免被标题栏遮住。个人页去掉 `profile-hero-glow / profile-hero-mark / profile-eyebrow` DOM，CSS 末尾 Phase 3 段把 `.profile-hero` 改纯色扁平、头像改圆形、统计条压缩、卡片/按钮统一微圆、隐藏 `.profile-card-kicker`、关闭入场动画，`<=1000px` 单列。验证（Electron CDP）：标题栏 36px、`app padding-top 36px`、最大化/还原 IPC 往返 `true/false` 正常；个人页 hero 无渐变、圆角 8px、无 glow/mark、kicker `display:none`、卡片动画 `none`。
- 选择器复用主图库（2026-12-27，替代上面的 `ToolboxPage`）：删除 `components/ToolboxPage.tsx`、`toolbox` 视图与 `.toolbox-*` / `.pixel-picker-*` 样式。像素工坊改为 `pickerMode: 'pixel'`：侧边栏点击 `openPixelPicker()` → `setView('library')` + `pickerMode='pixel'`，图库顶部显示 `.picker-banner`（含「取消选择」），`handleCardSelect` 在 picker 模式下点静态图直接 `handlePixelEdit(id)`、点动图 toast 提示，Esc / Android 返回 / 切视图清空 `pickerMode`。批量工具改为 `enterToolbox()` → 切到图库并 `setSelectMode(true)`，不再有独立页；BatchBar 与 `.grid-head` 现在同时渲染（原来是二选一），所以多选时搜索、排序、缩略图大小、只看收藏、标签筛选（tag 面板也去掉了 `!selectMode` 限制）全部保留；多选状态下隐藏网格头部的「多选」按钮，BatchBar 的「退出多选」/Esc 退出；右键菜单「多选 / 批量操作」与「多选」按钮进入时都会清 `pickerMode`。`PixelBatch` 仍一次性读入所选原图后 transfer（未改，见待办）。验证（Electron CDP）：像素工坊入口显示 banner、无弹窗、3 张卡片走虚拟 `.grid-viewport`；点动图 toast 且不进入、点静态打开 `.pixel-studio-overlay` iframe；批量工具入口同时有 `.batch-bar` 与 `.grid-head`（筛选按钮保留、多选按钮隐藏、退出多选可点）；选一张后「已选 1 张」，退出后批量栏消失、侧边栏高亮恢复。
- 使用说明与图标（Phase 4，2026-12-27）：新增 `components/HelpPage.tsx`（`.page-embed help-page`，6 个 `settings-section` + `.help-card` / `.help-faq` / `kbd`），`ToolView` 加 `'help'`、`PAGE_META` 补「使用说明」；侧边栏底部新增「使用说明」按钮（`CircleHelp` 图标，位于「设置」上方），移除 `.sidebar-tip` 文案并把 `.nav-section-label` 上边距从 10px 收到 8px，使 13 项侧边栏在默认窗口高度下仍无滚动（实测 `scrollHeight = clientHeight = 607`）。图标：用 PowerShell `System.Drawing` 把 `Ceobe.jpeg` 缩放生成 `build/icon.png`（512×512）与 `src/renderer/public/icon.png`（256×256）；原 `build/icon.png` 备份为 `build/icon-h.png` 保留；`src/renderer/index.html` 加 `<link rel="icon" type="image/png" href="/icon.png" />`；主进程 `BrowserWindow` 加 `icon: trayIconPath()`（打包后 `resources/icon.png`，开发时 `build/icon.png`，托盘同源）；侧边栏 `.brand-mark` 与标题栏 `.window-titlebar-mark` 的 H 标记未改。验证（Electron CDP）：侧边栏 13 项全部可见无滚动、`brandMark` 仍为 H；使用说明页 6 个分区 / 12 张卡片 / 5 条 FAQ / 14 个 `kbd`，无 `.settings-overlay`，内容可滚动，返回回到图库。
- Android 启动图标与批量像素化分块（2026-12-29）：用 PowerShell `System.Drawing` 从 `Ceobe.jpeg` 生成 `android/app/src/main/res/mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/` 下的 `ic_launcher.png`（圆角方形裁切）、`ic_launcher_round.png`（圆形裁切）与 `ic_launcher_foreground.png`（108dp 满幅前景；自适应 XML 仍使用 `@color/ic_launcher_background` 白色）；未重新打包 APK。`PixelBatch.tsx` 改为分块：`PIXEL_BATCH_CHUNK_SIZE = 4`，每次只 `getOriginal` 读入最多 4 张并 `postMessage('happyemoji:batch')`，等 `batch-done` 且 `saveChain` 写入完成后再读下一块；进度按 `ids.length` 累计（缺失 / 失败 / 已完成块），block 间等待保存避免 Blob 堆积；`pixel-studio/src/host.ts` 协议不用改（每条 `happyemoji:batch` 走 `enqueue` 串行处理）。验证（Electron CDP）：6 张静态图（4+2 两块）批量像素化，toast「批量像素化完成：已像素化 6 张」，图库 6→12 张，结果名 `_像素_240x240.png`，无报错。
- 编辑器工具面板与草稿修复（2026-12-29）：`Editor.tsx` 顶部新增 `EDITOR_TABS`（图标 + 标签）与 `EDITOR_PANEL_DEFAULT/MIN/MAX`（360/300/560）、`EDITOR_STAGE_MIN = 360`；面板宽度用 `readPaneWidth/savePaneWidth('editor')`（`happyemoji:layout-editor-width`）、收起状态 `readEditorPanelCollapsed/saveEditorPanelCollapsed`（`happyemoji:editor-panel-collapsed`）。`.editor-body` 用 `--editor-panel-w` 作为第二列宽，内联 style 注入；`.editor-pane-resizer`（复用 `.pane-resizer`）绝对定位在 `right: calc(var(--editor-panel-w) - 4px)`，拖动/双击重置/窗口 resize 按「舞台至少 360px」收缩；`.editor-body[data-panel='collapsed']`（仅非移动端）隐藏面板并显示 `.editor-panel-expand`；`.editor-panel-head` 放 4 列图标网格 `.editor-tabs` 与 `.editor-panel-collapse`，移动端 CSS 保留底部面板与 flex 标签并隐藏折叠/分割线。草稿问题根因：自动草稿开启时关闭按钮弹「放弃这次编辑？」且「放弃并关闭」会 `deleteDraft`，缺少保存草稿并关闭的出口，快速关闭还会因 800ms 定时器被清理而丢稿。修复：`skipDraftSaveRef` 在导出成功 / 放弃关闭 / 保存关闭后置真；`draftPersistRef` 记录最新可保存快照，组件卸载 cleanup 兜底 `saveDraft`；`saveDraftAndClose()` 立即 `await saveDraft` 后关闭并提示；确认弹窗在 `autoDraft` 开启时显示「继续编辑 / 放弃并关闭 / 保存草稿并关闭」，关闭标题改为「关闭编辑器？」。验证（Electron CDP）：8 个标签 4×2 网格均为 68×48、面板 360px；拖分割线变 420 且持久化、双击回 360；收起后舞台 1280px、展开恢复；添加文字后立即关闭弹出三按钮，点「保存草稿并关闭」后 IDB `drafts` 有 1 层并提示；重开出现恢复提示、恢复后图层面板含「在这里输入」；放弃并关闭后 `drafts` 为空。
- 像素工坊 iframe 消息用 transfer 传 ArrayBuffer，宿主串行排队避免并发覆盖 source；单文件在 `file://` 下外部 Worker 可能被拦，已有主线程降级。
- 详情面板是纵向 flex + `overflow-y: auto`，子项需 `flex-shrink: 0`，预览高度 `clamp(120px, 34vh, 300px)`、`object-fit: contain`，否则长图会被压扁。
- Electron 45 剪贴板用异步 `clipboard.read()`；全局热键冲突时保留旧值；拖出前重新嗅探格式并重写扩展名，临时目录启动/退出清理；分享临时文件退出保留（剪贴板文件句柄失效问题）。
- 编辑器撤销只在当前内存；文字输入 900ms 合并；马赛克预览每次重建低分辨率画布，笔刷/图层多时略慢。
- 已知限制的完整清单见 [功能清单.md](./功能清单.md#已知限制)。

## 验证与调试

- 必过：`npm run typecheck`、`npm run build`；改服务端跑 `npm --prefix server run typecheck`、`npm --prefix server test`（构建 + node:test 自动化测试 28 组，自带临时数据目录）、`npm run server:smoke`（需先启动服务）。Android 改动跑 `npm run android:build` 并用 `adb install -r android/app/build/outputs/apk/debug/app-debug.apk` 验证启动（`adb logcat -d | grep FATAL` 无崩溃）。
- 服务端压测：`npm run server:loadtest -- --base http://127.0.0.1:8787 --users 12 --assets-per-user 6 --asset-bytes 2048 --concurrency 8 --cleanup`（默认小规模，会在注册 / 上传 / metadata / 清单 / 下载 / Feed 上打点输出 p50/p95/p99 与吞吐；每个模拟用户带独立 `X-Forwarded-For` 避开注册限流桶）；完整规模 `--users 300 --assets-per-user 34 --asset-bytes 524288 --concurrency 8 --yes --cleanup`（≈5GB）会要求先加 `--yes`；有管理员账号时加 `--admin-user/--admin-pass` 可打印服务端 RSS / 磁盘余量前后对比。本地已验证：12 用户 × 6 张（2KB）与 50 用户 × 200 张（1KB，合计 10,000 资产，14.1s、0 错误、metadata 单请求 p95≈100ms、清理账号后资产/存储归零）。完整 5GB / 公网带宽测试仍需在测试机或内网跑并记录。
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
- 测试机运维（文件在 `deploy/systemd/happyemoji.service`、`deploy/scripts/backup-node.sh`，打包为 `release/happyemoji-ops.zip`，解压到 `/opt/happyemoji/ops`）：systemd 单元 `WorkingDirectory=/opt/happyemoji`、`ExecStart=/usr/bin/node dist/index.js`、`Restart=always`，日志走 `journalctl -u happyemoji`；备份脚本（无 Docker 版，`APP_DIR` 默认 `/opt/happyemoji`）用 `VACUUM INTO` 出独立 SQLite 快照 + `cp -al` 硬链接 `blobs`/`post-blobs`（跨文件系统 / 硬链接失败时回退 `cp -a`）到 `/opt/happyemoji/backups/<时间戳>/`，`umask 077` 且目录 700、快照 600，保留最近 14 份；crontab 每天 03:30 跑一次，日志追加到 `/opt/happyemoji/backup.log`。**硬链接备份成立的前提是 blob 不可变**：blob 上传与封面写入都走「同目录临时文件 + rename」，不会原地改写旧 inode。已在本地做完整恢复演练：连续 3 次备份保留 2 份、源/备份文件 inode 相同、替换源文件后旧备份内容不变、把最新备份拷回新目录后 SQLite `integrity_check=ok` 且表数据与 blob 内容一致；Linux 测试机更新脚本后建议再跑一次确认 `du -sh backups` 只增数据库快照体积。
- 组成：`server/Dockerfile`（node:24-alpine 多阶段构建，`npm prune --omit=dev`，内置 `HEALTHCHECK` 打 `/api/health`）；`deploy/docker-compose.yml` 起 `api`（构建 `../server`）、`nginx:1.27-alpine`（80/443）、`certbot/certbot`（续期循环）。
- 目录与数据：宿主机 `deploy/data` 挂容器 `/data`（`happyemoji.db`、`blobs/`、`post-blobs/`）；SQLite 里 blob 存的是容器内绝对路径 `/data/...`，**卷挂载点不要改**。容器内固定 `HOST=0.0.0.0`、`PORT=8787`、`DATA_DIR=/data`，其余变量（`JWT_SECRET`、`TOKEN_TTL_SECONDS`、`MAX_BLOB_BYTES`、`ADMIN_USERNAMES`、`CDN_BASE_URL`）与 `DOMAIN`、`CERTBOT_EMAIL` 都写在 `deploy/.env`（模板 `deploy/.env.example`，已被 `.gitignore` 忽略）。api 不对宿主机暴露端口，只走 nginx。
- Nginx 两套模板：`bootstrap.conf.template` 仅 80（ACME 校验 + 反代，证书未签发时用）；`https.conf.template` 80 校验并 301 跳 443 + 443 反代。nginx 启动命令按 `/etc/letsencrypt/live/$DOMAIN/fullchain.pem` 是否存在自动选模板并 `envsubst` 渲染；每 6 小时 `nginx -s reload` 一次加载续期后的证书。`client_max_body_size 64m`（≥ 单文件 50MB 与 JSON 12MB；调大 `MAX_BLOB_BYTES` 时同步调大）。两套模板已加：`gzip`（js/css/json/wasm/svg 等文本资源）、`/api/events` 独立 `location`（关闭 `proxy_buffering`/`proxy_cache`、`Connection ""`、`proxy_read_timeout 1h`，SSE 不再被缓冲或超时截断）、其余反代超时从 120s 提高到 300s（覆盖 `AI_TIMEOUT_MS` 默认 180s 的本地 / 云端生成请求）。
- 反代真实 IP：`server/src/app.ts` 的 Fastify 开了 `trustProxy: true`，匿名评论限流（`request.ip`）按 `X-Forwarded-For` 计，不再全站共用 nginx 容器 IP 一个桶。
- 上线步骤（Linux 服务器，装 Docker + compose 插件；安全组放行 22/80/443；域名 A 记录指到服务器；大陆地域需先 ICP 备案）：
  1. 拉代码到服务器，`cp deploy/.env.example deploy/.env`，改 `DOMAIN`、`CERTBOT_EMAIL`、`JWT_SECRET`、`ADMIN_USERNAMES`。
  2. `cd deploy && docker compose up -d api nginx`（先以 HTTP 引导配置跑起来）。
  3. `bash deploy/scripts/issue-cert.sh`：确认 api/nginx 已起 → `docker compose run --rm --entrypoint certbot certbot certonly --webroot` 签证书 → 重启 nginx 自动切 HTTPS。
  4. `docker compose up -d` 把 certbot 续期容器也拉起来；桌面/Android 的服务器地址填 `https://<DOMAIN>`。
- 备份：`bash deploy/scripts/backup.sh`（api 在跑也可执行）：在 api 容器里用 `node:sqlite` 的 `VACUUM INTO` 生成一致性快照（WAL 模式安全）→ 移到 `deploy/backups/<时间戳>/happyemoji.db`，再用 `cp -al` 硬链接 `blobs`、`post-blobs`（跨文件系统回退 `cp -a`，脚本 `umask 077`，备份目录 700 / 快照 600）；默认保留最近 14 份（`KEEP` 可覆盖），放服务器 crontab 每天跑一次。恢复：停 api，把备份的 `happyemoji.db`、`blobs`、`post-blobs` 覆盖回 `deploy/data` 再起。脚本默认以有权限写 `deploy/data`（root/sudo）的账号执行。**注意 `deploy/backups` 必须和 `deploy/data` 在同一文件系统**才能硬链接；异地备份仍需另做（备份目录权限已收紧）。
- 资源：2 核 2G 单机足够；不跑 Redis/MinIO/Postgres/K8s。仅 LAN 保留 `usesCleartextTraffic`，云端全 HTTPS；之后需要多实例再迁 Postgres。
- 网页端部署：本地 `npm run web:build` 生成 `out/renderer`（含 `ocr/`）；测试机/正式服务器把整个 `out/renderer` 目录上传到 `/opt/happyemoji/web`（或 `deploy/data` 同级并设 `WEB_DIR`），服务端启动即自动托管（`config.webDir` 默认找 `server/web`，部署时 serverRoot 是 `/opt/happyemoji`，所以 `/opt/happyemoji/web` 直接生效，无需改 `.env`）；`http://<服务器>:8787/` 即网页版，`/docs`、`/share/:id`、`/api/*` 同域。正式对外建议走 HTTPS（剪贴板/持久存储需要安全上下文）。
- 验证状态：本机没有 Docker，`deploy/` 的容器未实跑；已验证 `server` typecheck/build、冒烟全通过（含 trustProxy 改动）、`VACUUM INTO` 快照脚本在本地 Node 24 跑通、compose YAML 可解析、两个 shell 脚本 `bash -n` 通过、nginx 启动命令 `$$` 转义核对；2026-12-29 本地完成硬链接备份 / 保留策略 / 恢复演练（见上）与压测脚本小规模 + 10k 小文件验证。测试机（直跑 Node，不经过 nginx）已验证公网 `/api/health` 与桌面 dev 注册/同步。正式上线后还需补做：把硬链接版 `backup-node.sh` 同步到测试机、systemd 开机自启与日志、每日备份 cron 与恢复演练、证书签发/续期、`https://<DOMAIN>/api/health`、桌面与 Android 真机连云端同步/社区/分享页。
- Android 已配置自签名 release APK（arm64-v8a，约 18MB，v1.1 / versionCode 2），可直接侧载分给同学朋友；上架商店、发布签名密钥保管、32 位老机型兼容与整库导入/视频转 GIF 真机回归按需再补。

## 文档约定

- 维护四份：`功能清单.md`（产品视角：有什么、限制、明确不做）、`待办.md`（只放还没做的事：发布前检查、后端/性能、AI 工坊、社区、多 APP、UI 候选、测试/视频/文档；不保留已完成流水账，完成项只写进功能清单与 DEV）、`DEV.md`（老大视角：怎么跑、代码地图、关键实现、部署、验证与坑）、`AI工坊.md`（AI 工坊专题：实现记录、本地 ComfyUI 配置与实测、模型 / 云端路线、后续想法）。
- 功能变化先更新 `功能清单.md`；完成待办把它从 `待办.md` 移走；实现细节/踩坑更新 `DEV.md` 或 `AI工坊.md` 对应小节。`待办.md` 不放已完成记录和长篇说明；不写按日期堆叠的长记录，不重复维护清单。
