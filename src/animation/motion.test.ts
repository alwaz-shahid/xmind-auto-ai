import { describe, expect, it } from "vitest";
import type { MindMapDocument } from "../model";
import { DEFAULT_ANIMATION_OPTIONS, type AnimationOptions } from "./options";
import { cameraAt, compileScene, type MeasureText } from "./scene";
import { ambientShapes, chapterWipe, overshootScale } from "./motion";

const measureText: MeasureText = (text, font) => {
  const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 16);
  return text.length * size * 0.55;
};

function makeDoc(): MindMapDocument {
  return {
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    root: {
      id: "root",
      text: "Product launch",
      children: ["Alpha", "Beta"].map((title) => ({
        id: title.toLowerCase(),
        text: title,
        children: [{ id: `${title}-leaf`, text: `${title} detail`, children: [] }],
      })),
    },
  };
}

function options(overrides: Partial<AnimationOptions> = {}): AnimationOptions {
  return { ...DEFAULT_ANIMATION_OPTIONS, ...overrides };
}

describe("overshootScale", () => {
  it("starts at 0.94, overshoots slightly, and settles at 1", () => {
    expect(overshootScale(0)).toBeCloseTo(0.94, 6);
    expect(overshootScale(0.3)).toBeCloseTo(1, 6);
    expect(overshootScale(0.6)).toBeCloseTo(1, 6);
    let peak = 0;
    for (let step = 0; step <= 60; step += 1) {
      peak = Math.max(peak, overshootScale((step / 60) * 0.3));
    }
    expect(peak).toBeGreaterThan(1.01);
    expect(peak).toBeLessThanOrEqual(1.06);
  });
});

describe("ambientShapes", () => {
  it("only draws for the motion-graphics accents", () => {
    const plain = compileScene(makeDoc(), options(), { measureText });
    expect(ambientShapes(plain, 3, cameraAt(plain, 3))).toEqual([]);

    const scene = compileScene(
      makeDoc(),
      options({ presentation: "motion-graphics" }),
      { measureText },
    );
    const shapes = ambientShapes(scene, 3, cameraAt(scene, 3));
    expect(shapes).toHaveLength(3);
    for (const shape of shapes) {
      expect(shape.radius).toBeGreaterThan(0);
      expect(shape.alpha).toBeGreaterThan(0);
      expect(shape.alpha).toBeLessThanOrEqual(0.1);
      expect(Number.isFinite(shape.cx)).toBe(true);
      expect(Number.isFinite(shape.cy)).toBe(true);
    }
  });

  it("is deterministic", () => {
    const scene = compileScene(
      makeDoc(),
      options({ presentation: "motion-graphics" }),
      { measureText },
    );
    expect(ambientShapes(scene, 2.5, cameraAt(scene, 2.5))).toEqual(
      ambientShapes(scene, 2.5, cameraAt(scene, 2.5)),
    );
  });
});

describe("chapterWipe", () => {
  it("sweeps and fades only inside a chapter", () => {
    const scene = compileScene(
      makeDoc(),
      options({ presentation: "motion-graphics" }),
      { measureText },
    );
    const chapter = scene.chapters[0]!;
    const early = chapterWipe(scene, chapter.start + 0.1)!;
    const late = chapterWipe(scene, chapter.start + 0.25)!;
    expect(late.progress).toBeGreaterThan(early.progress);
    expect(late.alpha).toBeGreaterThan(0);
    expect(late.alpha).toBeLessThanOrEqual(0.07);
    expect(chapterWipe(scene, chapter.start + 1.2)).toBeNull();
    expect(chapterWipe(scene, 0.01)).toBeNull();
  });

  it("does nothing for styles without wipes", () => {
    const scene = compileScene(makeDoc(), options(), { measureText });
    expect(chapterWipe(scene, scene.chapters[0]!.start + 0.2)).toBeNull();
  });
});
