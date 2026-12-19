// 埋点事件白名单。端点是公开的，只接受这里列出的名字——既防止任意字符串写入
// 存储，也把键的基数锁死在一个很小的集合里。
//
// 刻意只做聚合计数：不记录用户标识、不写 cookie、不存 IP 或 UA。这样 FAQ 里
// 「只收集匿名统计，不含个人信息」那句话依然成立，无需改口。

export const trackedEvents = [
  /** 通过分享链接落地（带 from=share）。 */
  "share_land",
  /** 分享落地后点了「换成我的时间」——分享转化的关键信号。 */
  "share_convert",
  /** 分享落地页选了一个下班时间、出现比较。 */
  "share_compare",
  /** 比较区按了「回传给他」或「再回一句」。 */
  "share_reply",
  /** 从回传链接进入（from=reply）。 */
  "share_reply_land",
  /** 从请假方案链接进入（from=share-plan）。 */
  "share_plan_land",
  /** 分享落地页的任一下载按钮被点击。 */
  "share_app_open",
  /** 打开分享面板。 */
  "share_open",
  /** 从预设页的 CTA 进入并开始倒计时。 */
  "preset_start",
  /** 从工时计算器把算出的时刻带进倒计时。 */
  "calculator_start",
  /** 点选工时示例，只计次数，不传入选中的时刻或休息时长。 */
  "calculator_example_apply",
  /** 工时计算器里的 DoneAt App 推荐被点击。 */
  "calculator_app_open",
  /** 在表单里自己点了开始倒计时。 */
  "countdown_start",
  /**
   * 重新打开页面时接着跑上次延长的加班倒计时（URL 不带班次）。
   *
   * 倒计时的每个起点都各有一个事件：countdown_start、preset_start、
   * calculator_start、share_land、share_reply_land 和它。六者之和才是
   * countdown_complete 的分母——只拿 countdown_start 去除会把完成率算偏。
   */
  "countdown_restore",
  /** 倒计时自然走到下班时间。 */
  "countdown_complete",
  /** 用户真正执行了一次分享、复制或图片下载。 */
  "share_action",
  // share_action 按「分享什么 × 怎么分享」拆开，与它同时计数；
  // 各项之和等于 share_action。原生分享图片在不支持文件分享时退回下载，记为下载。
  /** 图片：系统分享面板。 */
  "share_image_native",
  /** 图片：复制到剪贴板。 */
  "share_image_copy",
  /** 图片：下载保存。 */
  "share_image_download",
  /** 图片标签页下点了某个平台（微博、X 等）。 */
  "share_image_platform",
  /** 文字：系统分享面板。 */
  "share_text_native",
  /** 文字：复制到剪贴板。 */
  "share_text_copy",
  /** 文字标签页下点了某个平台。 */
  "share_text_platform",
  /** Web 首页展示了客户端下载邀请。 */
  "desktop_invite_view",
  /** 从邀请进入客户端下载页。 */
  "desktop_invite_open",
  /** 用户主动关闭客户端下载邀请。 */
  "desktop_invite_dismiss",
  /** 关掉一个广告后，展示了「客户端没有广告」的邀请。 */
  "ad_free_invite_view",
  /** 从无广告邀请进入客户端下载页。 */
  "ad_free_invite_open",
] as const;

export type TrackedEvent = (typeof trackedEvents)[number];

export function isTrackedEvent(value: string): value is TrackedEvent {
  return (trackedEvents as readonly string[]).includes(value);
}
