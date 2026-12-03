# 商店宣传图流水线

生成上架用的商店截图，以及发小红书用的笔记图：

- `macos/` 产出 Mac App Store 需要的 2880×1800，中英各六张。左文右图，右边舞台居中，主窗 / 迷你窗 / 小组件尺寸不同也能对齐。
- `windows/` 产出微软商店用的 3840×2160（16:9，商店接受的最大档），19 种商店语言各五张，共九十五张。版式与 macOS 同源，没有小组件那张。
- iPhone、iPad、iPhone Duo 与 Apple Watch 的商店截图不在这里：原生应用源码移出本仓库时，`ios/` 这套流程跟着一起搬走了。本目录的 `brand.mjs` 和 `chrome.mjs` 仍被它共用。
- `chrome-web-store/` 产出 Chrome 应用商店的 1280×800 截图（18 种商店语言各四张，连同该语言的
  详细说明按文件夹放好）、440×280 小宣传图、1400×560 大宣传图和 128×128 商店图标。
- `xiaohongshu/` 产出小红书笔记图 1080×1440（3:4 竖版），中文三张。
  这是信息流展示面积最大的比例；1:1 和 4:3 都会被压小或裁切。
- `promo-video/` 产出竖屏宣传视频 1080×1920、60fps，中文，约一分钟。两个版本：只有音效，和音效加合成配乐。

色板跟 DoneAt 走：奶油底 `#FFF1D8`、梅子墨 `#2B1935`、橙 `#F45A1E`。macOS 用晚间梅子渐变，iOS 用奶油底。套框跟官网 DeviceHero 一样：官方机框撑开盒子，截图铺在屏洞里，框叠在上面。不要挖空边框、裁金属圈或重画灵动岛。整机要完整露出；设备尽量铺满舞台，但不能裁掉底框。

这套东西的价值不在脚本本身，而在于它把「图是怎么来的」固定下来了：审核被拒、
换文案、发新版本要重出一轮时，不用再从头调一遍尺寸、字体和交通灯的位置。

## 跑一轮

```bash
npm run dev:desktop
```

另开一个终端：

```bash
npm run shots:macos
```

产物在 `macos/out/`，`zh-CN-01-countdown.png` 这样的命名，序号就是上传到
App Store Connect 时的顺序。

跑的过程中别在同一个仓库里执行 `npm run build`：它和 `next dev` 共用 `.next`，
会把开发服务器正在用的 chunk 覆盖掉，截出来的就是一屏 Runtime Error 而不是应用
界面——而脚本不会报错，它只管截。

`shots:macos` 是 `capture` 加 `compose` 两步。只改文案不用重截界面，单跑
`npm run shots:macos:compose` 即可。Windows 那套同理：`npm run shots:windows`，
产物在 `windows/out/`。两套共用 CDP 端口，别同时跑两个 capture。

## Windows

`windows/capture.mjs` 与 macOS 共用 `desktop-capture.mjs`，只把 platform 换成
windows：主窗带上应用自绘的最小化 / 关闭按钮（Windows 上系统标题栏是关掉的），
所以 compose 不补任何窗口装饰，圆角按 Windows 11 的 8px。五张依次是倒计时、迷你窗、
统计、班次、设置。

19 种界面语言与商品页的 19 个语言一一对应。阿拉伯语整页从右往左排；韩文要
`word-break: keep-all`，否则标题会从音节中间折开（「얼마 / 나」）；阿拉伯文、天城文
和泰文不能用负字距，会把连写拆开或让上下标挤在一起。

图是在 macOS 上截的，应用界面里的字是 SF Pro / PingFang，不是 Windows 上实际的
Segoe UI / 微软雅黑。要换成真机字体，只能在 Windows 上跑 dev server 重截 raw。

### 商品页同步（提交 API）

商品页文案和截图用 `scripts/microsoft-store-sync.mjs` 走微软的提交 API，不走网页端的
「导入列表」：

```bash
npm run msstore:plan     # 只读，打印当前提交、语言清单与将要发生的改动
npm run msstore:sync     # 新建提交、写入 19 个语言的文案、把 95 张截图打成一个 ZIP 上传
npm run msstore:commit   # 真正提交，进入预处理与认证
```

凭据放仓库之外，默认读 `~/.config/doneat/msstore.env`（`MSSTORE_TENANT_ID` /
`MSSTORE_CLIENT_ID` / `MSSTORE_CLIENT_SECRET`），与 CI 用的是同一套 Entra 应用。
文案在 `windows/listing-copy.mjs`，一个语言一段。

商品页可以脱离包体单独更新：新建的提交是上一个已发布提交的克隆，安装包原样带过来
（`fileStatus` 仍是 `Uploaded`），不必重传。

**为什么不用网页端的「导入列表」。** 那条路试通过一次单张图的导入，但整轮九十五张
始终失败，而且失败信息是空的——弹一句「出错了」，没有字段、没有原因。逐项二分之后
确认的坑有这些，全部记在这里免得再摸一遍：

- CSV 必须**不带 BOM**。Partner Center 导出的是 UTF-8 with BOM，而它自己的导入端读
  不了：刚导出、一个字没改的文件传回去也失败。
- 图片路径要写成 `<根文件夹名>/images/x.png`。只写 `images/x.png` 会被拒——尽管上传
  的就是那个根文件夹、CSV 也在里面。
- 语言必须**已经在商品页语言集里**，导入不能凭空建语言。往一个「已删除」状态的语言
  写内容，整份导入失败。
- 列名不能叫 `id`：CSV 第二列就叫 `ID`，导入处理到它时会失败。印尼语得写 `id-id`。
- 导出的截图字段里是 Partner Center 的资源 URL。原样回填会被判「您提供的值无效」——
  语言被移除又加回之后那些 URL 就失效了。留空表示保留现有图。

**API 那边也要求语言先处于「已添加」状态。** 合作伙伴中心「管理 Store 一览语言」里
标着「已删除」的语言，提交 API 的 PUT 照样返回 200，写进去的内容却被静默丢掉——3.1.9
那轮的十三个新语言就是这样从来没进过商店。先在那一页点「添加」并保存，再跑
`msstore:sync`；脚本写完会读回逐个核对，丢了哪个语言会直接报出来。

**语言代码要逐字对上安装包。** `listing-copy.mjs` 的键必须等于
`src-tauri/msstore/Package.appxmanifest` 里 `<Resource Language>` 的代码（`zh-hans`、
`zh-hant-tw`、`ko`，不是 `zh`、`zh-hant`、`ko-kr`）。对不上的会被归到「其他 Store
一览语言」，安装包那一栏的同一语言则一直显示「已删除」。`pack-msix.test.mjs` 会检查。
本地已经没有的旧语言，`msstore:sync` 会从提交里移除。

**网页端显示的不是 API 写进去的内容。** API 写过的提交，网页端「Store 一览」页面仍显示
克隆来的旧文案、新语言一片空白，但提交时商店用的是 API 那份。所以别拿网页端判断写没写
进去，也别在那里点保存——那份草稿会和 API 那份打架。

**提交失败后只能重建。** 认证前失败（`CommitFailed`）的提交 API 不许改也不许重新提交。
最常见的原因是某张 `PendingUpload` 截图的文件名在 ZIP 里找不到；脚本上传前会先核对，
遇到 `CommitFailed` 的提交 `msstore:sync` 会删掉重建。

API 其余方面没有导入那些问题，而且报错是具体的（比如 `KeywordsTotalCount must be 21 or
less`）。唯一要留意的是：**在合作伙伴中心里建出来的待处理提交，API 往往整份不可写**，
原样 PUT 回去也会 409 `InvalidState`。遇到就把它删掉，让脚本自己新建。

**标题只能在网页端选。** 提交 API 接受带 `title` 的 PUT 并返回 200，读回来却仍是主名称。
每个语言用哪个保留名，要在合作伙伴中心那个提交的商品页里，逐个语言在「产品名称」下拉框
里选（对照表在 `listing-copy.mjs` 的 `title`）。网页端动过的提交 API 往往就写不进去了，
所以顺序是：`msstore:sync` → 网页端选标题 → 网页端提交。

搜索词有个容易踩的限制：一个语言的**所有词条加起来**不超过 21 个词，不是每条 21 个。
脚本在写入前会自检。

## 两步分别做什么

**`macos/capture.mjs`** —— 截裸界面，存进 `macos/raw/`。截法在
`desktop-capture.mjs`，Windows 那套共用。

用 headless Chrome 打开 `localhost:3001`（`npm run dev:desktop` 的固定端口），
注入一份 `__TAURI_INTERNALS__` 的假实现，让 Web 版本以为自己跑在 Tauri 里：
把 `get_mini_window_settings` 报成对应平台、开机自启报成已开启、语言报成对应
locale。同时把时钟钉死在 2026-09-24（周四）14:22:08，班次设成 09:00–18:00、
月薪 12000 —— 否则每次跑出来的数字都不一样，同一套图里对不上。钉日期是为了统计页：
Store 里预置了九月的出勤和木鱼数，月份、「今天」和迷你窗上的木鱼数（64）都靠这一天
对上。统计页入口按 `desktopStats` 的译文去点，找不到按钮会直接报错，而不是截下上一屏。

窗口按 430×430 以 3 倍渲染；Mini Timer 按 248×100、5 倍渲染且背景透明（成品里放得
比 1:1 大），好让 compose 那步把它叠在渐变上。

中文标题没有空格，`text-wrap: balance` 会从词中间折开。长标题在 `COPY` 里用 `\n`
标出断点。

**`macos/compose.mjs`** —— 把裸图排成成品，存进 `macos/out/`。

1440×900 CSS 以 2 倍渲染成 2880×1800。左边是 DoneAt 字标和文案，右边是一块
固定舞台：主窗、迷你窗、小组件桌面图都在舞台正中，不按各自高度顶齐。文案在
`COPY` 表里，中英各一份。

每张图的画面有三种形态，由 `COPY` 表里的字段决定：默认是应用主窗（圆角、投影、
补画交通灯），`mini: true` 是透明底的悬浮窗，`crop: true` 是桌面截图——目前只有
小组件那张用它。

## `macos/assets/`

小组件是真机上的 SwiftUI 组件，`capture.mjs` 造不出来（它只会开无头浏览器截 Web
界面）。所以那两张桌面截图作为固定素材放在 `macos/assets/`。

要换 macOS 小组件底图，按 `widget-en.jpg` / `widget-zh-CN.jpg` 覆盖即可，重跑
`npm run shots:macos:compose` 就会用上。截图时连壁纸和 Dock 一起截——单独一块
组件浮着看不出它是「桌面上的东西」，而这正是它跟免费版的差别所在。

## 几个不能改错的地方

- **不能带 alpha 通道。** App Store Connect 直接拒收带透明通道的 PNG。compose
  会用 `sips` 走一遍 BMP 再写回 PNG，把官方机框的透明边压实。
- **一套里所有图必须同尺寸。** macOS 2880×1800；iPhone 1320×2868；iPad 2064×2752。
- **交通灯是 compose 画上去的。** 应用在 macOS 上用覆盖式标题栏，标题栏那块
  空白本来就是留给系统按钮的，浏览器截图里画不出来。补的是应用真实的样子，
  不是编出来的功能——挪动窗口圆角或阴影时，记得同步 `.lights` 的位置。
- **要 macOS 本机跑。** 图里的字体是系统的 SF Pro 和 PingFang SC，别的机器上
  渲染出来不是一回事。Chrome 装在非默认路径时用 `CHROME_BIN` 指过去。
- **iOS compose 用 Chrome `--screenshot`，不要改回 CDP `Page.captureScreenshot`。**
  主屏幕小组件那张大图走 CDP 会挂死。macOS 的 `capture.mjs` 仍用 CDP，那是另一条路。

## 不进仓库的东西

`raw/` 和 `out/` 是生成物，已在 `.gitignore` 里。排版中间页写在系统临时目录，
不落进这个文件夹。要留成品就自己归档，别提交。（`macos/assets/` 是例外。）

Chrome 的用户目录刻意建在系统临时目录而不是这里：它里面带着 Chrome 自带扩展的
JS，留在仓库里 `eslint .` 会去 lint 它们并报错——`.gitignore` 挡得住 git，挡不住
eslint。

### Chrome 临时应用副本

所有营销截图、排版检查和视频渲染的 Chrome 启动参数都需要包含
`--disable-features=MacAppCodeSignClone`。已有 `--disable-features` 时，把
`MacAppCodeSignClone` 用逗号追加到同一个参数中。系统 Chrome 默认给每个浏览器
进程创建 APFS 应用克隆，用于更新期间保持代码签名可验证；短时渲染无需这项机制。
源码说明见 [Chromium CodeSignCloneManager](https://chromium.googlesource.com/chromium/src/+/main/chrome/browser/mac/code_sign_clone_manager.mm)。

`chrome.mjs` 等待 `--screenshot` 写完图片，优先用 `SIGTERM` 结束仍在运行的进程，
等进程退出后再清理本次用户目录；五秒仍未退出时才强制终止。
部分 Chrome 版本出图后仍会继续运行，不能只等它自行退出。
也不能立即 `SIGKILL`：那会跳过 Chrome 正常退出时启动的克隆清理助手，
让 `…/X/com.google.Chrome.code_sign_clone` 逐次累积。

历史克隆位于 macOS 的开机清理目录，退出 Chrome 后重启可由系统回收。
APFS 克隆共享文件块，`du` 的总量不能直接当成独占或可释放的磁盘空间。

## iPhone 与 iPad

iOS 的截图、App Preview 和机框随原生应用源码移出了本仓库，这里不再维护。下面小红书和
竖屏宣传视频若要用 iOS 原片，用各自的 `*_RAW_DIR` 环境变量指过去。

## Chrome 应用商店

```bash
npm run shots:chrome-web-store
```

先构建扩展，再截弹窗、排版出图，不需要开 dev server。capture 用 `node:http` 把
`build/chrome-extension` 起成本地静态站，headless Chrome 打开 `popup.html`，页面加载前
注入固定时钟（2026-09-24 周四 15:42:08）和 `doneat.popup.v1` 设置。弹窗不依赖
`chrome.*`，普通网页里渲染的就是工具栏里那一屏。只改文案时单跑
`npm run shots:chrome-web-store:compose`。

商店规则决定了这套图的几处取舍：

- 截图可以按语言上传，所以 `listing-copy.mjs` 里的 18 种商店语言各一套，产物按商店语言
  分文件夹（`out/zh_CN/`、`out/pt_BR/` …），每个文件夹里还有一份可直接粘贴的
  `description.txt`。`CWS_SHOTS_LANGUAGE=ja,ko` 只重截 / 重排其中几种。
- 阿拉伯语整页从右往左：文案在右、弹窗在左。负字距只给拉丁字母；韩文只在空格处换行。
- 宣传图不分语言，官方建议少放文字：小图只有标志和品牌名，大图加一张倒计时界面。
- 图标是图案 96×96、四周 16px 透明边。扩展包里的 `src-extension/icons/128.png` 就是
  这张的副本；改了品牌图标后重跑 compose 并复制过去。
- 截图和宣传图压成不透明 PNG；图标保留透明通道。

## 小红书

小红书图文笔记的封面和轮播，统一用 **1080×1440（3:4）**。发现页双列卡片按这个比例
占满；个人主页九宫格会从正中裁成 1:1，所以标题放在画面中上部、手机截图主体落在
中间，上下各留出大约 180px 给裁切和点赞条。

素材直接读 `ios/raw/` 里的中文三张（`zh-1.png` 计时、`zh-2.png` 小组件、
`zh-3.png` 午休）。文案套 iOS 中文三张的标题，副标题按 3:4 缩了一点，好在信息流
缩略图里读完。只改文案时：

```bash
npm run shots:xiaohongshu
```

原片在别处时：

```bash
XHS_SHOTS_RAW_DIR='/path/to/ios/raw' npm run shots:xiaohongshu
```

成品在 `xiaohongshu/out/`：`zh-CN-01-timer.jpg` 起，按序号当封面和后两张轮播。
发笔记用 JPEG（质量 90，远小于 5MB）；PNG 是同尺寸的不透明底稿。三张必须同尺寸，
滑动时才不会跳。

## 竖屏宣传视频

```bash
node scripts/marketing-shots/promo-video/render.mjs
```

约一分钟出片，成品在 `promo-video/out/`：`doneat-promo-60fps.mp4` 只有音效，发布时可以在平台上另配音乐；
`doneat-promo-60fps-music.mp4` 叠了合成配乐。`--stills 3,20` 只截那几秒的 PNG，调画面时用。

画面全部在 `scene.html` 里用 HTML/SVG 重画，不用录屏：页面按时间戳 `render(t)` 画出任意一帧，
`render.mjs` 逐帧截图，拆给几个无头 Chrome 并行，再用 ffmpeg 拼接。所以成片与机器快慢无关，
每次渲染完全一致。时间轴改动只动 `scene.html` 里的 `O`（开头办公室）和 `T`（产品段）。

声音由 `audio.mjs` 现场合成，不带任何音频素材，也就没有授权问题；时间点从页面导出，
改时间轴后声音会自己对齐。木鱼声照搬 `components/MiniCountdown.tsx` 的合成方式，
下班礼花复刻 `components/Confetti.tsx` 用的 canvas-confetti 参数与物理，只是改成按帧确定地计算。
最后用 `loudnorm` 统一到约 -16 LUFS、真峰值 -1.5 dBTP。
