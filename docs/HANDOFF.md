# 交接说明

- 更新时间：2026-10-29
- 一句话：Windows 桌面端核心闭环可用并已打包；发送、虚拟滚动与编辑器 P0 已补齐，Android 未开始。

## 快速开始

```bash
npm run dev          # 开发窗口
npm run typecheck    # 主进程 + 界面类型检查
npm run build        # 构建到 out/
npm run package:win  # NSIS 安装包，产物在 release/
```

生产模式调试：

```powershell
$env:HAPPY_DEBUG_PORT='9222'; npm run preview
```

然后用 `http://127.0.0.1:9222/json` 拿页面目标，可以注入数据、截图、检查真实 Electron 环境。

## 代码地图

| 路径 | 作用 |
| --- | --- |
| `src/main/index.ts` | 窗口、文件对话框、图片选择、备份保存/打开、剪贴板与另存为 |
| `src/preload/index.ts` / `index.d.ts` | 白名单桥接，只暴露具体能力 |
| `src/renderer/src/App.tsx` | 图库、详情、批量、合集、设置、编辑器入口 |
| `components/Editor.tsx` | 全屏编辑器：画面、裁剪、文字、贴纸、马赛克、图层、发送 |
| `components/AssetGrid.tsx` | 虚拟滚动网格：只挂载可见行，卡片与缩略图 |
| `components/SettingsPanel.tsx` | 备份导出/导入与关于 |
| `components/BatchBar.tsx` | 批量加标签、收藏、合集、删除 |
| `components/SidebarCollections.tsx` | 合集新建、删除、筛选 |
| `lib/db.ts` | IndexedDB v2：assets、blobs、collections |
| `lib/library.ts` | Zustand store：导入、批量、合集、备份动作 |
| `lib/editor.ts` | Canvas 渲染、裁剪、文字、导出 |
| `lib/send.ts` | 发送：复制图片、复制文件、另存为 |
| `lib/grid.ts` | 排序、缩略图尺寸与视图偏好 |
| `lib/backup.ts` | zip 备份与合并恢复 |
| `build/icon.png` | 应用图标 |
| `electron-builder.yml` | Windows NSIS 打包配置 |
| `docs/` | 功能文档、技术方案、路线图、本文件 |

## 数据

- IndexedDB 名：`happyemoji`，版本 2。
- 对象仓库：`assets`（元数据）、`blobs`（原图 + 缩略图）、`collections`（合集）。
- 标签和合集 id 内嵌在资产上，不建关联表。
- 开发模式（`http://localhost`）与安装版（`file://`）的数据分开。迁移用设置里的整库导出/导入。
- 备份不包含回收站。

## 已完成

- 按钮、拖拽、Ctrl+V 导入；WebP 缩略图；SHA-256 去重。
- 图库网格、详情、标签、备注、搜索、收藏、回收站恢复。
- 批量加标签、收藏、加入合集、移入回收站；全选当前。
- 合集新建、删除、筛选，详情页单张归属。
- 回收站清空，永久删除原图与缩略图。
- 编辑器：旋转、翻转、自由裁剪框、比例裁剪、像素尺寸、文字图层、微信 240×240 与原图导出。
- 编辑器 P0：文字旋转、内置贴纸（箭头/圆圈/问号/感叹号/气泡）、图层显隐/锁定/上下移/删除、局部马赛克涂抹、撤销/重做、未保存退出确认。
- 发送：详情页与编辑器支持复制图片、分享（复制文件到剪贴板）、另存为；GIF 复制只取首帧并提示改用分享。
- 图库虚拟滚动：只挂载可见行与上下缓冲行；排序支持最新、最早、名称、体积；缩略图大小可调并记住。
- 整库备份 zip 与合并导入，合集按名称合并。
- NSIS 安装包和自定义图标，打包后的应用已验证可启动。

## 未完成（按优先级）

1. 文字背景色块、行间距、自动换行、字体选择；模板保存与应用；自动保存草稿；画布缩放与平移。
2. OCR 提取图中文字与自动标签。
3. 动图逐帧编辑。
4. Android Capacitor 壳与分享接收。
5. P1：双端同步、全局热键、批量格式转换、搜索历史。

## 已知限制

- 不支持手动重命名、单张永久删除。
- 编辑器没有模板、草稿自动保存、画布缩放/平移；文字暂不支持背景色块、行距、自动换行和字体选择。
- 撤销/重做只存在当前编辑会话内存里，上限 50 步，关闭编辑器后不保留。
- 贴纸是内置矢量形状，暂不支持导入自定义图片贴纸。
- 动图不能进编辑器，只能查看、导出与收藏。
- 导入只做合并，不做替换。
- 安装包未签名，SmartScreen 会提示。
- 微信规格可能随客户端变化，正式使用前要实测 240×240、500KB、动图时长。
- 复制动图到剪贴板只保留首帧；「分享」复制的是原文件，目标应用是否保留动画取决于它自己。
- Windows 没有可调用的系统分享面板，「分享」落地为复制文件到剪贴板，可直接粘贴到微信/QQ 或资源管理器。
- 分享会在系统临时目录留下文件，未做自动清理。
- 缩略图按卡片挂载读取，快速滚动时会反复读 IndexedDB，暂不做内存缓存。
- 虚拟滚动下键盘全量导航未做，Tab 只能走到当前挂载的卡片。

## 验证方式

- `npm run typecheck` 与 `npm run build` 必须过。
- 真实 Electron：`HAPPY_DEBUG_PORT=9222 npm run preview`，用 CDP 脚本注入 seed 数据、点按钮、截图。
- 备份往返可在开发模式里动态导入 `/src/lib/backup.ts`，调用 `createBackup` / `restoreBackup`。
- 剪贴板可用 PowerShell 复核：`Get-Clipboard -Format Image` 看尺寸，`Get-Clipboard -Format FileDropList` 看复制出的文件。
- 虚拟滚动可用 CDP 注入 1000 条 seed 资产，确认 `.card` 数量只等于视口行数，滚到底能看到最后一张。
- 编辑器可用 CDP 加文字/贴纸、切图层显隐与锁定、涂抹马赛克，再用复制图片检查导出结果；关闭有修改的编辑器应弹确认。
- 原生保存/打开对话框无法自动点，需要手动验证一次；取消应提示「已取消另存为」。

## 下一步建议

1. 补文字背景块/行距/自动换行/字体，再做模板与草稿自动保存。
2. 转 Android 壳，复用现有界面与数据层，补系统分享接收。
3. OCR 提取图中文字，接上搜索与自动标签。
