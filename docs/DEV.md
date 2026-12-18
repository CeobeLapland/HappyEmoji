# 开发手册（交接给未来的老大）

- 更新时间：2026-12-18
- 用途：恢复开发上下文：怎么跑、代码在哪、数据怎么存、关键实现与踩坑。
- 先看：已有功能见 [功能清单.md](./功能清单.md)，未完成与后续见 [待办.md](./待办.md)。

## 快速开始

```bash
npm run dev           # 开发窗口
npm run typecheck     # 主进程 + 界面类型检查
npm run build         # 构建到 out/
npm run package:win   # NSIS 安装包，产物在 release/
npm run android:sync  # 构建 Web 并同步到 android/app/src/main/assets/public
npm run android:build # 生成 debug APK：android/app/build/outputs/apk/debug/app-debug.apk
npm run pixel:build   # 重新构建内置像素工坊并复制到 src/renderer/public/pixel-studio
npm run server:dev    # 启动本地后端（server/，默认 127.0.0.1:8787）
npm run server:smoke  # 后端冒烟测试（需先启动服务）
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
| 数据与核心 | `lib/db.ts` IndexedDB v6；`lib/library.ts` Zustand store（导入/批量/OCR/备份/同步/编辑动作）；`lib/backup.ts` zip 备份/合并/替换；`lib/autoBackup.ts` 自动备份；`lib/prefs.ts` localStorage 偏好；`lib/grid.ts` 排序/缩略图偏好；`lib/search.ts` 搜索与语法 |
| 媒体工具 | `lib/gif.ts` GIF 解码/编码/时长；`lib/batch.ts` 批量转换；`lib/health.ts` 体检规则；`lib/webp.ts` 动画 WebP；`lib/heic.ts` HEIC；`lib/image.ts` 格式嗅探/缩略图/SHA-256；`lib/ocr.ts` OCR 预处理与候选标签；`lib/similar.ts` + `similarHash.ts` dHash |
| 发送与交互 | `lib/send.ts` 复制/分享/另存；`lib/drag.ts` 拖出资产缓存与内部 MIME；`platform/`（`index.ts`/`electron.ts`/`capacitor.ts`/`types.ts`）平台适配 |
| 同步与社区 | `lib/cloud.ts` 云 API/会话；`lib/cloudSync.ts` 云同步；`lib/sync.ts` 同步公共逻辑；`components/ProfilePage.tsx` 我的；`lib/community.ts` + `CommunityPage.tsx` 社区 |
| Android 原生 | `android/app/src/main/java/com/happyemoji/app/ReceiveSharePlugin.java`（系统分享）、`HappyGalleryPlugin.java`（保存相册）、`RecentGalleryPlugin.java`（微信/QQ 相册扫描）、`OcrPlugin.java`（ML Kit 文字识别） |
| 服务端 | `server/` 独立 npm 包：Fastify 5 + `node:sqlite`；`src/db.ts` 迁移；`src/app.ts` 路由；`scripts/smoke.mjs` 冒烟 |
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

### 编辑器、导出与描边

- 编辑器状态：`layers`（`text`/`sticker`/`image`/`brush` 联合类型，数组顺序即从下到上）、`mosaic`、`crop`、`rotation/flip`、`preset`、`gif` 帧数据；坐标与字号、描边、换行宽度等均按画布比例存。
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
- USB：启动服务自动找 adb（`ADB_PATH`、`ANDROID_HOME`、`ANDROID_SDK_ROOT`、常见路径），对首台授权设备执行 `adb reverse tcp:<port> tcp:<port>`，停止时移除。无断点续传/TLS。

### 云端同步与后端

- `server/`：Fastify 5 + Node 24 内置 `node:sqlite`，数据落 `server/data/`；`.env`：`PORT`、`DATA_DIR`、`JWT_SECRET`、`MAX_BLOB_BYTES` 等。密码 `scrypt` 加盐；token 为 HMAC-SHA256 自签 JWT（7 天），支持 `/api/auth/refresh`；`users.role` 为 `user/admin`，空库首个注册用户自动管理员，`ADMIN_USERNAMES`（逗号分隔不区分大小写）也会提升。
- 同步接口：`GET /api/sync/manifest?since=` 返回 `rev > since` 的资产与墓碑，并**始终返回完整合集小表与全量 active hash 索引**（合集按名称重映射 id，增量漏合集会导致 `collectionIds` 丢失；全量 hash 索引让客户端只上传云端没有的资产）；`PUT/GET /api/sync/blobs/:hash` 重算 SHA-256 校验；`POST /api/sync/metadata` 合并资产/合集/墓碑，收到更旧但内容不同的资料返回完整 `conflicts`；`POST /api/sync/delete` 提交墓碑；另有设备登记、健康检查、管理统计。
- 服务端数据模型：按 `user_id` 隔离；`assets` 带 `tags`/`collection_ids` JSON 文本、`updated_at`、`deleted_at`、`rev`、`ocr_text`（旧库启动迁移补列）；`tombstones` 存不在资产表的删除 hash；`user_state.revision` 为用户级单调修订号，每次写入 +1。
- 客户端 `lib/cloud.ts`（API/会话/设备）、`lib/cloudSync.ts`（清单/下载/上传/合并）、`lib/sync.ts`（时间戳/资料比较/冲突元数据/上传差异）。按 服务器+账号 存 `lastSyncRev`，只拉变更；本地空库或服务端 revision < 本地记录时回退 `since=0`；下载失败不推进 `lastSyncRev`。自动同步默认开启：启动/回前台/聚焦时静默检查，间隔至少 5 分钟。token 剩余 <48 小时先刷新；401 清会话提示重登。
- 冲突副本：云端覆盖与 LAN 跳过都写 `conflicts`，`ProfilePage` 展示「云端版本/我的版本」或「对方版本/我的版本」，可保留或恢复（恢复刷新 `updatedAt` 并立即同步）。
- 本地端到端已验证：写入 → 注册 → 上传 → 清空本地 → 下载 → 删除墓碑 → 墓碑拉回；Android 通过 `adb reverse` 验证注册、上传、自动同步与退出。

### 社区

- 服务端表：`posts`、`post_items`、`post_likes`、`post_favorites`、`comments`、`post_views`、`reports`、`app_settings` 等；发布时把原图复制到 `post-blobs/<postId>/`（快照独立于用户图库），WebP 封面 `cover.webp`；`posts` 有 `view_count`/`import_count`，`comments` 有 `author_name` 与可空 `parent_id`。
- 接口：`POST /api/posts` 支持 `collectionId` 或 `assetHashes`；`GET /api/feed` 支持搜索、`tag`、`before` 游标、`sort=popular`（点赞 + 收藏×2 + 评论×3 + 导入×4，`offset` 分页）；详情、封面/图片、点赞/收藏、评论/回复、删除自己的帖子、`/api/my/posts`、`/api/my/favorites`（按收藏时间倒序公开帖最多 200）、`/api/tags/popular`（扫描公开帖 `tags` 计数）、`/api/posts/:id/package`（兼容整库 zip）、`PUT /api/posts/:id/cover`、举报。管理接口：`PATCH /api/posts/:id`、`GET /api/admin/posts`、`POST /api/admin/posts/:id/status`（`published/pending/hidden`）、`GET /api/admin/stats`、`GET /api/admin/reports`、`POST /api/admin/reports/:id/resolve`、`GET/POST /api/admin/settings`（`post_review`）、`DELETE /api/admin/comments/:id`。
- 评论回复：`parentId` 校验属于同一帖子且可见；返回 `parentId`/`replyToName`；客户端按 `parentId` 归到最近根评论只展示一层缩进；管理员删除评论用 `commentThreadIds` 递归删除子孙并按可见条数扣 `comment_count`，举报隐藏父评论同样级联隐藏。
- 公开分享：`GET /share/:id` 自包含 HTML（标题/作者/日期/标签/图片网格/OG meta/评论区），`GET /share/:id/image/:itemId` 输出图片，`GET/POST /share/:id/comments` 匿名昵称评论（按 IP 10 分钟 20 条）；仅 `status='published'` 可访问，隐藏/删除 404；文本 `escapeHtml`；`CDN_BASE_URL` 可替换图片前缀；图片缓存头公开 1 小时/登录态 1 天。
- 客户端：`lib/community.ts` + `CommunityPage.tsx`；页签「最新/热门/我的收藏/我的发布/管理/举报」（后两个仅管理员）；点标签统一回「最新」并按 `tag` 筛选；发布后自动取本地缩略图上传封面。
- 导入：`/api/posts/:id/package` 下载 zip → 客户端 `restoreBackup` 合并；多图按标题建合集，单图未分类。帖子是快照，编辑只改标题/描述/标签。
- 冒烟：`server/scripts/smoke.mjs` 覆盖注册→上传→资料→清单→冲突→下载→删除→恢复→增量→`sync/delete`→社区发布/Feed/互动/导入包/单张→编辑→分享页/评论→统计→封面→鉴权/跨账号→管理员隐藏/恢复/级联评论→举报/待审/统计；`SMOKE_USERNAME` 配合 `ADMIN_USERNAMES` 跑管理员链路。

### Android

- 平台适配：`platform/index.ts` 启动时选 `electron.ts`（包装 `window.happy`）或 `capacitor.ts`（FilePicker/Share/Filesystem + 自写插件）或 Web 兜底；组件只依赖 `platform` 与 `capabilities`，桌面专属入口隐藏。
- `ReceiveSharePlugin`：Manifest 声明 `ACTION_SEND` / `ACTION_SEND_MULTIPLE` + `image/*`，`singleTask`；冷启动 `load()` 读 `getIntent()` 存 `pending`，JS 调 `getPending()`；前台 `onNewIntent` 发 `shareReceived`；ContentResolver 读字节 Base64 交 `importFiles`，单张 ≤32MB、最多 20 张；`lastHandledIntent` 防重复。
- `HappyGalleryPlugin`：API 29+ MediaStore 写 `Pictures/HappyEmoji`（`IS_PENDING`），API ≤28 写公共 Pictures 并声明 `WRITE_EXTERNAL_STORAGE(maxSdkVersion=28)`。
- `RecentGalleryPlugin`：`READ_MEDIA_IMAGES`（≤32 用 `READ_EXTERNAL_STORAGE`）；按 `DATE_ADDED > 基线` 查 MediaStore，默认只匹配 `Pictures/WeiXin`、`WeiChat`、`MicroMsg`、`QQ`、`Tencent`（可选 `Screenshots`/`截图`），排除自己的 `HappyEmoji`；返回元数据后按 `_ID` 读字节；JS 用 localStorage 存扫描基线，启动与 `resume` 时调用。
- `OcrPlugin`：`recognize({ data: base64 PNG })` 用 ML Kit 内置中文模型（`text-recognition-chinese:16.0.1`）离线识别；`MainActivity` 先注册插件；`capacitor.ts` 的 `capabilities.ocr = true` 并代理 `ocrImage`。插件依赖：`android/app/build.gradle` 的 `com.google.mlkit:text-recognition-chinese:16.0.1`。APK 增大主要来自 ML Kit 各 ABI 的 native 库；若需缩小可加 ABI 过滤/按 ABI 拆包（目前未做）。
- 四个插件（ReceiveShare / HappyGallery / RecentGallery / Ocr）都在 `MainActivity.onCreate` 的 `super.onCreate` 之前 `registerPlugin`。
- 构建：`capacitor.config.ts` 的 `webDir=out/renderer`；`android:sync` 先 build 再 `cap sync android`；`android:build` 出 debug APK（当前约 50MB）。
- 限制：WebView IndexedDB 可能被回收（启动请求 `navigator.storage.persist()`，迁移仍靠 zip/云）；WebView 不能写位图剪贴板（复制图片入口隐藏）；无像素工坊/压感；相册自动收图只在启动/回前台；视频转 GIF 入口在 Android 也有（Motion Photo），编解码受 WebView/Chromium 限制。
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

- 必过：`npm run typecheck`、`npm run build`；改服务端跑 `npm --prefix server run typecheck`、`npm run server:build`，冒烟用 `npm run server:smoke`（需先启动服务）。
- 纯函数（`lib/collage.ts`、`frameCurve.ts`、`outline.ts`、`health.ts`、`search.ts` 等）可直接用 `npx tsc <file> --ignoreConfig --outDir <tmp> --module commonjs --target es2020 --lib es2020,dom --skipLibCheck` 编译后 Node 断言；`outline.ts` 的 `dilateAlpha`/`alphaBounds` 可脱离 DOM 测。
- 真实 Electron：`$env:HAPPY_DEBUG_PORT='9225'; npx electron . --user-data-dir=<独立临时 profile>`（生产预览用 `npm run preview`），用 Node 内置 `WebSocket` 连 CDP；注入种数据时**先在事务外准备好 Blob**（在 IDB 事务里 `await canvas.toBlob` 会让事务失效报 `TransactionInactiveError`），`assets` 与 `blobs` 同一事务 put。
- UI 回归优先覆盖：
  - 拼图：3×3/1080 白底间隔 12 检查格心颜色、间隔与圆角色；拖拽/上下按钮重排后颜色顺序变化；竖排长图 720 宽 9 张应为 720×6384；2×2 网格 720×720。
  - 描边/裁边：批量 240×240 → 260×260（宽度 4%）；动图各帧尺寸一致；编辑器导出勾选后原图尺寸变化、微信规格仍 240×240。
  - 帧曲线：自由模式 5 个控制点、向上拖中间点后折线抬高、应用提示「已把「自由」应用到 N 帧」。
  - 体检：六类计数、GIF 超 3 秒修复后实测 ≤3000ms、修复原图进回收站、无标签批量打标。
  - 回收站：3×100MB 资产在上限 200MB 时启动自动清到 2 张；设置行显示当前张数/占用。
  - 搜索语法：`tag:猫`、`fav:`/`fav:false`、`gif:`、`size:>500k`、`before:2026-01` 及组合，无效值回退普通关键词。
- Android 真机：用 `adb shell am start -a android.intent.action.SEND -t image/png --eu android.intent.extra.STREAM content://media/external/images/media/<id> -n com.happyemoji.app/.MainActivity -f 0x1` 模拟系统分享时，需先 `adb shell pm grant com.happyemoji.app android.permission.READ_MEDIA_IMAGES`（真实应用分享会自带 URI 授权）；验证完记得清理测试资产、相册/Download 文件与 localStorage 偏好。
- 服务端：`npm run server:smoke`；需要管理员链路时设 `SMOKE_USERNAME` 并让服务端 `ADMIN_USERNAMES` 包含同名账号。
- 端到端手工：桌面备份往返（导出→清空→导入/替换）、云同步（清本地→拉回墓碑）、社区发布/导入、Android 真机分享/相册自动收图/保存相册/`adb reverse` 云同步。
- 调试小技巧：Electron CDP 用 `Input.dispatchMouseEvent` 可验证普通拖动与指针捕获；HTML5 拖拽在 CDP 下可能不触发 `drop`，可用 `new DataTransfer()` + 合成 `DragEvent('dragstart'/'dragover'/'drop')` 验证 handler，并用真实鼠标验证指针拖动（如曲线控制点）。
- 手工验证完关闭后台 Electron 进程并清理临时 `--user-data-dir`；测试数据不要写进用户真实 profile。

## 部署现状（尚未上云）

- 当前 `server/` 只在本机跑；没有 Dockerfile/compose、Nginx/HTTPS、域名与生产备份脚本。
- 计划：Docker Compose 起 `nginx`（443 反代）+ `api`（Fastify + SQLite），挂 `data/` 卷（`happyemoji.db`、`blobs/`、`post-blobs/`）；Certbot 签 HTTPS；环境变量 `PORT`、`DATA_DIR`、`JWT_SECRET`、`MAX_BLOB_BYTES`；停服备份 SQLite + blob（或 `sqlite3 .backup`）。
- 资源：2 核 2G 单机足够；不跑 Redis/MinIO/Postgres/K8s。单文件 50MB、JSON 请求 12MB；仅 LAN 保留 `usesCleartextTraffic`，云端全 HTTPS。之后需要多实例再迁 Postgres。
- Android 正式分发还需 release 签名与商店/侧载配置。

## 文档约定

- 只维护三份：`功能清单.md`（产品视角：有什么、限制）、`待办.md`（产品视角：还要做什么）、`DEV.md`（老大视角：怎么实现、怎么跑、坑与决策）。
- 功能变化先更新 `功能清单.md`；完成待办把它从 `待办.md` 移走；实现细节/踩坑更新 `DEV.md` 对应小节。不写按日期堆叠的长记录，不重复维护清单。
