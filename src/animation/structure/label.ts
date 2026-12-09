import type { Point } from "../../model";
import { FONT_FAMILY } from "../options";
import { intersects } from "./measure";
import type { Box, MeasureText } from "./types";

export type LabelSpace = {
  nodes: Box[];
  labels: Box[];
  safe?: Box;
  reserved: Box[];
};

export type LabelRequest = {
  text: string;
  points: Point[];
  lengths: number[];
  totalLength: number;
  measureText: MeasureText;
  space: LabelSpace;
  fractions?: number[];
  normalOffsets?: number[];
};

export type LabelResult = {
  box: Box | null;
  crowded: boolean;
};

export function labelSize(
  text: string,
  measureText: MeasureText,
): { width: number; height: number } {
  return {
    width: measureText(text, `600 14px ${FONT_FAMILY}`) + 18,
    height: 24,
  };
}

export function pointAtFraction(
  points: Point[],
  lengths: number[],
  totalLength: number,
  fraction: number,
): { x: number; y: number; nx: number; ny: number } {
  const first = points[0] ?? { x: 0, y: 0 };
  const last = points[points.length - 1] ?? first;
  if (points.length < 2 || totalLength <= 0.001) {
    return { x: first.x, y: first.y, nx: 0, ny: -1 };
  }
  const target = Math.max(0, Math.min(1, fraction)) * totalLength;
  let travelled = 0;
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index]!;
    const end = points[index + 1]!;
    const length = lengths[index] ?? 0;
    if (travelled + length >= target) {
      const t = length > 0 ? (target - travelled) / length : 0;
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const norm = Math.hypot(dx, dy) || 1;
      return {
        x: start.x + dx * t,
        y: start.y + dy * t,
        nx: -dy / norm,
        ny: dx / norm,
      };
    }
    travelled += length;
  }
  const previous = points[points.length - 2] ?? first;
  const dx = last.x - previous.x;
  const dy = last.y - previous.y;
  const norm = Math.hypot(dx, dy) || 1;
  return {
    x: last.x,
    y: last.y,
    nx: -dy / norm,
    ny: dx / norm,
  };
}

export function labelBoxAt(
  points: Point[],
  lengths: number[],
  totalLength: number,
  fraction: number,
  normalOffset: number,
  text: string,
  measureText: MeasureText,
): Box {
  const anchor = pointAtFraction(points, lengths, totalLength, fraction);
  const { width, height } = labelSize(text, measureText);
  const cx = anchor.x + anchor.nx * normalOffset;
  const cy = anchor.y + anchor.ny * normalOffset;
  return {
    minX: cx - width / 2,
    minY: cy - height / 2,
    maxX: cx + width / 2,
    maxY: cy + height / 2,
    width,
    height,
    cx,
    cy,
  };
}

function expand(box: Box, pad: number): Box {
  return {
    minX: box.minX - pad,
    minY: box.minY - pad,
    maxX: box.maxX + pad,
    maxY: box.maxY + pad,
    width: box.width + pad * 2,
    height: box.height + pad * 2,
    cx: box.cx,
    cy: box.cy,
  };
}

function inside(inner: Box, outer: Box): boolean {
  return (
    inner.minX >= outer.minX &&
    inner.maxX <= outer.maxX &&
    inner.minY >= outer.minY &&
    inner.maxY <= outer.maxY
  );
}

function boxGap(a: Box, b: Box): number {
  const dx = Math.max(0, a.minX - b.maxX, b.minX - a.maxX);
  const dy = Math.max(0, a.minY - b.maxY, b.minY - a.maxY);
  return Math.hypot(dx, dy);
}

function clearance(box: Box, space: LabelSpace): number {
  let value = Infinity;
  if (space.safe) {
    value = Math.min(
      value,
      box.minX - space.safe.minX,
      space.safe.maxX - box.maxX,
      box.minY - space.safe.minY,
      space.safe.maxY - box.maxY,
    );
  }
  for (const node of space.nodes) {
    value = Math.min(value, boxGap(box, expand(node, 6)));
  }
  for (const label of space.labels) {
    value = Math.min(value, boxGap(box, expand(label, 4)));
  }
  for (const reserved of space.reserved) {
    value = Math.min(value, boxGap(box, reserved));
  }
  return value;
}

export function placeLabel(request: LabelRequest): LabelResult {
  const fractions = request.fractions ?? [0.3, 0.5, 0.7];
  const offsets = request.normalOffsets ?? [-22, 0, 22];
  let best: { box: Box; clearance: number } | null = null;
  for (const fraction of fractions) {
    const anchor = pointAtFraction(
      request.points,
      request.lengths,
      request.totalLength,
      fraction,
    );
    for (const offset of offsets) {
      const { width, height } = labelSize(
        request.text,
        request.measureText,
      );
      const cx = anchor.x + anchor.nx * offset;
      const cy = anchor.y + anchor.ny * offset;
      const candidate: Box = {
        minX: cx - width / 2,
        minY: cy - height / 2,
        maxX: cx + width / 2,
        maxY: cy + height / 2,
        width,
        height,
        cx,
        cy,
      };
      if (request.space.safe && !inside(candidate, request.space.safe)) {
        continue;
      }
      if (
        request.space.nodes.some((node) =>
          intersects(candidate, expand(node, 6)),
        )
      ) {
        continue;
      }
      if (
        request.space.labels.some((label) =>
          intersects(candidate, expand(label, 4)),
        )
      ) {
        continue;
      }
      if (
        request.space.reserved.some((reserved) =>
          intersects(candidate, reserved),
        )
      ) {
        continue;
      }
      const value = clearance(candidate, request.space);
      if (!best || value > best.clearance) {
        best = { box: candidate, clearance: value };
      }
    }
  }
  return best
    ? { box: best.box, crowded: false }
    : { box: null, crowded: true };
}
