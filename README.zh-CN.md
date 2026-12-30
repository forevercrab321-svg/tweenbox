# Tweenbox

**一个 HTML 文件里的动态设计工具。你拖关键帧，你的编程 agent 改同一个项目。**

![用 Tweenbox 做的三支短片](docs/hero.gif)

**[在线试用](https://forevercrab321-svg.github.io/tweenbox/tweenbox.html)**，或者**[下载 tweenbox.html](https://github.com/forevercrab321-svg/tweenbox/releases/latest/download/tweenbox.html)**，双击打开就能用。不用安装，不用注册。打开之后，页面不会向其他网站发请求。整个编辑器约 118 KB。

[English](README.md)

## 和 agent 一起做

先克隆这个仓库。这一步需要 Node 22 或更高版本。

```bash
node tweenbox.mjs serve film.json
```

Claude Code、Codex 或 Cursor 改了 `film.json`，页面会当场更新。你拖动图层或关键帧，改动会存回这个文件。

对 agent 说：

> 修改 film.json。格式看 AGENTS.md，每次改完运行 `node tweenbox.mjs check film.json`。

不用终端也行：在编辑器里点 **Copy for agent**，粘贴到任意聊天里，再把它给你的 JSON 贴回 JSON 标签页。

## 能做什么

- 按字、词、行做动画的文字；图形、SVG 路径、图片、粒子
- 几乎所有数字和颜色都能打关键帧，有缓动、弹簧、循环和抖动
- 光效图层：用显卡运行 GLSL，自带泛光，能做发光、火花、水面、成千上万的粒子和立体字
- 每支片子一段配乐，编辑器里能听，导出时写进 MP4
- 带景深的镜头、父子层、遮罩、混合模式、模糊、发光、运动模糊、重复器
- 可以拖动的时间轴，撤销，实时 JSON
- 在浏览器里导出 MP4，全程在你自己的电脑上
- 同一台电脑上，同一个项目每次画出的帧都一样
- 报错会指出具体字段，并提示正确写法

## 目前做不到

每支片子只能放一段声音，不能剪辑声音，不能放视频素材，不能导入 After Effects 工程。导出需要浏览器支持用 WebCodecs 编码 H.264，目前在 Mac 上的 Chrome、Firefox 和 WebKit（Safari 用的引擎）里测过。Chrome 最快：6 秒的 1080p 影片导出约 5 秒，WebKit 约 45 秒；Firefox 里 1 秒影片约 23 秒。Safari 的画布没有滤镜，模糊和发光换了一种画法，和 Chrome 很接近但不完全一样。声音和光效图层目前只在 Mac 上的 Chrome 里测过。光效图层需要 WebGL 2；工程里的 GLSL 代码会在你的显卡上运行，所以只打开你信任的人给的工程。文字用你电脑上的字体，换一台电脑可能画得不一样。

## 写实镜头

[real/](real/README.md) 是附加工具，用来做像夜里实拍的镜头：[Sculta](https://github.com/wrong-nebula/sculta) 用文字建道具，光线追踪程序打光，Tweenbox 影片叠在上面当字幕和片名。需要 Apple 芯片的 Mac 和几样工具；编辑器本身仍然什么都不用装。

## 开发

没有依赖，需要 Node 22 或更新版本。

```bash
npm test
npm run build
```

MIT 许可证。与 Adobe 无关。After Effects 是 Adobe 的商标。
