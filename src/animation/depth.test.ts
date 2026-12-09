import { describe, expect, it } from "vitest";
import { DEFAULT_ANIMATION_OPTIONS, type AnimationOptions } from "./options";
import { compileScene, type MeasureText } from "./scene";
import {
  cameraShear,
  DEPTH_SHEAR_LIMIT,
  depthEntranceDelay,
  depthRise,
} from "./depth";
import { wideDoc } from "./testing/fixtures";

const measureText: MeasureText = (text, font) => {
  const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 16);
  return text.length * size * 0.55;
};

function options(overrides: Partial<AnimationOptions> = {}): AnimationOptions {
  return { ...DEFAULT_ANIMATION_OPTIONS, ...overrides };
}

function depthScene(overrides: Partial<AnimationOptions> = {}) {
  return compileScene(
    wideDoc(),
    options({ presentation: "depth", camera: "follow", ...overrides }),
    { measureText },
  );
}

describe("cinematic depth cues", () => {
  it("tilts the plane only while the camera moves", () => {
    const moving = depthScene();
    const plain = compileScene(wideDoc(), options(), { measureText });
    const still = depthScene({ camera: "static" });
    const times = [1, 2.5, 4, 6, 8];

    let strongest = 0;
    for (const time of times) {
      const shear = cameraShear(moving, time);
      strongest = Math.max(strongest, Math.abs(shear.x), Math.abs(shear.y));
      expect(Math.abs(shear.x)).toBeLessThanOrEqual(DEPTH_SHEAR_LIMIT);
      expect(Math.abs(shear.y)).toBeLessThanOrEqual(DEPTH_SHEAR_LIMIT);
      expect(cameraShear(plain, time)).toEqual({ x: 0, y: 0 });
      expect(cameraShear(still, time)).toEqual({ x: 0, y: 0 });
    }
    expect(strongest).toBeGreaterThan(0.0005);
  });

  it("is deterministic and bounded across the whole timeline", () => {
    const scene = depthScene({ durationSeconds: 12 });
    for (let index = 0; index < scene.camera.length; index += 24) {
      const sample = scene.camera[index]!;
      const first = cameraShear(scene, sample.t);
      const second = cameraShear(scene, sample.t);
      expect(second).toEqual(first);
      expect(Math.abs(first.x)).toBeLessThanOrEqual(DEPTH_SHEAR_LIMIT);
      expect(Math.abs(first.y)).toBeLessThanOrEqual(DEPTH_SHEAR_LIMIT);
    }
  });

  it("stages deeper cards later and from further back", () => {
    expect(depthEntranceDelay(0)).toBe(0);
    expect(depthEntranceDelay(0.5)).toBeCloseTo(0.04, 6);
    expect(depthEntranceDelay(1)).toBeCloseTo(0.08, 6);
    expect(depthRise(0)).toBe(13);
    expect(depthRise(1)).toBe(35);
  });
});
