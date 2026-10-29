# 技术方案

## 一句话

Electron + React + TypeScript，本地数据用 IndexedDB。Windows 直接打包；Android 后续用 Capacitor 装同一套界面。

## 为什么不是 Flutter

当前机器没有 Flutter，也没有 Visual Studio 的 C++ 桌面工具链，装齐要十几 GB。Node 24 已经可用，Electron 今天就能跑。同一套 React 界面之后可以被 Capacitor 装进 Android，桌面先在，移动端不重写。

代价是安装包偏大、内存占用高于原生，对一个本地工具来说可以接受。

## 技术栈

| 层 | 选择 | 理由 |
| --- | --- | --- |
| 界面 | React + TypeScript | 生态成熟，Canvas 编辑与列表虚拟化都好找方案 |
| 构建 | Vite / electron-vite | 开发热更新快，主进程与界面一起构建 |
| 桌面壳 | Electron | 系统对话框、剪贴板、拖拽能力完整 |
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
| `assets` | 元数据：名称、类型、格式、尺寸、体积、标签、备注、时间、收藏、状态 |
| `blobs` | 原图 Blob 与缩略图 Blob，按 assetId 取 |
| `collections` | 合集（P1，尚未实现） |
| `settings` | 默认导出预设、识别开关、主题（尚未实现） |

标签直接存在 `assets.tags` 的字符串数组里，P0 不建标签表和关联表。自动标签由类型、格式派生，不入库。等合集会跨资产聚合时再考虑拆表。

`assets` 字段（当前实现）：

```
id, name, type(static|animated), format, width, height, bytes, hash,
tags(string[]), note, createdAt, favorite, deletedAt?
```

后续会加：`durationMs`、`frames`（动图）、`ocrText`、`source`、`lastUsedAt`、`useCount`、`derivedFrom`。

索引：`createdAt`、`hash`（唯一）、`deletedAt`。

### 去重

入库时对原始字节计算 SHA-256，命中已有资产则跳过并提示。相似图（不同文字的同一模板）不自动合并。

## 关键流程

### 导入

```
选择文件 / 拖拽 / 粘贴
  → 主进程或界面拿到字节
  → 识别格式、宽高、动图时长与帧数
  → 生成缩略图（最长边 320，WebP；动图取首帧）
  → 计算内容指纹，查重
  → 写 assets + blobs + 自动标签
  → 刷新列表
```

### 缩略图

用 `createImageBitmap` + Canvas 缩放。动图用 `ImageDecoder` 取首帧；取不到时退回 `<img>` 加载后再画。

### 导出

```
Canvas 合成图层
  → toBlob（PNG / JPEG / 后续 GIF）
  → 按预设校验尺寸、体积、时长、帧数
  → 不合规时迭代压缩：缩尺寸 → 降质量 → 降帧
  → 新资产入库 + 保存到相册或文件夹
```

### 搜索

P0 在内存里对元数据做包含匹配，字段为名称、标签、备注、识别文字。数据量上来后再加索引或分词；先保证简单可靠。

## 平台边界

| 能力 | Windows（现在） | Android（后续） |
| --- | --- | --- |
| 选文件 | Electron dialog | Capacitor FilePicker |
| 拖拽 / 粘贴 | 界面事件 | 系统分享接收 |
| 剪贴板 | Electron clipboard | Capacitor Clipboard |
| 本地库 | IndexedDB | IndexedDB（WebView） |
| 整库备份 | 导出 zip | 导出 zip |
| 保存到相册 | 另存为 | Capacitor Filesystem / Media |

界面按同一套组件写，桌面三栏、窄屏切成底部导航。平台差异放在 `platform` 适配层，不散落到组件里。

## 已知坑

- 微信「添加为表情」的规格会随客户端变化：240×240、不超过 500KB、动图不超过 3 秒。开发到导出功能时必须实测复核，不能只信文档。
- 动图复制到剪贴板，在部分应用会丢动画。默认引导「保存到相册后发送」。
- GIF 编码浏览器不原生提供，需要 `gifenc` 一类库；P0 先不做动图编辑与导出。
- Tesseract.js 中文识别可用但慢，模型也要占十几 MB。OCR 放到第二阶段，先用手动标签与文件名跑通链路。
- IndexedDB 存几千个 Blob 没问题，但列表必须虚拟滚动，缩略图也要懒加载。
- Electron 安装包会到 100MB 量级，属于选型代价，不试图优化。

## 开发调试

生产模式自带一个调试开关：设置环境变量 `HAPPY_DEBUG_PORT` 后启动，会打开 Chrome DevTools Protocol。

```powershell
$env:HAPPY_DEBUG_PORT='9222'; npm run preview
```

然后用 `http://127.0.0.1:9222/json` 拿页面目标，可以用脚本注入数据、截图或检查真实 Electron 环境。2026-10-28 已验证生产模式 `file://` 下 `IndexedDB`、`crypto.subtle`、Canvas 缩略图均可用，暂不需要自定义协议。

## 决策记录

### 2026-10-28

- 桌面端先行。桌面屏幕大，适合先把图库与编辑器做顺；Android 壳后接。
- 用 Electron + React，而不是 Flutter。环境里 Node 现成，Flutter 与 C++ 工具链缺失。
- 本地库用 IndexedDB，而不是「文件夹 + 索引文件」。双端一致、实现简单，整库迁移用导出 zip 解决。后续若需要用户直接浏览文件夹，再评估文件系统适配。
- P0 不做云同步、账号、动图编辑、AI。理由与重启条件见功能文档第 9 节。
- 文档只维护三份（README / TECH / ROADMAP），产品行为以 HTML 功能文档为基线，不另写一份 md 重复。
- 标签内嵌在 `asset.tags`，不建标签表。P0 数据量下直接内存过滤更简单。
- 备注用 500ms 防抖自动保存，外加失焦保存。实测只靠失焦容易在自动化或快速切换时丢内容。
- 桌面固定三栏：导航、图库、详情。详情未选中时显示占位，避免选中卡片时布局跳动。
