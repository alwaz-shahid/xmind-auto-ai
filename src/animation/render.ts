import { FONT_FAMILY, frameMargins } from "./options";
import {
  activeCaption,
  activeChapter,
  cameraAt,
  edgeEmphasisAt,
  emphasisAt,
  type Scene,
  type SceneEdge,
  type SceneNode,
} from "./scene";
import { relationshipLine } from "./styles";
import { ambientShapes, chapterWipe, overshootScale } from "./motion";
import {
  cameraShear,
  depthEntranceDelay,
  depthRise,
} from "./depth";
import {
  spatialDepth,
  spatialPoint,
  spatialView,
  type SpatialView,
} from "./spatial";

const TAU = Math.PI * 2;

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const smoothstep = (edge0: number, edge1: number, value: number) => {
  if (edge0 === edge1) return value < edge0 ? 0 : 1;
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

type Rgb = { r: number; g: number; b: number };

function parseColor(color: string): Rgb {
  const match = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (!match) return { r: 57, g: 118, b: 199 };
  const value = Number.parseInt(match[1]!, 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

function withAlpha(color: string, alpha: number): string {
  const { r, g, b } = parseColor(color);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

function toHex({ r, g, b }: Rgb): string {
  const channel = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
  return `#${channel(r)}${channel(g)}${channel(b)}`;
}

function mix(from: string, to: string, amount: number): string {
  const a = parseColor(from);
  const b = parseColor(to);
  return toHex({
    r: a.r + (b.r - a.r) * amount,
    g: a.g + (b.g - a.g) * amount,
    b: a.b + (b.b - a.b) * amount,
  });
}

function shade(color: string, amount: number): string {
  return amount < 0 ? mix(color, "#000000", -amount) : mix(color, "#ffffff", amount);
}

function contrastText(color: string): string {
  const { r, g, b } = parseColor(color);
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luminance > 0.62 ? "#101828" : "#ffffff";
}

function font(weight: number, size: number): string {
  return `${weight} ${size}px ${FONT_FAMILY}`;
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  fontSpec: string,
): string {
  ctx.font = fontSpec;
  if (ctx.measureText(text).width <= maxWidth) return text;
  let value = text;
  while (value.length > 1 && ctx.measureText(`${value}…`).width > maxWidth) {
    value = value.slice(0, -1);
  }
  return `${value.trimEnd()}…`;
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function traceNodeShape(
  ctx: CanvasRenderingContext2D,
  node: SceneNode,
  expand = 0,
): void {
  const w = node.w + expand * 2;
  const h = node.h + expand * 2;
  const left = -w / 2;
  const top = -h / 2;
  if (node.shape === "ellipse") {
    ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, TAU);
    return;
  }
  if (node.shape === "diamond") {
    ctx.moveTo(0, top);
    ctx.lineTo(w / 2, 0);
    ctx.lineTo(0, -top);
    ctx.lineTo(left, 0);
    ctx.closePath();
    return;
  }
  if (node.shape === "note") {
    const radius = Math.min(12, h / 2);
    const cut = Math.min(16, w / 4);
    ctx.moveTo(left + radius, top);
    ctx.lineTo(-left - cut, top);
    ctx.lineTo(-left, top + cut);
    ctx.lineTo(-left, -top - radius);
    ctx.quadraticCurveTo(-left, -top, -left - radius, -top);
    ctx.lineTo(left + radius, -top);
    ctx.quadraticCurveTo(left, -top, left, -top - radius);
    ctx.lineTo(left, top + radius);
    ctx.quadraticCurveTo(left, top, left + radius, top);
    ctx.closePath();
    return;
  }
  const radius = node.shape === "pill" ? h / 2 : Math.min(17, h / 2);
  roundedRect(ctx, left, top, w, h, radius);
}

function revealProgress(node: SceneNode, time: number): number {
  return clamp01((time - node.revealStart) / Math.max(0.001, node.revealEnd - node.revealStart));
}

function edgeProgress(edge: SceneEdge, time: number): number {
  return clamp01((time - edge.revealStart) / Math.max(0.001, edge.revealEnd - edge.revealStart));
}

function partialStroke(
  ctx: CanvasRenderingContext2D,
  edge: SceneEdge,
  progress: number,
): { x: number; y: number; angle: number } | null {
  const points = edge.points;
  if (points.length < 2 || progress <= 0) return null;
  const target = edge.totalLength * progress;
  let travelled = 0;
  let tip = points[points.length - 1]!;
  let angle = 0;
  ctx.beginPath();
  ctx.moveTo(points[0]!.x, points[0]!.y);
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index]!;
    const end = points[index + 1]!;
    const length = edge.lengths[index] ?? 0;
    if (travelled + length <= target) {
      ctx.lineTo(end.x, end.y);
      travelled += length;
      tip = end;
      angle = Math.atan2(end.y - start.y, end.x - start.x);
      continue;
    }
    const remaining = target - travelled;
    const t = length > 0 ? remaining / length : 0;
    tip = { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
    angle = Math.atan2(end.y - start.y, end.x - start.x);
    ctx.lineTo(tip.x, tip.y);
    break;
  }
  return { ...tip, angle };
}

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  size: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-size, -size * 0.5);
  ctx.lineTo(-size * 0.72, 0);
  ctx.lineTo(-size, size * 0.5);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function drawBackground(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  time: number,
): void {
  const { width, height } = scene.frame;
  const theme = scene.theme;
  const camera = cameraAt(scene, time);

  const base = ctx.createLinearGradient(0, 0, width * 0.85, height);
  base.addColorStop(0, theme.background);
  base.addColorStop(0.55, mix(theme.background, theme.backgroundAlt, 0.45));
  base.addColorStop(1, theme.backgroundAlt);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(
    width * 0.3,
    height * 0.16,
    0,
    width * 0.3,
    height * 0.16,
    Math.max(width, height) * 0.72,
  );
  glow.addColorStop(0, withAlpha(theme.accent, theme.isPaper ? 0.07 : 0.1));
  glow.addColorStop(0.55, withAlpha(theme.accent, 0.025));
  glow.addColorStop(1, withAlpha(theme.accent, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  const spacing = Math.round(Math.min(width, height) / 32);
  const offsetX = ((-camera.cx * 0.02) % spacing) - spacing;
  const offsetY = ((-camera.cy * 0.02) % spacing) - spacing;
  const radius = Math.max(0.9, spacing * 0.032);
  ctx.fillStyle = theme.grid;
  ctx.beginPath();
  for (let y = offsetY; y < height + spacing; y += spacing) {
    for (let x = offsetX; x < width + spacing; x += spacing) {
      ctx.moveTo(x + radius, y);
      ctx.arc(x, y, radius, 0, TAU);
    }
  }
  ctx.fill();

  const vignette = ctx.createRadialGradient(
    width / 2,
    height / 2,
    Math.min(width, height) * 0.34,
    width / 2,
    height / 2,
    Math.max(width, height) * 0.78,
  );
  vignette.addColorStop(0, withAlpha(theme.foreground, 0));
  vignette.addColorStop(0.62, withAlpha(theme.foreground, 0.015));
  vignette.addColorStop(1, theme.vignette);
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);
}

function drawEdge(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  edge: SceneEdge,
  time: number,
  sketch: boolean,
  emphasis: number,
): void {
  const progress = edgeProgress(edge, time);
  if (progress <= 0 || emphasis <= 0.001) return;
  const eased = easeOutCubic(progress);
  const alpha = (0.22 + 0.78 * eased) * emphasis;
  const base = ctx.globalAlpha;

  ctx.save();
  ctx.globalAlpha = base * alpha;
  ctx.strokeStyle = withAlpha(edge.color, 0.92);
  ctx.fillStyle = withAlpha(edge.color, 0.92);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = edge.width;
  if (edge.dash) {
    ctx.setLineDash(edge.dash);
  } else {
    ctx.setLineDash([]);
  }

  const tip = partialStroke(ctx, edge, eased);
  if (tip) {
    ctx.stroke();
    if (sketch) {
      ctx.save();
      ctx.translate(1.2, -1);
      ctx.globalAlpha = base * alpha * 0.4;
      ctx.lineWidth = Math.max(1, edge.width * 0.6);
      partialStroke(ctx, edge, eased);
      ctx.stroke();
      ctx.restore();
    }
    if (
      tip &&
      (edge.arrow || (scene.style.flowchartShapes && !edge.isRelationship))
    ) {
      drawArrowhead(ctx, tip.x, tip.y, tip.angle, 9, withAlpha(edge.color, 0.95));
    }
    if (tip && progress < 0.995) {
      ctx.save();
      ctx.setLineDash([]);
      ctx.shadowColor = withAlpha(edge.color, 0.7);
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, 3.1, 0, TAU);
      ctx.fillStyle = withAlpha(shade(edge.color, 0.35), 0.95);
      ctx.fill();
      ctx.restore();
    }
  } else {
    ctx.stroke();
  }
  ctx.restore();
}

function drawEdgeLabel(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  edge: SceneEdge,
  time: number,
  emphasis: number,
  visible: boolean,
): void {
  if (!edge.label || !edge.labelBox || !visible || emphasis <= 0.001) return;
  const labelAlpha = clamp01((time - edge.labelStart) / 0.35);
  if (labelAlpha <= 0) return;
  const base = ctx.globalAlpha;
  const box = edge.labelBox;

  ctx.save();
  ctx.globalAlpha = base * labelAlpha * emphasis;
  ctx.translate(box.cx, box.cy);
  ctx.shadowColor = scene.theme.shadow;
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 2;
  ctx.beginPath();
  roundedRect(
    ctx,
    -box.width / 2,
    -box.height / 2,
    box.width,
    box.height,
    box.height / 2,
  );
  ctx.fillStyle = withAlpha(scene.theme.card, 0.95);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.strokeStyle = withAlpha(edge.color, 0.35);
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = scene.theme.foreground;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(edge.label, 0, 0.5);
  ctx.restore();
}

function drawHighlight(
  ctx: CanvasRenderingContext2D,
  node: SceneNode,
  time: number,
  emphasis: number,
): void {
  const age = time - node.revealEnd;
  const intensity = 0.35 + Math.sin(age * 2.6) * 0.12;
  const base = ctx.globalAlpha;
  ctx.save();
  ctx.globalAlpha = base * emphasis;
  ctx.translate(node.x, node.y);
  ctx.beginPath();
  traceNodeShape(ctx, node, 7);
  ctx.strokeStyle = withAlpha(node.color, intensity);
  ctx.lineWidth = 2.4;
  ctx.shadowColor = withAlpha(node.color, 0.45);
  ctx.shadowBlur = 22;
  ctx.stroke();
  ctx.restore();
}

function drawNode(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  node: SceneNode,
  time: number,
): void {
  const depth =
    scene.style.depth === "cinematic" || scene.style.spatial
      ? node.depthRatio
      : 0;
  const progress = revealProgress(node, time - depthEntranceDelay(depth));
  if (progress <= 0) return;
  const eased = easeOutCubic(progress);
  const alpha = smoothstep(0, 0.55, progress);
  const base = ctx.globalAlpha;
  const theme = scene.theme;
  const emphasis = emphasisAt(scene, node.id, time);
  if (emphasis <= 0.001) return;

  ctx.save();
  ctx.globalAlpha = base * alpha * emphasis;
  ctx.translate(node.x, node.y + (1 - eased) * depthRise(depth));
  const pop =
    scene.style.motion.entrance === "overshoot"
      ? overshootScale(time - node.revealStart)
      : 0.94 + 0.06 * eased;
  ctx.scale(pop, pop);

  const gradient = ctx.createLinearGradient(0, -node.h / 2, 0, node.h / 2);
  if (node.isRoot) {
    gradient.addColorStop(0, shade(node.color, 0.08));
    gradient.addColorStop(1, shade(node.color, -0.16));
  } else {
    gradient.addColorStop(0, mix(theme.card, node.color, 0.035));
    gradient.addColorStop(1, theme.card);
  }

  ctx.beginPath();
  traceNodeShape(ctx, node);
  ctx.shadowColor = theme.shadow;
  ctx.shadowBlur = (node.isRoot ? 34 : 20) * (1 - 0.25 * depth);
  ctx.shadowOffsetY = (node.isRoot ? 12 : 7) * (1 - 0.2 * depth);
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  ctx.strokeStyle = node.isRoot
    ? withAlpha(shade(node.color, 0.3), 0.75)
    : withAlpha(node.color, 0.4);
  ctx.lineWidth = node.isRoot ? 1.6 : 1.4;
  ctx.stroke();

  if (node.isRoot) {
    ctx.beginPath();
    traceNodeShape(ctx, node, -5);
    ctx.strokeStyle = withAlpha("#ffffff", 0.16);
    ctx.lineWidth = 1;
    ctx.stroke();
  } else if (node.shape !== "diamond") {
    const barWidth = 4.5;
    const barHeight = Math.max(14, node.h - 26);
    const barX = node.side < 0 ? node.w / 2 - barWidth - 2.5 : -node.w / 2 + 2.5;
    ctx.beginPath();
    roundedRect(ctx, barX, -barHeight / 2, barWidth, barHeight, barWidth / 2);
    ctx.fillStyle = withAlpha(node.color, 0.92);
    ctx.fill();
  }

  if (node.shape === "note") {
    const cut = Math.min(16, node.w / 4);
    ctx.beginPath();
    ctx.moveTo(node.w / 2 - cut, -node.h / 2);
    ctx.lineTo(node.w / 2 - cut, -node.h / 2 + cut);
    ctx.lineTo(node.w / 2, -node.h / 2 + cut);
    ctx.strokeStyle = withAlpha(node.color, 0.28);
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  const chartSpace = node.chartRatio !== undefined ? 11 : 0;
  const textTop = -(node.lines.length * node.lineHeight) / 2 + node.lineHeight / 2;
  ctx.font = font(node.fontWeight, node.fontSize);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = node.isRoot ? contrastText(node.color) : theme.foreground;
  if (node.isRoot) {
    ctx.shadowColor = withAlpha("#000000", 0.22);
    ctx.shadowBlur = 6;
  }
  node.lines.forEach((line, index) => {
    ctx.fillText(line, 0, textTop + index * node.lineHeight - chartSpace / 2);
  });
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;

  if (node.chartRatio !== undefined) {
    const width = node.w - node.paddingX * 2;
    const barHeight = 3.6;
    const y = node.h / 2 - 11.5;
    const x = -width / 2;
    ctx.beginPath();
    roundedRect(ctx, x, y, width, barHeight, barHeight / 2);
    ctx.fillStyle = withAlpha(node.color, 0.16);
    ctx.fill();
    const ratio = clamp01(node.chartRatio);
    if (ratio > 0.005) {
      ctx.beginPath();
      roundedRect(ctx, x, y, Math.max(barHeight, width * ratio), barHeight, barHeight / 2);
      ctx.fillStyle = withAlpha(node.color, 0.9);
      ctx.fill();
    }
  }

  ctx.restore();
}

function drawBrand(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  alpha: number,
): void {
  if (!scene.brand) return;
  const { width, height } = scene.frame;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.font = font(600, 13);
  ctx.fillStyle = scene.theme.muted;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillText(scene.brand.toUpperCase(), width - height * 0.062, height * 0.055);
  ctx.restore();
}

function drawChapterHud(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  time: number,
  overlayAlpha: number,
): void {
  if (!scene.options.chapterLabels) return;
  const chapter = activeChapter(scene, time);
  if (!chapter) return;
  if (time < chapter.start || time >= chapter.end) return;
  const { width, height } = scene.frame;
  const margins = frameMargins(scene.options.aspect);
  const enter = smoothstep(chapter.start, chapter.start + 0.3, time);
  const exit = 1 - smoothstep(chapter.end - 0.14, chapter.end, time);
  const alpha = enter * exit * (1 - overlayAlpha);
  if (alpha <= 0.01) return;

  const x = margins.left * 0.82;
  const y = margins.top * 0.52;
  const titleSize = Math.round(Math.min(width, height) * 0.0245);
  const kickerSize = Math.round(titleSize * 0.5);
  const titleFont = font(700, titleSize);
  const kickerFont = font(600, kickerSize);
  const maxTextWidth = width * 0.56;

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(0, (1 - enter) * -8);

  const title = fitText(ctx, chapter.title, maxTextWidth, titleFont);
  const kicker = fitText(
    ctx,
    `${String(chapter.index + 1).padStart(2, "0")}  ·  ${chapter.subtitle.toUpperCase()}`,
    maxTextWidth,
    kickerFont,
  );
  ctx.font = titleFont;
  const titleWidth = ctx.measureText(title).width;
  ctx.font = kickerFont;
  const kickerWidth = ctx.measureText(kicker).width;
  const cardWidth = Math.max(titleWidth, kickerWidth) + titleSize * 2.5;
  const cardHeight = titleSize * 2.85;

  ctx.beginPath();
  roundedRect(ctx, x, y, cardWidth, cardHeight, 15);
  ctx.shadowColor = scene.theme.shadow;
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = withAlpha(scene.theme.card, 0.9);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.strokeStyle = withAlpha(scene.theme.cardBorder, 0.9);
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.beginPath();
  roundedRect(ctx, x + titleSize * 0.55, y + cardHeight * 0.2, 4, cardHeight * 0.6, 2);
  ctx.fillStyle = withAlpha(chapter.color, 0.95);
  ctx.fill();

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = kickerFont;
  ctx.fillStyle = withAlpha(chapter.color, 0.95);
  ctx.fillText(kicker, x + titleSize * 1.05, y + cardHeight * 0.33);
  ctx.font = titleFont;
  ctx.fillStyle = scene.theme.foreground;
  ctx.fillText(title, x + titleSize * 1.05, y + cardHeight * 0.64);

  const trackX = x + titleSize * 1.05;
  const trackY = y + cardHeight - 10;
  const trackWidth = cardWidth - titleSize * 1.6;
  const chapterProgress = clamp01(
    (time - chapter.start) / Math.max(0.001, chapter.end - chapter.start),
  );
  ctx.beginPath();
  roundedRect(ctx, trackX, trackY, trackWidth, 2.5, 1.25);
  ctx.fillStyle = withAlpha(scene.theme.foreground, 0.1);
  ctx.fill();
  ctx.beginPath();
  roundedRect(ctx, trackX, trackY, trackWidth * chapterProgress, 2.5, 1.25);
  ctx.fillStyle = withAlpha(chapter.color, 0.85);
  ctx.fill();
  ctx.restore();
}

function drawCaption(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  time: number,
  overlayAlpha: number,
): void {
  if (!scene.options.captions) return;
  const caption = activeCaption(scene, time);
  if (!caption) return;
  const { width, height } = scene.frame;
  const margins = frameMargins(scene.options.aspect);
  const enter = smoothstep(caption.start, caption.start + 0.22, time);
  const exit = 1 - smoothstep(caption.end - 0.18, caption.end, time);
  const alpha = enter * exit * (1 - overlayAlpha);
  if (alpha <= 0.01) return;

  const captionSize = Math.round(Math.min(width, height) * 0.0205);
  const maxWidth = width * 0.66;
  const text = fitText(
    ctx,
    caption.text.replace(/\s+/g, " ").trim(),
    maxWidth,
    font(500, captionSize),
  );
  ctx.font = font(500, captionSize);
  const textWidth = ctx.measureText(text).width;
  const padX = captionSize * 1.1;
  const boxWidth = textWidth + padX * 2 + captionSize * 0.8;
  const boxHeight = captionSize * 2.55;
  const x = (width - boxWidth) / 2;
  const y = height - margins.bottom * 0.5 - boxHeight / 2 + (1 - enter) * 10;

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.beginPath();
  roundedRect(ctx, x, y, boxWidth, boxHeight, boxHeight / 2);
  ctx.shadowColor = scene.theme.shadow;
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = withAlpha(scene.theme.card, 0.94);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.strokeStyle = withAlpha(caption.color, 0.3);
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(x + padX + captionSize * 0.16, y + boxHeight / 2, 3.4, 0, TAU);
  ctx.fillStyle = caption.color;
  ctx.fill();

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = scene.theme.foreground;
  ctx.fillText(text, x + padX + captionSize * 0.5, y + boxHeight / 2 + 0.5);
  ctx.restore();
}

function titleAlpha(scene: Scene, time: number): number {
  if (!scene.title) return 0;
  return (
    smoothstep(scene.title.start, scene.title.start + 0.4, time) *
    (1 - smoothstep(scene.title.end - 0.42, scene.title.end + 0.02, time))
  );
}

function closingAlpha(scene: Scene, time: number): number {
  if (!scene.closing) return 0;
  return smoothstep(scene.closing.start, scene.closing.start + 0.45, time);
}

function drawOrnament(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  time: number,
  alpha: number,
): void {
  const { width, height } = scene.frame;
  const centerX = width * 0.76;
  const centerY = height * 0.42;
  const base = Math.min(width, height);
  ctx.save();
  ctx.globalAlpha *= alpha;
  for (let index = 0; index < 3; index += 1) {
    const radius = base * (0.16 + index * 0.075) + time * 9;
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, 0, TAU);
    ctx.strokeStyle = withAlpha(scene.theme.accent, 0.09 - index * 0.022);
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(centerX, centerY, base * 0.018, 0, TAU);
  ctx.fillStyle = withAlpha(scene.theme.accent, 0.22);
  ctx.fill();
  ctx.restore();
}

function drawTitleCard(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  time: number,
  alpha: number,
): void {
  const { width, height } = scene.frame;
  const theme = scene.theme;
  const title = scene.title;
  if (!title) return;

  ctx.save();
  ctx.globalAlpha *= alpha;

  const background = ctx.createLinearGradient(0, 0, width * 0.9, height);
  background.addColorStop(0, theme.background);
  background.addColorStop(1, theme.backgroundAlt);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(
    width * 0.3,
    height * 0.2,
    0,
    width * 0.3,
    height * 0.2,
    Math.max(width, height) * 0.7,
  );
  glow.addColorStop(0, withAlpha(theme.accent, 0.14));
  glow.addColorStop(1, withAlpha(theme.accent, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);
  drawOrnament(ctx, scene, time, 1);

  const appear = easeOutCubic(clamp01((time - title.start) / 0.65));
  const drift = (1 - appear) * 22;
  const centerX = width / 2;
  const kicker = (scene.brand ?? "Mind map").toUpperCase();
  const kickerY = height * 0.36 + drift;

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = font(600, 14);
  ctx.fillStyle = withAlpha(theme.accent, 0.9);
  ctx.fillText(kicker, centerX, kickerY);

  const lineHeight = 72;
  const titleY =
    height * 0.5 - ((title.lines.length - 1) * lineHeight) / 2 + drift;
  ctx.font = font(700, 58);
  ctx.fillStyle = theme.foreground;
  title.lines.forEach((line, index) => {
    ctx.fillText(line, centerX, titleY + index * lineHeight);
  });

  const ruleWidth = 92 * easeOutCubic(clamp01((time - title.start) / 0.8));
  const ruleY = titleY + ((title.lines.length - 1) * lineHeight) / 2 + 56;
  const rule = ctx.createLinearGradient(centerX - ruleWidth / 2, 0, centerX + ruleWidth / 2, 0);
  rule.addColorStop(0, withAlpha(theme.accent, 0));
  rule.addColorStop(0.5, withAlpha(theme.accent, 0.9));
  rule.addColorStop(1, withAlpha(theme.accent, 0));
  ctx.fillStyle = rule;
  ctx.fillRect(centerX - ruleWidth / 2, ruleY, ruleWidth, 3);

  ctx.font = font(500, 17);
  ctx.fillStyle = theme.muted;
  const summary = `${scene.nodes.length} topics · ${scene.chapters.length} chapters`;
  ctx.fillText(summary, centerX, ruleY + 42);
  ctx.restore();
}

function drawClosingCard(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  time: number,
  alpha: number,
): void {
  const { width, height } = scene.frame;
  const theme = scene.theme;
  const closing = scene.closing;
  if (!closing) return;

  ctx.save();
  ctx.globalAlpha *= alpha;

  const background = ctx.createLinearGradient(0, height, width, 0);
  background.addColorStop(0, theme.backgroundAlt);
  background.addColorStop(1, theme.background);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(
    width * 0.5,
    height * 0.42,
    0,
    width * 0.5,
    height * 0.42,
    Math.max(width, height) * 0.6,
  );
  glow.addColorStop(0, withAlpha(theme.accent, 0.16));
  glow.addColorStop(1, withAlpha(theme.accent, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  const appear = easeOutCubic(clamp01((time - closing.start) / 0.7));
  const drift = (1 - appear) * 18;

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lineHeight = 68;
  const centerY =
    height * 0.48 - ((closing.lines.length - 1) * lineHeight) / 2 + drift;
  ctx.font = font(700, 54);
  ctx.fillStyle = theme.foreground;
  closing.lines.forEach((line, index) => {
    ctx.fillText(line, width / 2, centerY + index * lineHeight);
  });

  const ruleWidth = 72 * easeOutCubic(clamp01((time - closing.start - 0.15) / 0.7));
  const ruleY = centerY + ((closing.lines.length - 1) * lineHeight) / 2 + 52;
  ctx.fillStyle = withAlpha(theme.accent, 0.85);
  ctx.fillRect(width / 2 - ruleWidth / 2, ruleY, ruleWidth, 3);

  if (scene.brand) {
    ctx.font = font(600, 13);
    ctx.fillStyle = theme.muted;
    ctx.fillText(scene.brand.toUpperCase(), width / 2, height * 0.82);
  }
  ctx.restore();
}

type ProjectedNode = { x: number; y: number; scale: number };

function projectSpatialEdge(
  edge: SceneEdge,
  fromZ: number,
  toZ: number,
  view: SpatialView,
  scale: number,
): SceneEdge {
  const count = edge.points.length;
  const points = edge.points.map((point, index) => {
    const t = count > 1 ? index / (count - 1) : 0;
    const projected = spatialPoint(
      view,
      point.x,
      point.y,
      fromZ + (toZ - fromZ) * t,
    );
    return {
      x: (projected.x - view.originX) / scale,
      y: (projected.y - view.originY) / scale,
    };
  });
  const lengths: number[] = [];
  let totalLength = 0;
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index]!;
    const end = points[index + 1]!;
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    lengths.push(length);
    totalLength += length;
  }
  return { ...edge, points, lengths, totalLength };
}

function drawSpatialRailStops(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  time: number,
  projected: Map<string, ProjectedNode>,
): void {
  const byId = new Map(scene.nodes.map((node) => [node.id, node]));
  for (const edge of scene.edges) {
    if (edge.isRelationship || edge.from !== scene.rootId) continue;
    const stop = byId.get(edge.to);
    const point = projected.get(edge.to);
    if (!stop || !point) continue;
    const progress = edgeProgress(edge, time);
    if (progress <= 0.55) continue;
    const emphasis = edgeEmphasisAt(scene, edge, time);
    if (emphasis <= 0.001) continue;
    const active = emphasis >= 0.5;
    const radius = point.scale;
    ctx.save();
    ctx.translate(point.x, point.y);
    ctx.globalAlpha *= 0.4 + 0.6 * progress;
    if (active) {
      ctx.beginPath();
      ctx.arc(0, 0, 11 * radius, 0, TAU);
      ctx.fillStyle = withAlpha(stop.color, 0.18 * emphasis);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(0, 0, 8.5 * radius, 0, TAU);
    ctx.fillStyle = withAlpha(scene.theme.background, 0.95);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, 6 * radius, 0, TAU);
    ctx.fillStyle = active
      ? withAlpha(stop.color, 0.95)
      : withAlpha(scene.theme.cardBorder, 0.95);
    ctx.fill();
    ctx.restore();
  }
}

function drawSpatialEdgeLabel(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  edge: SceneEdge,
  time: number,
  emphasis: number,
  visible: boolean,
  fromZ: number,
  toZ: number,
  view: SpatialView,
): void {
  if (!edge.label || !edge.labelBox || !visible || emphasis <= 0.001) return;
  const labelAlpha = clamp01((time - edge.labelStart) / 0.35);
  if (labelAlpha <= 0) return;
  const box = edge.labelBox;
  const point = spatialPoint(view, box.cx, box.cy, (fromZ + toZ) / 2);
  const width = box.width * point.scale;
  const height = box.height * point.scale;
  if (width <= 0 || height <= 0) return;

  ctx.save();
  ctx.globalAlpha *= labelAlpha * emphasis;
  ctx.translate(point.x - view.originX, point.y - view.originY);
  ctx.shadowColor = scene.theme.shadow;
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 2;
  ctx.beginPath();
  roundedRect(ctx, -width / 2, -height / 2, width, height, height / 2);
  ctx.fillStyle = withAlpha(scene.theme.card, 0.95);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.strokeStyle = withAlpha(edge.color, 0.35);
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = scene.theme.foreground;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = font(600, Math.max(9, height * 0.46));
  ctx.fillText(edge.label, 0, 0.5);
  ctx.restore();
}

function drawSpatialMap(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  time: number,
  alpha: number,
): void {
  const view = spatialView(scene, time);
  if (!Number.isFinite(view.scale) || view.scale <= 0) return;
  const chapter = activeChapter(scene, time);
  const keepRelationshipLabels = chapter?.kind === "connections";
  const byId = new Map(scene.nodes.map((node) => [node.id, node]));
  const projected = new Map<string, ProjectedNode>();
  for (const node of scene.nodes) {
    const point = spatialPoint(
      view,
      node.x,
      node.y,
      spatialDepth(view, node.depthRatio),
    );
    projected.set(node.id, {
      x: point.x - view.originX,
      y: point.y - view.originY,
      scale: point.scale,
    });
  }
  const depthOf = (id: string): number => {
    const node = byId.get(id);
    return node ? spatialDepth(view, node.depthRatio) : 0;
  };
  const scaleOf = (id: string): number =>
    projected.get(id)?.scale ?? view.scale;

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(view.originX, view.originY);

  const drawEdgeInPerspective = (edge: SceneEdge): void => {
    const scale = (scaleOf(edge.from) + scaleOf(edge.to)) / 2;
    const projectedEdge = projectSpatialEdge(
      edge,
      depthOf(edge.from),
      depthOf(edge.to),
      view,
      scale,
    );
    ctx.save();
    ctx.scale(scale, scale);
    drawEdge(
      ctx,
      scene,
      projectedEdge,
      time,
      scene.style.sketch,
      edgeEmphasisAt(scene, edge, time),
    );
    ctx.restore();
  };
  for (const edge of scene.edges) {
    if (!edge.isRelationship) continue;
    drawEdgeInPerspective(edge);
  }
  for (const edge of scene.edges) {
    if (edge.isRelationship) continue;
    drawEdgeInPerspective(edge);
  }

  if (scene.style.rail) drawSpatialRailStops(ctx, scene, time, projected);

  if (scene.options.highlight) {
    let focus: SceneNode | undefined;
    for (const node of scene.nodes) {
      if (time < node.revealStart) continue;
      if (!focus || node.revealEnd >= focus.revealEnd) focus = node;
    }
    if (focus && time - focus.revealEnd < 12) {
      const point = projected.get(focus.id)!;
      ctx.save();
      ctx.translate(point.x, point.y);
      ctx.scale(point.scale, point.scale);
      ctx.translate(-focus.x, -focus.y);
      drawHighlight(ctx, focus, time, emphasisAt(scene, focus.id, time));
      ctx.restore();
    }
  }

  const ordered = [...scene.nodes].sort(
    (a, b) => b.depthRatio - a.depthRatio || a.y - b.y || a.x - b.x,
  );
  for (const node of ordered) {
    const point = projected.get(node.id)!;
    ctx.save();
    ctx.translate(point.x, point.y);
    ctx.scale(point.scale, point.scale);
    ctx.translate(-node.x, -node.y);
    drawNode(ctx, scene, node, time);
    ctx.restore();
  }

  for (const edge of scene.edges) {
    const emphasis = edgeEmphasisAt(scene, edge, time);
    const visible =
      emphasis >= 0.5 ||
      (Boolean(keepRelationshipLabels) && edge.isRelationship);
    drawSpatialEdgeLabel(
      ctx,
      scene,
      edge,
      time,
      emphasis,
      visible,
      depthOf(edge.from),
      depthOf(edge.to),
      view,
    );
  }

  ctx.restore();
}

function drawMap(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  time: number,
  alpha: number,
): void {
  if (alpha <= 0.001) return;
  if (scene.style.spatial) {
    drawSpatialMap(ctx, scene, time, alpha);
    return;
  }
  const camera = cameraAt(scene, time);
  const scale = scene.mapScale * camera.zoom;
  if (!Number.isFinite(scale) || scale <= 0) return;
  const sketch = scene.style.sketch;
  const chapter = activeChapter(scene, time);
  const keepRelationshipLabels = chapter?.kind === "connections";

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(scene.safeCenter.x, scene.safeCenter.y);
  ctx.scale(scale, scale);
  if (scene.style.depth === "cinematic") {
    const shear = cameraShear(scene, time);
    if (shear.x !== 0 || shear.y !== 0) {
      ctx.transform(1, shear.y, shear.x, 1, 0, 0);
    }
  }
  ctx.translate(-camera.cx, -camera.cy);

  for (const edge of scene.edges) {
    if (!edge.isRelationship) continue;
    drawEdge(
      ctx,
      scene,
      edge,
      time,
      sketch,
      edgeEmphasisAt(scene, edge, time),
    );
  }
  for (const edge of scene.edges) {
    if (edge.isRelationship) continue;
    drawEdge(
      ctx,
      scene,
      edge,
      time,
      sketch,
      edgeEmphasisAt(scene, edge, time),
    );
  }

  drawRailStops(ctx, scene, time);

  if (scene.options.highlight) {
    let focus: SceneNode | undefined;
    for (const node of scene.nodes) {
      if (time < node.revealStart) continue;
      if (!focus || node.revealEnd >= focus.revealEnd) focus = node;
    }
    if (focus && time - focus.revealEnd < 12) {
      drawHighlight(ctx, focus, time, emphasisAt(scene, focus.id, time));
    }
  }

  for (const node of scene.nodes) {
    drawNode(ctx, scene, node, time);
  }

  for (const edge of scene.edges) {
    const emphasis = edgeEmphasisAt(scene, edge, time);
    drawEdgeLabel(
      ctx,
      scene,
      edge,
      time,
      emphasis,
      emphasis >= 0.5 ||
        (Boolean(keepRelationshipLabels) && edge.isRelationship),
    );
  }
  ctx.restore();
}

function drawRailStops(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  time: number,
): void {
  if (!scene.style.rail) return;
  const vertical =
    scene.layout === "timeline" &&
    scene.options.aspect === "9:16";
  const byId = new Map(scene.nodes.map((node) => [node.id, node]));
  for (const edge of scene.edges) {
    if (edge.isRelationship || edge.from !== scene.rootId) continue;
    const stop = byId.get(edge.to);
    if (!stop) continue;
    const progress = edgeProgress(edge, time);
    if (progress <= 0.55) continue;
    const emphasis = edgeEmphasisAt(scene, edge, time);
    if (emphasis <= 0.001) continue;
    const active = emphasis >= 0.5;
    const dotX = vertical ? 0 : stop.x;
    const dotY = vertical ? stop.y : 0;
    ctx.save();
    ctx.globalAlpha *= 0.4 + 0.6 * progress;
    if (active) {
      ctx.beginPath();
      ctx.arc(dotX, dotY, 11, 0, TAU);
      ctx.fillStyle = withAlpha(stop.color, 0.18 * emphasis);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(dotX, dotY, 8.5, 0, TAU);
    ctx.fillStyle = withAlpha(scene.theme.background, 0.95);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(dotX, dotY, 6, 0, TAU);
    ctx.fillStyle = active
      ? withAlpha(stop.color, 0.95)
      : withAlpha(scene.theme.cardBorder, 0.95);
    ctx.fill();
    ctx.restore();
  }
}

function drawAmbientShapes(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  time: number,
): void {
  const shapes = ambientShapes(scene, time, cameraAt(scene, time));
  if (shapes.length === 0) return;
  ctx.save();
  for (const shape of shapes) {
    const gradient = ctx.createRadialGradient(
      shape.cx,
      shape.cy,
      0,
      shape.cx,
      shape.cy,
      shape.radius,
    );
    gradient.addColorStop(0, withAlpha(shape.color, shape.alpha));
    gradient.addColorStop(0.6, withAlpha(shape.color, shape.alpha * 0.45));
    gradient.addColorStop(1, withAlpha(shape.color, 0));
    ctx.fillStyle = gradient;
    ctx.fillRect(
      shape.cx - shape.radius,
      shape.cy - shape.radius,
      shape.radius * 2,
      shape.radius * 2,
    );
  }
  ctx.restore();
}

function drawChapterWipe(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  time: number,
  overlayAlpha: number,
): void {
  const wipe = chapterWipe(scene, time);
  if (!wipe || wipe.alpha <= 0.001 || wipe.progress <= 0.001) return;
  const { width, height } = scene.frame;
  ctx.save();
  ctx.globalAlpha *= 1 - overlayAlpha;
  ctx.fillStyle = withAlpha(wipe.color, wipe.alpha);
  ctx.fillRect(0, 0, width * wipe.progress, height);
  ctx.restore();
}

function drawKineticBeat(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  time: number,
): void {
  const beat = scene.kinetic?.beats.find(
    (item) => time >= item.start && time < item.end,
  );
  if (!beat) return;
  const fadeOut = 1 - smoothstep(beat.end - 0.12, beat.end, time);
  if (fadeOut <= 0.001) return;
  const { width } = scene.frame;
  const words = beat.lines.flatMap((line) => line.words);
  const wordCount = Math.max(1, words.length);
  const stagger = Math.min(0.9, 0.3 * (beat.end - beat.start));
  const firstLine = beat.lines[0];
  const lastLine = beat.lines[beat.lines.length - 1];

  ctx.save();
  ctx.translate(scene.frame.width / 2, scene.frame.height / 2);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const kickerAlpha =
    smoothstep(beat.start, beat.start + 0.25, time) * fadeOut;
  if (kickerAlpha > 0.01 && firstLine) {
    const kickerSize = Math.max(
      18,
      Math.min(26, Math.round(beat.fontSize * 0.22)),
    );
    ctx.globalAlpha = kickerAlpha;
    ctx.font = font(600, kickerSize);
    ctx.fillStyle = withAlpha(beat.color, 0.95);
    ctx.fillText(
      beat.kicker,
      0,
      firstLine.y - beat.lineHeight * 0.85,
    );
  }

  const wordFont = font(700, beat.fontSize);
  for (const line of beat.lines) {
    for (const word of line.words) {
      const start = beat.start + (word.order / wordCount) * stagger;
      const alpha = smoothstep(0, 0.22, time - start) * fadeOut;
      if (alpha <= 0.01) continue;
      const progress = clamp01((time - start) / 0.22);
      const rise = 12 * (1 - easeOutCubic(progress));
      ctx.globalAlpha = alpha;
      ctx.font = wordFont;
      ctx.fillStyle = scene.theme.foreground;
      ctx.fillText(word.text, word.x, line.y + rise);
    }
  }

  if (lastLine) {
    const ruleProgress = smoothstep(beat.start, beat.start + 0.4, time);
    const ruleWidth =
      Math.min(width * 0.38, 140 + wordCount * 9) * ruleProgress;
    if (ruleWidth > 1) {
      ctx.globalAlpha = 0.92 * fadeOut;
      ctx.fillStyle = beat.color;
      ctx.beginPath();
      roundedRect(
        ctx,
        -ruleWidth / 2,
        lastLine.y + beat.lineHeight / 2 + 24,
        ruleWidth,
        5,
        2.5,
      );
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawRelationshipLegend(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  time: number,
  overlayAlpha: number,
): void {
  if (!scene.edges.some((edge) => edge.isRelationship)) return;
  const chapter = activeChapter(scene, time);
  if (chapter?.kind !== "connections") return;
  const { width, height } = scene.frame;
  if (width < 640) return;
  const margins = frameMargins(scene.options.aspect);
  const entries = [
    { label: "related", ...relationshipLine("related") },
    { label: "supports", ...relationshipLine("supports") },
    { label: "depends", ...relationshipLine("depends") },
    { label: "blocks", ...relationshipLine("blocks") },
  ];
  const titleSize = Math.round(Math.min(width, height) * 0.0245);
  const rowHeight = Math.max(18, titleSize * 0.78);
  const padding = 12;
  const legendWidth = 150;
  const legendHeight = padding * 2 + entries.length * rowHeight;
  const x = margins.left * 0.82;
  const y = margins.top * 1.45;
  if (
    scene.options.captions &&
    y + legendHeight > height - margins.bottom * 0.5 - 70
  ) {
    return;
  }

  ctx.save();
  ctx.globalAlpha *= 1 - overlayAlpha;
  ctx.beginPath();
  roundedRect(ctx, x, y, legendWidth, legendHeight, 10);
  ctx.fillStyle = withAlpha(scene.theme.card, 0.9);
  ctx.fill();
  ctx.strokeStyle = withAlpha(scene.theme.cardBorder, 0.9);
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.font = font(600, 12);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";

  entries.forEach((entry, index) => {
    const rowY = y + padding + rowHeight * (index + 0.5);
    ctx.strokeStyle = withAlpha(scene.theme.foreground, 0.75);
    ctx.lineWidth = 1.6;
    ctx.setLineDash(entry.dash ?? []);
    ctx.beginPath();
    ctx.moveTo(x + padding, rowY);
    ctx.lineTo(x + padding + 26, rowY);
    ctx.stroke();
    ctx.setLineDash([]);
    if (entry.arrow) {
      drawArrowhead(
        ctx,
        x + padding + 26,
        rowY,
        0,
        6,
        withAlpha(scene.theme.foreground, 0.75),
      );
    }
    ctx.fillStyle = withAlpha(scene.theme.foreground, 0.85);
    ctx.fillText(entry.label, x + padding + 36, rowY);
  });
  ctx.restore();
}

function drawEdgeFade(ctx: CanvasRenderingContext2D, scene: Scene): void {
  const { width, height } = scene.frame;
  const fadeX = Math.min(120, Math.max(28, width * 0.045));
  const fadeY = Math.min(120, Math.max(28, height * 0.05));
  const color = scene.theme.background;

  const edges: Array<{
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    x: number;
    y: number;
    w: number;
    h: number;
  }> = [
    { x0: 0, y0: 0, x1: fadeX, y1: 0, x: 0, y: 0, w: fadeX, h: height },
    { x0: width, y0: 0, x1: width - fadeX, y1: 0, x: width - fadeX, y: 0, w: fadeX, h: height },
    { x0: 0, y0: 0, x1: 0, y1: fadeY, x: 0, y: 0, w: width, h: fadeY },
    { x0: 0, y0: height, x1: 0, y1: height - fadeY, x: 0, y: height - fadeY, w: width, h: fadeY },
  ];

  for (const edge of edges) {
    const gradient = ctx.createLinearGradient(edge.x0, edge.y0, edge.x1, edge.y1);
    gradient.addColorStop(0, withAlpha(color, 0.9));
    gradient.addColorStop(0.5, withAlpha(color, 0.42));
    gradient.addColorStop(1, withAlpha(color, 0));
    ctx.fillStyle = gradient;
    ctx.fillRect(edge.x, edge.y, edge.w, edge.h);
  }
}

export function renderSceneFrame(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  time: number,
): void {
  const clamped = Math.max(0, Math.min(scene.duration, time));
  const { width, height } = scene.frame;

  ctx.save();
  ctx.clearRect(0, 0, width, height);
  drawBackground(ctx, scene, clamped);
  drawAmbientShapes(ctx, scene, clamped);

  const mapAlpha = scene.title
    ? smoothstep(scene.title.end - 0.35, scene.title.end + 0.1, clamped)
    : smoothstep(0, 0.5, clamped);
  const overlayAlpha = Math.max(
    titleAlpha(scene, clamped),
    closingAlpha(scene, clamped),
  );
  const opening = titleAlpha(scene, clamped);
  const ending = closingAlpha(scene, clamped);

  if (scene.style.typography === "kinetic") {
    drawKineticBeat(ctx, scene, clamped);
    drawBrand(ctx, scene, 1 - overlayAlpha);
    if (opening > 0.005) drawTitleCard(ctx, scene, clamped, opening);
    if (ending > 0.005) drawClosingCard(ctx, scene, clamped, ending);
    ctx.restore();
    return;
  }

  drawMap(ctx, scene, clamped, mapAlpha);
  if (mapAlpha > 0.002) drawEdgeFade(ctx, scene);
  drawChapterWipe(ctx, scene, clamped, overlayAlpha);
  drawRelationshipLegend(ctx, scene, clamped, overlayAlpha);
  drawBrand(ctx, scene, 1 - overlayAlpha);
  drawChapterHud(ctx, scene, clamped, overlayAlpha);
  drawCaption(ctx, scene, clamped, overlayAlpha);

  if (opening > 0.005) drawTitleCard(ctx, scene, clamped, opening);
  if (ending > 0.005) drawClosingCard(ctx, scene, clamped, ending);

  ctx.restore();
}

export async function prepareAnimationFonts(): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  const specs = [font(500, 18), font(600, 18), font(700, 18), font(700, 58)];
  await Promise.all(specs.map((spec) => document.fonts.load(spec)));
  await document.fonts.ready;
}
