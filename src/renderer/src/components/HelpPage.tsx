export default function HelpPage() {
  return (
    <div className="page-embed help-page">
      <section className="help-intro">
        <h2>HappyEmoji 使用说明</h2>
        <p>
          本地优先的私人表情包库：收图、整理、轻编辑、批量制作、AI 生成、发送、备份同步与社区分享都在一个应用里完成。
          桌面端功能最全，Android 负责随手收图，网页端是浏览器轻量版。
        </p>
        <div className="help-flow">
          <span>
            <strong>1</strong> 收图
          </span>
          <span>
            <strong>2</strong> 整理与搜索
          </span>
          <span>
            <strong>3</strong> 编辑 / 批量 / AI 生成
          </span>
          <span>
            <strong>4</strong> 发送与分享
          </span>
        </div>
      </section>

      <section className="settings-section help-section">
        <h5>快速上手</h5>
        <div className="help-grid">
          <article className="help-card">
            <h3>收图入库</h3>
            <ul>
              <li>点右上角「导入图片」、把图片 / 文件夹拖进窗口，或按 Ctrl+V 粘贴剪贴板图片。</li>
              <li>支持 PNG / JPG / GIF / WebP / HEIC / HEIF；按文件头识别，后缀不对也能导入；相同内容（SHA-256）自动去重。</li>
              <li>桌面端全局热键默认 <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>E</kbd> 呼出导入；设置里可开启「剪贴板自动监听」。</li>
              <li>桌面端同批选入同名 HEIC + MOV 会自动生成 Live Photo GIF；Android 支持系统分享、相册多选、微信 / QQ 保存后回来自动扫描。</li>
            </ul>
          </article>
          <article className="help-card">
            <h3>整理与查找</h3>
            <ul>
              <li>右侧详情可改名、加标签、写备注、放进合集、收藏、查看使用次数与相似表情。</li>
              <li>图库顶部可切换「网格 / 列表」视图：列表像资源管理器详细信息，显示缩略图、名称、标签、合集、尺寸、体积、格式、入库时间与使用次数（窄窗口自动隐藏次要列）；点列头可按名称 / 尺寸 / 体积 / 时间 / 使用次数排序（再点切换正反序），「列」按钮可隐藏不关心的列，列头分隔线可拖动调宽（双击恢复默认），拖动表头左侧握柄可调整列顺序（记住偏好）；双击卡片或列表行可直接进编辑器。</li>
              <li>网格视图支持「超大 / 小 / 平铺」密度切换（平铺为缩略图 + 名称 + 格式 / 体积 / 尺寸的横向卡片），也可用滑杆微调缩略图大小（72–320px）。</li>
              <li>侧边栏「图库」下方有智能视图：最近使用（用过的表情，按最近使用排序）/ 从未使用 / 无标签 / 重复图（phash 近似重复）/ 未用过的合集（属于从未使用过的合集的全部表情），点一下筛选，再点一次或点「清除筛选」返回全部。</li>
              <li>快速预览：选中表情后按 <kbd>空格</kbd>（或点详情右上角的眼睛按钮）打开大图预览，← / → 切换上一张 / 下一张，空格或 <kbd>Esc</kbd> 关闭；透明图带棋盘格底，可看到尺寸 / 格式 / 体积与标签。</li>
              <li>左侧合集栏带搜索框：输入关键词实时筛选合集（不区分大小写），点 × 或按 <kbd>Esc</kbd> 清空，新建合集后自动清空搜索。</li>
              <li>合集支持父子分组：行内 <code>+</code> 新建子合集，点父合集筛选自身与所有子合集的并集，拖动合集可调整父级（或 <code>↰</code> 移到顶层），删除父合集时子合集自动上移一级；标签仍保持平铺。可在 设置 → 外观 → 合集分组样式 里切换「树状（现在）/ 平铺（原来）」，切换只影响展示与筛选方式，层级数据会保留。</li>
              <li>普通左键拖动卡片直接发送到微信 / QQ / 资源管理器；按住 <kbd>Shift</kbd> 拖动只做内部整理（可拖到左侧合集或回收站）；按住 <kbd>Alt</kbd> 拖动调整手动排序。</li>
              <li>搜索框支持名称 / 标签 / 备注 / OCR 文字，空格分词全部命中；纯英文数字支持拼音全拼与首字母。</li>
              <li>
                搜索语法：<code>tag:猫</code>、<code>fav:</code>（<code>fav:false</code> 取反）、<code>gif:</code>、
                <code>size:&gt;500k</code>、<code>before:2026-01</code>。
              </li>
            </ul>
          </article>
          <article className="help-card">
            <h3>发送与导出</h3>
            <ul>
              <li>Windows：复制图片（GIF / WebP 只取首帧）、分享（复制文件，保留动画）、另存为；卡片可直接拖到微信 / QQ / 资源管理器。</li>
              <li>Android：系统分享（保留原文件）、保存到相册；不提供复制图片。</li>
              <li>微信表情规格：1:1、240×240、≤500KB、动图建议 ≤3 秒；编辑器与「表情包体检」里可一键修复。</li>
            </ul>
          </article>
          <article className="help-card">
            <h3>手动排序</h3>
            <ul>
              <li>
                排序选「手动排序」后，按住 <kbd>Alt</kbd> 拖动卡片或列表行到目标前 / 后即可插入（会显示插入线与提示，靠近视口上下边缘会自动滚动）；其他排序下按住 <kbd>Alt</kbd> 拖动也会自动切到手动排序。
              </li>
              <li>
                仍可用 <kbd>Shift</kbd> + 点击两张图片交换顺序；其他排序下第一次 Shift + 点击会自动切到手动排序并保持当前顺序。普通左键拖动始终发送到其他应用，按住 <kbd>Shift</kbd> 拖动只做内部整理。
              </li>
              <li>手动顺序保存在资产元数据里，会随整库备份、云同步与 LAN 互传迁移；旧版本地顺序首次启动自动迁移，新入库图片会排在手动顺序末尾。</li>
            </ul>
          </article>
        </div>
      </section>

      <section className="settings-section help-section">
        <h5>编辑器与制作工具</h5>
        <div className="help-grid">
          <article className="help-card">
            <h3>编辑器</h3>
            <ul>
              <li>裁剪、旋转 / 翻转、文字（多段、字体、描边、背景、模板）、贴纸、画笔（压感 / 自定义笔尖）、图层、马赛克、动图帧时间轴与节奏曲线。</li>
              <li>导出可加描边 / 裁透明边；编辑结果另存为 <code>_编辑</code> 新资产，原图不动。</li>
              <li>草稿自动保存，最多 50 步撤销；文字模板与自定义贴纸 / 笔尖只存本机。</li>
            </ul>
          </article>
          <article className="help-card">
            <h3>批量工具与像素工坊</h3>
            <ul>
              <li>点网格顶部「多选」、右键「多选 / 批量操作」或侧边栏「批量工具」进入图库多选模式；搜索、筛选、排序照常可用；多选时按住 <kbd>Shift</kbd> 点击可连选一段范围（网格 / 列表通用）。</li>
              <li>顶部批量栏：加 / 移除标签、收藏、合集、回收站、重命名、批量 OCR、批量像素化，以及批量处理 / 制作动图 / 制作套图 / 拼图。</li>
              <li>「退出多选」或 <kbd>Esc</kbd> 返回普通图库；像素工坊从侧边栏进入后在图库里点选一张静态表情。</li>
              <li>Emoji 贴纸：内置 900+ 个 Twemoji 表情（离线），支持中文名 / 英文关键词搜索、分类与多选，生成 240（微信）/ 512（高清）透明或白底 PNG，自动打「Emoji」标签入库；素材 Twemoji（CC-BY 4.0）。</li>
              <li>其他工具：表情包体检、找相似 / 相似图整理、视频转 GIF、新建空白。</li>
            </ul>
          </article>
        </div>
      </section>

      <section className="settings-section help-section">
        <h5>AI 表情工坊</h5>
        <div className="help-grid">
          <article className="help-card">
            <h3>功能</h3>
            <ul>
              <li>文生表情：写描述 / 点情绪快捷词 / 选风格或空状态示例，自动去白底（或透明底裁边）、加描边并入库（自动打 <code>AI</code> 标签）。</li>
              <li>参考图改图：本地 / 拖入 / Ctrl+V / 图库选，上限按模型（方舟 Seedream 5.x 10 张，硅基 3 张）；「改图玩法」预设（改表情 / 换画风 / 模板换角色 / 双图融合…）会切换参考图标签并自动带上指令；候选支持继续改、重生成、丢弃、成品 / 原图对比与放大。</li>
              <li>批量生成：条目自由增删或一键「9 表情预设」，支持「我的指令」收藏自定义指令与共同要求、完成后自动入库并新建合集；每次生成整组自动进「历史生成」（可直接保存 / 载入 / 删除）。</li>
              <li>角色卡与历史生成独立页签；草稿自动保存；输出规格可选原始比例 · 长边 512 / 正方形 512 / 240 微信 / 自定义宽高，支持画面比例（3:4、16:9 等）与透明背景直出（仅 Seedream 5.5）。</li>
              <li>角色卡会随整库备份与云同步（多端按修改时间 / 删除墓碑合并，云端最多 500 张）。</li>
              <li>图库快捷入口：详情动作区「AI 改图」、右键「用作 AI 参考图」、多选栏「送 AI 改图」，最多 2 张直接进 AI 工坊「参考图改图」填成图1 / 图2。</li>
              <li>AI 配文：在图库选一张表情 → 右侧详情「AI 配文」→ 可填补充说明（如「给老板用」）→ 生成图片描述（图里有什么，可复制）、标题、梗名、3 条不同语气的配文（可爱 / 吐槽 / 阴阳）与建议标签；逐项「用作名称 / 采用到备注 / 加入标签」，或「全部采用」（备注为空时自动写入第一条配文）。AI 工坊历史里未入库的图需先保存进图库。</li>
              <li>Emoji 厨房：选两个 Emoji（主角 + 搭配 / 道具，带 10 个灵感预设，如 🧋+🐱 奶茶续命、😡+🔥 怒火攻心），可填一句想要的效果，AI 把两者融合成一个新贴纸；自动去白底 / 白描边 / 512 方形，可入库或进编辑器，结果自动进「历史生成」。需要当前服务商支持改图且一次能用 2 张参考图。</li>
              <li>AI 换字：在图库选一张带字的表情 → 右侧详情「AI 换字」→ 可先填「新文字」（会带进编辑器）→ 点「AI 抹字」让模型抹掉图上原文字并补全背景（保留主体和画风，不去白底 / 不描边）→ 「去编辑器配字」自动存底图并打开编辑器，新文字已预置为可拖动的文字图层，调好样式保存即可。不需要 OCR，模型直接看图抹字。</li>
            </ul>
          </article>
          <article className="help-card">
            <h3>服务商、模型与自己的 Key（教程）</h3>
            <ul>
              <li>状态栏下拉切换服务商：跟随服务端默认 / 硅基流动 / 火山方舟 / 本地 ComfyUI / OpenAI 兼容 / 演示模式（Mock）；未配置的选项会标「未配置」不可选，切换后参考图上限、尺寸 / 画面比例 / 透明直出等能力自动跟着变。</li>
              <li>
                火山方舟下模型名会变成下拉（如 <code>doubao-seedream-5-0-flash-260915</code> / <code>5-0-pro-260628</code> / <code>5-5-261028</code>，来自服务端 <code>ARK_MODEL_OPTIONS</code>）；所选模型决定能力，例如选 5.5 才有「透明背景直出」。选择按设备记住。
              </li>
              <li>
                <strong>用自己的 Key</strong>：设置 → AI 工坊 → 自定义 API Key，粘贴到火山方舟或硅基流动并保存。之后在 AI 工坊使用该服务商时优先用你的 Key（状态栏显示「自有 Key」），不消耗服务端额度；Key 会加密保存在当前服务器，接口只回显尾号，随时可「清除」改回服务端默认。
              </li>
              <li>
                <strong>服务端 / 自部署</strong>：Key 一般放 <code>server/.env</code>（不提交 git）：火山方舟填 <code>ARK_API_KEY</code> + <code>ARK_MODEL</code>，硅基流动填 <code>AI_API_KEY</code> + <code>AI_MODEL</code> / <code>AI_MODEL_EDIT</code>；AI 配文走视觉模型（硅基流动 <code>AI_CAPTION_MODEL</code> 默认 <code>Qwen/Qwen3-VL-8B-Instruct</code>，方舟 <code>ARK_CAPTION_MODEL</code> 默认 <code>doubao-seed-1-6-flash-250828</code>，与生图共用 Key）；默认服务商用 <code>AI_PROVIDER</code>，不配 Key 时保持 <code>mock</code> 可离线演示（配文也走 mock 示例）。服务端仍需保留默认模型配置，用户自带 Key 也靠它选默认模型。
              </li>
              <li>本地 ComfyUI 指<strong>后端所在机器</strong>上的 ComfyUI（<code>COMFYUI_BASE_URL</code>，默认 <code>http://127.0.0.1:8188</code>）；后端跑在云服务器时请用云端服务商。暂不支持自定义服务商地址（中转站 / 任意 base URL）。</li>
            </ul>
          </article>
          <article className="help-card">
            <h3>火山方舟配置与排错</h3>
            <ul>
              <li>
                API 的 <code>model</code> 必须填「模型列表」里的 Model ID（带六位日期版本，如 <code>doubao-seedream-5-0-flash-260915</code>）；控制台 / 开通管理显示的 <code>doubao-seedream-5.0-flash</code> 只是展示名，填了会报 model does not exist。
              </li>
              <li>调用前要在方舟控制台「开通管理 → 视觉大模型」开通对应模型，否则会报 has not activated the model；Coding Plan / Agent Plan 的专用 Key 不支持图片生成 API，请用方舟「API Key 管理」的常规 Key。</li>
              <li>透明背景直出只有 Seedream 5.5 支持（文生与多参考图）；5.0-pro / flash 只支持「输入 1 张透明 PNG」的图生图。使用时提示词写「透明背景」，不要写「纯白背景」。</li>
              <li>硅基流动：文生 <code>Kwai-Kolors/Kolors</code>（免费），改图 <code>Qwen/Qwen-Image-Edit-2509</code>（付费，单张约 3 分钟）；超时把 <code>AI_TIMEOUT_MS</code> 调大。每小时生成次数有上限（默认 30 次），状态栏显示剩余次数；批量 / 改图逐张串行，可随时取消。</li>
            </ul>
          </article>
        </div>
      </section>

      <section className="settings-section help-section">
        <h5>备份、同步与社区</h5>
        <div className="help-grid">
          <article className="help-card">
            <h3>数据与同步</h3>
            <ul>
              <li>整库备份：导出 zip（manifest + images + thumbs + 角色卡，不含回收站）；导入可选合并或替换（替换不可撤销）。</li>
              <li>桌面自动备份默认关闭，可设置保留份数；LAN 互传用 6 位 PIN + 自动 adb reverse，无 TLS，仅建议家庭 / 办公 Wi-Fi 或 USB。</li>
              <li>云端同步：注册登录后手动或自动同步，增量拉取、hash 去重、冲突保存双版本，AI 工坊角色卡也一起同步（新增 / 改名 / 删除会合并到多端）；「我的」里可看用量、同步记录、设备与账号安全。</li>
              <li>云端不同步使用次数 / 最近使用；永久删除会清云端图片，恢复时需重新上传。</li>
            </ul>
          </article>
          <article className="help-card">
            <h3>社区与分享</h3>
            <ul>
              <li>可发布合集快照或单张 / 多选表情，发布前可先「存草稿」或填写「定时发布」；在「我的发布」里可按全部 / 公开 / 待审核 / 已隐藏 / 草稿 / 定时发布筛选并继续编辑、立即发布或设置定时；到点后服务端自动发布（开启先审后发则进入待审核）。</li>
              <li>支持点赞、收藏、评论（按最早 / 最新 / 最热排序，长评论与多回复可折叠）、评论点赞、@提及、通知中心（SSE 实时推送）。</li>
              <li>通知中心右上角「免打扰设置」可分类静音（评论 / 赞与收藏 / 关注与新帖 / 系统），也可设置跨午夜的免打扰时段（时段内不实时推送，通知仍会保存）。</li>
              <li>作者主页可关注并设置「新帖提醒」与关注分组；「关注」标签页可按分组筛选，关注的作者发布新帖时会收到提醒。</li>
              <li>帖子列表支持网格 / 列表 / 平铺（横向长条）三种视图，可调卡片大小与封面比例（4:3 / 1:1 / 3:4 / 16:9），并可按作者、发布日期范围、热门标签与「系列」筛选；搜索框输入 3 个字以上会走 FTS5 全文搜索，少于 3 个字回退包含匹配。</li>
              <li>「官方预设」专区聚合官方 / 管理员账号发布的预设与置顶帖子，卡片支持一键导入整套到本地图库；「发现」页签按热门标签、系列与活跃作者聚合，点标签 / 系列 / 作者可直接筛选或进主页。</li>
              <li>帖子详情「分享」弹窗提供二维码、「复制链接」与「复制文案」；公开分享页带 OG / Twitter 卡片、JSON-LD 与二维码，并可通过 /sitemap.xml 被搜索引擎收录；匿名评论仍可在分享页直接发表。</li>
              <li>帖子是发布时的快照，后续本地修改不会自动更新到社区；导入预设包 manifest 会保留来源帖子标题、作者、系列与分享链接。</li>
            </ul>
          </article>
          <article className="help-card">
            <h3>梗百科</h3>
            <ul>
              <li>侧边栏「梗百科」是独立大页面，登录用户都可以新建 / 编辑词条：词条名、别名、释义、出处、用法示例、分类、标签，并可关联社区公开帖子（表情包）。</li>
              <li>支持搜索（3 个字以上走 FTS5 全文搜索，短词回退包含匹配）、分类 / 标签筛选、排序与分页；词条详情可顺着关联表情包查看帖子或一键导入图库。</li>
              <li>每次新建 / 编辑都会保存修订历史；每人每小时最多新建 5 个词条、每 10 分钟最多编辑 20 次；管理员 / 官方账号可锁定、隐藏、删除词条并回滚到任意历史版本，操作写入审计日志。</li>
              <li>帖子详情右上角「查看词条」优先打开该帖子已关联的词条；没有关联时再按帖子标题搜索或为该梗创建词条。</li>
            </ul>
          </article>
          <article className="help-card">
            <h3>管理员：开启邀请注册与调整配额</h3>
            <ul>
              <li>进入「社区 → 管理 → 社区设置」，在「注册治理」里勾选「开放注册」、填写「邀请码」（留空表示不需要邀请码）、填写「注册人数上限」（0 表示不限）与「新用户默认配额（MB）」，点「保存设置」立即生效并写入服务端设置，优先级高于环境变量默认值。</li>
              <li>注册请求依次校验：是否开放注册 → 邀请码是否匹配 → 人数上限；新用户配额留空或 0 时沿用全局默认（STORAGE_QUOTA_BYTES）。</li>
              <li>调整单个用户配额：「社区 → 管理 → 用户管理」搜索用户 → 点「修改配额」→ 填 MB 数（留空或 0 恢复默认）→「保存配额」；列表会显示个人配额与已用空间，用户下次同步上传时按新配额校验。</li>
              <li>「内容审核」可开启「先审后发」；开启后所有账号（含管理员）发帖都会进入待审核，发布官方预设前可临时关闭或发布后批量通过；待审帖子可单条或勾选后批量通过 / 拒绝 / 删除（接口单次上限 1000 条，界面按 500 条自动分批），被隐藏帖子的申诉与所有管理操作记录在「申诉」和「审计日志」里。</li>
              <li>「用户管理」里可将账号设为「官方」或取消官方；帖子审核列表 / 卡片 / 详情可「置顶 / 取消置顶」，置顶与官方预设会优先展示在「官方预设」专区。管理操作（置顶、官方账号、设置、批量操作等）都会写入审计日志。</li>
            </ul>
          </article>
        </div>
      </section>

      <section className="settings-section help-section">
        <h5>平台差异与快捷键</h5>
        <div className="help-grid">
          <article className="help-card">
            <h3>三端差异</h3>
            <ul>
              <li>Windows 桌面端：功能完整，含托盘、全局热键、剪贴板监听、拖出、LAN 互传、自动备份、像素工坊与自定义标题栏。</li>
              <li>Android：系统分享收图、相册多选、OCR、编辑、视频转 GIF、云同步、社区、梗百科；没有像素工坊、托盘、剪贴板监听与全局热键。</li>
              <li>网页端：服务端同源托管，支持上传 / 编辑 / OCR / 像素工坊 / 云同步 / 社区 / 梗百科 / 整库 zip；IndexedDB 与桌面库隔离，复制图片与持久存储需 HTTPS 或 localhost。</li>
            </ul>
          </article>
          <article className="help-card">
            <h3>常用快捷键</h3>
            <ul className="help-keys">
              <li>
                <kbd>←</kbd> / <kbd>→</kbd> 上一张 / 下一张
              </li>
              <li>
                <kbd>↑</kbd> / <kbd>↓</kbd> 按行移动
              </li>
              <li>
                <kbd>Enter</kbd> 编辑当前表情
              </li>
              <li>
                <kbd>Space</kbd> 快速预览 / 关闭预览
              </li>
              <li>
                <kbd>Delete</kbd> 移入回收站
              </li>
              <li>
                <kbd>Ctrl</kbd>+<kbd>F</kbd> 聚焦搜索
              </li>
              <li>
                <kbd>Esc</kbd> 关闭详情 / 退出多选 / 取消选择
              </li>
            </ul>
          </article>
        </div>
      </section>

      <section className="settings-section help-section">
        <h5>常见问题</h5>
        <div className="help-faq-list">
          <details className="help-faq">
            <summary>微信电脑版收藏的表情为什么拖不进来？</summary>
            <p>微信电脑版收藏表情是私有格式，拖拽或复制都拿不到标准图片。可以截图、另存为，或用手机「保存到手机」后走 Android 收图。</p>
          </details>
          <details className="help-faq">
            <summary>为什么复制图片后动图变成静态了？</summary>
            <p>Windows 剪贴板复制图片只支持静态位图，GIF / WebP 会取首帧并提示。要保留动画请用「分享」或直接把卡片拖到微信 / QQ。</p>
          </details>
          <details className="help-faq">
            <summary>为什么有些 HEIC / 视频转 GIF 失败？</summary>
            <p>HEIC 只取第一张静态图，Live Photo 需要桌面端同批选入同名 HEIC + MOV/MP4/M4V 自动配对；视频转 GIF 依赖 Chromium 解码，HEVC/H.265、DRM 或部分 MOV 可能失败。</p>
          </details>
          <details className="help-faq">
            <summary>数据存在哪里？换电脑怎么迁移？</summary>
            <p>桌面端数据在默认数据目录（设置里可查看与打开），可用整库 zip 导出导入或云端同步迁移（角色卡也会随备份 / 云同步迁移）；文字模板、自定义贴纸与笔尖只存本机，不随备份迁移。</p>
          </details>
          <details className="help-faq">
            <summary>OCR / 相似图 / 搜索有什么边界？</summary>
            <p>OCR 内置中英离线模型，复杂排版 / 手写 / 小字有限，支持框选、旋转与自动裁背景；相似图基于本地 dHash，只找视觉近重复，不是语义搜索；搜索无错字纠正与近义词。</p>
          </details>
          <details className="help-faq">
            <summary>AI 生成报「模型不存在 / 没有权限 / 未开通」怎么办？</summary>
            <p>火山方舟的 model 要填带日期版本的 Model ID（如 doubao-seedream-5-0-flash-260915），并在方舟控制台「开通管理 → 视觉大模型」开通对应模型；第三方兼容网关则检查 Base URL、Key 与模型名。用自己的 Key 可在「设置 → AI 工坊 → 自定义 API Key」填写。</p>
          </details>
          <details className="help-faq">
            <summary>怎么切换 AI 服务商或模型？用自己的 Key 会怎样？</summary>
            <p>在 AI 工坊状态栏的服务商下拉里选（未配置的选项不可选），火山方舟下模型名会变成下拉；选择按设备记住，换设备默认跟随服务端 .env 的 AI_PROVIDER。设置 → AI 工坊 → 自定义 API Key 填自己的方舟 / 硅基流动 Key 后，用对应服务商时优先走你的 Key，状态栏会显示「自有 Key」。</p>
          </details>
          <details className="help-faq">
            <summary>「AI 配文」按钮在哪？提示未配置或配文不对怎么办？</summary>
            <p>登录云端账号后，在图库选中一张图，右侧详情栏「备注」下方就是「AI 配文」（回收站 / 未登录不显示；AI 工坊历史里未入库的图先保存进图库）。服务端默认 AI_PROVIDER=mock 时会返回固定示例文案；要真实配文需在 server/.env 配好硅基流动或火山方舟的 Key（或在设置里填自己的 Key），方舟还需在控制台开通对应的视觉理解模型（ARK_CAPTION_MODEL）。配文单独限流（默认每小时 120 次，不占生成额度）；模型名不存在 / 未开通时会直接提示上游错误，改 .env 里的配文模型名并重启后端即可。</p>
          </details>
        </div>
      </section>

      <p className="help-footer">更多细节见项目 docs 目录：功能清单、待办、DEV 与 AI 工坊说明。HappyEmoji v0.0.1。</p>
    </div>
  )
}
