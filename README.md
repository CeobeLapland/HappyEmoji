# HappyEmoji

私人表情包库与轻制作工具。先把 Windows 桌面端做顺，再用同一套界面打包 Android。

## 文档

| 文件 | 内容 | 维护方式 |
| --- | --- | --- |
| [功能文档（MD）](docs/HappyEmoji-功能文档.md) | 可读版功能说明，含真实实现状态 | 随实现更新 |
| [功能文档（HTML）](docs/HappyEmoji-功能文档.html) | 产品行为、边界、可点击原型 | 视觉与交互基线 |
| [TECH.md](docs/TECH.md) | 技术选型、架构、数据模型、已知坑 | 随代码更新 |
| [ROADMAP.md](docs/ROADMAP.md) | 阶段任务与验收标准 | 每完成一项勾一项 |
| [HANDOFF.md](docs/HANDOFF.md) | 交接状态、代码地图、下一步 | 阶段切换时更新 |

## 现在做到哪了

- [x] 需求文档与可点击原型
- [x] 项目骨架
- [x] 图库闭环：导入、新建空白表情、浏览、详情、标签、搜索、回收站
- [x] 编辑器：裁剪、文字、导出微信规格
- [x] 像素工坊：桌面端内置 PixelsImage，静态表情可像素化、逐格编辑并保存回图库；动图可一键逐帧转 GIF，也可逐帧手绘后合成；支持像素草稿与多选批量像素化
- [x] 桌面体验：批量操作、多选图片制作 GIF、批量制作文字套图、合集、回收站清空
- [x] 整库备份与恢复：导出 zip、合并导入
- [x] Windows 安装包：NSIS，产物在 release/
- [ ] 列表虚拟滚动
- [ ] Android 壳与分享接收

## 跑起来

```bash
npm install
npm run dev
```

其他命令：

```bash
npm run typecheck   # 主进程与界面分别做类型检查
npm run build       # 构建
npm run pixel:build # 重新构建内置像素工坊（改 pixel-studio/ 后执行）
```

打包 Windows 安装包：

```bash
npm run package:win
```

产物在 `release/HappyEmoji-Setup-0.0.1.exe`。安装包未签名，Windows 可能提示 SmartScreen 警告。

## 目录

```
src/main        Electron 主进程：窗口、文件对话框、系统能力
src/preload     安全桥接，只暴露白名单接口
src/renderer    React 界面与本地数据层
pixel-studio    PixelsImage 源码拷贝（内置像素工坊，只读上游）
scripts         构建脚本（pixel:build 等）
src/shared      主进程与界面共用的类型
docs            文档
```

## 约定

- 本地优先：图片和标签只存在本机，不上传。
- 不改原图：编辑结果一律另存为新资产。
- 不自动发送：发送动作始终由用户在聊天工具里完成。
- 能用优先于炫技：每个功能都要能回答它服务「收得进、找得到、改得动、发得出」中的哪一项。
- 文档不写繁文缛节：能指导下一步就够了，边做边补。
