# AI 表情工坊（实现记录与本地 / 云端路线）

- 更新时间：2026-12-30
- 用途：汇总 AI 表情工坊这几轮做的全部内容（需求、实现、配置、实测、坑）以及后续本地 ComfyUI / 云端 API 的路线，交接给未来的老大。
- 配套：产品功能与限制看 [功能清单.md](./功能清单.md)，待办看 [待办.md](./待办.md)，整体开发手册看 [DEV.md](./DEV.md)。

## 一、这几轮做了什么（时间线）

1. **定方案**：AI 做成可插拔增强层——Key 只在服务端 `server/.env`，客户端统一走 `/api/ai/*`；默认 `mock` 可离线演示；本地用 ComfyUI；以后接云端只换 `AI_PROVIDER`。生成后处理全部复用现有 `outline.ts` / `saveExport`，不另写一套入库逻辑。
2. **文生表情 MVP**：服务端 `/api/ai/status`、`/api/ai/generate`、Provider 抽象（`mock` / `comfyui` / `openai` 兼容）、限流、OpenAPI、测试；客户端 AI 工坊界面（描述、情绪快捷词、9 种风格、1/2/4 张、尺寸、负面词、取消、候选、单张/全部入库、进编辑器、`AI` 标签）；自动去白底 / 裁透明边 / 白黑描边 / 512 或 240 微信方形 PNG。
3. **接入本地 Qwen-Image 2.1**：把本机 ComfyUI 的 Qwen-Image 2.1 工作流整理成 API 格式 `server/workflows/qwen-image-2.1-t2i.json`；`applyWorkflow` 支持 `TextEncodeQwenImage21`（同节点 `prompt` / `negative_prompt`）；实测中文出图正常，1024 单张约 42 秒、512 两张约 26 秒。
4. **参考图改图 + 角色卡雏形**：服务端新增 `POST /api/ai/edit`、`COMFYUI_WORKFLOW_EDIT`、示例工作流 `server/workflows/qwen-image-2.1-edit.json`（同一套 Qwen 模型，不用另下模型）、参考图上传（ComfyUI `/upload/image`）与 `LoadImage` 节点裁剪、mock / OpenAI 兼容适配器补 edit；客户端 AI 工坊新增「参考图改图」页签、参考图上传/拖拽/移除、情绪改图、常用指令、种子输入、角色卡（存图1为角色卡，本机 localStorage 最多 12 张，点卡片恢复参考图/指令/种子）。实测 512 单张改表情约 53–88 秒、2 张参考图约 122 秒。
5. **本地与云端路线整理**：确认现有 Qwen-Image 2.1 三件套就能做文生、改图、参考图、角色卡、模板换角色、换字、去背景；列出后续小模型（超分、抠图、LoRA、动图、Ollama VLM/LLM）与云端 API 的差别和接入方式（见下方第五、六节）。
6. **云端优先（2026-12-30）**：优先级改为「先用云端 API 做完功能，再回头调本地」。接入硅基流动（`AI_PROVIDER=siliconflow`）：文生 `Kwai-Kolors/Kolors`（免费）、改图 `Qwen/Qwen-Image-Edit-2509`（付费），Key 只放 `server/.env`；实测文生 8.9s、改图 199s（首次 120s 超时）。本地 ComfyUI 配置保留，切回只改 `AI_PROVIDER=comfyui`。

## 二、现有功能（用户视角）

- 入口：图库顶部「AI 工坊」，需要先在「我的」登录云端账号（桌面 / Android / 网页端都可用；本地 ComfyUI 需连本机 `server/`）。
- **文生表情**：描述或点情绪快捷词（开心 / 无语 / 震惊 / 生气 / 委屈 / 摸鱼中 / 收到 / 谢谢 / 晚安 / 问号），选风格（自动 / 猫猫 / 熊猫头 / 柴犬 / 二次元 / 3D / 像素 / 粘土 / Emoji 合体）、张数（1 / 2 / 4）、生成尺寸（自动 / 512 / 768 / 1024）、负面词、可选固定种子；一次返回多张候选，可取消。
- **参考图改图**：参考图来源：本地上传 / 整页拖入（可连续拖多张）/ Ctrl+V 粘贴 / 从图库多选（搜索、标签筛选、按选择顺序作为图1、图2…，动图取首帧），最多按 `features.maxRefImages`（默认 2、硅基流动 2509 为 3）；PNG / JPG / WebP，自动压到最长边 1024 上传；输入指令或点情绪改图 / 常用指令（去掉背景 / 粘土风 / 像素风 / 高清重绘）；支持张数（1 / 2 / 4）、生成尺寸、固定种子；结果同样自动去白底 / 描边 / 入库 / 进编辑器。可做改表情、换风格、换背景、模板换角色。
- **角色卡**：参考图改图页可把图1存为角色卡（参考图压到 512 WebP + 当前指令 + 种子，本机 localStorage 最多 30 张）；独立「角色卡」页签（卡片网格 + 重命名 + 删除确认 + 用于改图 / 只用图 / 图 + 指令）；参考图页卡片条弹菜单选作用域。
- **历史生成**：独立「历史生成」页签（每组生成自动归档，最多 50 组，可载入 / 删单张 / 删整组 / 清空全部）。
- **后处理**：去纯白/纯色背景（四边洪泛 + 边缘羽化）→ 裁透明边 → 白 / 黑描边（短边 4.5%）→ 居中放到 512 或 240 方形透明 PNG；切换选项实时重新预览。
- **入库**：单张 / 全部入库 / 进编辑器；名称 `AI_<描述或指令前 12 字>_<序号>.png`，自动打 `AI` 标签。
- **界面打磨（2026-12-30 第一轮）**：候选「继续改」把某张候选的原始生成图设为新参考图 1，可迭代修改；点候选图放大（点遮罩 / Esc 关闭）；候选区「成品 / 原图」切换对比；去白底未生效时卡片提示「未识别到纯色背景，去底未生效」；等待时占位卡显示已用时（改图慢时提示单张 1–3 分钟），取消后提示云端已发出的请求可能仍会计费；状态栏显示已用 / 剩余次数与恢复时间，429 带 `Retry-After` 并提示约几分钟后可再试；按 provider 能力显隐参数（`features.maxRefImages` 参考图上限、`supportsSize` 为 false 时隐藏生成尺寸并注明「由模型决定」、`supportsNegative` 控制负面词输入、`editSlow` 时禁用改图 4 张）；文案按当前 provider 修正（不再写死本地 ComfyUI）。
- **参考图与草稿（2026-12-30 第二轮）**：参考图支持从图库多选（`AiGalleryPicker` 复用 `CommunityAssetPicker`：虚拟滚动 / 搜索 / 标签筛选 / 已选条 / 顺序号）、整页拖放（拖到 AI 工坊任意位置都能加，可连续拖第二、第三张；非改图模式自动切到改图并清空旧结果；Electron 下先 `preventDefault` 防导航）、Ctrl+V 粘贴（优先 `clipboardData.items`，兼容截图）；草稿用 `lib/aiDraft.ts` 的独立 IndexedDB `happyemoji-ai-studio`（store `draft`，`meta` / `blobs` 两个 key）：描述 / 风格 / 选项 / 参考图 Blob / 未保存候选 Blob / savedIds / meta 全保存，meta 防抖 350ms、blobs 450ms 且只在参考图或候选变化时写，卸载时立刻写；重新进入自动恢复；顶栏「清空草稿」二次确认后清理。
- **结果管理与交互打磨（2026-12-30 第三轮）**：最近生成（`aiDraft.ts` 的 `history` key，最多 3 组，生成新一组前把当前组 stash 进去，点历史条回看并载入为当前结果、当前组换回历史，可清空记录）；候选卡右上角工具：重新生成这一张（用当前描述 / 选项 / 参考图，`count: 1`、随机种子，替换该张并清掉该张已入库标记；`regenIndex` 期间禁用入库 / 继续改 / 开始生成并盖 spinner）、丢弃这一张（`savedIds` 索引顺移）；高级选项折叠（生成尺寸 / 种子 / 负面词，草稿恢复时若已填自动展开，折叠时显示「已填」）；参考图点缩略图替换单张（第二个隐藏 file input + `replaceIndexRef`）、拖动排序（`dragIndex / overIndex`，drop 时 `moveRef` 调换）；快捷词中文化（`AI_MOODS` 10 条中文短句、`AI_EDIT_PRESETS` 4 条中文指令，改图情绪句为「把表情改成：…，保持角色设计、姿势和画风不变」）；角色卡存卡命名（`cardNameDraft` 行内输入，Enter 保存 / Esc 取消）、点卡片弹菜单选作用域（只用参考图 / 图+指令 / 图+指令+种子）、删除 `window.confirm` 确认；入库设置：入库合集（`addAssetsToCollection`，只对仍存在的合集生效）与名称前缀（`aiFileName(prefix, ...)`，默认 `AI`）；文生空状态示例 `AI_EXAMPLES` 4 条；草稿 meta 增 `saveCollectionId / namePrefix`，清空草稿同步清空这些状态与 history。
- **角色卡与历史生成独立页签（2026-12-30 第四轮）**：页签改为「文生表情 / 参考图改图 / 角色卡 / 历史生成」（`tab: generate | cards | history`，生成模式仍用 `mode`；草稿 meta 存 `tab`；切换页签不清结果；在角色卡 / 历史页签粘贴或拖入图片会自动切回生成页的改图页签；从角色卡 / 历史载入 / 继续改也会切回生成页）。角色卡：`aiCards.ts` 上限 12 → 30 并加 `renameAiCard`；`AiCardsPanel.tsx` 卡片网格（封面、名称、2 行指令、种子 / 日期、用于改图 / 只用图 / 图 + 指令 / 改名 / 删除确认），空态引导。历史生成：`aiDraft.ts` 改为惰性存储——`history` key 只存元信息列表（id / createdAt / mode / prompt / styleId / negative / meta / count / thumbs data URL，最多 `AI_HISTORY_MAX=50` 组），整组原图放 `history:<id>` key，`readAiHistoryBlobs(id)` 按需读；旧版整组含 blobs 的 `history` 读取时自动迁移；每次生成成功 `archiveBatch` 用 `makeThumbDataUrl(blob,160)` 生成缩略图并 `addAiHistory`；`AiHistoryPanel.tsx` 每组卡片（文生 / 改图标签、描述、张数、时间、模型、缩略图网格可放大）支持载入 / 删除（confirm）/ 缩略图删单张（`updateAiHistory`）/ 清空全部（`clearAiHistory`）；`clearAiDraft` 不再清历史，清空草稿不重置历史。「从图库选」弹窗加排序与“共 N 张、只渲染屏内几十张”说明。
- **上限可配 + 对比 + 批量入库设置 + 参考图放大/排序（2026-12-30 第五轮）**：① 上限进设置：新 `lib/aiSettings.ts`（`happyemoji:ai-limits`，`cardsLimit` 默认 30、`historyLimit` 默认 50、0 不限、最大 500），`SettingsPanel` 新增「AI 工坊」段两个数字输入（onBlur / Enter 提交）；`aiCards.ts` 去掉固定截断改硬上限 500，存卡时 `handleSaveCard` 校验用户上限并提示去设置调高；`aiDraft.ts` 历史读写按动态上限裁剪（超限删 `history:<id>`）。② 候选对比：候选卡右上角「对比」图标（`Columns2`）与历史缩略图「对比」按钮把图加入底部「对比托盘」（`compareItems` 最多 4 张；当前候选从 `preview.blob` 建独立 URL；历史按需 `readAiHistoryBlobs`），「并排对比」浮层（`ai-compare-overlay` 自适应列数、可逐张移除，Esc / 点空白关闭）；`replaceRawUrls` 时 `resetCompare()` 清空托盘并回收 URL。③ 批量改合集 / 标签：入库设置新增「附加标签」（`parseTags` 按空格 / 逗号 / 分号拆分、去重、最多 8 个、忽略「AI」，保存时 `addTag`），有已入库图时出现「应用到已入库（N）」按钮（`handleApplySaveOptions`：`addAssetsToCollection` + `batchAddTag` 批量套用当前合集与附加标签）；`extraTags` 进草稿。④ 参考图：缩略图加序号徽标（`ai-ref-order`）、放大镜按钮（`openZoom` 放大查看原图）、角色标签（`refRoleLabel`：底图 / 模板、角色、参考）与前后移按钮（`moveRef`），拖动排序保留。
- **改图玩法预设（2026-12-31 第六轮）**：`AI_EDIT_PRESETS` 升级为 `AI_EDIT_PLAYS`（9 条：自由 / 改表情 / 粘土风 / 像素风 / 高清重绘 / 换背景 / 去背景 / 模板换角色·2图 / 双图融合·2图），每条带 `refLabels`（图1 / 图2 / 图3 的角色名）、`minRefs`、`prompt` 模板、`placeholder`；`AiStudio` 记录 `editPlayId`（进草稿）：选玩法时切标签 / 指令框占位文案 / 参考图标题的角色名（如「图1 模板（构图 / 文字），图2 角色」），并把模板填进 / 追加到指令框（当前指令正好是另一个玩法模板时直接替换，避免叠加）；需要 2 张但不足时显示琥珀色提示条（说明图1 / 图2 该放什么 + 「从图库选」按钮，有角色卡时提示点卡选「作为图2」）；角色卡菜单在已有图1 时多一项「作为图2（角色）」（`applyCardAsSecond`：保留现有图1，把卡设为图2，切回改图页并清空旧结果）。
- **批量生成（2026-12-31 第七轮）**：新增「批量生成」页签（`tab='batch'`）：来源 `batchMode: 'edit' | 't2i'`；edit 用共享 `refImages`（紧凑缩略图条 + 添加 / 从图库选 / 移除，替换排序去改图页），t2i 用「基础描述」+ 风格；`batchBase`：edit 作为共同要求追加到每条指令后（`…；共同要求`），t2i 作为基础描述前缀（`composeAiPrompt(基础，变化词)`）；条目 `batchRows: { label, prompt }[]`（最多 `BATCH_MAX=20`）：点情绪 chip 切换增删（edit 生成「把表情改成：X，保持角色设计、姿势和画风不变」，t2i 用情绪词）、「9 表情预设」套用 `BATCH_MOOD_LABELS`（9 个常用情绪，不含「问号」）、可加自定义行并逐行编辑；生成 `handleRunBatch` 逐张串行调用 `editAiImages / generateAiImages`（`count: 1`，固定种子时 `seed + index`），每张完成立刻做 `processAiImage` 后处理并更新卡片（`BatchItem`：pending / running / done / failed / cancelled），失败只标该张；进度显示 完成 / 总数 / 已用时（`batchElapsed`），`batchAbortRef` 可取消（已完成的保留，剩余标已取消）；结束后把成功的原始 blob 归档到「历史生成」（`archiveBatch` 支持覆盖 mode / styleId / negative）；`batchAutoSave` 默认开 → `ensureBatchCollection` 建合集（`batchCollectionName` 或 `AI批量_MMDD_HHmm`）+ 每张 `saveExport` / `addTag('AI')` / 附加标签 / `addAssetsToCollection`，也可手动入库 / 全部入库；批量条目、来源、共同要求、合集名、autoSave 进草稿 meta `batch`，页签 `tab` 支持 `batch`，清空草稿会重置条目并回收结果 URL；批量运行中禁用页签切换 / 单张生成 / 粘贴与拖放（粘贴与拖入在批量页会切到 edit 来源并留在批量页）。
- **自定义指令库 + 历史直接保存（2026-12-31 第八轮）**：① 批量生成新增「我的指令」：`lib/aiCustomPrompts.ts`（localStorage `happyemoji:ai-custom-prompts`，`{ id, label, prompt, createdAt, updatedAt }`，`readCustomPrompts / saveCustomPrompt / removeCustomPrompt`，无数量上限，label 空则取指令前 12 字，同指令新增时合并更新名称）；批量条目每行右侧书签按钮（`BookmarkPlus / BookmarkCheck`，未写指令时禁用；已收藏时高亮，修改后再点可更新名称 / 指令）→ `handleBookmarkRow`；情绪 chips 下方「我的指令」一行点 chip 加进批量条目（`addCustomPromptRow`，已有同指令则提示、满 20 条提示），「管理（N）」展开管理面板：每行显示名称 / 指令 + ＋添加 / 编辑（行内输入名称和指令，Enter 保存 / Esc 取消）/ 删除（confirm，删空自动收起）。② 历史生成每组头部新增「保存」按钮（`SaveGroupButton`）：`AiHistoryMeta` 增 `savedIds?: Record<number, string>`（索引 → 图库 asset id，`normalizeHistoryMeta` / `updateAiHistory` 支持更新）；`handleSaveHistoryGroup` 按需 `readAiHistoryBlobs`，跳过已入库索引，逐张 `saveExport`（同图 hash 去重）+ 打 `AI` 标签并每张回写历史（按钮显示「保存中… / 保存剩余 N / 已入库」，已入库缩略图左上角 ✓ 徽标）；`handleDeleteHistoryImage` 删除单张时同步顺移 `savedIds`；`handleLoadHistory` 恢复 `savedIds`；批量生成自动入库后把 `savedIds` 回写到对应历史（`archiveBatch` 返回历史 id，`savedByHistoryIndex` 按 `doneEntries` 顺序对齐）。
- **火山方舟接入 + 服务商用户可选（2026-12-31 第九轮）**：① `server/src/ai/ark.ts`（见 code map）新增 `ark` Provider；`ai/index.ts` 改为 Provider 注册表（`listAiProviders / isAiProviderConfigured / normalizeProviderId / aiProviderLabel`，`getAiProvider(name?)` 按名称实例化）；`routes/ai.ts` 的 `status` 支持 `?provider=` 并返回 `providers / notice / requestedProvider`，`generate / edit` body 支持 `provider`（未知 400 `AI_PROVIDER_UNKNOWN`、未配置 503 `AI_PROVIDER_NOT_CONFIGURED`，校验在限流之前）；`edit` schema 参考图上限放宽到 14（实际由 provider `features.maxRefImages` 校验）。② 客户端 `lib/aiSettings.ts` 增 `readAiProviderPreference / saveAiProviderPreference`（localStorage `happyemoji:ai-provider`，空 = 跟随服务端默认）；`lib/ai.ts` `AiStatus` 增 `providers / notice / requestedProvider`、`AiGenerateParams` 增 `provider`、`fetchAiStatus(session, provider?)` 带 query；`AiStudio` 状态栏 Provider 徽标换成服务商下拉（未配置选项禁用、`notice` 琥珀色提示、切换时重新拉 status 并 notify），所有 generate / edit（单张 / 重生成 / 批量）请求带 `provider: status.provider`。③ `server/.env` 预置 `ARK_BASE_URL / ARK_MODEL=doubao-seedream-4-0-260415 / ARK_SIZE=1K`，`ARK_API_KEY` 待用户填写；`.env.example` 同步。
- **输出规格与画面比例（2026-12-31 第十轮）**：① 后处理不再固定方图：`processAiImage` 改为 `outputSpec?: original | square512 | square240 | custom` + `customWidth / customHeight`（`resolveOutputDimensions`：original 保持生成图宽高比、长边 512；custom clamp 16–2048；方图逻辑与旧版一致），去底后按输出比例构造工作画布（主体居中 + 6% padding）再描边 / 缩放；`AiStudio` 「输出」下拉改为「输出规格」（原始比例 · 长边 512 / 正方形 512×512 / 正方形 240 微信 / 自定义尺寸… + 宽 × 高输入，默认 `original`），草稿 meta 增 `outputSpec / customWidth / customHeight / aspectChoice`（兼容读取旧 `outputSize`），清空草稿重置。② 模型画面比例：`AiGenerateRequest / AiEditRequest` 与路由 schema 增 `aspect`（枚举 auto / 1:1 / 3:4 / 4:3 / 2:3 / 3:2 / 9:16 / 16:9），`AiFeatures` 增 `supportsAspect`（默认 false）；`ArkProvider` 按比例映射像素 size（见 code map），未选比例仍用 `ARK_SIZE` 档位，SeedEdit 仍 adaptive 且不支持比例；客户端「画面比例」下拉仅 `features.supportsAspect` 时显示，单张 / 重生成 / 批量请求带 `aspect`（`auto` 不传）；`server/.env` 的 `ARK_MODEL` 默认改为 `doubao-seedream-5-0-flash-260915`（方舟控制台可见模型 ID，`.env` 注释列出 5.0-pro / 5.5 / 4.0）。
- **透明背景直出（2026-12-31 第十一轮）**：① 能力/参数：`AiGenerateRequest / AiEditRequest`、路由 schema 与 `AiFeatures` 增 `transparent?` / `supportsTransparent`（默认 false）；`ArkProvider.features.supportsTransparent` 仅当文生与改图模型都是 Seedream 5.5 时为 true（方舟 5.0-pro / flash 的透明只支持「输入 1 张带透明通道 PNG」的图生图，而我们的参考图上传会铺白底转 WebP，故不开放）；请求 `transparent: true` 且模型为 5.5 时 body 追加 `background: 'transparent'` + `output_format: 'png'`；4.0 / 5.0 / SeedEdit 带 transparent 会被忽略。② 客户端：`AiStudio` 增 `transparentBackground`（进草稿、清空重置），仅 `features.supportsTransparent` 时显示「透明背景直出」勾选；勾上后「自动去白底」文案变为「透明底裁边 / 描边」；单张 / 重生成 / 批量 6 处请求带 `transparent`。③ 后处理：`processAiImage` 四角已透明时跳过洪泛去底，直接按透明底做裁边 / 画布 / 描边（`backgroundRemoved` 视为成功，不再提示「未识别到纯色背景」）。④ 使用说明：需要方舟开通 Seedream 5.5 并把 `ARK_MODEL` 改成 `doubao-seedream-5-5-261028`（重启后端）；提示词写「透明背景」而不是「纯白背景」。
- **模型可选（2026-12-31 第十二轮）**：① 服务端：`config.ts` 增 `arkModelOptions`（`ARK_MODEL_OPTIONS` 逗号分隔）；`ai/index.ts` 增 `aiModelOptions(name)`（ark = `ARK_MODEL` 在前后接 `ARK_MODEL_OPTIONS` 去重；其他 provider `[]`）、`createAiProvider(name, model?)` / `getAiProvider(name?, model?)`（方舟传 model 时同时覆盖 `model` 与 `editModel`）；`routes/ai.ts` schema 增 `model?`、`resolveRequestedProvider(requested, model)` 校验 `model` 必须在 `aiModelOptions(effectiveId)` 内（否则 400 `AI_MODEL_UNSUPPORTED`，在限流前）；`status` 支持 `?model=` 并按所选模型实例化 provider（`features` 跟着变，如选 5.5 时 `supportsTransparent: true`），返回 `models`，未知模型回退默认 + `notice`。② 客户端：`lib/aiSettings.ts` 增按服务商记模型偏好（`happyemoji:ai-model-prefs`）；`lib/ai.ts` `AiStatus.models?`、`AiGenerateParams.model?`、`fetchAiStatus(session, provider?, model?)`；`AiStudio` 增 `modelPref / activeModel / handleModelChange`，状态栏模型在有多个可选时变下拉（切服务商时读回该服务商的模型偏好），6 处生成请求带 `model: activeModel`。③ `.env` 增 `ARK_MODEL_OPTIONS=doubao-seedream-5-0-flash-260915,doubao-seedream-5-0-pro-260628,doubao-seedream-5-5-261028`（界面可直接切 5.5 体验透明直出，无需改 `.env` 重启）。
- **用户自带 API Key + 帮助与文档（2026-12-31 第十三轮）**：① 服务端见 code map（`user_ai_keys` 表 + `userAiKeys.ts` + `routes/aiKeys.ts` + `ai/index.ts` 用户 Key 覆盖 + `routes/ai.ts` 按用户 Key 判定与 `keySource`）；`.env.example` 预填两家默认模型（`AI_BASE_URL` / `AI_MODEL` / `AI_MODEL_EDIT` / `ARK_BASE_URL` / `ARK_MODEL` / `ARK_MODEL_OPTIONS` / `ARK_SIZE`），服务端不填 Key 只配模型时用户可自带 Key 使用。② 客户端：「设置 → AI 工坊」新增「自定义 API Key」区块（登录后显示火山方舟 / 硅基流动两行：未设置 / 已设置尾号、密码框、保存 / 清除，调 `lib/ai.ts` 的 `fetchAiKeys / saveAiKey / deleteAiKey`）；AI 工坊状态栏在 `keySource === 'user'` 时显示「自有 Key」标签。③ 帮助与文档：`HelpPage.tsx`「AI 表情工坊」区块重写（功能 / 服务商·模型·自己的 Key 教程 / 火山方舟配置与排错）并新增两条 FAQ；`README.md` 全面更新（当前功能、快速开始与自部署、AI 配置速览、部署与目录）。④ **不做自定义服务商**（任意 base URL / 中转站）：服务端请求用户指定地址有 SSRF 风险，且各家尺寸 / 参数 / 参考图协议不一致；只支持自带方舟 / 硅基流动 Key，记入待办。
- **Provider**（用户可在 AI 工坊状态栏切换，存本机偏好；`server/.env` 的 `AI_PROVIDER` 是默认值）：`mock`（默认，离线占位）、`comfyui`（本地）、`siliconflow`（硅基流动：`AI_MODEL` 文生如 `Kwai-Kolors/Kolors` 免费、`AI_MODEL_EDIT` 改图如 `Qwen/Qwen-Image-Edit-2509` 付费）、`ark`（火山方舟 Seedream：`ARK_API_KEY` + `ARK_MODEL`，文生与改图同模型；`ARK_MODEL_EDIT` 可选单独指定改图模型；`ARK_SIZE` 档位默认 `1K`）、`openai`（OpenAI 兼容，等真实 Key 验证）。
- **限流**：文生与改图共用每用户每小时 30 次（`AI_RATE_LIMIT`）。

## 三、架构与代码地图

### 服务端（`server/`）

- 配置 `src/config.ts`：`AI_PROVIDER`（默认 `mock`；`comfyui` / `openai` / `openai-compatible`）、`AI_RATE_LIMIT`（默认 30/小时/用户）、`AI_TIMEOUT_MS`（默认 180s）、`COMFYUI_BASE_URL`（默认 `http://127.0.0.1:8188`）、`COMFYUI_CHECKPOINT`、`COMFYUI_WORKFLOW`（文生工作流路径，相对 `server/` 解析）、`COMFYUI_WORKFLOW_EDIT`（编辑工作流路径，留空禁用编辑）、`COMFYUI_SIZE`、`AI_BASE_URL` / `AI_API_KEY` / `AI_MODEL` / `AI_MODEL_EDIT`（改图模型，硅基流动文生与编辑分属不同模型）、`ARK_BASE_URL`（默认 `https://ark.cn-beijing.volces.com/api/v3`）/ `ARK_API_KEY` / `ARK_MODEL` / `ARK_MODEL_OPTIONS`（可选模型列表，逗号分隔，供界面模型下拉）/ `ARK_MODEL_EDIT` / `ARK_SIZE`。模板在 `.env.example`；本机 `server/.env` 已被 gitignore。
- `src/ai/types.ts`：`AiProvider`（`id / label / model / capabilities / features? / probe? / generate / edit?`，`generate / edit` 可带 `AbortSignal`）、`AiFeatures`（`maxRefImages / supportsSize / supportsNegative / editSlow / supportsAspect? / supportsTransparent?`）、`AiGenerateRequest / AiEditRequest`（含可选 `aspect / transparent`）、`AiGenerateResult`、`AiError`（`status / code`）、`randomSeed`。
- `src/ai/index.ts`：Provider 注册表——`normalizeProviderId`（小写、`openai-compatible` → `openai`）、`defaultProviderId()`（`config.aiProvider`，未知回退 `mock`）、`getAiProvider(name?, model?, { apiKey? }?)`（不传用默认；model 覆盖方舟文生 / 改图模型；apiKey 为用户自带 Key，覆盖 siliconflow / ark 的服务端 Key）、`createAiProvider(name, model?, { apiKey? })`、`aiModelOptions(name)`（目前只有 ark 返回：`ARK_MODEL` 默认在最前 + `ARK_MODEL_OPTIONS` 去重，其余 provider 为 `[]`）、`isAiProviderConfigured(name, userKeyProviders?)`（siliconflow = `(AI_API_KEY || 用户 Key) && AI_MODEL`；ark = `(ARK_API_KEY || 用户 Key) && (ARK_MODEL || ARK_MODEL_EDIT)`；openai 仅当默认就是 openai 时可用；comfyui / mock 恒 true）、`listAiProviders(userKeyProviders?)`（顺序 siliconflow / ark / comfyui / openai / mock，每项 `{ id, label, configured, default }`）、`aiProviderLabel`。
- `server/src/userAiKeys.ts`：用户自带 API Key——新表 `user_ai_keys`（`user_id, provider, key_cipher, key_hint, created_at, updated_at`，主键 `(user_id, provider)`）；AES-256-GCM 加密（密钥 = `sha256('happyemoji-ai-key:' + JWT_SECRET)`，存 `iv.tag.cipher`，只留尾号 `••••1234`）；`listUserAiKeys / userAiKeyProviderSet / getUserAiKey / saveUserAiKey / deleteUserAiKey`；目前只允许 `siliconflow` / `ark`。
- `server/src/routes/aiKeys.ts`：`GET /api/ai/keys`（`supported` + 尾号列表）、`PUT /api/ai/keys/:provider`（body `{ apiKey }`，8–300 位可见 ASCII，返回 `{ key: { provider, hint, updatedAt } }`）、`DELETE /api/ai/keys/:provider`；均需登录，OpenAPI 已补。
- `src/ai/mock.ts` + `src/ai/png.ts`：纯代码画白底贴纸占位表情（圆脸 + 4 种嘴型 / 2 种眼型 / 腮红），`png.ts` 用 `node:zlib` + 手写 CRC 编 RGBA PNG；`edit()` 不读参考图，只按指令 + 参考图数量生成不同占位图。
- `src/ai/comfyui.ts`：
  - 内置 SD1.5/SDXL 文生工作流（`CheckpointLoaderSimple → 2×CLIPTextEncode → EmptyLatentImage → KSampler → VAEDecode → SaveImage`）。
  - 自定义工作流（API 格式 JSON）：`applyWorkflow` 沿 `KSampler*` 的 `positive/negative` 连线递归找带 `text` 或 `prompt` 输入的节点（兼容 `FluxGuidance` 等中间节点；同节点 `prompt`/`negative_prompt` 如 `TextEncodeQwenImage21` 一起替换），兜底取前两个文本节点；替换 `Empty*Latent*` 宽高与 `batch_size`、`KSampler.seed`/`noise_seed`、`RandomNoise.noise_seed`、`SaveImage.filename_prefix`；仅显式 `COMFYUI_CHECKPOINT` 才覆盖 `CheckpointLoaderSimple.ckpt_name`；自定义工作流不去探测 checkpoint 列表（兼容 `UNETLoader`）；「尺寸自动」取工作流 latent 宽高（没有则 1024）。
  - 参考图编辑：`applyEditWorkflow` 按节点号顺序把 `LoadImage.inputs.image` 填成上传后的文件名，参考图少于节点数时删除多余 `LoadImage` 节点及指向它的输入（如 `images.image_2`），再复用 `applyWorkflow`；`edit()` 先校验 `LoadImage` 数量（超出抛 `AI_EDIT_TOO_MANY_IMAGES`，不会白上传），每张参考图 `POST /upload/image`（multipart：`image` + `overwrite=true`）拿 name；默认尺寸取工作流 latent（768），结果 model 显示编辑工作流文件名；`capabilities.edit` 由是否配置编辑工作流决定。
  - 共用 `executeWorkflow`：`POST /prompt`（带 `client_id`）→ 轮询 `GET /history/<id>`（默认 600ms，单次 2–15s）→ 取 `outputs.*.images` → `GET /view?filename=&subfolder=&type=`；超时 best-effort `POST /interrupt` 并抛 `AI_TIMEOUT`；拒绝工作流时拼 `error.message` + `node_errors[].errors[0]`；执行失败读 `execution_error.exception_message`；连不上统一 `COMFYUI_OFFLINE`；`probe()` 探测 `/system_stats`（1.8s 超时）。
- `src/ai/openai.ts`：`POST {base}/images/generations`（JSON）与 `POST {base}/images/edits`（multipart：单图 `image`、多图 `image[]`），响应兼容 `data[].b64_json` / `data[].url`；未配 Key/Model 抛 `AI_NOT_CONFIGURED`。**未用真实云端 Key 验证**。
- `src/ai/siliconflow.ts`（2026-12-30 接入）：`features` 按模型给出（2509 参考图 3 张、旧 Qwen-Image-Edit 1 张、`supportsSize=false`、`editSlow=true`）；`generate / edit(request, signal?)` 收到客户端取消时中止上游请求并抛 `AI_CANCELLED`；`POST {base}/images/generations`（JSON，同步）；文生传 `model/prompt/negative_prompt?/image_size/seed`，改图走同一接口的 `images: [{ url: dataUrl }]`（`Qwen/Qwen-Image-Edit-2509` 最多 3 张、旧 `Qwen/Qwen-Image-Edit` 1 张），编辑模型不传 `image_size`；请求头带 `X-Enable-Watermark: 0` 关闭显式水印；返回 `images[].url`（1 小时有效）由服务端立即下载并按文件头嗅探 MIME（对象存储给的是 `application/octet-stream`）；接口一次只回 1 张，`count` 并发多次请求、每张 `seed+i`、部分成功保留成功结果；`capabilities.edit` 取决于是否配置 `AI_MODEL_EDIT`；`probe()` 只检查 Key/模型配置不联网。
- `src/ai/ark.ts`（2026-12-31 接入）：火山方舟 Seedream——`POST {base}/images/generations`（JSON，同步，`Authorization: Bearer ARK_API_KEY`）；文生 body `model / prompt / size / response_format: b64_json / watermark: false`（4.0 / 5.x 不传 seed，仅 3.0 / SeedEdit 传 `seed+i`，无 `negative_prompt`）；改图 body 传 `image`（单张 string、多张 `string[]`，data URL）与同样字段，SeedEdit 用 `size: adaptive`；`size` 规则：传了 `aspect` 按比例映射像素（1:1 `1024x1024`、3:4 `1152x1536`、4:3 `1536x1152`、2:3 `1024x1536`、3:2 `1536x1024`、9:16 `1152x2048`、16:9 `2048x1152`；均在方舟总像素 1280×720–4096×4096 内），否则用 `ARK_SIZE` 档位（默认 `1K`，旧 3.0 用 `1024x1024`）；`features`：`maxRefImages` 按模型（Seedream 4.0 → 14、5.x → 10、SeedEdit → 1、其他 4）、`supportsSize: false`、`supportsNegative: false`、`editSlow: false`、`supportsAspect`（SeedEdit 为 false，其余 Seedream 为 true）、`supportsTransparent`（仅文生与改图都是 Seedream 5.5 时 true）；`transparent: true` 且模型为 5.5 时请求体追加 `background: 'transparent'` + `output_format: 'png'`（5.x 默认 jpeg，配 transparent 会 400），其他模型忽略该参数；`capabilities.generate` 排除 SeedEdit 模型（调用抛 501 `AI_GENERATE_UNSUPPORTED`）；解析 `data[].b64_json`（文件头嗅探 MIME，回退 `output_format`）或 `data[].url` 立即下载嗅探；上游错误 `error.message` 透出为 `AI_PROVIDER_ERROR`；`count` 并发多次请求、部分成功保留；`probe()` 只检查 `ARK_API_KEY` 与模型配置。
- `src/routes/ai.ts`（都需 Bearer 登录）：
  - `GET /api/ai/status`：支持 query `?provider=<id>&model=<id>`；返回 `{ provider, requestedProvider, label, model, models, keySource, capabilities, features, online, detail, notice, providers, limits, usage }`，不返回 Key；`keySource` = `user`（当前用户自带 Key）/ `server`（服务端 .env）/ `none`；`providers[].configured` 会把当前用户自带 Key 算进去；`providers` 是 `listAiProviders()`；`models` 为当前服务商可选模型（`aiModelOptions`），传 `model` 且不在列表内时回退默认模型并在 `notice` 说明；请求的 provider 未知或服务端未配置时回退默认并给出 `notice`；`features` 默认 `maxRefImages 2 / supportsSize true / supportsNegative true / editSlow false / supportsAspect false / supportsTransparent false`（后两者由 provider 给出）；`usage` 来自 `rateLimit.ts` 的 `getRateLimitInfo`（`used / remaining / resetAt`，只读不占额度）。
  - 服务商选择：`generate / edit` body 可带 `provider`（不传用默认）；`resolveRequestedProvider` 未知返回 400 `AI_PROVIDER_UNKNOWN`、未配置返回 503 `AI_PROVIDER_NOT_CONFIGURED`（都在限流之前，不占额度）。
  - 限流：`allowRequest` 满了返回 429 `RATE_LIMITED`，带 `Retry-After` 秒数，错误文案写「约 N 分钟后可再试」。
  - 取消：路由用 `abortOnDisconnect(reply)` 监听 `reply.raw` 的 `close`（响应未结束时）触发 `AbortController`，signal 传给 `provider.generate / edit`；catch 里 `controller.signal.aborted` 时不再回复。
  - `POST /api/ai/edit` 先按 provider `features.maxRefImages` 校验参考图数量（`AI_EDIT_TOO_MANY_IMAGES`），再解码、限流、生成。
  - `POST /api/ai/generate`：`{ prompt(1–1000), negative?(≤500), count(1–4，默认 4), size?(256–1280), seed?, provider?, model?, aspect?, transparent? }`；`provider` 未知 400 `AI_PROVIDER_UNKNOWN`、未配置 503 `AI_PROVIDER_NOT_CONFIGURED`；`model` 不在当前 provider 的 `models` 列表内 400 `AI_MODEL_UNSUPPORTED`（校验都在限流之前）；`resolveRequestedProvider(requested, model, uid, reply)` 与 status 均按当前用户 Key 集合判定可用性并实例化 Provider（用户 Key 优先）。
  - `POST /api/ai/edit`：`{ prompt(1–1000), images: [dataUrl×1–14（schema 上限 14，实际按 provider features.maxRefImages 校验）], negative?, count(1–4，默认 1), size?, seed?, provider? }`；`data:image/(png|jpeg|jpg|webp);base64,`，单张解码后 ≤4MB；Provider 不支持编辑返回 501 `AI_EDIT_UNSUPPORTED`。
  - 两者先 zod 校验再共用限流桶 `ai:<uid>`（429 `RATE_LIMITED`）；成功返回 `{ ok, provider, model, seed, durationMs, images: ["data:image/png;base64,..."] }`；错误统一 `{ ok:false, code, error }`（`COMFYUI_OFFLINE / COMFYUI_NO_CHECKPOINT / COMFYUI_WORKFLOW_ERROR / COMFYUI_FAILED / COMFYUI_UPLOAD_FAILED / AI_EDIT_UNSUPPORTED / AI_EDIT_NO_IMAGE / AI_EDIT_TOO_MANY_IMAGES / AI_TIMEOUT / AI_NOT_CONFIGURED / AI_PROVIDER_ERROR` 等）。OpenAPI / `/docs` 已补 `ai` 标签。
- 工作流示例（`server/workflows/`）：
  - `qwen-image-2.1-t2i.json`：`UNETLoader` qwen_image_2.1_int8_convrot + `CLIPLoader` qwen3vl_8b_int8_convrot（type `qwen_image`）+ `VAELoader` qwen_image_2.1_vae_bf16 + `TextEncodeQwenImage21` + `EmptyLatentImage`(1024) + `KSampler`（cfg=1 / steps=25 / euler / simple）+ `VAEDecode` + `SaveImage`。
  - `qwen-image-2.1-edit.json`：同三件套 + 2 个 `LoadImage`（接 `TextEncodeQwenImage21` 的 `images.image_1` / `images.image_2`）+ `vae` + `resolution:1024` + `EmptyLatentImage`(768) + 同样的 `KSampler`。

### 客户端（`src/renderer/src/`）

- `lib/ai.ts`：`fetchAiStatus`（复用 `cloud.ts` 的 `requestJson`）；`generateAiImages` / `editAiImages` 共用 `postAiRequest`（`fetch` + `AbortSignal` 取消 + 错误 JSON 解析 + data URL 转 Blob）；`blobToReferenceDataUrl(blob, maxSide=1024)` 用 `createImageBitmap` + canvas 铺白底压成 WebP(0.9)（不支持退回 JPEG），供上传与角色卡；`dataUrlToBlob` 反向还原。
- `lib/aiPresets.ts`：`AI_STYLES`（9 种风格，追加英文风格词）、`AI_MOODS`（10 个中文情绪短句）、`AI_EDIT_PLAYS`（改图玩法：`{ id, label, refLabels, prompt, minRefs, placeholder }` 9 条：自由 / 改表情 / 粘土风 / 像素风 / 高清重绘 / 换背景 / 去背景 / 模板换角色·2图 / 双图融合·2图）、`AI_EXAMPLES`（空状态 4 个示例）、`AI_DEFAULT_NEGATIVE`、`composeAiPrompt`（仅文生模式用，拼 `<描述>, <风格词>, emoji sticker, single subject, centered, bold clean outlines, simple pure white background`）。
- `lib/aiPost.ts`：`removeBorderBackground` 纯函数（四角均值作背景色，任一角透明跳过；四边洪泛 Chebyshev ≤ 32，4 连通；移除 <1% 或 >92% 放弃；贴边像素羽化）；`AiOutputSpec = original | square512 | square240 | custom`，`resolveOutputDimensions`（original = 保持原图比例、长边 512；custom 宽高 16–2048、默认 512）；`processAiImage`：去底（四角已经透明的源图，如透明直出结果，跳过洪泛、视为去底成功）→ `alphaBounds` 裁边 → 按输出比例构造工作画布（主体居中 + 6% 内边距，方图时与旧行为一致）→ 可选 `outlineCanvas`（白 `#ffffff` / 黑 `#111111`，宽 4.5% 短边，`trim:false`）→ contain 缩放到输出尺寸透明 PNG；不去白底时不做描边。
- `lib/aiCards.ts`：角色卡存本机 localStorage `happyemoji:ai-character-cards`（512 WebP data URL + 名称 + 指令 + 种子 + 时间），`readAiCards / addAiCard / removeAiCard / renameAiCard`；上限由 `lib/aiSettings.ts` 决定（默认 30、0 不限、最大 500，硬上限 `AI_CARDS_HARD_MAX=500`）。
- `lib/aiCustomPrompts.ts`：批量生成的自定义指令库（localStorage `happyemoji:ai-custom-prompts`，`readCustomPrompts / saveCustomPrompt / removeCustomPrompt`，纯文本不设数量上限）。
- `lib/aiSettings.ts`：AI 工坊上限偏好 `{ cardsLimit, historyLimit }`（localStorage `happyemoji:ai-limits`，默认 30 / 50，0 表示不限，最大 500；`readAiLimits / saveAiLimits`），「设置 → AI 工坊」里可改；AI 服务商偏好 `readAiProviderPreference / saveAiProviderPreference`（`happyemoji:ai-provider`）；各服务商模型偏好 `readAiModelPreference / saveAiModelPreference`（`happyemoji:ai-model-prefs`，`{ [providerId]: modelId }`）。
- `lib/aiDraft.ts`：AI 工坊草稿（独立 IndexedDB `happyemoji-ai-studio`，`readAiDraft / writeAiDraftMeta / writeAiDraftBlobs / clearAiDraft`（草稿 `meta` / `blobs`）+ `readAiHistoryList / readAiHistoryBlobs / addAiHistory / updateAiHistory / removeAiHistory / clearAiHistory`（历史：`history` 元信息列表 + `history:<id>` 原图；`AiHistoryMeta` 可带 `savedIds` 记录哪些索引已入库，`updateAiHistory` 支持局部更新 `count / thumbs / savedIds`）。
- `components/AiGalleryPicker.tsx`：从图库选参考图弹窗（复用 `CommunityAssetPicker` + 选择顺序号 + 「加入参考图」按钮，受 `maxSelect` 限制；排序 最新添加 / 最早添加 / 按名称；提示共 N 张、虚拟滚动只渲染屏内几十张）。
- `components/AiCardsPanel.tsx`：角色卡页签（卡片网格、改名、删除确认、用于改图 / 只用图 / 图 + 指令）。
- `components/AiHistoryPanel.tsx`：历史生成页签（分组卡片、缩略图网格点击放大、载入 / 删单张 / 删整组 / 清空全部）。
- `components/AiStudio.tsx`：图库顶部「AI 工坊」入口（`App.tsx` 维护 `aiOpen`，Android 返回键可关）。状态栏（服务商下拉：跟随服务端默认 / 各 provider，未配置项禁用，切换存 `happyemoji:ai-provider` 并重新拉 status；模型：`status.models.length > 1` 时显示下拉（按服务商存 `happyemoji:ai-model-prefs`，切换即重新拉 status 刷新能力），否则显示纯文本模型名；在线 / `notice` 提示 / 限流与剩余额度；所有生成请求带 `provider: status.provider` 与 `model: activeModel`（有模型列表时））；页签「文生表情 / 参考图改图」（`capabilities.edit=false` 禁用并提示）；切换页签清空结果；未登录去登录；ComfyUI 离线禁用生成 + 重新检测；生成中骨架卡 + 取消；`rawBlobs` → useEffect 调 `processAiImage` 生成预览并 revoke 旧 URL（token 防竞态）；单张 / 全部入库调 `saveExport` + `addTag('AI')`；「进编辑器」入库后直接打开 `Editor`。改图模式：参考图区（最多 2 张，点选 / 拖入 / 移除，图1/图2 标签）、角色卡列表、「把图1存为角色卡」、修改指令、情绪改图、常用指令、张数默认 1、种子。面板宽度 `min(880px, calc(100vw - 32px))`；隐藏 file input 加 `display:none !important`（否则会被全局样式顶出来）。
- 样式：`styles.css` 的「AI 表情工坊」段（`.ai-studio-*`、`.ai-mode-tabs`、`.ai-ref-*`、`.ai-cards`、`.ai-card-*` 等）。

### 测试

- `server/test/api.test.mjs`：AI 接口（未登录 401、status、空 prompt 400、count>4 400、mock 生成 2 张 PNG、限流 429、改图 401 / 无图 400 / 坏图 400 / 成功 PNG、OpenAPI）。
- `server/test/ai.test.mjs`：Mock PNG 与改图、`applyWorkflow`（FluxGuidance、`TextEncodeQwenImage21`）、`applyEditWorkflow`（填 LoadImage / 裁剪 / 原工作流不变）、假 ComfyUI 服务端全流程（`/upload/image`、1 张 / 2 张参考图、超上限拒绝、未配编辑工作流 501、自定义工作流、工作流拒绝、离线）、OpenAI 兼容（b64_json、鉴权头、未配置错误、`/images/edits` multipart 单图 / 多图字段）、硅基流动（文生请求体 / seed 递增 / 水印头 / octet-stream 按文件头嗅探、改图 images 数组且不传 image_size、1 张限制、未配置报错、features 与客户端取消信号中止上游）。
- `npm --prefix server test` 共 46 组（2026-12-31 接入火山方舟后刷新）；`npm run typecheck`、`npm run web:build` 通过。

## 四、本地 ComfyUI 使用与配置

### 本机环境（2026-12-26）

- Comfy Desktop（ComfyUI 0.37.0），RTX 4060 Laptop 8GB 显存 + 16GB 内存，默认 `http://127.0.0.1:8188`。
- 已装模型（只有这一套）：
  - `models/diffusion_models/qwen_image_2.1_int8_convrot.safetensors`（约 7.2GB）
  - `models/text_encoders/qwen3vl_8b_int8_convrot.safetensors`（约 9.3GB）
  - `models/vae/qwen_image_2.1_vae_bf16.safetensors`（约 0.67GB）
- 模型根目录：`D:\Comfy-Desktop\ComfyUI-Shared\models\`（由 Comfy Desktop 的 `instance-model-paths` 配置；子目录：`diffusion_models` / `text_encoders` / `vae` / `loras` / `upscale_models` / `background_removal` / `checkpoints` 等）。

### 本地启动步骤

1. 启动 ComfyUI（Comfy Desktop 或任意整合包，只要 HTTP 接口在 `COMFYUI_BASE_URL` 上；换整合包只改这个地址，不用改代码）。
2. `server/.env`（从 `.env.example` 复制后改）：
   ```env
   AI_PROVIDER=comfyui
   AI_TIMEOUT_MS=300000
   COMFYUI_BASE_URL=http://127.0.0.1:8188
   COMFYUI_WORKFLOW=./workflows/qwen-image-2.1-t2i.json
   COMFYUI_WORKFLOW_EDIT=./workflows/qwen-image-2.1-edit.json
   ```
3. 项目根目录 `npm run server:dev`（保持窗口开着；改过服务端代码或 `.env` 后要重启）。
4. 网页版：`npm run web:build` 后访问 `http://127.0.0.1:8787/`（服务端同源托管 `out/renderer`）；桌面端：`npm run dev`，在「我的」把服务器地址填 `http://127.0.0.1:8787` 并注册/登录。之后图库顶部「AI 工坊」。
5. 没有 ComfyUI 时可把 `AI_PROVIDER=mock`（或删掉这一行，默认 mock），离线演示全流程。

### 实测耗时（本机 RTX 4060 Laptop 8G）

| 任务 | 参数 | 耗时 |
| --- | --- | --- |
| 文生（Qwen 2.1） | 1024×1024 单张（首次含加载） | 约 42 秒 |
| 文生（Qwen 2.1） | 512×512 批量 2 张 | 约 26 秒 |
| 参考图改图 | 1 张参考图 512 单张 | 约 53–88 秒 |
| 参考图改图 | 2 张参考图（模板 + 角色）512 单张 | 约 122 秒 |
| `/api/ai/edit` 全链路 | 1 张参考图 512 | 86.4 秒（返回 237KB PNG） |

### 怎么换 / 加工作流

- 在 ComfyUI 里把工作流导出为 **API Format** JSON（不是 UI 格式），放到 `server/workflows/`，在 `.env` 里指向它。
- 文生工作流：需要有可识别的文本节点（`CLIPTextEncode.text` 或 `TextEncodeQwenImage21.prompt/negative_prompt`）、`Empty*Latent*` 宽高与 `batch_size`、`KSampler*`（seed 等）、`SaveImage`；节点名不必固定，`applyWorkflow` 按连线和 class_type 找。
- 编辑工作流：每个参考图放一个 `LoadImage` 节点并接到 `TextEncodeQwenImage21` 的 `images.image_N`；参考图上限 = 工作流里 `LoadImage` 节点数（示例为 2）；只给 1 张时会自动裁掉多余节点与连线。
- Qwen 的 `images.image_1` 这类输入键名带点，API JSON 里要原样写。

## 五、本地 ComfyUI 后续能力路线（已调研）

### 现有 Qwen-Image 2.1 三件套不用再下模型就能做

- 文生表情（已有）
- 参考图改图 / 改表情 / 换风格 / 换背景（已有）
- **角色卡 9 宫格**：同一张角色参考图 + 9 个情绪指令循环调用 `edit`，自动建同名合集
- **模板换角色**：2 张参考图（图1 模板构图、图2 角色），指令保留图1构图/文字位置替换角色（已实测 2 图可用）
- **模板换字**：已有 OCR 找字 → Qwen edit 提示「remove all text, keep everything else」抹字 → 用编辑器文字图层重新配字（避免 AI 写错字）
- **去背景**：提示「Remove the background, and keep only the main subject on a pure white background」；ComfyUI 自带模板 `image_qwen_image_2_1_background_removal.json` 也是同模型

### 建议下载的小模型（按性价比）

| 用途 | 模型 | 大小 / 放置目录 | 说明 |
| --- | --- | --- | --- |
| 高清放大 | `4x-UltraSharp.pth` 或 `RealESRGAN_x4plus.pth` | 约 64MB → `models/upscale_models` | 节点 `UpscaleModelLoader → ImageUpscaleWithModel`，几秒出结果 |
| 智能抠图 | `RMBG-2.0` / `BiRefNet` | 约 1GB → `models/background_removal` | ComfyUI 0.37 自带 `LoadBackgroundRemovalModel → RemoveBackground`，比四边洪泛强很多 |
| 风格 / 角色 LoRA（可选） | Qwen-Image 2.1 LoRA | 100–300MB → `models/loras` | 工作流加 `LoraLoaderModelOnly`；角色一致性优先用参考图，别急着训练 LoRA |
| 快速草稿 / AnimateDiff（可选） | SD1.5 checkpoint（如 DreamShaper 8） | 约 2GB → `models/checkpoints` | 512 出图几秒，英文提示词；适合草稿或 AnimateDiff |
| 视频模型（可选，重） | Wan 2.2 TI2V-5B（fp8/GGUF）或 Wan 2.1 1.3B；AnimateDiff（SD1.5 + motion module 约 1.7GB） | 3–7GB → 对应目录 | 8GB 显存需 offload、很慢；ComfyUI 模板有 `image_to_video_wan.json`、`ltxv_image_to_video.json` 可参考 |

模型下载：ComfyUI 模板画布上的黄色便签有 Model Links（HuggingFace / ModelScope），或 ComfyUI Manager 搜；也可以让老大用命令行直接下到对应目录。

### GIF / 动图两条路

- **A. 逐帧表情路线（推荐先做，零新模型）**：用 Qwen edit 基于同一张角色图生成 2–4 帧（眨眼、点头、举手、情绪变化），后端逐帧出图 → 前端用现有 `lib/gif.ts` 的 `encodeGif` / 制作动图 / 视频转 GIF 的 240–320px、≤500KB 压缩拼成动图。可控、稳定，适合表情包。
- **B. 真 AI 视频模型（后置）**：Wan / LTXV / AnimateDiff 产出 MP4/WebM，再走现有「视频转 GIF」管线；8GB 笔记本耗时和发热大，答辩演示不如 A 稳。

### 配文 / 自动打标 / 斗图 / 语义搜索（不走 ComfyUI）

- 推荐本地 Ollama：文本用 `qwen3:4b` / `qwen3:8b`；看图用 `qwen3-vl:4b` / `qwen3-vl:8b`（ComfyUI 里的 `qwen3vl_8b_int8_convrot` 是编码器格式，Ollama 用不了，要下 Ollama 版）；语义搜索用 Chinese-CLIP（约 600MB）或 bge-m3 + 图片描述。
- 16GB 内存下 4B 轻松、8B 要和 ComfyUI 错开（用完 ComfyUI 卸载模型，`/free` 或重启）。

### 代码侧怎么扩展成多任务

- 一个任务 = 一个工作流文件 + 一个接口：`generate`（已有）、`edit`（已有）、`remove-bg`、`upscale`、`animate`；`capabilities` 增加对应字段，`/api/ai/status` 返回给客户端决定页签显隐。
- 服务端负责：参考图/蒙版上传 → 填 `LoadImage` / `LoadImageMask` → 取回结果；客户端只负责参数与后处理。
- 8GB 显存注意：一次只跑一个任务；本地 Qwen 建议默认 1–2 张、512–768；只下 int8/fp8/GGUF 量化版；Qwen 用 cfg=1 时负面词基本无效，正向写清楚更重要。

## 六、云端图像 API 备查

### 已接入：硅基流动（SiliconFlow，2026-12-30 实测）

- 接口：`POST https://api.siliconflow.cn/v1/images/generations`（同步、JSON），Header `Authorization: Bearer <key>`、`X-Enable-Watermark: 0`（关显式水印，隐式水印仍在）。
- 参数：`model`、`prompt`、`negative_prompt`、`image_size`（Kolors 推荐 `1024x1024` / `960x1280` / `768x1024` 等；Qwen-Image 文生 `1328x1328`；**Qwen-Image-Edit 系列不支持**）、`images: [{ url: "data:image/png;base64,..." }]`（参考图）、`seed`、`num_inference_steps`（默认 20）；返回 `{ images: [{ url }] }`，URL 1 小时有效；一次只返回 1 张。
- 模型：文生 `Kwai-Kolors/Kolors`（免费，英文/中文描述可用，偏写实）；改图 `Qwen/Qwen-Image-Edit-2509`（付费，最多 3 张参考图）。`Qwen/Qwen-Image` 文生（付费）未用。
- 实测（本机 `127.0.0.1:8787`，经 `/api/ai/*`）：文生 1 张 `1024x1024` 约 8.9s、PNG 1.68MB，得到浅灰渐变背景的写实橘猫竖大拇指（不是纯白贴纸风，客户端四边洪泛去底对渐变背景效果差）；改图 1 张 1024 输入约 **199s**（第一次 `AI_TIMEOUT_MS=120000` 超时，调到 300000 后成功，结果 PNG 1.54MB，「改震惊表情」指令跟得上）。改图慢 + 一次一张 → 9 宫格要 20 分钟级，需并发或换更快的家。
- 坑：下载图片的 `Content-Type` 是 `application/octet-stream`，必须按文件头嗅探 MIME（已修，有测试）；`AI_TIMEOUT_MS` 至少 300000；一个 edit 请求约 2MB base64。

### 其他可选项

- 本质很简单：**一个 HTTP 请求（模型 + 提示词 + 可选参考图）→ 直接返回图片**；没有模型、工作流、显存。
  - 文生：`POST {base}/images/generations`，Header `Authorization: Bearer KEY`，Body `{ model, prompt, size }` → `{ data: [{ b64_json }] }` 或图片 URL。
  - 改图：`POST {base}/images/edits`（multipart：`image` + `prompt`）或同类接口；部分国产服务（通义万相）是异步任务：提交拿 `task_id` → 轮询 → 图片 URL（由服务端代轮询，前端无感）。
- 与 ComfyUI 对比：云端不用装东西、快（几秒一张）、模型新、编辑/透明底现成；按张收费、要联网、图片出本机。ComfyUI 免费、离线、可控可玩，但要管模型/显存、慢。建议本地为主 + 云端做课程演示兜底；没网用 `mock`。
- 可选服务：国内直连（测试机阿里云北京可直连）——火山方舟 Seedream / SeedEdit、阿里云百炼通义万相、硅基流动；海外（需代理/海外支付）——OpenAI gpt-image、Google Gemini 图像模型。
- 接入步骤：选服务 → 注册实名 → 创建 API Key → 自己填进 `server/.env`（不要发聊天/提交仓库）→ 告诉老大服务商和模型名 → 老大按实际返回格式补/调 `server/src/ai/openai.ts` 或新增 dashscope / ark 适配器（每家约百行），客户端一行不用改。`openai.ts` 已写好 `/images/generations` 与 `/images/edits`，但**尚未用真实 Key 验证**。

## 七、验证记录与已知问题

- 已通过：`npm run typecheck`、`npm run web:build`、`npm --prefix server test`（46 组）。
- 网页版 mock 实测：文生 4 张 → 去白底 / 白描边 → 入库（`AI_speechlessca_1.png`）；改图：上传参考图 → 情绪改图「震惊」→ 生成 1 张 → 入库 → 存角色卡。
- 真 ComfyUI 实测：见第四节耗时表；1 张参考图改表情、2 张参考图替换角色、中文提示词均正常。
- 已修复：窄窗口下 AI 工坊弹窗过宽被裁切（改为 `min(880px, calc(100vw - 32px))`）；隐藏 file input 被全局样式顶出来（`display:none !important` + 内联样式）。
- 第十轮（2026-12-31，输出规格与画面比例）：`npm run typecheck`、`npm run web:build`、`npm --prefix server test`（46 组）通过；Ark 画面比例映射有假服务器单测；真机界面与真实 Key 未验证。
- 第十三轮（2026-12-31，用户自带 API Key + 帮助 / README）：`npm run typecheck`、`npm run web:build`、`npm --prefix server test`（46 组）通过；新增「AI 用户自带 Key」接口测试（加密保存、只回尾号、库内密文、按用户隔离、status 可用性与 `keySource`、覆盖与删除）；界面与设置页未自动化验证。
- 第十二轮（2026-12-31，模型可选）：`npm run typecheck`、`npm run web:build`、`npm --prefix server test`（46 组）通过；本地服务实测 `/api/ai/status?provider=ark&model=doubao-seedream-5-5-261028` 返回该模型且 `supportsTransparent: true`、未知模型回退并提示、`/api/ai/generate` 传无效 model 返回 400 且不占额度；未调用付费生成。
- 第十一轮（2026-12-31，透明背景直出）：`npm run typecheck`、`npm run web:build`、`npm --prefix server test`（46 组）通过；Ark 5.5 透明请求体 / 5.0 与 4.0 不支持的断言有假服务器单测；透明直出需 Seedream 5.5（当前本机默认 5.0-flash 不显示该选项）未真实 Key 验证；界面交互未自动化验证。
- 火山方舟实测（2026-12-31，用户本机）：`ARK_MODEL=doubao-seedream-5-0-flash-260915` 在 AI 工坊切到「火山方舟」后模板换角色改图成功，速度比硅基流动快；踩坑见第九节（展示名不是 Model ID、要先去开通管理开通模型）。
- 第九轮（2026-12-31，火山方舟接入 + 服务商可切换）：`npm run typecheck`、`npm run web:build`、`npm --prefix server test`（46 组）通过；Ark 用本地假服务器单测（未用真实 Key 实测，待填 `ARK_API_KEY`）；界面交互未自动化验证。
- 第八轮（2026-12-31，自定义指令库 + 历史直接保存）：`npm run typecheck`、`npm run web:build`、`npm --prefix server test`（46 组）通过；界面交互未自动化验证。
- 第七轮（2026-12-31，批量生成）：`npm run typecheck`、`npm run web:build`、`npm --prefix server test`（46 组）通过；界面交互未自动化验证。
- 第六轮（2026-12-31，改图玩法预设）：`npm run typecheck`、`npm run web:build`、`npm --prefix server test`（46 组）通过；界面交互未自动化验证。
- 第五轮（2026-12-30，上限设置 / 对比 / 附加标签 / 参考图放大排序）：`npm run typecheck`、`npm run web:build`、`npm --prefix server test`（46 组）通过；界面交互未自动化验证。
- 角色卡与历史页签（第四轮，2026-12-30）：`npm run typecheck`、`npm run web:build`、`npm --prefix server test`（46 组）通过；界面交互未自动化验证。
- 界面打磨第二轮（参考图与草稿，2026-12-30）：`npm run typecheck`、`npm run web:build`、`npm --prefix server test`（46 组）通过；草稿 / 图库选图 / 粘贴 / 拖放未做浏览器自动化，待界面手测。
- 硅基流动实测（2026-12-30）：`/api/ai/status` 正常（provider=siliconflow、capabilities.edit=true；界面打磨后 `features={maxRefImages:3,supportsSize:false,supportsNegative:true,editSlow:true}`、`usage` 正常）；Kolors 文生 1 张 8.9s；Qwen-Image-Edit-2509 改图 1 张 199s（首试 120s 超时）；修了下载图 MIME=octet-stream 的问题。测试只在服务端接口级，未走桌面 / 网页界面。
- **未验证**：OpenAI 兼容 / 通义万相 / 火山方舟、角色卡 9 宫格批量、模板换字全流程、智能抠图 / 超分 / 动图工作流。

## 八、已知限制与坑

- 只支持文生图与参考图改图（参考图上限按服务端 `features.maxRefImages`：默认 2、硅基流动 2509 为 3）；角色卡 9 宫格、模板换角色/换字一键流程、局部蒙版重绘尚未按钮化。
- 参考图改图较慢：8GB 显存下 512 单张约 1 分钟，2 张参考图约 2 分钟，批量 4 张更久；UI 改图默认 1 张，建议 512/768。
- 去白底只适合纯色 / 近纯色背景，复杂背景残留可关掉去白底进编辑器处理（后续接 RMBG/BiRefNet）。
- 本地 ComfyUI 必须与 `server/` 同机（服务端转发，客户端不直连，不用开 CORS）；本地 Qwen 对中文友好，SD1.5/SDXL 对英文更敏感。
- ComfyUI `/upload/image` 上传的参考图会留在其 input 目录（`happyemoji-ref-*.png` 会累积，暂未自动清理）。
- 角色卡只存本机 localStorage（默认上限 30 张，可在设置 → AI 工坊调整，0 不限；不随备份 / 同步迁移，清浏览器存储会丢）；历史生成也只存本机 IndexedDB（默认上限 50 组，超限自动丢最旧，可在设置调；删除历史不影响图库）。
- 自定义工作流若没有 `Empty*Latent*` 节点，`batch_size` 不生效、只返回工作流实际产出张数；没有可识别文本节点会报 `COMFYUI_WORKFLOW_INVALID`。
- 内置 SD1.5/SDXL 工作流要求 `CheckpointLoaderSimple`；Flux/SD3/Qwen-Image 等用自定义 API 格式工作流。
- `openai` 适配器未用真实 Key 验证；mock 仅用于演示占位。
- 硅基流动：Qwen-Image-Edit-2509 单张约 200s、一次一张，9 宫格需并发（注意限流与费用）；Kolors 偏写实、背景是浅灰渐变，去白底后处理对它不稳；客户端尺寸选项被映射为 Kolors `1024x1024` / Qwen-Image `1328x1328`，对编辑模型无效；参考图 1.5MB 级整段 base64 传输。
- **踩坑**：方舟控制台/开通管理里展示的 `doubao-seedream-5.0-flash` 是产品展示名，API 的 `model` 必须填「模型列表」里的 Model ID（带日期）：`doubao-seedream-5-0-flash-260915`。填展示名会报 `The model or endpoint ... does not exist or you do not have access to it`；模型 ID 对了但账号没开通时报 `Your account ... has not activated the model ... Please activate the model service in the Ark Console`。所以 API 调用前要在「开通管理 → 视觉大模型」里把对应模型点「开通服务」（Coding Plan / Agent Plan 是编程工具专用套餐，不支持图片生成 API，需要普通 API Key + 开通视觉模型）。
- 默认 `AI_PROVIDER=mock`；本机 `server/.env` 现为 `siliconflow`（Key 已填，该文件被 gitignore 不提交；切回本地 ComfyUI 改 `AI_PROVIDER=comfyui`）。已预置 `ARK_*` 配置（`ARK_MODEL=doubao-seedream-5-0-flash-260915`、`ARK_SIZE=1K`），**`ARK_API_KEY` 待填写**；填上后可在 AI 工坊状态栏切到「火山方舟」（或设 `AI_PROVIDER=ark` 作默认）。

## 九、附：Emoji 与图片表情说明

- Unicode Emoji 是**字符**，由系统字体渲染（Windows Segoe UI Emoji / Android Noto Color Emoji），不同系统外观不同；微信自定义表情与图库是**图片文件**（PNG/GIF/WebP），两者可互相转换。
- 好做：标签 / 备注 / 文字图层 / 搜索原生支持 Emoji；**已实现**「Emoji 贴纸」：离线内置 931 个 Twemoji 15.1 SVG 表情（8 类、中英文关键词搜索、240 / 512 透明或白底 PNG、批量入库并打 `Emoji` 标签，见 [功能清单.md](./功能清单.md) 与 [DEV.md](./DEV.md)）。未做的是肤色变体与 Noto Emoji 第二套风格。
- 不好做：真正的「Emoji 合体 / Emoji 厨房」不是拼字符——Google Emoji Kitchen 是成套手绘素材，Unicode 没有通用合体规则；非 AI 只能叠层 / 挂件 / 并排，语义融合交给 AI 图像编辑（归「AI Emoji 厨房」）。
- 建议：Emoji 素材库转 PNG 已落地；合体 Emoji 放 AI 方向探索；微信自定义表情要求图片 / GIF，Emoji 最终要转 PNG 入库。

## 十、后续功能想法（未立项，按需挑做）

- **AI 表情工坊主线**：角色卡 + 9 宫格套图（开心 / 无语 / 震惊 / 生气 / 委屈 / 摸鱼 / 收到 / 谢谢 / 晚安，自动建合集）、模板换角色 / 换字、AI Emoji 厨房（选两个 Emoji 或 Emoji + 道具生成混合贴纸）、AI 配文助手（看图生成 3 条不同语气文案，套文字模板批量出套图）、图生视频 / AI 动图（见第五节）。
- **AI 找图与斗图助手**：自然语言语义搜索（CLIP，和现有字面 / 拼音 / `tag:` 共存）、AI 自动打标与整理（VLM 识别情绪 / 角色 / 场景 / 梗）、斗图助手（粘贴聊天文字或截图，从本地图库推荐 3–6 张表情并给回复文案，如领导发「在吗」→ 收到 / 装死 / 摸鱼中）、表情包回复建议。
- **社区 AI 运营**：每日 / 每周主题挑战（投稿进主题 Feed、点赞投票与榜单，新增 `challenges` / `entries` / `votes` 表）、AI 发布助手（自动标题 / 描述 / 标签 / 分享卡文案）、AI 内容审核 + 管理可视化（敏感 / NSFW 检测、标签词云、趋势图、热门作者榜）、盲盒 / 斗图榜。
- **技术约定**：Provider 可插拔、Key 只在服务端、AI 可关闭不破坏离线核心、生成后处理复用现有管线、服务端限流、生成内容加 AI 标识。
