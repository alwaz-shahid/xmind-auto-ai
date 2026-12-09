import { cameraAt, type Scene } from "./scene";

const DEG = Math.PI / 180;

export const SPATIAL_YAW_LIMIT = 7 * DEG;
export const SPATIAL_PITCH_BASE = 4.5 * DEG;
export const SPATIAL_PITCH_SWING = 1.8 * DEG;

const YAW_SPEED = 0.3;
const PITCH_SPEED = 0.23;
const PITCH_PHASE = 1.2;
const DEPTH_SPAN_RATIO = 0.42;
const DISTANCE_RATIO = 0.9;
const FRAMING_SCALE = 0.94;

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

export type SpatialView = {
  yaw: number;
  pitch: number;
  distance: number;
  depthSpan: number;
  originX: number;
  originY: number;
  cx: number;
  cy: number;
  scale: number;
};

export type SpatialPoint = { x: number; y: number; scale: number };

export function spatialView(scene: Scene, time: number): SpatialView {
  const t = clamp(time, 0, scene.duration);
  const camera = cameraAt(scene, t);
  const maxDim = Math.max(1, scene.mapBounds.width, scene.mapBounds.height);
  const minDim = Math.max(1, Math.min(scene.mapBounds.width, scene.mapBounds.height));
  const depthSpan = minDim * DEPTH_SPAN_RATIO;
  return {
    yaw: Math.sin(t * YAW_SPEED) * SPATIAL_YAW_LIMIT,
    pitch:
      SPATIAL_PITCH_BASE +
      Math.sin(t * PITCH_SPEED + PITCH_PHASE) * SPATIAL_PITCH_SWING,
    distance: maxDim * DISTANCE_RATIO + depthSpan,
    depthSpan,
    originX: scene.safeCenter.x,
    originY: scene.safeCenter.y,
    cx: camera.cx,
    cy: camera.cy,
    scale: scene.mapScale * camera.zoom * FRAMING_SCALE,
  };
}

export function spatialDepth(view: SpatialView, depthRatio: number): number {
  return -view.depthSpan * clamp(depthRatio, 0, 1);
}

export function spatialPoint(
  view: SpatialView,
  x: number,
  y: number,
  z: number,
): SpatialPoint {
  const dx = x - view.cx;
  const dy = y - view.cy;
  const cosYaw = Math.cos(view.yaw);
  const sinYaw = Math.sin(view.yaw);
  const dxYaw = dx * cosYaw - z * sinYaw;
  const dzYaw = dx * sinYaw + z * cosYaw;
  const cosPitch = Math.cos(view.pitch);
  const sinPitch = Math.sin(view.pitch);
  const dyPitch = dy * cosPitch - dzYaw * sinPitch;
  const dzPitch = dy * sinPitch + dzYaw * cosPitch;
  const persp = view.distance / Math.max(1, view.distance - dzPitch);
  return {
    x: view.originX + dxYaw * view.scale * persp,
    y: view.originY + dyPitch * view.scale * persp,
    scale: view.scale * persp,
  };
}
