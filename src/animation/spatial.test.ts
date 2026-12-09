import { describe, expect, it } from "vitest";
import {
  DEFAULT_ANIMATION_OPTIONS,
  type AnimationOptions,
} from "./options";
import { compileScene, type MeasureText } from "./scene";
import {
  SPATIAL_PITCH_BASE,
  SPATIAL_PITCH_SWING,
  SPATIAL_YAW_LIMIT,
  spatialDepth,
  spatialPoint,
  spatialView,
  type SpatialView,
} from "./spatial";
import { wideDoc } from "./testing/fixtures";

const measureText: MeasureText = (text, font) => {
  const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 16);
  return text.length * size * 0.55;
};

function options(overrides: Partial<AnimationOptions> = {}): AnimationOptions {
  return { ...DEFAULT_ANIMATION_OPTIONS, presentation: "3d", ...overrides };
}

function flatView(overrides: Partial<SpatialView> = {}): SpatialView {
  return {
    yaw: 0,
    pitch: 0,
    distance: 1000,
    depthSpan: 300,
    originX: 0,
    originY: 0,
    cx: 0,
    cy: 0,
    scale: 1,
    ...overrides,
  };
}

describe("spatial camera", () => {
  it("orbits within its declared limits and stays deterministic", () => {
    const scene = compileScene(wideDoc(), options(), { measureText });
    const yaws: number[] = [];
    for (let time = 0; time <= scene.duration; time += 0.25) {
      const view = spatialView(scene, time);
      expect(Math.abs(view.yaw)).toBeLessThanOrEqual(SPATIAL_YAW_LIMIT + 1e-9);
      expect(view.pitch).toBeGreaterThanOrEqual(
        SPATIAL_PITCH_BASE - SPATIAL_PITCH_SWING - 1e-9,
      );
      expect(view.pitch).toBeLessThanOrEqual(
        SPATIAL_PITCH_BASE + SPATIAL_PITCH_SWING + 1e-9,
      );
      expect(view.distance).toBeGreaterThan(view.depthSpan);
      expect(view.scale).toBeGreaterThan(0);
      expect(spatialView(scene, time)).toEqual(view);
      yaws.push(view.yaw);
    }
    expect(Math.max(...yaws) - Math.min(...yaws)).toBeGreaterThan(
      SPATIAL_YAW_LIMIT * 0.95,
    );
  });

  it("keeps the pivot in place and pulls distant cards closer", () => {
    const view = flatView({ yaw: 0, pitch: 0, cx: 120, cy: -40 });
    const pivot = spatialPoint(view, 120, -40, 0);
    expect(pivot.x).toBeCloseTo(0, 9);
    expect(pivot.y).toBeCloseTo(0, 9);
    expect(pivot.scale).toBeCloseTo(1, 9);

    const near = spatialPoint(view, 120, -40, 0);
    const far = spatialPoint(view, 120, -40, -300);
    expect(far.scale).toBeLessThan(near.scale * 0.95);
    expect(far.x).toBeCloseTo(0, 6);
  });

  it("parallaxes depth layers as the orbit turns", () => {
    const flat = flatView();
    const turned = flatView({ yaw: SPATIAL_YAW_LIMIT });
    const shallow = spatialPoint(turned, 400, 0, 0);
    const deep = spatialPoint(turned, 400, 0, -300);
    expect(deep.scale).toBeLessThan(shallow.scale);
    expect(Math.abs(deep.x)).toBeLessThan(Math.abs(shallow.x));

    const deepFlat = spatialPoint(flat, 400, 0, -300);
    expect(Math.abs(turned.yaw)).toBeGreaterThan(0);
    expect(Math.abs(deep.x - deepFlat.x)).toBeGreaterThan(5);
  });

  it("spreads layers backwards from the root", () => {
    const scene = compileScene(wideDoc(), options(), { measureText });
    const view = spatialView(scene, 3);
    expect(spatialDepth(view, 0)).toBeCloseTo(0, 9);
    expect(spatialDepth(view, 1)).toBeCloseTo(-view.depthSpan, 9);
    expect(spatialDepth(view, 0.5)).toBeCloseTo(-view.depthSpan / 2, 9);
  });

  it("keeps framed cards inside the frame", () => {
    for (const aspect of ["16:9", "1:1", "9:16"] as const) {
      const scene = compileScene(
        wideDoc(),
        options({ aspect, durationSeconds: 8 }),
        { measureText },
      );
      const byId = new Map(scene.nodes.map((node) => [node.id, node]));
      const check = (ids: string[], time: number) => {
        const view = spatialView(scene, time);
        for (const id of ids) {
          const node = byId.get(id);
          if (!node) continue;
          const point = spatialPoint(
            view,
            node.x,
            node.y,
            spatialDepth(view, node.depthRatio),
          );
          const halfWidth = (node.w / 2) * point.scale;
          const halfHeight = (node.h / 2) * point.scale;
          expect(point.x - halfWidth).toBeGreaterThanOrEqual(-2);
          expect(point.x + halfWidth).toBeLessThanOrEqual(scene.frame.width + 2);
          expect(point.y - halfHeight).toBeGreaterThanOrEqual(-2);
          expect(point.y + halfHeight).toBeLessThanOrEqual(
            scene.frame.height + 2,
          );
        }
      };

      for (const chapter of scene.chapters) {
        const time = chapter.start + (chapter.end - chapter.start) * 0.45;
        check([...chapter.nodeIds, ...chapter.partnerIds], time);
      }
      check(
        scene.nodes.map((node) => node.id),
        scene.contentEnd - 0.01,
      );
    }
  });
});
