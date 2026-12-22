# Fairy v1

原图来自 [Fairy 网页项目](https://github.com/yuwuweichun/fairy) 的 `src/assets/images/layer`，按编号保存于 `layer/`。保留这 8 张 PNG 方便修改。

- `fairy.mp4` 与 `fairy.gif` 是桌面预览，模拟完整的待机、倾听和说话过程。
- 应用位于 SETUP 后面。FAIRY 复用小智语音服务，首次待机后才加载动画。AI.AGENT 保留默认形象。固件只嵌入 `fairy_layers.bin`。待机时，`fairy_view.cc` 用 LVGL 组合图层。聆听和说话时，改用资源包末尾预先合成的 RGB565 背景，只缩放一个约 53 像素的中心图层，每 200 毫秒更新一次。这样可以避免语音播放期间反复旋转、缩放和混合大图层。脉动是预设动作，未读取音频振幅。桌面预览中的渐变、扫描线和发光效果在设备上做了简化。
- 原图或打包尺寸变更后，在此目录执行下面的命令，再按 [固件说明](../../firmware/README.md) 编译。使用当前资源包编译时无需安装 Node.js。

```sh
npm install --prefix /tmp/fairy-render @napi-rs/canvas@1.2.1
NODE_PATH=/tmp/fairy-render/node_modules node pack.cjs
```

仅修改 `render.cjs` 会影响桌面预览。设备动效在 [fairy_view.cc](../../firmware/main/apps/app_fairy/fairy_view.cc) 中单独调整。
