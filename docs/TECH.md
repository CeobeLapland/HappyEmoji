# 技术方案

## 一句话

Electron + React + TypeScript，本地数据用 IndexedDB。Windows 直接打包；Android 用 Capacitor 8 装同一套界面，M0+M1 已落地。

## 为什么不是 Flutter

当前机器没有 Flutter，也没有 Visual Studio 的 C++ 桌面工具链，装齐要十几 GB。Node 24 已经可用，Electron 今天就能跑。同一套 React 界面之后可以被 Capacitor 装进 Android，桌面先在，移动端不重写。

代价是安装包偏大、内存占用高于原生，对一个本地工具来说可以接受。

## 技术栈

| 层 | 选择 | 理由 |
| --- | --- | --- |
| 界面 | React + TypeScript | 生态成熟，Canvas 编辑与列表虚拟化都好找方案 |
| 构建 | Vite / electron-vite | 开发热更新快，主进程与界面一起构建 |
| 桌面壳 | Electron | 系统对话框、剪贴板、拖拽能力完整 |
| 移动壳 | Capacitor 8（Android） | 直接复用 renderer 构建产物，原生插件补系统分享/相册/文件选择 |
| 状态 | Zustand | 轻，够用，不引入大框架 |
| 本地库 | IndexedDB（idb） | 桌面与 Android WebView 都能用，Blob 存图 |
| 图标 | lucide-react | 线性图标，风格统一 |
| 测试 | 暂不引入 | 等数据层稳定后再补 Vitest |

## 进程分层

```
renderer（React）
   │  只通过 window.happy 调用白名单接口
preload（contextBridge）
   │  IPC
main（Electron）
   └─ 窗口、文件对话框、系统能力、后续的文件系统与剪贴板
```

- `nodeIntegration: false`、`contextIsolation: true`，界面不直接碰 Node。
- 主进程只暴露具体能力（例如「选择图片」），不暴露通用的 `ipcRenderer` 或文件系统。
- 共享类型放在 `src/shared`，三端引用同一份。

## 数据模型

### 分两层存

列表和搜索只读元数据，图片按需加载。这样几千张图也不会一启动就全部解码。

| 存储 | 内容 |
| --- | --- |
| `assets` | 元数据：名称、类型、格式、尺寸、体积、标签、合集、备注、时间、收藏、状态 |
| `blobs` | 原图 Blob 与缩略图 Blob，按 assetId 取 |
| `collections` | 合集：id、名称、创建时间 |
| `drafts` | 编辑器草稿：assetId、更新时间、完整编辑快照 |
| `pixelDrafts` | 像素工坊草稿：assetId、`.pixproj` 文本 |
| `tombstones` | 删除墓碑：hash、deletedAt |
| `conflicts` | 资料冲突副本：hash、client/server 两版资料、source（cloud/lan）、detectedAt |
| `settings` | 不存 IndexedDB：外观/编辑器偏好/收图开关存 localStorage，主进程设置存 `userData/settings.json` |

标签直接存在 `assets.tags` 的字符串数组里，合集也直接存在 `assets.collectionIds` 里，P0 不建标签表和关联表。自动标签由类型、格式派生，不入库。删除合集时遍历资产剔除对应 id。

`assets` 字段（当前实现）：

```
id, name, type(static|animated), format, width, height, bytes, hash,
tags(string[]), collectionIds(string[]), note, ocrText?, createdAt, updatedAt?,
favorite, useCount?, lastUsedAt?, phash?, deletedAt?
```

后续会加：`durationMs`、`frames`（动图）、`ocrText`、`source`、`lastUsedAt`、`useCount`、`derivedFrom`。

索引：`createdAt`、`hash`（唯一）、`deletedAt`。DB 版本为 5：v1 建资产与 Blob，v2 新增 `collections`，v3 新增 `drafts`，v4 新增 `tombstones`（`hash` 主键 + `deletedAt`），v5 新增 `conflicts`（`hash` 主键 + 本地/云端两版资料）。墓碑在删除时写入，永久删除后仍保留，用于阻止另一端把已删图片重新同步回来；恢复或重新导入时删除对应墓碑。读取墓碑时会与回收站资产的 `deletedAt` 合并，旧数据无需迁移也能参与同步。

### 去重

入库时对原始字节计算 SHA-256，命中已有资产则跳过并提示。相似图（不同文字的同一模板）不自动合并。

## 关键流程

### 导入

```
选择文件 / 拖拽 / 粘贴
  → 主进程或界面拿到字节
  → 动画 WebP → ImageDecoder 解码为 GIF；HEIC/HEIF → libheif WASM 转 JPEG/PNG
  → 识别格式、宽高、动图时长与帧数
  → 生成缩略图（最长边 320，WebP；动图取首帧）
  → 计算内容指纹，查重
  → 写 assets + blobs + 自动标签
  → 刷新列表
```

- 格式识别优先读文件头（GIF87a/89a、PNG 签名、JPEG `FFD8FF`、`RIFF`+`WEBP`、HEIF 的 `ftyp` 品牌），扩展名只作兜底；因此 QQ 另存为 `.jpg`、实际内容是 GIF 的表情也能正确识别为动图。
- 动画 WebP 在导入时用 Chromium `ImageDecoder` 逐帧解码（`completeFramesOnly`），按帧时长重新编码为 GIF；静态 WebP 原样保留。解码失败或超出 GIF 帧数/像素上限时保持原 WebP 静图，避免导入失败。
- HEIC/HEIF 用 `heic-decode`（libheif WASM，约 2MB）解码主图：用 Canvas 铺白后转 JPEG 0.92，有透明通道时转 PNG；连拍与 Live Photo 只取第一张静态图。
- 拖拽与粘贴不再按 `file.type` 过滤，先收下字节再嗅探格式；拖拽拿不到 File 时，尝试解析 `text/html` 里的 `data:image/*` 作为兜底，仍失败才提示。
- 重复导入时若嗅探格式与已有记录不一致，只修复资产的 `type`/`format` 元数据并提示「修复 N 张格式信息」，不重建 Blob。
- 微信电脑版收藏表情是私有格式，拖拽不提供 File / 标准图片 MIME，复制也不写标准位图；这不是嗅探能解决的，UI 明确提示改用截图或另存为。普通微信聊天图片仍走标准文件拖拽。

### 缩略图

用 `createImageBitmap` + Canvas 缩放。动图用 `ImageDecoder` 取首帧；取不到时退回 `<img>` 加载后再画。

### 编辑器与导出

- 新建空白表情：`components/NewCanvasDialog.tsx` 用 Canvas 按所选尺寸与背景画出 PNG，交给 `saveExport` 走与导入一致的 SHA-256 去重、缩略图与 IndexedDB 入库流程，然后 `setEditingId` 打开编辑器。尺寸夹在 16–2048 px；透明背景不填色，白色/自定义颜色先铺满画布。
- 旋转与翻转先生成一张工作画布；裁剪是一个显式矩形，支持拖动四边、四角、框内移动、比例约束和像素尺寸输入。
- 图层是一个联合类型数组：`text`、`sticker` 与 `brush`。数组顺序即绘制顺序，从下到上；图层列表反向展示，上移/下移直接交换数组位置。
- 图层公共字段包括归一化位置、旋转、显示、锁定。文字、贴纸共用一套命中测试、拖动、选中框与导出绘制。
- 文字用归一化坐标（x、y、字号、描边都按画布宽高的比例存），预览和导出走同一套 Canvas 绘制，换分辨率不会错位。文字支持旋转、描边、字体、行距、背景色块与自动换行；换行宽度按画布宽度比例存，逐字符测量，测量、命中测试和绘制共用同一条 `measureTextLayer` 路径。
- 文字模板存 `localStorage`（文本样式 + 归一化位置/旋转），应用时作为新文字图层加入并选中；最多保留 30 个。
- 画布显示尺寸由 `editor-stage` 的可用宽高与工作画布的宽高比计算，预留 stage 与画布框的内边距；桌面与手机共用这一套 fit 逻辑，避免 flex 容器把画布垂直拉伸，导致长方形截图预览变扁。舞台尺寸变化由 `ResizeObserver` 重算。
- 画布缩放/平移只改预览的 CSS `transform`（`translate` + `scale`），不改内部画布尺寸，因此取色、拖动和导出的坐标映射都不受影响；Ctrl+滚轮缩放，抓手模式拖动平移，`适应画布`重置。
- 草稿自动保存到 IndexedDB `drafts`：编辑后 800ms 防抖写入完整快照（标题、旋转翻转、裁剪、预设、图层、马赛克）。再次打开同一张图时先提示恢复或从原图开始；导出成功或主动放弃时删除草稿。
- 贴纸用 Canvas 路径绘制，内置箭头、圆圈、问号、感叹号、气泡；支持缩放、旋转、颜色、描边，不依赖图片素材。
- 画笔笔迹存在 `brush` 图层里，是矢量数据：点、颜色、粗细（相对短边）、不透明度与工具。自由笔与橡皮按连续点画路径；直线、矩形、椭圆、箭头只存起止两点。渲染时每个画笔图层先画到离屏画布，橡皮在同一层用 `destination-out`，因此只擦本层笔迹，不擦底图和其他图层。
- 笔迹同样存**原图归一化坐标**，旋转、翻转、裁剪时复用马赛克的映射；取色直接读预览画布像素，按住 Alt 或开启取色工具后点一下即可。新建画笔层默认放在最上层，用户可在图层页调整顺序。
- 局部马赛克用圆形笔刷，笔刷中心存**原图归一化坐标**。渲染时先画底图，再按当前旋转、翻转、裁剪映射到输出画布，降采样再放大得到像素块；马赛克只作用于底图，文字和贴纸盖在上面。
- 撤销/重做保存编辑快照：标题、旋转翻转、裁剪、预设、图层、马赛克与选中层。历史上限 50 步；文字和滑块 900ms 内合并，拖动在 pointerdown 时记录一次。
- 有未保存修改时退出，弹自定义确认层；导出成功直接关闭，不再确认。
- 微信预设固定 1:1、240×240、PNG。240×240 的 PNG 理论上不会超过 500KB，JPEG 降级只是保险，代价是透明背景会丢。
- 原图预设保持当前裁剪尺寸，导出 PNG。
- 导出页可选描边与裁透明边：`lib/outline.ts` 对 alpha 做可分离最大值滤波（先横后纵）得到膨胀区域，先铺描边色再盖回原图；裁边用 alpha 包围盒，动图所有帧取并集，避免裁边后画面抖动。描边宽度按短边比例存，微信规格下先处理再等比放进 240×240，原图规格输出处理后的实际尺寸。
- 导出结果作为新资产入库；若哈希与已有资产相同，直接返回已有资产并提示，避免唯一索引冲突。
- 动图在 P0 不进入编辑器。

### 自定义贴纸与笔刷

- 图片贴纸是新的 `ImageLayer`（`kind: 'image'`），字段为 `src`（WebP/PNG data URL）、`aspect`（原图宽高比）、`size` 与 `name`。绘制、选中框和命中测试都按 `aspect` 算出矩形，等比缩放而不是拉伸。
- 导入时用 `createImageBitmap` 解码，等比压到最长边 320px，再用 Canvas `toDataURL('image/webp', 0.92)` 编码（不支持 WebP 时退回 PNG）；透明通道保留。压缩结果同时写进图层和 localStorage 的「自定义贴纸」（最多 24 张）；图层里的 data URL 会随草稿与撤销快照保留，导出后像素直接写入新资产，但自定义贴纸库本身不随整库备份迁移。
- 「从图库选择」用 `getOriginal(asset.id)` 读原图再走同一套压缩；动图只取第一帧。弹层里用现有 `Thumb` 显示缩略图并按名称/标签搜索，最多列 80 张，避免一次挂载整库。
- 自定义笔刷把 `tip`（128px data URL）和 `tipAspect` 存到 `BrushStroke` 上，而不是另建资源表。自由画笔按点序列插值，以 `min(笔尖宽,高) × 0.22` 为间距逐段盖章，并按路径方向旋转；笔尖保留原图颜色，`opacity` 仍通过 `globalAlpha` 生效。直线、矩形、椭圆、箭头与橡皮继续走圆头矢量逻辑。
- 图片解码有模块级缓存 `custom.ts` 的 `imageCache`：绘制前收集图层里的贴纸与笔尖 data URL，缺的用 `Image` 预加载，加载完成通过 `imageTick` 触发一次重绘；导出前 `renderCurrent` 会等所有图片就绪，再传同一份缓存给 `renderExport` / `renderAnimatedExport`。
- 自定义笔刷预设保存 tip、颜色、粗细与不透明度（最多 20 个），按 tip 去重；再次导入同一张笔尖图片会更新参数而不是堆一条新记录。

### 像素工坊（桌面端）

- `pixel-studio/` 是 PixelsImage 的源码拷贝（只读上游，不在原仓库改动）。它的 `core/` 是纯函数的转换/编辑引擎，UI 仍是完整的 PixelsImage 页面。
- 构建：`npm run pixel:build` 在 `pixel-studio/` 里跑 `tsc --noEmit` + `vite build --mode offline`，用 `vite-plugin-singlefile` 生成单文件 `dist-offline/index.html`（约 480KB）和转换 Worker，然后复制到 `src/renderer/public/pixel-studio/`。electron-vite 会把 `public` 复制到 `out/renderer`，Capacitor 的 `webDir` 也是 `out/renderer`，所以同一份资源两端都有。
- 宿主模式：iframe 用 `?host=happyemoji&theme=light|dark` 打开。`src/host.ts` 只在这组参数下生效，负责监听父窗口消息、载入图片、同步主题色和发送 PNG。
- 表情包预设：`pixel-studio/src/emojiPresets.ts` 定义 48 格、微信 60 格（4x→240）、GameBoy、PICO-8 四套参数，统一自动取色 16 色、去白底、透明底 PNG。`applyEmojiPreset` 直接写 store 的 settings 并设置 PNG 导出倍数；`waitForPresetResult` 轮询到目标尺寸、调色板与结果对象都更新后才允许保存，避免把上一套预设的结果存出去。
- 一键模式：详情页「一键像素化」用 `?quick=1` 打开 iframe，并把 iframe `visibility: hidden`，只显示宿主处理中遮罩。PixelsImage 载入图片后自动套用微信 240 预设、等待转换完成并调用 `saveToHost`；失败时通过 `pixel-studio:error` 回传，宿主显示错误层。
- 动图模式：详情页动图用 `?quick=1&animated=1` 打开。PixelsImage 不载入单图，而是把原始 GIF/WebP 交给 `addBatchFiles` 拆帧入队，套用同一份 `batchSettings` 后跑 `runBatch`，再用 `core/gif/encode.ts` 的 `encodeGif` 合成 GIF（保留每帧原始时长、无限循环、保留透明、按预设倍数放大），最后发回宿主保存。帧数多时整个流程可能超过 20 秒，宿主超时设为 60 秒。
- 逐帧编辑模式：动图用 `?animated=1`（不带 `quick`）打开完整工坊。宿主桥接仍把 GIF 拆帧入队并跑批量，但保留队列，并把第一帧通过 `editBatchItem` 送进主编辑器；BatchPanel 在动画宿主模式下默认展开，并自动展开当前帧，露出「写回队列」。用户改完写回后，点击 BatchPanel 里的「保存动图到图库」，由 `saveBatchGifToHost` 复用同一套 GIF 编码逻辑发回宿主。
- 像素草稿：静态工坊顶栏「存草稿」用 `buildProject` 把源图（内嵌 PNG data URL）、参数、调色板、`baseGrid` 与手改层序列化成 `.pixproj` 文本，通过 `pixel-studio:draft` 发回宿主；宿主存入 IndexedDB 的 `pixelDrafts`（库版本 6，按 assetId 键）。再次打开同一张表情时，宿主读取草稿并显示「恢复草稿 / 从头开始」，「恢复」把文本通过 `happyemoji:draft` 发回 iframe，由 `loadProjectFile(file, {quiet:true})` 还原；保存新图或选择从头开始会删除该草稿。逐帧编辑的批量队列暂不做草稿。
- 批量像素化：宿主用 `?batch=1` 打开离屏工坊，把选中的原图依次读出后一次性发送 `happyemoji:batch`（`preset` + `items[]`，每项含 id/name/mime/animated/ArrayBuffer）；iframe 串行处理，静图走批量队列逐张转换后导出 PNG，动图复用拆帧 + 批量队列 + `encodeFramesAsGif` 合成 GIF，每完成一张就回传 `pixel-studio:batch-save`，并发送 `batch-progress` / `batch-fail` / `batch-done`。宿主每收到一张就调用 `saveExport` 入库，完成后汇总成功与失败张数。静图走队列而不是单图编辑器，避免上一张的异步结果覆盖下一张的 `baseGrid`。
- 消息协议：父窗口 → iframe 发送 `happyemoji:image`（name/mime/ArrayBuffer）、`happyemoji:theme`（theme/accent）、`happyemoji:draft`（text）与 `happyemoji:batch`（preset/items）；iframe → 父窗口发送 `pixel-studio:ready`、`pixel-studio:save`（PNG/GIF ArrayBuffer）、`pixel-studio:draft`（text）、`pixel-studio:batch-save/progress/fail/done`、`pixel-studio:error` 与 `pixel-studio:close`。ArrayBuffer 用 transfer，避免大图复制；宿主桥接把 image/draft/batch 任务串行排队，防止草稿与图片并发覆盖 store 的 source。
- 父页面 `components/PixelStudio.tsx`：从 `getOriginal(asset.id)` 读原图 → `ArrayBuffer` → `postMessage`；保存时把字节包成 Blob 交给 `saveExport`，自动做 SHA-256 去重、缩略图和新资产写入；关闭时卸载 iframe。
- 主题：`pixel-studio/src/styles/host.css` 增加 `:root[data-theme='light']` 映射到 HappyEmoji 的浅色色板，并把父窗口的 `--accent` 设为 iframe 的强调色；`components/canvasDraw.ts` 改成运行时读 `--checker-a`、`--checker-b`、`--accent`、`--accent-soft`、`--accent-line`，画布棋盘格、选区、笔刷光标都跟随主题。
- 打包验证：安装版从 `app.asar/out/renderer/pixel-studio/index.html` 载入 iframe，`postMessage`、图片载入、转换与保存均通过。`file://` 下外部 Worker 可能被拦，PixelsImage 自带主线程降级；表情尺寸下转换耗时约 20ms，可接受。
- 限制：动图逐帧手绘改的是批量队列里的帧画布，保存时按原帧时长合成 GIF，批量队列暂不存草稿；Android 入口隐藏；内置页面的批量、蓝图、Aseprite 等面板仍存在。

### 发送

- 详情页与编辑器的「复制图片 / 分享 / 另存为」都走 `lib/send.ts`，主进程只暴露三个具体能力。
- 复制图片：主进程 `clipboard.write(ClipboardItem)`。PNG/JPEG 原样写入；GIF/WebP 先在渲染进程用 Canvas 取首帧转 PNG，因为剪贴板图片没有动画。
- 分享：把原文件写到 `%TEMP%\HappyEmoji\share`，再用 `text/uri-list` 以系统「复制的文件」格式（Windows CF_HDROP）写入剪贴板。目标应用可把它当文件粘贴，GIF 动画能保留。
- 另存为：原生保存对话框，默认落在图片目录，按 MIME 决定扩展名；取消返回 `null`，不写入文件。
- 编辑器不强制入库：发送时临时渲染导出，只把结果送到剪贴板或另存，不写 IndexedDB。
- 临时分享文件不主动清理，交给系统临时目录。

### 动图编辑

- GIF 解码用 `gifuct-js`：解析帧描述符与局部色表，按 disposal（0/1 保留、2 清矩形、3 还原上一帧）合成为完整帧，透明像素保留 alpha，`decompressFrames` 的 delay 已是毫秒。
- 编辑器缓存所有合成帧画布；旋转/翻转时为每帧生成工作画布，未旋转时直接复用原帧。预览按帧 delay 轮播，画面页可暂停、逐帧前后切换或点时间轴缩略图跳帧；裁剪与几何尺寸统一使用第一帧。
- 解码前先按 GIF 逻辑屏幕尺寸与帧数做上限检查：手机 80 帧 / 2000 万像素，桌面 400 帧 / 1.2 亿像素；超限直接抛出 `GifTooLargeError` 并显示提示，不进入全帧解码，避免在低端机上 OOM。
- 手机画布支持双指缩放/平移：任意标签页双指按下即进入手势态，以双指中点为锚点更新 `zoom` 与 `pan`，同时取消画笔、裁剪、马赛克拖动；手势结束后要等所有手指抬起才恢复当前工具，避免误画。单指画笔在触摸端先记录 500ms 长按，移动超过 8px 才开始落笔；长按到时间从画面取色，不会留下笔迹。
- 图层与马赛克笔画带可选的 `frames`（帧序号数组，缺省表示全部帧）。预览、命中测试、导出都传入当前帧序号做过滤；导出时按帧重复 `drawExportFrame`，每帧只画属于它的标注，因此是逐帧差异化编辑。
- 帧时间轴支持 Ctrl 多选、Shift 连选、拖动排序、复制、删除、左右移动与逐帧时长。帧结构变化时同步重映射所有 `frames`：复制会把原帧标注带到副本，删除会移除指向该帧的标注，移动/拖动排序会交换序号；找不到归属的逐帧标注会被丢弃。
- 帧拖动使用自定义 MIME `application/x-happyemoji-frame`，根节点识别后不触发导入覆盖层；拖动排序同样进入撤销历史，快照包含 `gif`、`frameIndex` 与 `frameSelection`。
- 撤销/重做快照同时保存 `layers`、`mosaic`、`gif`、`frameIndex` 与 `frameSelection`，所以帧增删、排序、时长和标注范围调整都能整体回退；草稿仍只持久化图层与马赛克（含帧序号），不保存帧结构。
- 帧节奏曲线抽到 `lib/frameCurve.ts` 纯函数：按帧在区间中的位置 `t` 生成权重，强度 `s` 在匀速与目标曲线之间混合；匀速权重全 1，慢起 `1 - s*t`，慢收 `1 - s*(1-t)`，两头慢 `1 - s*(1-2|t-0.5|)`，中间慢 `1 + s*(1-2|t-0.5|)`；自由模式把 5 个控制点（0–1）线性插值到每帧，再映射为相对权重（0.5 对应 1，0 对应 0.2，1 对应 1.8），不使用强度滑杆。
- 应用时只取全部帧或多选帧，把这些帧当前 `delay` 的总和按权重重新分配，单帧夹到最低 20ms，未选帧保持原时长；预览用 SVG 折线画出全部帧的最终时长并显示总时长/平均 FPS；自由模式下折线直接连接 5 个控制点，图表上叠放可拖动的 HTML 控制点（pointer capture + 纵向映射），拖动时实时重算权重与总时长。应用走 `pushHistory()` + `setGif()`，和现有单帧时长编辑共用撤销/重做与草稿链路。
- GIF 编码用 `gifenc`：逐帧量化成 256/128/64/32 色，`rgba4444 + oneBitAlpha` 保留 1 位透明；透明色调到调色板第 0 位，配合背景索引 0 避免 disposal 2 时出现底色。
- 微信规格先按 1:1 裁成 240×240，再从少到多尝试降色与隔帧采样（合并被跳过帧的 delay，保持总时长），直到 ≤500KB；原图规格按裁剪尺寸直接编码 GIF。
- 导出结果通过 `blob.type=image/gif` 识别为动图资产，缩略图仍是首帧；复制图片只取首帧，分享/另存保留动画。
- 动图默认全部帧可用，也可以只作用于当前帧、多选帧或指定帧范围（如第 10-20 帧）；范围用起止帧输入，新标注写入时展开成帧序号数组。

### 视频转 GIF

- `components/VideoGifDialog.tsx` 接收 MP4/WebM/MOV 或 Motion Photo JPEG；文件先读成字节，JPEG 交给 `lib/video.ts` 的 `extractMotionPhotoVideo`，其余按文件名推断 MIME 后包成 Blob。
- Motion Photo 识别不解析 EXIF/XMP，而是在 JPEG 字节里从偏移 4 起向后找 `ftyp` 标记，校验后 4 字节品牌属于 `isom`、`mp41`/`mp42`、`avc1`、`M4V `、`qt  ` 等已知 MP4 品牌，再从该 box 起始位置切出视频；普通 JPEG 找不到可信 `ftyp` 就提示没有动态部分。只支持「JPEG + 追加 MP4」这种常见布局。
- 预览与抽帧共用一个脱离文档的 `HTMLVideoElement`：先等 `loadedmetadata` 拿到时长与宽高，再按 `start + i * step` 逐个设置 `currentTime` 并等 `seeked`，把当前画面 `drawImage` 到一张**新建**画布（复用同一张会让所有帧指向最后一次绘制）。
- 帧数 = `clamp(ceil((end - start) × fps), 2, 60/30)`，帧间隔取区间均分，帧延迟 `max(20, round(step × 1000))`；FPS 档位 5/8/10/12，桌面 60 帧上限对应 10 FPS 约 6 秒。
- 画布「跟随视频」时最长边压到 480，也可选 240×240 或 320×320；等比居中，白底或黑底填充。编码复用 `lib/gif.ts` 的 `encodeGif`，勾选微信规格时传 500KB 预算触发降色/隔帧；结果经 `saveExport` 走 SHA-256 去重、缩略图与新资产入库。
- 解码失败（HEVC/H.265、DRM、部分 MOV）在 `loadedmetadata`/`error` 上抛出统一提示；退出弹层时 revoke 预览 URL，临时视频不入库。

### 拖拽整理、拖出与右键

- 卡片默认走 Electron `webContents.startDrag` 发起系统文件拖拽，因此可以直接拖到微信、QQ、资源管理器。悬停或按下时预读原图到内存，`dragstart` 里用同步 IPC 写入临时目录（`%TEMP%\HappyEmoji\drag`）拿到路径；多选时把整组文件一起写入，`startDrag` 用 `files` 数组一次拖出。临时目录在启动与退出时清理。
- 拖出前会按文件头重新嗅探原图格式，临时文件的扩展名与真实内容一致，因此历史资产即使元数据把 GIF 记成 `.jpg`，拖出时仍会落成 `.gif`。
- 拖拽预览图标由渲染层从缩略图生成 64×64 PNG 再传给主进程；`nativeImage` 只稳定支持 PNG/JPEG，直接读 GIF 会得到空图标。
- 原生拖出期间系统拖拽不带内部 MIME，用 `lib/drag.ts` 里一份 10 秒的短时缓存记住「正在拖出的资产 id」。自家窗口收到 `Files` 类型的拖放时用这份缓存恢复 id，左侧合集与回收站因此仍能接收拖放；根节点同时拦截这类拖拽，避免触发「松手，把图片收进图库」的导入覆盖层或希望打开临时文件。
- 按住 Shift 拖动卡片会跳过系统拖拽、改用 HTML5 自定义 MIME `application/x-happyemoji-assets`，作为内部整理的兼容路径；这条路径不依赖原生拖放事件。
- 多选模式下拖动已选卡片会携带整组 id；拖到回收站后自动退出多选。
- 右键菜单是渲染层的自定义浮层，定位做了视口收边；点击外部、按 Esc 或滚动都会关闭。菜单只作用于单张资产，提供编辑、复制图片、分享（复制文件）、另存为、收藏与移入回收站/恢复。
- 「复制到其他应用」仍然优先用系统剪贴板能力，拖出只是补齐桌面端常见的「拖到聊天窗口」动作。

### 批量处理

- `lib/batch.ts` 静图：读原图 Blob → `createImageBitmap` → 绘制到目标画布 → 编码；动图：`decodeGif` → 逐帧裁切/缩放 → `encodeGif`，复用编辑器同一套 GIF 编解码与帧上限。
- 微信规格取中心正方形裁切，输出 240×240；静图 PNG 超过 500KB 时铺白底逐个质量档转 JPEG；动图 GIF 超过 500KB 时复用 `encodeGif` 的降色/隔帧采样，保留总时长。
- 缩放模式按最长边等比缩小（32–2048），不做放大，静图输出 PNG、动图输出 GIF，名称追加实际最长边。
- 描边模式：静图直接 `outlineCanvas`，动图 `outlineSequence` 用并集裁剪框逐帧处理后 `encodeGif`；颜色、宽度比例、是否裁边由 `BatchOptions` 传入，名称后缀「描边」。
- 处理结果作为新资产入库，沿用 SHA-256 内容去重；可选把成功转换的原图移入回收站。超出桌面 400 帧/1.2 亿像素或手机 80 帧/2000 万像素的动图计入「超出上限」，不生成资产。
- 表情包体检：`lib/health.ts` 的 `collectHealthIssues` 只读资产元数据，GIF 时长用 `gifDurationMs` 解析 GCE delay，按 `id + hash` 缓存；`HealthPanel` 逐项调用现有 `batchConvert` 或 `batchAddTag`，不另建修复管线。GIF 超 3 秒修复复用 `batchConvert` 的 `trimGifMs`，按累计时长截断最后一帧并重新编码。
- 制作动图：`components/GifMakerDialog.tsx` 从选中的资产按顺序读原图，`createImageBitmap` 取每张的首帧（动图也只取第一帧），按「跟随第一张 / 240 / 512」确定统一画布，等比居中绘制，再交给 `lib/gif.ts` 的 `encodeGif` 编码，最后 `saveExport` 入库并选中。帧顺序、时长与移除都在本地列表完成；跟随第一张时长边最多 1024px，桌面最多 60 帧、手机 30 帧。
- 拼图：`components/CollageDialog.tsx` 用 CSS 网格 + `Thumb` 做预览，打开时只读缩略图，不逐张读原图；导出时才 `getOriginal` + `createImageBitmap`，`lib/collage.ts` 的 `collageLayout(outputWidth, columns, rows, gap)` 按「外边距 = 间隔」算格宽并居中，返回实际宽高与格子坐标，`coverSourceRect` 算居中 cover 裁切，Canvas 逐格裁剪圆角后绘制，PNG 交给 `saveExport` 入库。版式支持方形网格 2×2–5×5 和竖排长图（1 列、最多 12 张、高度随行数增长）；720/1080/1440 宽、透明/白/黑/自定义底色；不足格留空，超出只取前面的图片，动图取首帧。预览格子使用 HTML5 拖拽（`dragstart/dragover/drop`，`text/plain` 传序号）重排，下方复用现有 `gif-maker-list` 行样式提供上下移动按钮，兼顾触屏与键盘操作。
- 制作套图：`components/EmojiSetDialog.tsx` 把每条文案构造成一个文字图层（位置、字号、颜色、描边来自内置样式或 `lib/templates.ts` 里编辑器保存的文字模板），用 `buildWorkingCanvasFromSource` + `lib/editor.ts` 的 `renderExport` 在每张底图上渲染，再 `saveExport` 入库。按「底图 × 文案」组合，最多 20 条文案、40 张结果；动图底图只取第一帧。
- 串行处理避免同时解码多张大图；`batchProgress` 放在 Zustand，面板显示 `已完成/总数`，处理完统一刷新图库。
- 批量重命名只追加前缀/后缀（各最多 20 字），不碰 Blob 与其他元数据。

### 剪贴板收集

- Electron 45 使用新的异步剪贴板 API：`clipboard.read()` 返回 `ClipboardItem[]`，逐个 `getType('image/png' | 'image/jpeg' | 'image/gif' | 'image/webp')` 取 Blob；不再使用旧的 `window.clipboard.readImage`。
- 全局热键 `Ctrl+Shift+E` 由主进程 `globalShortcut` 注册，读剪贴板图片、把窗口切回前台，再通过 `clipboard:image` 发送给渲染层；空剪贴板发 `clipboard:empty`。
- 自动监听默认关闭，设置页开关写 localStorage，渲染层通过 `clipboard:watch` 通知主进程起停 1 秒轮询。启动监听时先把当前剪贴板内容记为基线，避免把已有图片误收。
- 主进程对图片字节做 SHA-256 作为去重基线；应用内「复制图片 / 分享」写剪贴板后立即刷新基线，避免监听把自己的导出图再收一遍。
- 收下的图片统一走现有 `importFiles`，命名 `剪贴板-<时间戳>.<扩展名>`，仍由 SHA-256 内容去重。

### 整库备份

- 用 `fflate` 打包 zip：`manifest.json` + `images/<id>.<format>` + `thumbs/<id>.webp`。
- 备份只包含正常库，回收站里的资产不导出。
- 导出始终是手动动作；桌面端另有自动备份（见下一节）。
- 导入分两种模式：
  - 合并：按 hash 跳过重复；合集按名称合并，名称不存在时用备份里的 id 新建。
  - 替换：解压并校验 manifest 后，先确认每张资产在 zip 里都有对应的 `images/` 文件，缺失就直接报错、本地图库不动；通过后用 `clearLibrary()` 在一个 IndexedDB 事务里清空 `assets`、`blobs`、`collections`、`drafts`、`pixelDrafts`、`tombstones`、`conflicts`，再走同一套恢复逻辑。
- 资产落库时如果 id 冲突会重新生成，`collectionIds` 会按合集映射表重写；替换模式清空后 id 不再冲突。
- 替换模式还会重置当前云端会话的 `lastSyncRev` / `lastSyncAt` 与合集删除记录，避免旧增量游标或旧删除记录影响恢复后的第一次云同步；它只替换本地库，不会删除云端数据，所以已登录时云端内容仍可能在下一次同步被拉回。
- 备份和恢复都在渲染进程内存里完成，超大库时内存占用会翻倍，P0 接受。

### 自动备份（桌面端）

- `lib/autoBackup.ts` 从 localStorage `happyemoji:auto-backup` 读取开关、保留份数、上次时间/路径与错误信息；默认关闭、保留 5 份。
- `maybeAutoBackup` 在 App 启动 8 秒后、窗口重新聚焦/页面可见时，以及每 30 分钟轮询时触发；距上次成功不足 24 小时直接跳过，空图库也跳过。
- 触发后用现有 `createBackup()` 在渲染层生成 zip，再经 `window.happy.autoBackupLibrary` IPC 交给主进程；主进程写到 `defaultSaveDir`（未设置时用系统文档目录）下的 `HappyEmoji 自动备份`，文件名 `HappyEmoji-自动备份-YYYYMMDD-HHmmss.zip`。
- 主进程只清理以 `HappyEmoji-自动备份-` 开头的 zip，按文件名时间排序保留最近 `keep` 份；手动导出的备份不受影响。设置里「立即备份」用 force 跳过 24 小时间隔与开关判断，仍然跳过空库。
- 成功后写回 `lastAt` / `lastPath`，失败写 `error` 并在设置面板显示；自动触发不弹 Toast，手动触发才提示结果。

### 搜索

P0 在内存里对元数据做包含匹配，字段为名称、标签、备注、识别文字。数据量上来后再加索引或分词；先保证简单可靠。

- 搜索词按空格拆成多个 token，全部命中才算匹配；token 可跨名称、标签、备注、识别文字组合命中。
- 纯英文/数字 token 额外匹配 `pinyin-pro` 生成的全拼与首字母，全拼允许按顺序跳字（如 `wuy` 命中「无语」）。
- 前缀语法由 `lib/search.ts` 的 `parseSearchQuery` 在分词阶段解析，返回 `{ tokens, filters }`：`tag:` 取标签子串（可多个，全部命中）、`fav:`/`gif:` 取布尔值（空值或 `1/true/yes/on` 为真，`0/false/no/off` 为假）、`size:` 解析体积比较、`before:` 解析入库日期上界。识别成功的 token 不再参与文本匹配，识别失败的原样落回 token，避免 `tag:` 这类输入变成无法搜索的死词。
- `size` 支持 `> < >= <= =` 与 `b/k/kb/m/mb` 单位，缺省按字节；`before` 支持 `YYYY`、`YYYY-MM`、`YYYY-MM-DD`，按本地时间当天零点，且会校验年月日真实存在（`2026-02-30` 落回文本搜索）。
- `matchesSearchFilters` 只读资产元数据（`tags`、`favorite`、`format`、`bytes`、`createdAt`），在 `filtered` 里先于 `matchesSearchTokens` 执行；过滤器与收藏/合集/标签面板筛选可叠加，数千张时仍是一次线性扫描，不额外读库。
- 搜索索引按资产 id 缓存，签名由名称、标签、备注、识别文字组成；任一字段变化后下次搜索自动重建。拼音只在需要时懒计算，中文查询不触发。
- 搜索历史最多 8 条，存 localStorage，回车或失焦记录，不参与匹配。

### 列表虚拟化与排序

- 图库与回收站共用 `components/AssetGrid.tsx`，按行虚拟化：只渲染视口内的行，上下各多留 2 行缓冲。
- 卡片是固定正方形，行高等于卡片宽加间距，所以不需要逐项测量高度，也不引入虚拟化库。
- 列数由视口宽度和缩略图大小算出，卡片拉伸填满整行；`ResizeObserver` 监听视口尺寸变化。
- 滚动事件用 `requestAnimationFrame` 合并，只更新 `scrollTop`；滚动结束不额外做布局计算。
- `lib/grid.ts` 负责排序与视图偏好：最新、最早、名称、体积。排序在虚拟化之前完成，回收站的时间键用 `deletedAt`。
- 筛选、搜索、排序、切换视图时滚动回顶部；选中资产变化时按需滚到对应行。
- 缩略图大小存 `localStorage`，列数自动推导并回显「每行 N 张」，不把两个相互冲突的设置并列。
- 虚拟化后只有可见卡片会挂载 `Thumb`，首次进入视口才读 IndexedDB 缩略图。
- `AssetGrid` 模块内维护上限 240 的 LRU 缩略图 URL 缓存，回看已浏览的卡片不再重复读库；超出上限按最久未用淘汰并 `revokeObjectURL`。
- 已收藏卡片在右上角显示星标；有 GIF/回收站角标时角标自动下移，避免重叠。
- 详情左右切换与键盘导航复用同一份 `filtered` 列表：←/→ 单步、↑/↓ 按当前列数跳行；Enter 打开编辑器、Delete 移入回收站（仅图库）、Esc 关闭详情、Ctrl+F 聚焦搜索。输入框、编辑器、设置或右键菜单打开时让出按键。
- 搜索历史存 localStorage，最多 8 条，回车或失焦记录；标签面板的管理模式复用 `updateAssets` 批量改名/删除标签，批量栏复用同一接口做移除标签。

### 界面偏好与标签筛选

- `lib/prefs.ts` 统一读写 `localStorage`：`happyemoji:show-card-name`、`happyemoji:export-preset`、`happyemoji:auto-draft`、`happyemoji:theme`、`happyemoji:accent`、`happyemoji:search-history`、`happyemoji:trash-retention-days`、`happyemoji:trash-limit-mb`，缺省分别为开启、原图尺寸、开启、浅色、朱砂、空、关闭、关闭。
- 主题在首屏渲染前由 `main.tsx` 应用到 `<html data-theme>` 与行内 `--accent`，避免闪白；支持浅色、深色与跟随系统，系统模式下监听 `prefers-color-scheme` 自动切换；`--accent-soft` 用 `color-mix` 由主题色推导，深色模式覆盖 `--paper`、`--surface`、`--checker-*` 等 CSS 变量。
- 设置面板负责写入偏好；图库的显示偏好通过回调同步到 App，编辑器在挂载时读取默认导出规格与草稿开关。
- 回收站保留期与容量上限存 localStorage；启动加载时先按 `deletedAt` 永久删除过期资产，再按容量上限从最早删除的开始永久删除直到占用不超过上限；设置页修改任一项时立即清理。两项自动清理默认都关闭，复用 `deleteAssetsPermanently` 与同一套刷新/提示链路。
- 分享临时文件只在启动时清理，退出时保留，避免用户复制文件后关闭应用导致剪贴板里的文件失效；拖拽临时文件启动与退出都清理。
- 标签面板只在图库非选择模式显示，点标签即筛选、再点取消；没有标签时按钮禁用并提示先到详情页添加。

### 主进程设置与路径

- 默认保存位置与全局热键存 `userData/settings.json`（`src/main/settings.ts`），启动时读取；渲染层通过 `settings:*` IPC 读取与修改。
- 全局热键先在主进程尝试注册新组合，成功后才注销旧组合并写盘；冲突时保留旧值并返回错误，启动时注册失败会回退默认组合。
- 「默认保存位置」只作用于 `dialog.showSaveDialog` 的 `defaultPath`（另存为与整库备份）和自动备份目录，不改变 IndexedDB 图库位置；设置页展示 `app.getPath('userData')` 并可用 `shell.openPath` 打开。自动备份目录是默认保存位置（或系统文档）下的 `HappyEmoji 自动备份`，由主进程返回给设置页展示并可直接打开。

## 平台边界

| 能力 | Windows（现在） | Android（现在） |
| --- | --- | --- |
| 选文件 | Electron dialog | 系统照片选择器 / 文件选择器（`@capawesome/capacitor-file-picker`） |
| 拖拽 / 粘贴 | 界面事件 | 不做；微信/QQ 没有系统分享入口，改用相册自动收图 |
| 系统分享接收 | 无 | 自写 `ReceiveSharePlugin`；只对图库、浏览器等提供 `ACTION_SEND` 的应用生效 |
| 微信/QQ 收图 | 拖拽/截图/剪贴板 | 长按「保存到手机」→ 自写 `RecentGalleryPlugin` 扫 `Pictures/WeiXin`、`Pictures/QQ` 等目录；表情包无保存入口，可选扫截图目录 |
| 剪贴板 | Electron clipboard | 不支持写位图剪贴板，入口隐藏；改为系统分享 |
| 本地库 | IndexedDB | IndexedDB（WebView，`https://localhost`） |
| 整库备份 | 导出 zip；桌面端自动备份到本地文件夹 | zip 写入缓存后走系统分享；导入用系统文件选择器；自动备份仅桌面 |
| 发送图片 | 复制图片、复制文件、另存为 | 系统分享（保留原文件）、保存到相册（MediaStore） |
| 保存到相册 | 另存为 | 自写 `HappyGalleryPlugin`，`Pictures/HappyEmoji` |
| 全局热键/剪贴板监听 | 有 | 无，入口隐藏 |
| 拖出到其他应用 | `webContents.startDrag` | 无，改为系统分享 |
| 双端互传 | 主进程本地 HTTP 服务 + PIN + `adb reverse` | 设置里填地址/PIN，先换清单，只传新增图片与资料更新 |

界面同一套组件，桌面三栏、窄屏切成底部导航与全屏详情。平台差异放在 `src/renderer/src/platform/` 适配层，组件只看 `platform` 与 `capabilities`，不散落到组件里。

### 双端互传（第一版）

- 电脑端 `src/main/lan.ts` 在用户手动开启后监听 `0.0.0.0`，端口从 38473 起顺延，生成 6 位 PIN；提供 `GET /api/ping`、`GET /api/manifest`、`POST /api/backup`、`POST /api/library` 与 `POST /api/metadata`。数据接口都校验 `X-Happy-Pin`：`POST /api/backup` 流式收包（上限 512MB），收到后通过 IPC 把字节交给渲染层复用 `restoreBackup`；`GET /api/manifest`、`POST /api/library` 与 `POST /api/metadata` 由主进程通过 `lan:export-request` / `lan:export-result` IPC 让渲染层处理，manifest 只读 IndexedDB 元数据（含墓碑），library 按 hash 子集调用 `createBackup`，metadata 调用 `applyMetadataPatch` 合并资料与墓碑，120 秒内没拿到结果就超时。
- 手机端发送和接收都先 `GET /api/manifest` 取电脑清单：图片按 hash 求差，发送时只把电脑没有且本地墓碑不比它新的图片打包 `POST /api/backup`，接收时把手机没有的 hash 列表 `POST /api/library` 拿回子集 zip（60 秒超时）再 `restoreBackup`；资料与删除按 `updatedAt` / `deletedAt` 比较，手机较新的改名、标签、备注、收藏、合集加入和墓碑会 `POST /api/metadata` 推给电脑，电脑较新的则由手机在接收时 `applyMetadataPatch` 落地。`restoreBackup` 遇到回收站里的同 hash 资产时，如果远端 `updatedAt` 更新就恢复它而不是报重复。没有差异就不再传数据，直接提示已是最新。Android 为本地 HTTP 开启了 `usesCleartextTraffic` 与 WebView `allowMixedContent`，页面本身只加载本地资源。
- USB 模式：电脑启动服务时自动查找 adb（`ADB_PATH`、`ANDROID_HOME`、`ANDROID_SDK_ROOT`、常见 SDK 路径），取第一台已授权设备执行 `adb reverse tcp:<port> tcp:<port>`；手机地址填 `127.0.0.1:<port>`。停止服务时移除映射。
- 校园网/公司网常开客户端隔离，手机无法直连电脑的局域网 IP；USB 模式不受 AP 隔离和 Windows 防火墙影响，作为首选。普通家庭/办公 Wi-Fi 可直接用局域网地址。
- 现在支持双向增量同步：图片按 hash 只传新增，资料按 `updatedAt` 最近修改优先双向合并；合集按名称映射，加入关系随资产走。删除与恢复按 `deletedAt` / `updatedAt` 比较，墓碑即使在清空回收站后也会保留，因此不会在另一端复活；恢复会重新上传或恢复同 hash 资产并清掉墓碑。两端同时修改同一张图且内容不同时，较旧的一版写入 `conflicts`，与云端共用「我的」页冲突副本 UI；仍未做断点续传与 TLS。

### 后端（本地 SQLite 版）

- `server/` 是独立 npm 包，Fastify 5 + Node 24 内置 `node:sqlite`，不依赖 Docker/Postgres；数据与 blob 落在 `server/data/`，通过 `.env` 配置端口、JWT 密钥、数据目录与上传上限。
- 账号：用户名 + 密码；密码用 `scrypt` 加盐哈希，token 用 HMAC-SHA256 自签 JWT（7 天），`requireUser` 统一校验 `Authorization: Bearer`。
- 同步：`GET /api/sync/manifest?since=` 拉修订号之后的资产与墓碑，并始终返回完整合集小表与全量 active hash 索引；`PUT /api/sync/blobs/:hash` 收原始字节并重算 SHA-256 校验；`GET /api/sync/blobs/:hash` 按用户鉴权读取；`POST /api/sync/metadata` 合并资产、合集与墓碑；`POST /api/sync/delete` 单独提交墓碑。
- 数据模型与客户端对齐：`assets` 带 `tags`、`collection_ids` JSON 文本、`updated_at`、`deleted_at`、`rev`；`tombstones` 记录未在资产表中的删除 hash；`user_state.revision` 是用户级单调修订号，每次写入 +1。墓碑在永久删除后仍保留，恢复时清掉。
- `server/scripts/smoke.mjs` 做本地冒烟：注册 → 上传 blob → 提交资料 → 拉清单 → 冲突检测 → 下载 → 删除 → 恢复 → 增量清单（since + hash 索引）→ `sync/delete` → 社区合集发布/Feed/我的收藏/标签筛选/热门标签/点赞收藏评论回复/导入包/单张发布 → 帖子编辑 → 公开分享页/分享页评论 → 浏览导入统计/热门分页 → 封面上传与缓存头 → 错误 token → 跨账号隔离 → 管理员隐藏/恢复/评论级联删除 → 举报处理/待审/审核通过 → 管理统计（非管理员校验 403）；`SMOKE_USERNAME` 可指定账号配合 `ADMIN_USERNAMES` 跑管理员链路。输出 PASS 与 revision。
- 客户端已接入：`lib/cloud.ts` 负责地址、token 会话、注册/登录、manifest/blob/metadata 请求与设备登记；`lib/cloudSync.ts` 负责拉清单、下载缺失图片、上传本地新增、合并资料与墓碑。独立「我的」个人页（`components/ProfilePage.tsx`）支持注册、登录、退出与立即同步；设置面板只保留应用偏好。
- 自动同步：`maybeAutoSync()` 在 App 启动、窗口重新获得焦点、Android `resume`/页面可见时触发静默同步，间隔至少 5 分钟；「我的」页有开关（默认开启）。静默同步没有变化时不弹提示，失败信息会留在同步卡片里。
- token：客户端解析 JWT 的 `exp`，剩余不足 48 小时时先调 `/api/auth/refresh` 换新 token；刷新失败继续用旧 token，真正 401 时清会话并提示重新登录。
- 冲突副本：`POST /api/sync/metadata` 在收到比服务端更旧但内容不同的资料时返回 `conflicts`，并带上双方完整资料。客户端在拉取覆盖前，如果本地资料是上次同步后的新修改且被云端更新覆盖，也会把本地版本存入 IndexedDB `conflicts`；「我的」页展示“云端版本 / 我的版本”，可以保留云端或恢复我的版本（恢复后刷新 `updatedAt` 并立即同步）。`applyMetadataPatch(patch, { saveConflicts: true })` 供 LAN 使用：被跳过的较旧资料会以 `source: 'lan'` 写入同一张 `conflicts`，UI 显示“对方版本 / 我的版本”，“改用对方版本”会把对方资料写回本地并刷新 `updatedAt`。
- 同步策略：客户端按服务器 + 账号保存 `lastSyncRev`，正常只拉 `rev > lastSyncRev` 的资产与墓碑；合集列表始终全量返回，因为合集会按名称重映射 id，增量只带变更合集会让资产的 `collectionIds` 丢失。清单额外返回全量 active hash 索引，客户端用它判断“本地有、云端没有”的资产才上传，避免把未变化资产重复上传。本地库完全为空或服务端 revision 小于本地记录时自动 `since=0` 全量；同步有下载失败时不推进 `lastSyncRev`。资料按 `updatedAt` 最近修改优先，删除按 `deletedAt` 墓碑；远端新增先下载再保存缩略图，重复 hash 不会重复入库。`applyMetadataPatch` 继续复用。
- 已验证（桌面端 CDP 端到端）：本地写入一张图与合集 → 注册 → 自动上传 → 清空本地库 → 同步下载恢复 → 本地删除 → 云端出现墓碑 → 再清空本地 → 墓碑拉回。
- 冲突副本已验证（云端）：云端更新覆盖本地资料时生成“云端版本 / 我的版本”副本；点“用我的版本”后推回云端，点“保留云端”后清理副本；Android 启动后 IndexedDB 从 v4 升到 v5，原有图库不受影响。LAN 冲突副本已实现并通过类型检查，尚未在双真机上完整走查。
- 仍未做：HTTPS/Docker 部署。部署到 ECS 时可直接跑同一套 SQLite，或按 `docs/COURSE_PLAN.md` 再迁 Postgres。

### 社区（本地版）

- 表：`posts`、`post_items`、`post_likes`、`post_favorites`、`comments`、`post_views`、`reports`、`app_settings`；发布时把用户 `blobs/` 里的原图复制到 `post-blobs/<postId>/`，帖子不依赖用户后续删除。封面缩略图存为 `post-blobs/<postId>/cover.webp`。`posts` 带 `view_count`、`import_count`，`comments` 带 `author_name` 以支持分享页匿名评论，并带可空 `parent_id` 表示回复。
- API：`POST /api/posts` 支持按 `collectionId` 发布合集，或按 `assetHashes` 发布单张/多选；`GET /api/feed` 支持搜索、`tag` 标签筛选、`before` 游标分页和 `sort=popular`（`点赞 + 收藏×2 + 评论×3 + 导入×4`，用 `offset` 分页）；另有详情、封面/图片、点赞/收藏、评论/回复、删除自己的帖子、`GET /api/my/posts`、`GET /api/my/favorites`、`GET /api/tags/popular`、`GET /api/posts/:id/package`、`PUT /api/posts/:id/cover`、帖子/评论举报。
- 评论回复：`POST /api/posts/:id/comments` 接受可选 `parentId`，服务端校验父评论属于同一帖子且可见；返回 `parentId` 与 `replyToName`。列表接口同样返回这两个字段，客户端按 `parentId` 建树，所有回复归到最近的根评论下显示一层缩进。管理员删除评论时用 `commentThreadIds` 递归收集子孙并一起删除，评论数只按其中可见条数扣减；举报隐藏父评论时同样递归隐藏可见回复。
- 我的收藏与标签：`GET /api/my/favorites` 按 `post_favorites.created_at DESC` 关联公开帖子，最多 200 条；`GET /api/tags/popular` 扫描已公开帖子的 `tags` JSON 并计数排序。客户端 Feed 新增「我的收藏」页签、热门标签条与可点击标签，点标签统一回到「最新」并用 `tag` 参数筛选；本地「我的发布/我的收藏」在客户端按标签过滤。
- 导入包：服务端用 `fflate` 生成兼容整库备份的 zip（`manifest.json` + `images/`）；客户端直接调用现有 `restoreBackup`，按 hash 去重。多图帖子按标题建成合集，单图帖子导入为未分类图片。
- 客户端：`lib/community.ts` 封装社区 API；`components/CommunityPage.tsx` 提供 Feed、搜索、最新/热门/我的收藏/我的发布、热门标签与标签筛选、发布合集或单张/多选、详情、点赞收藏评论回复举报、删除和导入。桌面侧边栏与手机底部导航都有「社区」入口。发布成功后客户端取封面 item 对应的本地缩略图并上传为帖子封面。
- 角色：`users.role` 为 `user/admin`。空库第一个注册用户自动成为 `admin`；`ADMIN_USERNAMES`（逗号分隔、不区分大小写）中的用户名在注册、登录与 `/api/me` 读取时自动提升。`requireAdmin()` 在服务端校验，客户端只按 `cloudSession.user.role` 显示入口，不能作为权限依据。
- 管理 API：`PATCH /api/posts/:id`（作者或管理员改标题/描述/标签）、`GET /api/admin/posts?q=&status=&before=&limit=`（含待审与隐藏帖）、`POST /api/admin/posts/:id/status`（`published`/`pending`/`hidden`）、`GET /api/admin/stats`（用户/资产/帖子/评论/举报/存储）、`GET /api/admin/reports?status=`、`POST /api/admin/reports/:id/resolve`（忽略或隐藏）、`GET/POST /api/admin/settings`（`post_review`）、`DELETE /api/admin/comments/:id`（删除评论并递减 `comment_count`）；已有 `DELETE /api/posts/:id` 同时允许作者与管理员。隐藏只影响公开可见性，管理员与作者仍可读取详情与导入包。
- 公开分享：`GET /share/:id` 生成自包含 HTML（内联样式、标题/作者/日期/标签/图片网格、OG meta、评论区），`GET /share/:id/image/:itemId` 直接输出图片流，`GET/POST /share/:id/comments` 提供匿名评论（10 分钟 20 条/IP）。所有这些只允许 `status='published'`，隐藏或删除后返回 404。用户文本经 `escapeHtml()` 转义；分享页不需要 token。设置 `CDN_BASE_URL` 后分享页图片与 OG 图使用该前缀；图片缓存头为公开 1 小时，登录态帖子图 1 天。
- 客户端管理入口：社区页签为「最新 / 热门 / 我的收藏 / 我的发布 / 管理 / 举报」，仅 `role === 'admin'` 显示后两个；管理员列表可按公开/待审/已隐藏筛选，并可切换“新帖先审后发”；详情栏按身份显示分享链接、编辑、通过审核/拒绝、隐藏/恢复、删除；评论的删除按钮仅管理员可见。详情与 Feed 卡片显示浏览/导入数。
- 限制：除公开分享页、分享页评论与分享图片外，社区接口都要求登录；帖子是发布时的快照，编辑只改标题/描述/标签，图库后续修改不会同步；我的收藏只列公开帖子且最多 200 条；评论 parent_id 支持多层但 App 只展示一层缩进；不做举报申诉、通知与审核日志。

### 平台适配层

`platform/index.ts` 在启动时选实现：有 `window.happy` 走 Electron，`Capacitor.isNativePlatform()` 走 Android，否则走 Web 兜底。`electron.ts` 只包装 preload 白名单；`capacitor.ts` 接 FilePicker、Share、Filesystem 与两个自写插件。所有调用都是异步方法，桌面专属能力用 `capabilities` 标记后由 UI 隐藏。

### Android 原生插件

- `ReceiveSharePlugin`：在 Manifest 声明 `ACTION_SEND` / `ACTION_SEND_MULTIPLE` + `image/*`，Activity 保持 `singleTask`。冷启动在 `load()` 里读 `getIntent()` 存进 `pending`，JS 挂载后调 `getPending()` 消费；前台收到新 Intent 时走 `handleOnNewIntent` 发 `shareReceived` 事件。内容 URI 通过 `ContentResolver` 读成字节再 Base64 交给现有 `importFiles`，单张上限 32MB、最多 20 张。用 `lastHandledIntent` 对象身份避免冷启动时重复处理。
- `HappyGalleryPlugin`：API 29+ 用 MediaStore 插到 `Pictures/HappyEmoji`，带 `IS_PENDING`；API 28 及以下写公共 Pictures 目录并声明 `WRITE_EXTERNAL_STORAGE(maxSdkVersion=28)`。不依赖第三方媒体插件。
- `RecentGalleryPlugin`：申请 `READ_MEDIA_IMAGES`（≤32 用 `READ_EXTERNAL_STORAGE`），按 `DATE_ADDED > 上次基线` 查询 MediaStore，默认只匹配 `Pictures/WeiXin`、`Pictures/WeChat`、`MicroMsg`、`QQ`、`Tencent` 目录；开启「同时收截图」后额外匹配 `Screenshots` / `截图` 目录，并排除自己的 `HappyEmoji` 目录。返回元数据，按需再按 `_ID` 读字节。App 在启动与 `resume` 时调用，JS 侧用 localStorage 存扫描基线。
- 三个插件都在 `MainActivity.onCreate` 里 `registerPlugin`，在 `super.onCreate` 之前。

### Android 构建

- `capacitor.config.ts` 的 `webDir` 指 `out/renderer`；`npm run android:sync` 先 `electron-vite build` 再 `cap sync android`。
- `android/local.properties` 写本机 SDK 路径（`D:\Android\Sdk`），被 android/.gitignore 忽略。
- Gradle 8.14.3 包装器改为腾讯云镜像；本机 JDK 24 可直接构建。若换机器，装 JDK 21/24 与 Android SDK platform 36 即可。
- 产物：`android/app/build/outputs/apk/debug/app-debug.apk`；目前只有 debug 签名。

### Android 限制

- WebView 的 IndexedDB 可能被系统回收，卸载/清数据必丢；启动时请求 `navigator.storage.persist()`，但迁移仍靠整库 zip。
- 编辑器仍把允许范围内的 GIF 全部帧解成画布常驻内存；超出 80 帧或 2000 万像素（手机）会拒绝进入编辑并提示，但边界内的低端机仍有内存压力。
- 触摸端已支持双指缩放/平移、画笔页长按取色、图片贴纸与自定义笔尖笔刷；未做压感。

## 已知坑

- 微信「添加为表情」的规格会随客户端变化：240×240、不超过 500KB、动图不超过 3 秒。开发到导出功能时必须实测复核，不能只信文档。
- 动图复制到剪贴板只保留首帧，界面引导改用「分享」或「另存为」。
- GIF 编码浏览器不原生提供，需要 `gifenc` 一类库；逐帧差异化编辑已完成，帧结构暂不写入草稿。
- 自定义贴纸与笔尖存成 data URL（贴纸 320px / 笔刷 128px），库在 localStorage，受约 5MB 配额限制；贴纸上限 24、笔刷上限 20，清应用数据或换机会丢，需要重新导入。
- 替换导入会清空整库与冲突/草稿数据，属于不可撤销操作；代码先校验备份图片完整性，但恢复中途失败仍可能留下部分数据，UI 用二次确认提醒。
- 自动备份只在应用进程存活时检查，完全退出期间不会备份；只保留固定前缀的自动备份文件，备份到网盘/远端尚未实现。
- 帧节奏曲线只改每帧时长，不改帧内容或帧顺序；单帧最低 20ms，总时长极短时会略增；2 帧时「两头慢/中间慢」会退化成接近匀速；自由模式为 5 个控制点线性插值，不提供任意数量的贝塞尔控制点。
- OCR 已在桌面端落地：主进程 `src/main/ocr.ts` 用 tesseract.js worker_threads，模型 `resources/tessdata/chi_sim+eng.traineddata.gz` 来自 tessdata_fast（Apache-2.0），随安装包分发，渲染层把图片铺白、限到 1600px 后经 IPC 识别；首次加载模型需要几秒，之后复用 worker。Android 尚未接入。
- IndexedDB 存几千个 Blob 没问题；列表已虚拟化，缩略图只随可见卡片挂载。
- 编辑器撤销快照只在内存里，关闭或刷新后不保留；文字输入按 900ms 合并，一次撤销可能回退整段输入。
- 马赛克预览每次重绘都会重建一张低分辨率画布；笔刷很多时可能变慢，P0 接受。
- 详情面板是纵向 flex + `overflow-y: auto`，所有子项 `flex-shrink: 0`，否则预览区会被压缩导致图片显示不全；预览固定 `clamp(120px, 34vh, 300px)` 高度，图片 `object-fit: contain`。
- 回收站永久删除走 `deleteAssetsPermanently`，同时删除 assets 与 blobs，并为每个 hash 写墓碑；批量恢复清 `deletedAt` 与墓碑，不重建 Blob。墓碑不会随整库备份导出，避免新设备导入时带回旧的删除状态。
- Electron 安装包会到 100MB 量级，属于选型代价，不试图优化。

## Windows 打包

- `npm run package:win` 先生成 `out`，再调用 electron-builder 打 NSIS。
- 配置在 `electron-builder.yml`：x64、按用户安装、允许改目录、创建桌面与开始菜单快捷方式。
- 图标用 `build/icon.png`（256×256 圆角红底白 H）。未配置代码签名，SmartScreen 会提示。
- 产物：`release/HappyEmoji-Setup-0.0.1.exe`（约 148MB，含 OCR 依赖与中英模型），`release/win-unpacked/` 是免安装版。
- 托盘：主进程 `createTray` + 窗口 `close` 拦截隐藏，`isQuitting` 区分「隐藏」与「退出」；托盘菜单直接查询 LAN 服务状态，云端登录/同步状态由渲染层通过 `tray:state` 推送，「立即同步」通过 `tray:sync-now` 回渲染层触发；`--hidden` 供开机自启静默进托盘；`requestSingleInstanceLock` 保证再次启动唤起已有窗口。托盘图标复用 `build/icon.png`，打包时复制到 `resources/icon.png`。
- 不接自动更新与发布。

## 开发调试

生产模式自带一个调试开关：设置环境变量 `HAPPY_DEBUG_PORT` 后启动，会打开 Chrome DevTools Protocol。

```powershell
$env:HAPPY_DEBUG_PORT='9222'; npm run preview
```

然后用 `http://127.0.0.1:9222/json` 拿页面目标，可以用脚本注入数据、截图或检查真实 Electron 环境。2026-10-28 已验证生产模式 `file://` 下 `IndexedDB`、`crypto.subtle`、Canvas 缩略图均可用，暂不需要自定义协议。

## 决策记录

### 2026-12-01

- 替换导入复用同一套 `restoreBackup`，只加 `{ replace: true }`：先解压校验、逐张确认图片存在，再清空 IndexedDB 的七个对象仓库并恢复。这样不会出现两套恢复逻辑，也能在备份不完整时保证本地库不被清空。
- 替换时重置当前账号的 `lastSyncRev` / `lastSyncAt` 与合集删除记录：恢复后的库可能来自另一台设备，旧增量游标会漏掉云端变更，旧合集删除记录会错误过滤恢复出来的合集。
- 自动备份放在渲染层组装 zip、主进程写盘和清理旧文件：zip 生成已经复用 `createBackup`，主进程只负责选目录、写文件和按前缀保留最近 N 份，避免把 fflate 与 IndexedDB 逻辑搬进主进程。
- 自动备份频率定为 24 小时内最多一次，在启动、窗口聚焦/页面可见和 30 分钟轮询时检查；不做系统级定时任务，因为应用完全退出时本地库也不可用，开机自启 + 托盘常驻已能覆盖日常使用。
- 自动备份只清理 `HappyEmoji-自动备份-*.zip`，手动导出的 `HappyEmoji-备份-*.zip` 永不自动删除，避免误删用户主动保存的归档。
- 自动备份设置存 localStorage（开关、保留份数、上次时间/路径、错误），和外观/编辑器偏好保持一致；主进程只返回自动备份目录并在设置里展示。
- 我的收藏直接复用 `post_favorites`，不新建收藏表：只加 `GET /api/my/favorites`，按收藏时间倒序关联公开帖子，最多 200 条；隐藏帖子不出现，取消收藏后客户端立即从列表移除。
- 评论回复用可空 `comments.parent_id`，不做单独回复表；列表返回 `parentId` 与 `replyToName`，客户端按 parent 链归到根评论下显示一层缩进。管理员删除或举报隐藏父评论时用 `commentThreadIds` 递归处理子孙，并按可见条数更新 `comment_count`，避免留下孤儿回复或计数错误。
- 热门标签不建标签表，直接扫描公开帖子的 `tags` JSON 计数排序；Feed 的 `tag` 参数本来就有，本次只补客户端标签点击、筛选状态和热门标签条。这样标签改名/删除会跟随帖子内容自然变化，不需要额外同步。
- 标签筛选统一回到「最新」页签，避免热门分页的 offset 与标签过滤叠在一起导致跳页；「我的发布/我的收藏」在客户端过滤标签，管理页不展示标签条。
- 帧节奏曲线先做「五种预设 + 强度」，后来补上「自由」模式：预设覆盖常见节奏且只需一个滑杆；自由模式用 5 个等距控制点 + 线性插值，而不是任意数量贝塞尔，既满足手动拖节奏的需求，又把状态压缩成一个长度固定的数字数组，纯函数可直接测试。
- 自由控制点映射到权重时让 0.5 对应 1（全 0.5 即匀速），范围 0.2–1.8；图表折线直接连接控制点（与预设显示实际帧时长不同），保证拖动时圆点始终在线上。预留 `curvePoints` 作为 `applyFrameCurve` 最后一个可选参数，预设调用无需改动。
- 曲线按权重重新分配选中帧的总时长，而不是直接改每帧毫秒数：这样 500ms 的 5 帧套慢起后仍在 500ms 左右，不会因为选错曲线把整段拉长；单帧最低 20ms 只在极短总时长时才会导致总时长略增。
- 曲线逻辑抽成不依赖 DOM 的纯函数，并用 Node 类型剥离直接跑了权重、全部帧、子集、单帧和最低时长用例；编辑器只负责预览与提交。
- 搜索语法在现有 `tokenizeQuery` 之后、文本匹配之前加一层前缀解析，不建查询语言也不改索引：`tag:`/`fav:`/`gif:`/`size:`/`before:` 命中后转成 `filters`，由 `matchesSearchFilters` 读元数据判断，剩余 token 仍走原来的包含 + 拼音匹配。这样零额外 IO，上千张时也比逐项点筛选面板快。
- 语法解析失败一律落回普通 token（如 `size:abc`、`before:2026-02-30`），不做报错弹窗；前缀值不支持下划线之外的空格，`tag:` 值含空格时只能匹配第一个词。
- 搜索输入框 placeholder 与 title 直接列出语法示例，不另做帮助弹层；搜索历史原样保存查询串，语法可以和历史一起复用。
- 描边用 alpha 膨胀实现，不用 Canvas `shadowBlur` 或 `strokeRect`：表情通常有透明背景，阴影会糊成一圈、矩形描边又只能框住画布；可分离最大值滤波两遍就能得到稳定的外扩区域，静图与动图共用同一套。
- 裁透明边对动图取所有帧的 alpha 并集再裁，而不是逐帧裁：逐帧裁会让每帧尺寸不同、合成后画面抖动。描边宽度按短边比例而不是固定像素，换尺寸导出时比例不变。
- 体检不新建修复管线：非 1:1/超 500KB/超 240 复用「转微信规格」，超大图复用「缩放到最长边」，GIF 超 3 秒只给 `BatchOptions` 加 `trimGifMs`，无标签复用 `batchAddTag`。这样修复结果与手动批量处理完全一致，也不会出现两套压缩参数。
- GIF 时长在打开体检时按需读取原图并用 `id + hash` 缓存，不写进资产元数据：时长只在体检用，写进资产会让导入、同步、备份都多一个需要维护的字段。
- 拼图预览走 CSS 网格 + 缩略图，导出才读原图：打开弹层不应该因为选了 25 张图就解码 25 张原图；预览只需要看布局、间隔和圆角，缩略图足够。间隔同时作为外边距，gap=0 时得到无缝网格，不需要再单独做「外边距」选项。
- 拼图长图复用同一套 `collageLayout`：竖排长图就是 `columns=1, rows=count`，高度由格宽与间隔推导，不再写第二套排版循环。长图限制 12 张并提前显示输出高度，避免 1080/1440 宽下把 canvas 拉到几万像素导致内存过大。
- 拼图重排用 HTML5 拖拽 + 上下移动列表双路径：桌面端可以直接拖预览格子，触屏/键盘用下方列表；预览只渲染前 N²（或前 12）张，拖拽序号就是 `order` 下标，超出容量的图片仍能在列表里调到前面。
- 回收站容量上限按「当前字节数」而非真实磁盘占用估算：资产元数据已有 `bytes`，不必为了清理去逐个读 Blob；按 `deletedAt` 升序删除是最早进回收站的先走，符合直觉，也与保留期清理方向一致。

### 2026-11-27

- 使用记录放在资产对象上（`useCount` / `lastUsedAt`），不建单独的使用日志表：需要的是“次数 + 最近一次”，不是完整历史。
- 记录时机是复制图片、另存为/保存到相册、分享成功之后；取消保存不计，回收站里的发送不计，拖出与编辑器内发送编辑结果暂不计。
- `recordUsage` 只更新这两个字段，**不改 `updatedAt`**，避免一次发送触发云同步或制造假冲突；`putAsset` 写回后直接更新 Zustand 里的资产，详情面板立即可见。
- 使用记录只存本机：整库备份和 LAN zip 会随资产 JSON 保留；云端 `LanAssetMeta` 与服务端表不携带，换机/重装从 0 开始。
- 排序新增「最常用」：`lastUsedAt` 降序 → `useCount` 降序 → 入库时间降序；没用过的资产排在后面，避免打乱现有浏览习惯。
- 相似图用本地 64 位 dHash（9×8 灰度相邻比较），不引模型、不上传；相似度用汉明距离，推荐阈值 10，重复图整理阈值 6。
- `phash` 在导入/编辑导出/批量转换时计算；旧图在启动后由 `ensurePhashes` 后台补，按 5 张让出一次事件循环，进度写入 `phashProgress`。`recordUsage` 和其他资料更新都不改 `phash`，`applyMetadataPatch` 用 `...local` 保留它。
- 以图搜图与相似图整理在 `SimilarFinder`：选择/拖入/粘贴图片，计算查询哈希后对本地资产排序；整理用贪心分组，每组第一张为基准，其余可逐张移入回收站。
- `phash` 只存本机：整库备份/LAN zip 会随资产 JSON 保留；云端 `LanAssetMeta` 不携带，云端新下载的图靠 `ensurePhashes` 补。限制：非语义搜索、纯色/极简图易误判、动图只取首帧。
- 视频转 GIF 走渲染层 `HTMLVideoElement` + Canvas，不引入 ffmpeg.wasm：只取短片段，seek 抽帧比实时播放可控，也避免几 MB 的 WASM 与打包复杂度；代价是受 Chromium 编解码器限制（HEVC/H.265 可能失败）。
- Motion Photo 用 `ftyp` 品牌启发式切片，不解析 XMP `MotionPhoto` 元数据：主流 Android 相机都是 JPEG 尾部追加 MP4，启发式实现小且能覆盖绝大多数文件；Apple Live Photo 的 HEIC + 独立 MOV 不做自动配对，需用户选 `.mov`。
- 抽帧必须每帧新建画布：同一画布上重复 `drawImage` 只会留下最后一次画面，早期验证时会导致所有帧相同。
- 视频源与输出尺寸：跟随视频时最长边压到 480，另有 240/320 方形选项；帧数按设备限制（桌面 60 / 手机 30），超出时自动降低实际 FPS 而不是报错。编码复用 `encodeGif` 与 `saveExport`，不新增 GIF 管线。
- 自定义贴纸把图片 data URL 直接放在图层里，不新增 IndexedDB 表：贴纸要随草稿、撤销快照和整库备份一起走，独立资源表反而要补引用计数与清理。代价是单张压到 320px，避免 localStorage 与草稿膨胀。
- 自定义笔刷按「沿自由笔迹盖章」实现，不做压感与笔刷引擎：笔尖图片、间距、方向旋转足以覆盖心形/星形/闪光等常见玩法；直线、矩形等形状继续用矢量圆头，避免把图形工具也改成盖章。
- 笔尖与贴纸图片共用模块级 `Image` 缓存，并在导出前显式等待加载，防止预览有图、导出漏图。
- 自定义贴纸/笔刷库只存 localStorage，不随整库备份和云端同步迁移；换机后需要重新导入，这是当前取舍。

### 2026-11-26

- 社区浏览数按登录用户去重、作者本人不计；导入数按导入包下载计数、作者本人不计。两者都是帖子上的一次性计数，不做明细表（浏览去重用 `post_views`，导入只累加）。热门权重定为点赞 1、收藏 2、评论 3、导入 4，热门页改用 `offset` 分页，避免评分变化时游标错位。
- 举报表 `reports` 用 `(target_type, target_id, reporter_id)` 唯一约束；重复举报走 `ON CONFLICT DO UPDATE` 刷新原因和时间，不堆重复记录。管理员“隐藏内容”会同时解决该目标下所有未处理举报。
- 待审没有做成默认流程，而是 `app_settings.post_review` 开关，默认关闭；开启后新帖 `status='pending'`，作者与管理员可见，Feed/分享页只认 `published`。
- 分享页评论允许匿名昵称，不引入账号体系；`comments` 新增 `author_name`，读评论改为 `LEFT JOIN users`，登录用户优先显示当前昵称。按 IP 做 10 分钟 20 条内存限流，单进程够用。
- 封面缩略图由客户端生成并上传（`PUT /api/posts/:id/cover`），服务端不引入 sharp 等原生图像依赖；没有封面的旧帖子回退到第一张原图。图片缓存头按可见性区分：公开分享图 1 小时、登录态帖子图 1 天、封面 1 小时。
- CDN 不做成内置组件，只提供 `CDN_BASE_URL` 前缀；配合公开缓存头，分享页图片可以直接指向外部 CDN。
- LAN 冲突副本复用云端 `conflicts` 存储，新增 `source: 'cloud' | 'lan'`；`applyMetadataPatch` 增加 `saveConflicts` 选项，只有 LAN 调用会保存被跳过的较旧版本。LAN 冲突的“改用对方版本”会把 `server` 资料写回本地并刷新 `updatedAt`，云端冲突的“保留云端”仍只是删除副本。
- 冒烟脚本新增统计、热门分页、举报/待审、分享页评论、封面上传与缓存头覆盖，并支持 `SMOKE_USERNAME` + `ADMIN_USERNAMES` 跑管理员链路。
- 云端增量拉取：客户端按服务器 + 账号保存 `lastSyncRev`；manifest 用 `since` 只返回变更资产与墓碑，同时始终返回全量 active hash 索引与完整合集小表。hash 索引解决“增量清单里没有的本地资产到底该不该上传”，合集全量解决跨设备 id 映射。本地库完全为空或服务端 revision 变小（换库/重置）时自动 `since=0`；有下载失败时不推进 rev，下次继续补。
- 墓碑改走独立 `POST /api/sync/delete`：服务端同样把资产标 `deleted_at` 并递增修订号，避免出现“资产仍 active、又同时有墓碑”的歧义。metadata 仍兼容 tombstones 以支持 LAN 和旧客户端。
- 新增 `GET /api/admin/stats`，管理页展示用户/资产/帖子/评论/举报/存储；统计用简单 `COUNT/SUM`，不做缓存。
- 新建 `lib/sync.ts`，把时间戳、资料比较、冲突元数据和云端上传差异（`computeCloudDiff`）抽成纯函数；`backup.ts`、`cloudSync.ts`、`library.ts` 共用。`computeCloudDiff` 已用 Node 类型剥离直接跑的临时用例验证增量/跳过/墓碑分支。

### 2026-10-31

- 增量同步以图片 hash 为判据：两端先交换 manifest（复用备份格式里的资产元数据），只传缺失 hash 的图片，不再整库打包。
- 资料同步用 `updatedAt`（缺省回退 `createdAt`）做最近修改优先：改名、标签、备注、收藏、合集加入都参与；合集按名称映射到本地 id。时钟依赖两端系统时间大致同步；云端与 LAN 均已做资料冲突副本。
- 详情页的备注草稿在外部资料更新到达时，如果输入框没有焦点就同步显示新值，避免旧草稿把刚合并的备注又写回去。
- 反向拉取从 GET 全库改为 `POST /api/library` + hash 列表：避免 URL 过长，也避免把不需要的图片打包；主进程仍通过 IPC 让渲染层打包，手机不监听端口。
- 互传 UI 保留「发送 / 接收」两个按钮，各自内部做清单比对；不做自动双向轮询，避免两端同时写入的复杂度。

### 2026-10-30

- Android 先做 M0+M1：壳、窄屏、分享接收、相册导入、存相册、系统分享；编辑器触摸手势与性能上限放 M2。理由是分享接收是唯一能真正从微信收图的通道，先闭环再打磨。
- 界面不按平台分叉，桌面与手机共用一套 React 组件；用 `data-mobile` 与 CSS 断点切布局，用 `platform.capabilities` 隐藏桌面专属入口。
- 平台能力收进 `src/renderer/src/platform/`，组件不再直接碰 `window.happy`；新增系统能力时两端各实现一次适配器，业务逻辑仍只写一份。
- 分享接收自写 Java 插件，不用现成社区插件：需要覆盖冷启动 `getIntent`、前台 `onNewIntent`、多图与 GIF，且要控制单张体积上限。
- 保存到相册自写 MediaStore 插件，而非 `@capacitor-community/media`：后者在 Android 上落到 `Android/media/<包名>/HappyEmoji`，相册应用不一定能看到；自写后落到 `Pictures/HappyEmoji`。
- Android 的「复制图片」直接隐藏，改为「分享 / 保存到相册」；不假装支持位图剪贴板。
- Android 默认缩略图 104px（三列），桌面仍 148px；用户手动调过就沿用。
- 整库备份沿用 zip：Android 写入缓存目录后走系统分享，导入用系统文件选择器；不引入 SAF 专用写文件流程，P0 够用。
- 微信/QQ 的 Android 客户端不提供图片「分享到其他应用」，因此不把系统分享当作主收图路径；新增「相册自动收图」：用户在聊天里长按保存到手机，App 在启动/回前台扫描 `Pictures/WeiXin`、`Pictures/QQ` 等新图。这样只需一次相册权限，不引入无障碍或后台常驻服务。
- 自动收图以用户开启时刻为基线，之前保存的图不自动补收；其他相册目录不扫，避免误收截图和私人照片。
- 相册扫描用 MediaStore 的 `DATE_ADDED`，扫描成功后把基线推进到已处理图片的 `dateAdded + 1`；重复内容仍由 SHA-256 去重兜底。
- 微信/QQ 表情包没有「保存到手机」，且文件在私有/受限目录（微信还是加密 `.dat`），扫文件夹无解；提供可选的「同时收截图」作为兜底。截图只有一帧、带聊天背景，动图会丢动画，默认关闭。
- 双端互传第一版先传整库 zip，而不是一上来做增量协议：复用现成的备份与合并逻辑，先把两端接通；协议抽象放在 `platform`，后面换 manifest + hash 或云端 API 时不用改 UI。
- USB `adb reverse` 作为校园网首选：校园 Wi-Fi 常开客户端隔离，手机直连电脑 IP 会失败；USB 映射既能绕过 AP 隔离，也不受 Windows 防火墙影响。
- 反向互传（电脑→手机）不另开端口，复用同一服务的数据接口：主进程访问不到渲染层的 IndexedDB，所以通过 IPC 让渲染层打包后回传。手机只负责拉取，不需要在手机上再监听端口，校园网 USB 模式同样有效。
- 互传只在本机局域网/USB 使用，不做账号与 TLS；PIN 只用于防误连，不承担公网安全。

### 2026-10-29

- 「发得出」先做 Windows 可验证的三件事：复制图片、复制文件、另存为。系统分享面板不在 Electron 能力内，暂不引入原生模块。
- Windows 的「分享」落地为复制文件到剪贴板：聊天窗口和资源管理器都能接收，动图也比复制像素更完整。
- 动图复制只取首帧，界面直接提示「分享」或「另存为」，不假装复制成功。
- 编辑器发送不强制入库；需要留存时仍用原来的「导出为新表情包」。
- 分享临时文件放在系统临时目录的 `HappyEmoji/share`，不做清理，避免剪贴板里的路径失效。
- Toast 层级提高到编辑器与设置之上，复制/保存后能立即看到反馈。
- 图库与回收站用行级虚拟滚动，不做分页。本地元数据常驻内存，分页会破坏筛选、全选与合集语义。
- 缩略图大小作为唯一显示设置，每行列数由视口宽度推导并回显；不并列两个互相打架的控件。
- 排序在内存里先排再虚拟化，切换筛选或排序时滚动回顶部；固定正方形卡片让行高可预测，不引入虚拟化库。
- 编辑器图层用 `text | sticker` 联合数组，数组即绘制顺序；图层列表反向展示。这样贴纸、文字共用拖动、命中测试和导出。
- 马赛克笔刷坐标存原图归一化坐标，而不是当前工作画布坐标；旋转、翻转、裁剪只影响渲染时的映射，不破坏笔刷位置。
- 撤销/重做用内存快照而不是命令模式。当前状态结构简单，快照实现更直接；导入命令模式会在贴纸、图层、裁剪上产生大量分支。
- 编辑器退出用自定义确认层，不用 `window.confirm`，避免阻塞和样式割裂。

### 2026-10-28

- 桌面端先行。桌面屏幕大，适合先把图库与编辑器做顺；Android 壳后接。
- 用 Electron + React，而不是 Flutter。环境里 Node 现成，Flutter 与 C++ 工具链缺失。
- 本地库用 IndexedDB，而不是「文件夹 + 索引文件」。双端一致、实现简单，整库迁移用导出 zip 解决。后续若需要用户直接浏览文件夹，再评估文件系统适配。
- P0 不做云同步、账号、AI。理由与重启条件见功能文档第 9 节。
- 文档只维护三份（README / TECH / ROADMAP），产品行为以 HTML 功能文档为基线，不另写一份 md 重复。
- 标签内嵌在 `asset.tags`，不建标签表。P0 数据量下直接内存过滤更简单。
- 备注用 500ms 防抖自动保存，外加失焦保存。实测只靠失焦容易在自动化或快速切换时丢内容。
- 桌面固定三栏：导航、图库、详情。详情未选中时显示占位，避免选中卡片时布局跳动。
- 裁剪改成可拖拽裁剪框：四边、四角、框内移动，保留自由、原始、1:1、4:3、16:9，像素宽高可直接输入。原来的偏移滑条已移除，因为反馈不明显、也不直观。
- 旋转或翻转会重置裁剪，并切回原图导出预设，避免预览比例和导出比例不一致。
- 编辑器用全屏覆盖层，不单独开 Electron 窗口。少一层窗口管理，桌面与之后的移动端也能复用。
- 文字图层用归一化坐标，预览、原图导出、240×240 导出共用同一套绘制逻辑。
- 导出命中已有哈希时直接返回已有资产，不强行写重复记录，避免撞唯一索引。
- P0 编辑器暂不做撤销/重做。自由框选已经补上，撤销/重做放 P1。
- 合集用 `asset.collectionIds` 内嵌，不建关联表；删除合集时遍历资产剔除 id。
- 批量加标签、收藏、移入回收站都在一个 IndexedDB 事务里逐条更新，避免批量操作只成功一半。
- 回收站清空会同时删除 `assets` 与 `blobs` 记录，不可恢复，因此界面用两次点击确认。
- 整库备份用 zip，不自定义二进制格式；`manifest.json` 是普通 JSON，出问题可以解压后直接检查。
- 导入只做合并，不做替换。替换等于整库删除，风险太高，等有明确需求再做。
- 合集合并按名称匹配，避免同一个合集在导入后变成两份。
- 安装包用 NSIS 按用户安装，避免管理员权限；不做签名，自用足够。
- 开发模式和安装版的数据不共享：开发模式是 `http://localhost` 源，安装版是 `file://` 源，IndexedDB 分开。换端用整库导出/导入。
