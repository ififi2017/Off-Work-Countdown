import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const target = process.argv[2];
const webRouteManifests = [
  ".next/server/app/ads.txt/route_client-reference-manifest.js",
  ".next/server/app/robots.txt/route_client-reference-manifest.js",
  ".next/server/app/manifest.json/route_client-reference-manifest.js",
  ".next/server/app/api/e/route_client-reference-manifest.js",
  ".next/server/app/api/e/stats/route_client-reference-manifest.js",
];

function fail(message) {
  console.error(message);
  process.exit(1);
}

function filesUnder(root) {
  if (!existsSync(root)) return [];
  const files = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) files.push(...filesUnder(path));
    else files.push(path);
  }
  return files;
}

if (target === "web" || target === "desktop") {
  const noticeRoot = target === "web" ? "public/licenses" : "out/licenses";
  for (const name of ["LICENSE", "LICENSES/MIT-legacy.txt", "LICENSING.md", "ASSETS.md", "TRADEMARKS.md", "SOURCE.md", "CONTRIBUTING.md"]) {
    const file = join(noticeRoot, name);
    if (!existsSync(file) || readFileSync(file, "utf8") !== readFileSync(name, "utf8")) {
      fail(`Missing or stale packaged license notice: ${file}`);
    }
  }
  const sourceNotice = join(noticeRoot, "source.txt");
  if (!existsSync(sourceNotice) || !/\/tree\/[0-9a-f]{40}/.test(readFileSync(sourceNotice, "utf8"))) {
    fail(`Missing source revision: ${sourceNotice}`);
  }
}

if (target === "web") {
  const missing = webRouteManifests.filter((path) => !existsSync(path));
  if (missing.length > 0) {
    fail(`Web route manifests are missing:\n${missing.join("\n")}`);
  }
  // Every visitor's Service Worker downloads its precache list on install; the
  // lazy showcase images and the Desktop-only holiday calendars stay out of it.
  const serviceWorker = existsSync("public/sw.js") ? readFileSync("public/sw.js", "utf8") : "";
  if (!serviceWorker) fail("Web build is missing public/sw.js.");
  for (const dir of ["showcase", "holidays"]) {
    if (serviceWorker.includes(`'url':'/${dir}/`)) fail(`Web Service Worker precaches public/${dir}.`);
  }
  console.log("Web Route Handler manifests use deployable route.ts output names.");
} else if (target === "desktop") {
  const leaked = webRouteManifests.filter((path) => existsSync(path));
  if (leaked.length > 0) {
    fail(`Web-only routes leaked into the desktop build:\n${leaked.join("\n")}`);
  }
  for (const path of ["out/en.html", "out/en/mini.html"]) {
    if (!existsSync(path)) fail(`Desktop export is missing ${path}.`);
  }
  if (existsSync("out/showcase")) {
    fail("Web-only App showcase images leaked into the desktop export: out/showcase");
  }
  // The share landing's store redirect (`/{lang}/get`) is Web-only.
  const getLeaks = filesUnder("out").filter((path) => /(?:^|[\\/])get(?:\.html|[\\/])/.test(path));
  if (getLeaks.length) {
    fail(`Web store redirect leaked into Desktop export:\n${getLeaks.join("\n")}`);
  }
  // Salary tools are Web-only even when draft previews are enabled.
  const salaryLeaks = filesUnder("out").filter((path) =>
    /(?:^|[\\/])(?:salary|tools)(?:[\\/.]|$)/.test(path)
  );
  if (salaryLeaks.length) {
    fail(`Web salary routes leaked into Desktop export:\n${salaryLeaks.join("\n")}`);
  }
  const adLeaks = filesUnder("out/_next/static").filter(
    (path) => path.endsWith(".js") && /adsbygoogle|googlesyndication\.com|ca-pub-9912554861143289/.test(readFileSync(path, "utf8"))
  );
  if (adLeaks.length) {
    fail(`AdSense leaked into Desktop export:\n${adLeaks.join("\n")}`);
  }
  // Link previews (`/{lang}/shared`, `/og/share`) and the Smart App Banner are Web-only.
  const previewLeaks = filesUnder("out").filter((path) => /(?:^|[\\/])(?:shared\.html|share\.html|og[\\/])/.test(path));
  if (previewLeaks.length) {
    fail(`Web link previews leaked into Desktop export:\n${previewLeaks.join("\n")}`);
  }
  if (existsSync("out/.well-known")) {
    fail("The Web site association file leaked into the Desktop export: out/.well-known");
  }
  if (readFileSync("out/en.html", "utf8").includes("apple-itunes-app")) {
    fail("The Smart App Banner leaked into the Desktop export.");
  }
  const shareLeaks = filesUnder("out/_next/static").filter(
    (path) => path.endsWith(".js") && /shareReplyAgain|--sl-on-fg/.test(readFileSync(path, "utf8"))
  );
  if (shareLeaks.length) {
    fail(`Web share landing leaked into Desktop export:\n${shareLeaks.join("\n")}`);
  }
  console.log("Desktop export excludes Web handlers and AdSense and includes main/mini pages.");
} else {
  fail("Usage: node scripts/check-build-output.mjs <web|desktop>");
}
