import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APP_CLIP_BANNER } from "./app-site-association";

describe("apple-app-site-association", () => {
  const raw = readFileSync(`${process.cwd()}/public/.well-known/apple-app-site-association`, "utf8");

  it("lists only the App Clip for now, as valid JSON", () => {
    expect(JSON.parse(raw)).toEqual({
      appclips: { apps: ["3GSK5B9S3T.com.rainif.offworkcountdown.macappstore.Clip"] },
    });
  });

  it("asks for the App Clip card in the share page banner", () => {
    expect(APP_CLIP_BANNER).toBe(
      "app-id=6802803318, app-clip-bundle-id=com.rainif.offworkcountdown.macappstore.Clip, app-clip-display=card"
    );
  });
});
