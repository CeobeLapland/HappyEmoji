# HappyEmoji

私人表情包库与轻编辑工具。Windows 桌面端为主，同一套界面通过 Capacitor 打包 Android。

## 文档

| 文件 | 内容 | 维护方式 |
| --- | --- | --- |
| [功能清单.md](docs/功能清单.md) | 现在有哪些功能、边界、明确不做与已知限制 | 功能变化时更新 |
| [待办.md](docs/待办.md) | 只放还没做的事：发布前检查、近期待办、候选池 | 完成一项移出一项 |
| [DEV.md](docs/DEV.md) | 实现细节、代码地图、部署、踩坑与交接 | 实现变化时更新 |
| [AI工坊.md](docs/AI工坊.md) | AI 表情工坊专题：实现记录、本地 ComfyUI 配置与实测、模型 / 云端路线 | AI 相关变化时更新 |

## 现在做到哪了

- Windows 桌面端图库、搜索、标签/合集、回收站、编辑器、动图编辑、像素工坊、批量处理与体检、拼图/制作动图/制作套图/视频转 GIF、备份与自动备份、托盘、社区与云同步均已可用，可打 NSIS 安装包（未签名）。
- Android 支持系统分享收图、相册多选、微信/QQ 保存到手机后自动收图、搜索、OCR 与自动标签、编辑器、视频转 GIF、保存到相册/系统分享、双端互传、云同步与社区；没有像素工坊、托盘、剪贴板监听与全局热键。提供自签名 release APK（约 18MB，arm64-v8a）与 debug 包。
- 本地后端 `server/`（Fastify + SQLite）提供账号、云同步、社区与 AI 代理（`/api/ai/*`，支持 mock / 本地 ComfyUI / OpenAI 兼容）；AI 工坊提供文生表情、参考图改图与角色卡雏形，详见 [AI工坊.md](docs/AI工坊.md)。
- 网页端由 `server/` 同源托管 `out/renderer`（`npm run web:build`）。

完整清单看 [功能清单.md](docs/功能清单.md)，剩余项看 [待办.md](docs/待办.md)，AI 工坊见 [AI工坊.md](docs/AI工坊.md)。

## 跑起来

```bash
npm install
npm run dev
```

其他命令：

```bash
npm run typecheck     # 主进程与界面类型检查
npm run build         # 构建到 out/
npm run package:win   # Windows 安装包（release/HappyEmoji-Setup-0.0.1.exe）
npm run pixel:build   # 重新构建内置像素工坊（改 pixel-studio/ 后执行）
npm run android:sync  # 构建 Web 并同步到 Android 工程
npm run android:build # 生成 debug APK
npm run android:release # 生成自签名 release APK：android/app/build/outputs/apk/release/app-release.apk
npm run server:dev    # 启动本地后端（server/）
npm run server:smoke  # 后端冒烟测试
```

Windows 安装包未签名，系统可能提示 SmartScreen 警告；Android release APK 为自签名，侧载安装需允许「未知来源」，保留好 `android/keystore/` 与 `android/keystore.properties` 才能后续覆盖升级。

## 目录

```
src/main        Electron 主进程：窗口、文件对话框、系统能力、互传服务、OCR
src/preload     安全桥接，只暴露白名单接口
src/renderer    React 界面与本地数据层
src/shared      主进程与界面共用的类型
android         Capacitor Android 工程与原生插件
server          本地后端：Fastify + node:sqlite
pixel-studio    PixelsImage 源码拷贝（内置像素工坊，只读上游）
scripts         构建脚本（pixel:build 等）
resources       OCR 离线模型等打包资源
docs            功能清单、待办、开发手册、AI 工坊专题
```

## 约定

- 本地优先：图片和标签只存在本机，只有显式发布的内容才进入社区。
- 不改原图：编辑结果一律另存为新资产。
- 不自动发送：发送动作始终由用户在聊天工具里完成。
- 能用优先于炫技：每个功能都要能回答它服务「收得进、找得到、改得动、发得出」中的哪一项。
- 文档不写繁文缛节：能指导下一步就够了，边做边补。
