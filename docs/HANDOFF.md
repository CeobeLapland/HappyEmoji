# 交接说明

- 更新时间：2026-10-29
- 一句话：Windows 桌面端核心闭环可用并已打包；「发到聊天」的最后一步（复制/另存/分享）还没接，Android 未开始。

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
| `src/main/index.ts` | 窗口、文件对话框、图片选择、备份保存/打开 |
| `src/preload/index.ts` / `index.d.ts` | 白名单桥接，只暴露具体能力 |
| `src/renderer/src/App.tsx` | 图库、详情、批量、合集、设置、编辑器入口 |
| `components/Editor.tsx` | 全屏编辑器：画面、裁剪、文字、导出 |
| `components/SettingsPanel.tsx` | 备份导出/导入与关于 |
| `components/BatchBar.tsx` | 批量加标签、收藏、合集、删除 |
| `components/SidebarCollections.tsx` | 合集新建、删除、筛选 |
| `lib/db.ts` | IndexedDB v2：assets、blobs、collections |
| `lib/library.ts` | Zustand store：导入、批量、合集、备份动作 |
| `lib/editor.ts` | Canvas 渲染、裁剪、文字、导出 |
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
- 整库备份 zip 与合并导入，合集按名称合并。
- NSIS 安装包和自定义图标，打包后的应用已验证可启动。

## 未完成（按优先级）

1. **复制到剪贴板 / 另存为 / 系统分享**：这是「发得出」的最后一公里，优先级最高。
2. 列表虚拟滚动，撑住上千张。
3. 贴纸、图层、局部马赛克、撤销/重做、自动保存草稿。
4. OCR 提取图中文字与自动标签。
5. 动图逐帧编辑。
6. Android Capacitor 壳与分享接收。
7. P1：双端同步、模板、全局热键、批量格式转换、排序与搜索历史。

## 已知限制

- 不支持手动重命名、排序菜单、单张永久删除。
- 编辑器没有撤销；旋转或翻转会重置裁剪并切回原图导出。
- 动图不能进编辑器，只能查看、导出与收藏。
- 导入只做合并，不做替换。
- 安装包未签名，SmartScreen 会提示。
- 微信规格可能随客户端变化，正式使用前要实测 240×240、500KB、动图时长。
- 复制 GIF 到剪贴板在部分应用会丢动画，后续需要引导另存。

## 验证方式

- `npm run typecheck` 与 `npm run build` 必须过。
- 真实 Electron：`HAPPY_DEBUG_PORT=9222 npm run preview`，用 CDP 脚本注入 seed 数据、点按钮、截图。
- 备份往返可在开发模式里动态导入 `/src/lib/backup.ts`，调用 `createBackup` / `restoreBackup`。
- 原生保存/打开对话框无法自动点，需要手动验证一次。

## 下一步建议

1. 补复制/另存/分享，让编辑结果真的能进微信。
2. 做虚拟滚动。
3. 再转 Android 壳，复用现有界面与数据层。
