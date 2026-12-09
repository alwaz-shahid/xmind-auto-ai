import { activeChapter, type Scene } from "./scene";

const TAU = Math.PI * 2;
const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));
const smoothstep = (edge0: number, edge1: number, value: number) => {
  if (edge0 === edge1) return value < edge0 ? 0 : 1;
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

export type AmbientShape = {
  cx: number;
  cy: number;
  radius: number;
  color: string;
  alpha: number;
};

type Camera = { cx: number; cy: number; zoom: number };

function parallax(scene: Scene, camera: Camera): { x: number; y: number } {
  const factor = scene.style.depth === "cinematic" ? 0.05 : 0.03;
  const limit = scene.style.depth === "cinematic" ? 56 : 40;
  return {
    x: clamp(
      (camera.cx - scene.mapCenter.x) * scene.mapScale * factor,
      -limit,
      limit,
    ),
    y: clamp(
      (camera.cy - scene.mapCenter.y) * scene.mapScale * factor,
      -limit,
      limit,
    ),
  };
}

export function ambientShapes(
  scene: Scene,
  time: number,
  camera: Camera,
): AmbientShape[] {
  if (scene.style.motion.accents !== "shapes") return [];
  const { width, height } = scene.frame;
  const base = Math.min(width, height);
  const chapter = activeChapter(scene, time);
  const root = scene.nodes.find((node) => node.isRoot);
  const colors = [
    chapter?.color ?? scene.theme.accent,
    scene.theme.accent,
    root?.color ?? scene.theme.accent,
  ];
  const specs = [
    { fx: 0.16, fy: 0.22, radius: 0.22, phase: 0, alpha: 0.1 },
    { fx: 0.86, fy: 0.3, radius: 0.16, phase: 2.1, alpha: 0.08 },
    { fx: 0.72, fy: 0.84, radius: 0.12, phase: 4.2, alpha: 0.06 },
  ];
  const drift = 0.02;
  const shift = parallax(scene, camera);
  return specs.map((spec, index) => ({
    cx:
      width * spec.fx +
      Math.sin((time * TAU) / 19 + spec.phase) * base * drift +
      shift.x,
    cy:
      height * spec.fy +
      Math.cos((time * TAU) / 13 + spec.phase) * base * drift +
      shift.y,
    radius: base * spec.radius,
    color: colors[index]!,
    alpha: spec.alpha,
  }));
}

export type ChapterWipe = {
  color: string;
  progress: number;
  alpha: number;
};

export function chapterWipe(scene: Scene, time: number): ChapterWipe | null {
  if (!scene.style.motion.wipes) return null;
  if (time < scene.contentStart || time >= scene.contentEnd) return null;
  const chapter = scene.chapters.find(
    (item) => time >= item.start && time < item.end,
  );
  if (!chapter) return null;
  const elapsed = time - chapter.start;
  if (elapsed < 0 || elapsed > 0.8) return null;
  return {
    color: chapter.color,
    progress: smoothstep(0, 0.35, elapsed),
    alpha: 0.07 * (1 - smoothstep(0.35, 0.8, elapsed)),
  };
}

export function overshootScale(elapsed: number): number {
  const p = clamp(elapsed / 0.3, 0, 1);
  return (
    1 -
    0.06 * (1 - easeOutCubic(p)) +
    0.1 * Math.sin(Math.PI * Math.min(1, p / 0.85)) * (1 - p)
  );
}
