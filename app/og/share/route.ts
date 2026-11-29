import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createElement as h } from "react";
import { ImageResponse } from "next/og";
import { decodeShift } from "@/lib/share";
import DefaultCard from "@/app/[lang]/opengraph-image";

// 分享链接的预览图（1200×630）：奶油底、橘色水位、标志和大字的下班时间。
// 只放数字和标志，文字交给 og:title（平台用系统字体排，19 种语言都不用内嵌）；
// 不放倒数，因为预览会被缓存。只读 s，不记录任何参数。
// 用 route.ts 而不是 .tsx：桌面导出只认 .tsx 页面，这个路由因此只在 Web 构建里。

const SIZE = { width: 1200, height: 630 };
// Manrope Bold (OFL, licence beside it): only Latin digits and the wordmark.
const fontData = readFile(join(process.cwd(), "app/og/share/Manrope-Bold.ttf"));
const CREAM = "#FFF1D8";
const PLUM = "#2B1935";
const WATER = "#F97316";
const MARK = "#F45A1E";

function mark(size: number) {
  return h(
    "svg",
    { width: size, height: size, viewBox: "0 0 1024 1024" },
    h("path", { d: "M415 793.8A298 298 0 1 1 804.5 568.9", fill: "none", stroke: MARK, strokeWidth: 110, strokeLinecap: "round" }),
    h("path", { d: "M512 347V512l61 105.7", fill: "none", stroke: PLUM, strokeWidth: 88, strokeLinecap: "round", strokeLinejoin: "round" }),
    h("circle", { cx: 664.5, cy: 776.1, r: 86, fill: MARK })
  );
}

export async function GET(request: Request) {
  const shift = decodeShift(new URL(request.url).searchParams.get("s"));
  if (!shift) return DefaultCard();

  const image = new ImageResponse(
    h(
      "div",
      {
        style: {
          width: "100%",
          height: "100%",
          display: "flex",
          position: "relative",
          backgroundColor: CREAM,
          color: PLUM,
          fontFamily: "Manrope",
        },
      },
      h("div", { style: { position: "absolute", left: 0, right: 0, bottom: 0, height: "58%", backgroundColor: WATER, display: "flex" } }),
      h(
        "div",
        { style: { position: "absolute", left: 64, top: 52, display: "flex", alignItems: "center", gap: 18 } },
        mark(72),
        h("div", { style: { display: "flex", fontSize: 46, fontWeight: 700, letterSpacing: -1 } }, "DoneAt")
      ),
      h(
        "div",
        {
          style: {
            position: "absolute",
            left: 56,
            bottom: 30,
            display: "flex",
            fontSize: 300,
            fontWeight: 700,
            letterSpacing: -12,
            lineHeight: 1,
          },
        },
        shift.end
      )
    ),
    { ...SIZE, fonts: [{ name: "Manrope", data: await fontData, weight: 700, style: "normal" }] }
  );
  // 同一个 s 永远是同一张图。
  image.headers.set("Cache-Control", "public, max-age=86400, s-maxage=31536000, immutable");
  return image;
}
