# Stack-chan Live Chat

让 Stack-chan 回答 B 站和抖音直播间的弹幕，欢迎新观众，收到礼物时用表情和动作回应。

这是基于 [M5Stack StackChan](https://github.com/m5stack/StackChan) 的社区项目。Chrome 扩展读取直播间网页上的新消息，电脑用 Piper 把选中的文字合成为普通话，经 USB 发送给机器人。机器人使用已配置的小智服务生成回答。直播推流仍由直播姬、直播伴侣等工具负责。

[使用指南](live-chat/README.md) · [固件编译](firmware/README.md) · [FAIRY 动画](preview/fairy/README.md) · [上游项目说明](UPSTREAM.md)

![弹幕助手界面示例，展示当前回答和排队的弹幕](preview/live-chat/terminal.png)

## Windows 快速开始

准备 Git、带 Python Launcher 的 **Python 3.12 x64**、Chrome 和一根 USB 数据线。已刷入本项目弹幕固件的设备可以直接沿用。

在 PowerShell 中运行以下命令，后续也可以双击 `live-chat\start.bat`。

```powershell
git clone https://github.com/yuwuweichun/stack-chan-live-chat.git
cd stack-chan-live-chat
.\live-chat\start.bat
```

1. 等待终端显示「本地语音服务已就绪」，保持终端打开。首次运行会创建虚拟环境并下载依赖和约 61 MiB 的中文模型。
2. 打开 Chrome 的 `chrome://extensions`，启用开发者模式，点「加载已解压的扩展程序」，选择 `live-chat/extension`。
3. 连接已启用 `STACKCHAN_LIVE_CHAT` 的机器人，让它进入 **AI.AGENT** 或 **FAIRY** 并联网待机。原厂固件需要先按[固件说明](firmware/README.md)重新编译和刷写。
4. 在普通网页点击扩展图标，连接机器人，用「发送测试」试问一句。确认机器人回答后，再到直播间网页点击扩展图标，保持网页与控制页开启。

**公开直播前建议先关闭自动转发，手动筛选弹幕。** 本地合成的语音会传给机器人配置的 AI 服务，内容可能包括昵称。请使用不含私人资料的直播专用智能体。扩展依赖网页布局，礼物识别仅用于互动。详细限制、Linux 启动方法和故障排查见[弹幕助手说明](live-chat/README.md)。

## 开发与验证

- [live-chat/](live-chat/) 包含 Chrome 扩展、语音服务、启动脚本和测试。修改扩展后在扩展管理页重新加载，再刷新直播间。
- [firmware/](firmware/) 包含 ESP32-S3 固件、小智补丁和 USB 通信逻辑。弹幕入口默认关闭。
- [preview/](preview/) 包含界面示例、FAIRY 图层和固件编译需要的资源包。
- [GitHub Actions](https://github.com/yuwuweichun/stack-chan-live-chat/actions/workflows/live-chat.yml) 在 Windows 和 Linux 上测试弹幕解析、中文语音合成及 Opus 分帧。真实 USB、摄像头和平台开播需要在设备上验证。

## 来源与许可

保留 M5Stack 上游提交历史、原作者署名和各组件许可。固件见 [MIT 许可](firmware/LICENSE)，[遥控器](remote/code/LICENSE)、[服务端](server/LICENSE)及第三方组件分别遵循各自许可。FAIRY 图层来源见[资源说明](preview/fairy/README.md)。语音模型和运行依赖在本机下载，使用或分发时请核对各自许可。
