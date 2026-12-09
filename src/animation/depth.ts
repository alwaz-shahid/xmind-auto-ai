import { cameraAt, type Scene } from "./scene";

export const DEPTH_SHEAR_LIMIT = 0.018;

const WINDOW = 0.12;
const SHEAR_PER_WORLD_PIXEL = 0.000018;

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

export type CameraShear = { x: number; y: number };

export function cameraShear(scene: Scene, time: number): CameraShear {
  if (scene.style.depth !== "cinematic") return { x: 0, y: 0 };
  if (scene.options.camera === "static") return { x: 0, y: 0 };
  const from = Math.max(0, time - WINDOW);
  const to = Math.min(scene.duration, time + WINDOW);
  if (to - from < 1 / 240) return { x: 0, y: 0 };
  const before = cameraAt(scene, from);
  const after = cameraAt(scene, to);
  const vx = (after.cx - before.cx) / (to - from);
  const vy = (after.cy - before.cy) / (to - from);
  return {
    x: clamp(
      -vy * SHEAR_PER_WORLD_PIXEL,
      -DEPTH_SHEAR_LIMIT,
      DEPTH_SHEAR_LIMIT,
    ),
    y: clamp(
      vx * SHEAR_PER_WORLD_PIXEL,
      -DEPTH_SHEAR_LIMIT,
      DEPTH_SHEAR_LIMIT,
    ),
  };
}

export function depthEntranceDelay(depthRatio: number): number {
  return 0.08 * clamp(depthRatio, 0, 1);
}

export function depthRise(depthRatio: number): number {
  return 13 + 22 * clamp(depthRatio, 0, 1);
}
