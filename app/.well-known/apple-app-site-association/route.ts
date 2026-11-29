import { APPLE_TEAM_ID, buildAppSiteAssociation } from "@/lib/app-site-association";

// Apple 直接抓这个地址：必须 200 + application/json，不能转址（middleware 也跳过
// /.well-known/）。route.ts 只在 Web 构建里，桌面导出不包含。
export const dynamic = "force-static";

export function GET() {
  if (!APPLE_TEAM_ID) return new Response("Not found", { status: 404 });
  return Response.json(buildAppSiteAssociation(APPLE_TEAM_ID), {
    headers: { "Cache-Control": "public, max-age=3600" },
  });
}
