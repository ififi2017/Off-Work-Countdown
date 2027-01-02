# Web 计时器 SEO（off.rainif.com）

本仓的可索引面是 **Web 产品页**，不是品牌官网。

| 域 | 角色 |
|---|---|
| `https://doneat.app/` | 官网：品牌、下载、FAQ、隐私、关于 |
| `https://off.rainif.com/` | 网页倒计时：设起止时刻、看剩余时间与进度 |

不要把整站 301 到 `doneat.app`。两域各自保留 canonical。

## Search Console

1. 验证属性 **`off.rainif.com`**（与 `doneat.app` 分开）。
2. 只提交这一份 sitemap：

   `https://off.rainif.com/sitemap.xml`

3. **不要**提交 `https://off.rainif.com/sitemap-index.xml`。该路径不是 sitemap，现网曾返回 locale HTML。
4. `robots.txt` 已声明上述 `sitemap.xml`。AI 爬虫规则在 Cloudflare 层，不在本仓：继续封锁训练爬虫（`Google-Extended`、`GPTBot` 等），放行搜索检索爬虫（`OAI-SearchBot`、`PerplexityBot`、`Claude-SearchBot` 等）。2026-09-25 用户确认 Cloudflare 已按此设置（plans/Web/001 §7-4）；与官网同一取向。

## 能力边界（写进 title / description / 正文 / JSON-LD）

网页提供 **单次 start–end 倒计时**（`end < start` 视为跨夜）。轮班、排班等功能引导到 iPhone 或 Android 版。

- 大厅与预设页可以说「用这组时刻跑网页倒计时」。
- 提到排班时写明适用的客户端，避免让访客以为网页也能排班。
- 预设页（`/en/996` 等）走方案 A：保留索引，文案诚实，主 CTA 开始网页倒计时，次 CTA 去官网下载。

## hreflang

- **首页**：`x-default` 指向 `https://off.rainif.com/`。根路径由 middleware 按 `Accept-Language` 与语言 cookie 307 到 `/{lang}`（保留查询串，响应带 `Vary: Accept-Language, Cookie`），正是 Google 文档里「按语言自动跳转的首页」这一 `x-default` 用法。2026-09-25 前这里指向 `/en`，结果 `/` 被当作单独的英文页收录，拿走了全站最多的展示（见 [plans/Web/001](../plans/Web/001-seo-search-growth.md) §7-2）。上线 4 周后按该计划的基线复核；英文页总点击下降超过 15% 就改回 `/en`。
- **其他页**（预设页、工时计算器）：`x-default` 仍是 `/en/{path}`，因为 `/{path}` 没有对应的按语言跳转页。
- HTML 与 sitemap 共用 `webAppAlternates()`，不要各写一份。

## 页面标题

Web App 标题是「功能词 — DoneAt」：用户搜的是「下班倒數計時器」「Feierabend Countdown」这类功能词，品牌词展示量很小。按 Search Console 数据重写过的语言：en、zh-CN、zh-TW、zh-HK、de、ko、ja、vi；其余仍是「DoneAt — 功能解释」，重写前先看该语言的查询数据。`keywords` 只增不删。官网 `doneat.app` 继续品牌在前。

## 工时计算器

`/{lang}/work-hours-calculator` 只在 Web 构建中提供，19 种语言在 sitemap 中互为 alternate。与工资工具一样，计算器不继承首页的 `keywords`。标题、说明、默认输入和结果都在初始 HTML 里。两种模式共用 `lib/work-hours.ts` 的计算规则，切换模式时保留可换算的班次。

- 英文和德文先回答几点下班。结果下面列出 7 至 10 点上班、工作 8 小时、分别休息 0、30 和 60 分钟的例子。点击下班时间会填入示例，每次只计一次 `calculator_example_apply`，不记录选中的值。
- 意大利文和印尼文先算工时。意大利文默认 09:00 到 18:00，印尼文默认 08:00 到 17:00，扣除一小时不计薪休息，实际每天 8 小时。每周按相同班次乘以所选天数。其余语言沿用原来的下班时间模式。
- 「算工时」模式可以打开「每天时间不一样」，逐天设时刻和休息，合计整周工时。每天都走 `calculateHoursWorked`，`calculateWeekHours` 只做加总。这时不显示倒计时链接，输入内容不进链接和统计。
- 点击结果里的倒计时链接只带起止时间和来源（`?s=…&from=calculator`），进入计时器后计为 `calculator_start`。App 推荐卡片指向对应语言的官网首页，保留 `utm_campaign=work-hours-calculator`，点击计为 `calculator_app_open`。

上线后在 Search Console 按页面、查询、国家和设备对比完整的四周，优先看排名相近的查询。把曝光、点击率与上述站内汇总事件分开看，外链点击不能当作安装数。

## 工资换算

英文的 `/en/salary/us/hourly-to-annual` 和 `/en/salary/us/annual-to-hourly` 分别回答时薪换年薪、年薪换时薪。输入框下面的即时结果取自同一份税前收入明细。示例和换算方法在初始 HTML 中，用户输入不写入链接、搜索摘要、分享数据或统计事件。

## 下载链接

官网首页和下载页支持所有 19 种界面语言。Web 下载入口用 `officialDownloadUrlFromWeb(lang)`，保留 `?from=web`。结构化数据用不带来源的 `officialPageUrl(lang, "download")`。旧的 `/{lang}/download` 也按原语言 301 到官网。FAQ、原理、关于和隐私四个长文页同样有 19 种语言，页脚链接和旧 URL 的 301 都保留原语言；不在这 19 种里的语言标签才回退到英文或简体中文。

飞书报表单列从 Web 到达官网下载页的次数（`s:download_from_web`）。这包含预设页、工具、页脚等多个入口，不能除以桌面邀请点击数来估计到达率。两种邀请分别用自身的点击次数除以显示次数。官网外链点击按报表所列渠道统计，和下载页到达次数分开计算。

## 广告（AdSense）

- 仅正式域名的 Web 浏览器标签页加载广告。根路径、`/{lang}/mini`、`/{lang}/get`、分享落地、预览和本地环境不加载。已安装的 PWA、桌面客户端、扩展和原生 App 不加载。入口判断见 `lib/ads.ts`、`lib/installed-app.ts` 和 `components/AdSenseLoader.tsx`。
- 首页首屏在宽度至少 1024 px、高度至少 720 px 时同时请求 `homeRailLeft` 和 `homeRailRight`。两侧各宽 160 px，视口宽度达到 1280 px 时各宽 300 px，随页面滚动。关闭按钮在广告上方，关闭任一侧后两侧停显 24 小时。窗口缩小到无法容纳时移除广告，不因缩放重新请求。
- Mac 和 Windows 的下载邀请放在计时卡片下方，沿用原来的关闭记录，不阻塞两侧广告。进入可视区才计 `desktop_invite_view`，与原来的三秒延时展示口径不同。打开和关闭分别计 `desktop_invite_open` 和 `desktop_invite_dismiss`。关闭广告后，若没有桌面邀请，`AdFreeInvite` 每页最多出现一次，使用通用的「获取 App」，计 `ad_free_invite_view` 和 `ad_free_invite_open`。
- 首页首屏以下、App 展示和下载区之间的两个广告共用 `homeBelowFold`，首次滚动后接近视口才请求。预设页、工时计算器和工资工具共用 `toolsInline`。未填充的广告收起。
- 仅在宽度小于 1024 px 时为 Google 锚定条设置 `data-overlays="collapsed-bottom"`。底部控件用 `--ad-anchor-h` 避让。自动广告的其余设置和欧盟、英国、瑞士的同意消息由 AdSense 后台管理。

## llms.txt

`/llms.txt`（`app/llms.txt/route.ts`）是给 AI 搜索 / 问答引擎的 Markdown 地图，按 llmstxt.org 格式：摘要、关键事实、工具与预设页链接。预设页和工资工具页直接取自 `lib/presets.ts` 与 `features/web-tools/catalog/pages.ts`，新页面自动出现；关键事实是手写的，改功能时同步核对（尤其「网页不能排班」）。官网 `https://doneat.app/llms.txt` 与本文件互相链接。

## 抽查

```bash
curl -sSL https://off.rainif.com/en | grep -o 'hreflang="x-default" href="[^"]*"'
# 期望: href="https://off.rainif.com/"

curl -sSI -H 'Accept-Language: de' https://off.rainif.com/ | grep -iE '^(location|vary)'
# 期望: location: …/de，vary 含 Accept-Language

curl -sS https://off.rainif.com/sitemap.xml | grep -o 'hreflang="x-default" href="[^"]*"' | sort -u

curl -sSIL https://off.rainif.com/llms.txt | head
# 期望: text/plain，不要 text/html
```
