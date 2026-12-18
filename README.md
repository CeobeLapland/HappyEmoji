# HappyEmoji

私人表情包库与轻编辑工具。Windows 桌面端为主，同一套界面通过 Capacitor 打包 Android。

## 文档

| 文件 | 内容 | 维护方式 |
| --- | --- | --- |
| [功能清单.md](docs/功能清单.md) | 现在有哪些功能、边界与已知限制 | 功能变化时更新 |
| [待办.md](docs/待办.md) | 还要做什么、优先级与明确不做 | 完成一项移出一项 |
| [DEV.md](docs/DEV.md) | 实现细节、代码地图、踩坑与交接 | 实现变化时更新 |

## 现在做到哪了

- Windows 桌面端图库、搜索、标签/合集、回收站、编辑器、动图编辑、像素工坊、批量处理与体检、拼图/制作动图/制作套图/视频转 GIF、备份与自动备份、托盘、社区与云同步均已可用，可打 NSIS 安装包（未签名）。
- Android 支持系统分享收图、相册多选、微信/QQ 保存到手机后自动收图、搜索、编辑器、保存到相册/系统分享、双端互传、云同步与社区；没有 OCR、像素工坊与视频转 GIF，只有 debug APK。
- 本地后端 `server/`（Fastify + SQLite）提供账号、云同步与社区；尚未部署到公网。

完整清单看 [功能清单.md](docs/功能清单.md)，剩余项看 [待办.md](docs/待办.md)。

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
npm run server:dev    # 启动本地后端（server/）
npm run server:smoke  # 后端冒烟测试
```

Windows 安装包未签名，系统可能提示 SmartScreen 警告。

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
docs            功能清单、待办、开发手册
```

## 约定

- 本地优先：图片和标签只存在本机，只有显式发布的内容才进入社区。
- 不改原图：编辑结果一律另存为新资产。
- 不自动发送：发送动作始终由用户在聊天工具里完成。
- 能用优先于炫技：每个功能都要能回答它服务「收得进、找得到、改得动、发得出」中的哪一项。
- 文档不写繁文缛节：能指导下一步就够了，边做边补。
