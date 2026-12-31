# HappyEmoji

私人表情包库与轻编辑工具：收图 → 整理 → 编辑 / 批量制作 / AI 生成 → 发送与分享。
Windows 桌面端（Electron）为主，同一套 React 界面通过 Capacitor 打包 Android，也可由后端同源托管为网页端；配套独立后端 `server/`（Fastify + `node:sqlite`），本地自用、云服务器演示与同学自部署都使用同一套代码。

## 文档

| 文件 | 内容 | 维护方式 |
| --- | --- | --- |
| [功能清单.md](docs/功能清单.md) | 现在有哪些功能、边界、明确不做与已知限制 | 功能变化时更新 |
| [待办.md](docs/待办.md) | 只放还没做的事：发布前检查、近期待办、候选池 | 完成一项移出一项 |
| [DEV.md](docs/DEV.md) | 实现细节、代码地图、部署、踩坑与交接 | 实现变化时更新 |
| [AI工坊.md](docs/AI工坊.md) | AI 表情工坊专题：服务商 / 模型配置、实现记录、实测与路线 | AI 相关变化时更新 |

## 现在做到哪了

- **图库与整理**：拖拽 / 粘贴 / 文件夹 / 剪贴板监听 / Android 系统分享与相册收图、按文件头识别格式、HEIC/HEIF 与 Live Photo 配对、SHA-256 去重、网格 / 列表 / 平铺视图、搜索（名称 / 标签 / 备注 / OCR / 拼音 / 搜索语法）、智能视图、合集父子分组、手动排序、回收站、表情包体检、找相似 / 相似图整理、批量工具（转微信规格 / 缩放 / 描边 / OCR / 像素化）、整库 zip 备份与自动备份、LAN 互传。
- **编辑器与制作**：裁剪 / 旋转、文字（多段 / 模板）、贴纸、画笔（压感 / 自定义笔尖）、图层、马赛克、动图帧时间轴与节奏曲线、描边 / 裁透明边、微信规格导出；拼图 / 九宫格、制作动图、制作套图、视频转 GIF、像素工坊、Emoji 贴纸（900+ Twemoji）、新建空白。
- **AI 表情工坊**：文生表情、参考图改图（改图玩法预设、继续改、重生成、丢弃、对比、放大）、角色卡、历史生成、批量生成（9 表情预设、我的指令、自动入库建合集）、Emoji 厨房（选两个 Emoji 融合成新贴纸，10 个灵感预设）、草稿自动保存；输出规格（原始比例 / 512 / 240 微信 / 自定义）、画面比例（自动 / 1:1 / 3:4 / 4:3 / 2:3 / 3:2 / 9:16 / 16:9）、透明背景直出（方舟 Seedream 5.5）；服务商可在状态栏切换（火山方舟 Seedream、硅基流动、本地 ComfyUI、OpenAI 兼容、演示 Mock），方舟可选模型（5.0-flash / 5.0-pro / 5.5）；支持在「设置 → AI 工坊」填写自己的火山方舟 / 硅基流动 API Key。
- **AI 配文 / 自动打标**：图库详情「AI 配文」——看图生成图片描述（可复制）、标题、梗名、3 条不同语气的配文（可爱 / 吐槽 / 阴阳）与建议标签，可逐项或一键采用到名称 / 备注 / 标签（走视觉模型：硅基流动 `AI_CAPTION_MODEL` 或火山方舟 `ARK_CAPTION_MODEL`，与生图共用 Key，服务端默认 mock 时用 mock 演示）。
- **AI 换字**：图库详情「AI 换字」——可选填新文字，AI 抹掉图上原文字（保留主体 / 背景 / 画风），再带着新文字进编辑器配字保存；不需要 OCR，模型直接看图抹字。
- **图库快捷入口**：详情动作区「AI 改图」、右键「用作 AI 参考图」、多选栏「送 AI 改图」——最多带 2 张图直接进 AI 工坊「参考图改图」，不用再上传或从图库重选。
- **角色卡持久化**：角色卡随整库备份 zip（manifest 的 `aiCards`）与云同步（`POST /api/ai/cards/sync`，按 `updatedAt` / 删除墓碑多端合并，云端每用户最多 500 张）迁移。
- **云端能力**：账号注册 / 登录（JWT）、云同步、社区（帖子 / 评论 / 关注 / 通知中心 SSE / 草稿与定时发布 / 审核与申诉 / 管理后台 / 分享页 SEO 与二维码）、梗百科。
- **三端**：Windows 桌面端功能最全（可打 NSIS 安装包，未签名）；Android 自签名 release APK（arm64-v8a，无像素工坊 / 托盘 / 剪贴板监听 / 全局热键）；网页端由 `server/` 同源托管 `out/renderer`。

完整清单看 [功能清单.md](docs/功能清单.md)，剩余项看 [待办.md](docs/待办.md)，AI 工坊见 [AI工坊.md](docs/AI工坊.md)。

## 快速开始

需要 Node.js 24（推荐；`server/` 使用内置 `node:sqlite`，旧版本可能不支持）。

### 桌面端（开发）

```bash
npm install
npm run dev          # Electron 桌面端（开发）
npm run server:dev   # 另开一个终端：本地后端 http://127.0.0.1:8787
```

桌面端「我的」里把服务器地址填 `http://127.0.0.1:8787` 并注册登录，即可用云同步、社区与 AI 工坊（AI 不配 Key 时服务端默认 `AI_PROVIDER=mock`，可离线演示；要用云端 AI 见下方「AI 配置」）。

### 网页端

```bash
npm run web:build    # 构建 out/renderer（含 OCR 资源）
npm run server:dev   # 或 cd server && npm run dev
# 浏览器打开 http://127.0.0.1:8787/
```

### 只跑后端（自部署 / 服务器）

```bash
cd server
npm ci
cp .env.example .env   # 必须改 JWT_SECRET；AI 相关见注释（不配 Key 默认 mock 也能跑）
npm run build
npm start              # 默认 0.0.0.0:8787，数据在 server/data（SQLite + 图片）
```

网页端把 `out/renderer` 放到 `server/web`（或设置 `WEB_DIR`），后端启动后同源托管；桌面端 / Android 在「服务器地址」填后端地址即可。后端是单实例设计（SQLite + 进程内限流 / SSE），不要横向多开。

### 常用命令

```bash
npm run typecheck        # 主进程 + 界面类型检查
npm run build            # 构建到 out/
npm run web:build        # 构建网页端（out/renderer，含 OCR 资源）
npm run server:dev       # 本地后端（tsx watch）
npm run server:build     # 构建后端
npm --prefix server test # 后端自动化测试（52 组，自带临时数据目录）
npm run server:smoke     # 后端冒烟（需先启动后端）
npm run package:win      # Windows 安装包（release/HappyEmoji-Setup-0.0.1.exe，未签名）
npm run pixel:build      # 重新构建内置像素工坊（改 pixel-studio/ 后执行）
npm run android:sync     # 构建 Web 并同步到 Android 工程
npm run android:build    # debug APK
npm run android:release  # 自签名 release APK
```

Windows 安装包未签名，系统可能提示 SmartScreen 警告；Android release APK 为自签名，侧载需允许「未知来源」，保留 `android/keystore/` 与 `android/keystore.properties` 才能后续覆盖升级。

## AI 配置速览

- **Key 只放服务端**（`server/.env`，已被 gitignore，不会提交）：火山方舟 `ARK_API_KEY` + `ARK_MODEL`（默认 `doubao-seedream-5-0-flash-260915`；界面模型下拉的候选来自 `ARK_MODEL_OPTIONS`）；硅基流动 `AI_API_KEY` + `AI_MODEL` / `AI_MODEL_EDIT`；本地 ComfyUI 见 [docs/AI工坊.md](docs/AI工坊.md)；`AI_PROVIDER` 是服务端默认（默认 `mock`）。
- **用户自带 Key**：登录后在「设置 → AI 工坊 → 自定义 API Key」填自己的火山方舟 / 硅基流动 Key，加密保存在服务端（AES-256-GCM，只回显尾号），用对应服务商时优先于服务端 Key，状态栏显示「自有 Key」。服务端仍需保留默认模型配置。
- **界面里切换**：AI 工坊状态栏可切换服务商与模型（未配置的选项禁用）；选择只保存在当前设备（`localStorage`），换设备默认跟随服务端 `AI_PROVIDER`。
- **AI 配文**：默认用服务端默认服务商（是 `mock` 就用 mock），否则按 硅基流动 → 火山方舟 找第一个已配置的；硅基流动 `AI_CAPTION_MODEL` 默认 `Qwen/Qwen3-VL-8B-Instruct`，方舟 `ARK_CAPTION_MODEL` 默认 `doubao-seed-1-6-flash-250828`（需在控制台开通对应视觉模型）；每用户每小时 120 次（`AI_CAPTION_RATE_LIMIT`，独立于生图额度）。
- **火山方舟注意**：API 的 `model` 必须填带六位日期版本的 Model ID（如 `doubao-seedream-5-0-flash-260915`），并在方舟控制台「开通管理 → 视觉大模型」开通对应模型；透明背景直出仅 Seedream 5.5 支持。Coding Plan / Agent Plan 的专用 Key 不能用于图片 API。
- **硅基流动**：文生 `Kwai-Kolors/Kolors`（免费），改图 `Qwen/Qwen-Image-Edit-2509`（付费，单张约 3 分钟）。
- 暂不支持自定义服务商地址（用户自填任意 base URL）：涉及服务端请求任意地址的安全风险（SSRF）与各家协议差异，当前只支持自带上述两家 Key。应用内「使用说明」里有同样的配置教程与排错说明。

## 部署（云服务器）

`deploy/` 提供 Docker Compose 方案（api + nginx + certbot）：复制 `deploy/.env.example` 为 `deploy/.env`（填 `DOMAIN`、`CERTBOT_EMAIL`、`JWT_SECRET` 等），`docker compose up -d api nginx` 后用 `deploy/scripts/issue-cert.sh` 签发证书并切 HTTPS。无 Docker 的测试机步骤（systemd、备份脚本）与完整上线清单见 [DEV.md](docs/DEV.md) 的「部署」一节。正式对外需要域名、HTTPS 与（大陆地域）ICP 备案；网页端的复制图片与持久存储也要求 HTTPS 或 localhost。

## 目录

```
src/main        Electron 主进程：窗口、文件对话框、系统能力、互传服务、OCR
src/preload     安全桥接，只暴露白名单接口
src/renderer    React 界面与本地数据层（IndexedDB）
src/shared      主进程与界面共用的类型
android         Capacitor Android 工程与原生插件
server          后端：Fastify + node:sqlite（账号、同步、社区、梗百科、AI 代理）
deploy          部署：docker-compose、nginx / certbot 模板、systemd、备份脚本
pixel-studio    PixelsImage 源码拷贝（内置像素工坊，只读上游）
scripts         构建脚本（pixel:build、web OCR 资源等）
resources       OCR 离线模型等打包资源
build           应用图标等打包资源
docs            功能清单、待办、开发手册、AI 工坊专题
```

## 约定

- 本地优先：图片和标签只存在本机，只有显式发布的内容才进入社区。
- 不改原图：编辑结果一律另存为新资产。
- 不自动发送：发送动作始终由用户在聊天工具里完成。
- 能用优先于炫技：每个功能都要能回答它服务「收得进、找得到、改得动、发得出」中的哪一项。
- 文档不写繁文缛节：能指导下一步就够了，边做边补。
