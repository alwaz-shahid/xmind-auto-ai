import { describe, expect, it } from "vitest";
import {
  animationFileName,
  gifFrameSize,
  planVideoFrames,
  slugify,
} from "./export";

describe("animation export helpers", () => {
  it("plans an exact frame count for any duration", () => {
    expect(planVideoFrames(10, 30)).toEqual({ count: 300, lastTime: 299 / 30 });
    expect(planVideoFrames(4, 30)).toEqual({ count: 120, lastTime: 119 / 30 });
    expect(planVideoFrames(0.02, 30).count).toBe(1);
    expect(planVideoFrames(12.34, 30).count).toBe(370);
  });

  it("creates readable file names", () => {
    expect(slugify("Product Launch! Q4 / 2026")).toBe("product-launch-q4-2026");
    expect(slugify("   ")).toBe("mind-map");
    expect(slugify("Überblick — Café")).toBe("uberblick-cafe");
    expect(animationFileName("Product launch", "mp4")).toBe(
      "mind-map-product-launch.mp4",
    );
    expect(animationFileName("", "gif")).toBe("mind-map-mind-map.gif");
  });

  it("keeps GIF frames at a sane size for every aspect", () => {
    expect(gifFrameSize("16:9")).toEqual({ width: 960, height: 540 });
    expect(gifFrameSize("1:1")).toEqual({ width: 960, height: 960 });
    expect(gifFrameSize("9:16")).toEqual({ width: 540, height: 960 });
  });
});
