import type { MapRelationship, Point } from "../../model";
import {
  timelineVertical,
  type AnimationOptions,
  type LayoutKind,
} from "../options";
import type { StyleFlags } from "../styles";
import { intersects } from "./measure";
import { labelBoxAt, placeLabel } from "./label";
import type { LabelSpace, LabelResult } from "./label";
import type {
  Box,
  MeasureText,
  PlacedNode,
  RelationshipType,
  RoutedEdge,
  TreeIndex,
} from "./types";

export type RouteInput = {
  layout: LayoutKind;
  nodes: PlacedNode[];
  index: TreeIndex;
  relationships: MapRelationship[];
  options: AnimationOptions;
  style: StyleFlags;
  measureText: MeasureText;
  space: LabelSpace;
};

export type TreeRouteResult = {
  edges: RoutedEdge[];
  treeLabelCrowded: boolean;
};

export type RelationshipRouteResult = {
  edges: RoutedEdge[];
  unresolvedLabels: number;
  routeBlocked: boolean;
};

export type RouteCandidate = {
  points: Point[];
  bends: number;
};

function expandBox(box: Box, pad: number): Box {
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

export class BoxGrid {
  readonly boxes: Box[];
  private readonly cellSize = 64;
  private readonly cells = new Map<string, number[]>();

  constructor(boxes: Box[]) {
    this.boxes = boxes;
    boxes.forEach((box, index) => {
      const minX = Math.floor(box.minX / this.cellSize);
      const minY = Math.floor(box.minY / this.cellSize);
      const maxX = Math.floor(box.maxX / this.cellSize);
      const maxY = Math.floor(box.maxY / this.cellSize);
      for (let x = minX; x <= maxX; x += 1) {
        for (let y = minY; y <= maxY; y += 1) {
          const key = `${x}:${y}`;
          const bucket = this.cells.get(key);
          if (bucket) bucket.push(index);
          else this.cells.set(key, [index]);
        }
      }
    });
  }

  at(x: number, y: number): number[] {
    const key = `${Math.floor(x / this.cellSize)}:${Math.floor(y / this.cellSize)}`;
    return this.cells.get(key) ?? [];
  }
}

export function countCardHits(
  points: Point[],
  grid: BoxGrid,
  start: Point,
  end: Point,
  ignore: Set<number>,
): number {
  let hits = 0;
  for (const point of points) {
    if (Math.hypot(point.x - start.x, point.y - start.y) < 8) continue;
    if (Math.hypot(point.x - end.x, point.y - end.y) < 8) continue;
    for (const index of grid.at(point.x, point.y)) {
      if (ignore.has(index)) continue;
      const box = grid.boxes[index]!;
      if (
        point.x >= box.minX &&
        point.x <= box.maxX &&
        point.y >= box.minY &&
        point.y <= box.maxY
      ) {
        hits += 1;
        break;
      }
    }
  }
  return hits;
}

export function roundedOrthogonal(
  corners: Point[],
  radius = 12,
): Point[] {
  if (corners.length < 3) return corners;
  const points: Point[] = [corners[0]!];
  for (let index = 1; index < corners.length - 1; index += 1) {
    const previous = corners[index - 1]!;
    const corner = corners[index]!;
    const next = corners[index + 1]!;
    const inLength = Math.hypot(corner.x - previous.x, corner.y - previous.y);
    const outLength = Math.hypot(next.x - corner.x, next.y - corner.y);
    if (inLength < 0.001 || outLength < 0.001) {
      points.push(corner);
      continue;
    }
    const r = Math.min(radius, inLength / 2, outLength / 2);
    const before = {
      x: corner.x + ((previous.x - corner.x) * r) / inLength,
      y: corner.y + ((previous.y - corner.y) * r) / inLength,
    };
    const after = {
      x: corner.x + ((next.x - corner.x) * r) / outLength,
      y: corner.y + ((next.y - corner.y) * r) / outLength,
    };
    points.push(before);
    for (let step = 1; step < 6; step += 1) {
      const t = step / 6;
      const inv = 1 - t;
      points.push({
        x:
          inv * inv * before.x +
          2 * inv * t * corner.x +
          t * t * after.x,
        y:
          inv * inv * before.y +
          2 * inv * t * corner.y +
          t * t * after.y,
      });
    }
    points.push(after);
  }
  points.push(corners[corners.length - 1]!);
  return points;
}

function cubicRoute(
  start: Point,
  end: Point,
  normalX: number,
  normalY: number,
  steps: number,
): Point[] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const c1 = {
    x: start.x + dx * 0.33 + normalX,
    y: start.y + dy * 0.33 + normalY,
  };
  const c2 = {
    x: start.x + dx * 0.67 + normalX,
    y: start.y + dy * 0.67 + normalY,
  };
  const points: Point[] = [];
  for (let index = 0; index <= steps; index += 1) {
    const t = index / steps;
    const inv = 1 - t;
    points.push({
      x:
        inv ** 3 * start.x +
        3 * inv ** 2 * t * c1.x +
        3 * inv * t ** 2 * c2.x +
        t ** 3 * end.x,
      y:
        inv ** 3 * start.y +
        3 * inv ** 2 * t * c1.y +
        3 * inv * t ** 2 * c2.y +
        t ** 3 * end.y,
    });
  }
  return points;
}

export function relationshipCandidates(
  start: Point,
  end: Point,
): RouteCandidate[] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const distance = Math.max(1, Math.hypot(dx, dy));
  const nx = -dy / distance;
  const ny = dx / distance;
  const curves: RouteCandidate[] = [-0.32, -0.18, 0, 0.18, 0.32].map(
    (offset) => ({
      points: cubicRoute(
        start,
        end,
        nx * offset * distance,
        ny * offset * distance,
        24,
      ),
      bends: 0,
    }),
  );
  const pad = Math.max(36, distance * 0.1);
  const minX = Math.min(start.x, end.x) - pad;
  const minY = Math.min(start.y, end.y) - pad;
  const maxX = Math.max(start.x, end.x) + pad;
  const maxY = Math.max(start.y, end.y) + pad;
  const gutterCorners: Point[][] = [
    [start, { x: start.x, y: minY }, { x: end.x, y: minY }, end],
    [start, { x: start.x, y: maxY }, { x: end.x, y: maxY }, end],
    [start, { x: minX, y: start.y }, { x: minX, y: end.y }, end],
    [start, { x: maxX, y: start.y }, { x: maxX, y: end.y }, end],
  ];
  return [
    ...curves,
    ...gutterCorners.map((corners) => ({
      points: roundedOrthogonal(corners),
      bends: 2,
    })),
  ];
}

function countLabelHits(
  box: Box,
  space: LabelSpace,
  nodes: Box[],
): number {
  let hits = 0;
  for (const node of nodes) {
    if (intersects(box, expandBox(node, 6))) hits += 1;
  }
  for (const label of space.labels) {
    if (intersects(box, expandBox(label, 4))) hits += 1;
  }
  return hits;
}

export function clipToBox(
  from: Point,
  toward: Point,
  box: Box,
): Point {
  const dx = toward.x - from.x;
  const dy = toward.y - from.y;
  const tx =
    Math.abs(dx) < 0.0001
      ? Infinity
      : (dx > 0 ? box.maxX - from.x : box.minX - from.x) / dx;
  const ty =
    Math.abs(dy) < 0.0001
      ? Infinity
      : (dy > 0 ? box.maxY - from.y : box.minY - from.y) / dy;
  const t = Math.max(0, Math.min(tx, ty));
  return { x: from.x + dx * t, y: from.y + dy * t };
}

export function sampleCubic(
  start: Point,
  end: Point,
  steps = 24,
): Point[] {
  const direction = end.x < start.x ? -1 : 1;
  const control = Math.max(40, Math.abs(end.x - start.x) * 0.45);
  const c1 = { x: start.x + direction * control, y: start.y };
  const c2 = { x: end.x - direction * control, y: end.y };
  const points: Point[] = [];
  for (let index = 0; index <= steps; index += 1) {
    const t = index / steps;
    const inv = 1 - t;
    points.push({
      x:
        inv ** 3 * start.x +
        3 * inv ** 2 * t * c1.x +
        3 * inv * t ** 2 * c2.x +
        t ** 3 * end.x,
      y:
        inv ** 3 * start.y +
        3 * inv ** 2 * t * c1.y +
        3 * inv * t ** 2 * c2.y +
        t ** 3 * end.y,
    });
  }
  return points;
}

export function withLengths(points: Point[]): {
  points: Point[];
  lengths: number[];
  totalLength: number;
} {
  const lengths = points.slice(1).map((point, index) => {
    const previous = points[index]!;
    return Math.hypot(point.x - previous.x, point.y - previous.y);
  });
  return {
    points,
    lengths,
    totalLength: lengths.reduce((sum, length) => sum + length, 0),
  };
}

function boxForNode(node: PlacedNode): Box {
  return {
    minX: node.x - node.w / 2,
    minY: node.y - node.h / 2,
    maxX: node.x + node.w / 2,
    maxY: node.y + node.h / 2,
    width: node.w,
    height: node.h,
    cx: node.x,
    cy: node.y,
  };
}

function treePoints(
  input: RouteInput,
  parent: PlacedNode,
  child: PlacedNode,
): Point[] {
  const measured = input.index.byId.get(child.id);
  if (input.layout === "two-sided") {
    const side = child.side === 0 ? 1 : child.side;
    const start = {
      x: parent.x + side * (parent.w / 2),
      y: parent.y,
    };
    const end = {
      x: child.x - side * (child.w / 2),
      y: child.y,
    };
    const connector = input.style.flowchartShapes
      ? "elbow"
      : measured?.connector ?? "curve";
    if (connector === "straight") return [start, end];
    if (connector === "elbow") {
      const midX = (start.x + end.x) / 2;
      return [
        start,
        { x: midX, y: start.y },
        { x: midX, y: end.y },
        end,
      ];
    }
    return sampleCubic(start, end);
  }

  if (input.layout === "timeline") {
    if (parent.depth === 0) {
      if (timelineVertical(input.options.aspect)) {
        return [
          { x: parent.x, y: parent.y + parent.h / 2 },
          { x: 0, y: child.y },
          { x: child.x - child.w / 2, y: child.y },
        ];
      }
      return [
        { x: parent.x + parent.w / 2, y: parent.y },
        { x: child.x, y: parent.y },
        { x: child.x, y: child.y - child.h / 2 },
      ];
    }
    const start = { x: parent.x, y: parent.y + parent.h / 2 };
    const railY = start.y + 16;
    const end = { x: child.x, y: child.y - child.h / 2 };
    return [
      start,
      { x: start.x, y: railY },
      { x: end.x, y: railY },
      end,
    ];
  }

  if (input.layout === "vertical") {
    if (parent.depth === 0) {
      return [
        { x: 0, y: parent.y + parent.h / 2 },
        { x: 0, y: child.y - child.h / 2 },
      ];
    }
    const start = { x: parent.x + parent.w / 2, y: parent.y };
    const railX = start.x + 18;
    const end = { x: child.x - child.w / 2, y: child.y };
    return [
      start,
      { x: railX, y: start.y },
      { x: railX, y: end.y },
      end,
    ];
  }

  if (parent.depth === 0) {
    const side = child.side === -1 ? -1 : 1;
    const start = { x: parent.x + side * (parent.w / 2), y: parent.y };
    const end = { x: child.x - side * (child.w / 2), y: child.y };
    const midX = (start.x + end.x) / 2;
    return [
      start,
      { x: midX, y: start.y },
      { x: midX, y: end.y },
      end,
    ];
  }
  const start = { x: parent.x, y: parent.y + parent.h / 2 };
  const railY = start.y + 18;
  const end = { x: child.x, y: child.y - child.h / 2 };
  return [
    start,
    { x: start.x, y: railY },
    { x: end.x, y: railY },
    end,
  ];
}

export function routeTreeEdges(input: RouteInput): TreeRouteResult {
  const byId = new Map(input.nodes.map((node) => [node.id, node]));
  const edges: RoutedEdge[] = [];
  let crowded = false;
  for (const child of input.nodes) {
    if (!child.parentId) continue;
    const parent = byId.get(child.parentId);
    if (!parent) continue;
    const points = treePoints(input, parent, child);
    const sampled = withLengths(points);
    const label = input.index.byId.get(child.id)?.connectorLabel;
    let labelBox;
    if (label) {
      const result: LabelResult = placeLabel({
        text: label,
        points: sampled.points,
        lengths: sampled.lengths,
        totalLength: sampled.totalLength,
        measureText: input.measureText,
        space: input.space,
        fractions: [0.3, 0.5, 0.7],
        normalOffsets: [-22, 0, 22],
      });
      if (result.box) {
        labelBox = result.box;
        input.space.labels.push(result.box);
      } else {
        crowded = true;
        labelBox = labelBoxAt(
          sampled.points,
          sampled.lengths,
          sampled.totalLength,
          0.5,
          0,
          label,
          input.measureText,
        );
      }
    }
    edges.push({
      id: `${child.parentId}->${child.id}`,
      from: child.parentId,
      to: child.id,
      isRelationship: false,
      points: sampled.points,
      lengths: sampled.lengths,
      totalLength: sampled.totalLength,
      label,
      labelBox,
    });
  }
  return { edges, treeLabelCrowded: crowded };
}

export function routeRelationships(
  input: RouteInput,
): RelationshipRouteResult {
  const byId = new Map(input.nodes.map((node) => [node.id, node]));
  const indexById = new Map(
    input.nodes.map((node, index) => [node.id, index]),
  );
  const boxes = input.space.nodes;
  const grid = new BoxGrid(boxes.map((box) => expandBox(box, 6)));
  const edges: RoutedEdge[] = [];
  let unresolvedLabels = 0;
  let routeBlocked = false;

  for (const relationship of input.relationships) {
    const from = byId.get(relationship.from);
    const to = byId.get(relationship.to);
    if (!from || !to) continue;
    const fromIndex = indexById.get(from.id);
    const toIndex = indexById.get(to.id);
    const fromBox =
      fromIndex !== undefined ? boxes[fromIndex]! : boxForNode(from);
    const toBox = toIndex !== undefined ? boxes[toIndex]! : boxForNode(to);
    const start = clipToBox(
      { x: from.x, y: from.y },
      { x: to.x, y: to.y },
      fromBox,
    );
    const end = clipToBox(
      { x: to.x, y: to.y },
      { x: from.x, y: from.y },
      toBox,
    );
    const ignore = new Set(
      [fromIndex, toIndex].filter(
        (index): index is number => index !== undefined,
      ),
    );

    let best:
      | {
          points: Point[];
          lengths: number[];
          totalLength: number;
          label: LabelResult;
          hits: number;
          score: number;
        }
      | null = null;

    for (const candidate of relationshipCandidates(start, end)) {
      const sampled = withLengths(candidate.points);
      const label: LabelResult = relationship.label
        ? placeLabel({
            text: relationship.label,
            points: sampled.points,
            lengths: sampled.lengths,
            totalLength: sampled.totalLength,
            measureText: input.measureText,
            space: input.space,
            fractions: [0.3, 0.5, 0.7],
            normalOffsets: [-22, 0, 22],
          })
        : { box: null, crowded: false };
      const hits = countCardHits(sampled.points, grid, start, end, ignore);
      const labelHits = label.box
        ? countLabelHits(label.box, input.space, boxes)
        : 0;
      const score =
        1200 * hits +
        600 * labelHits +
        2.2 * sampled.totalLength +
        60 * candidate.bends +
        (relationship.label && !label.box ? 450 : 0);
      if (!best || score < best.score) {
        best = { ...sampled, label, hits, score };
      }
    }

    if (!best) continue;
    if (best.hits > 0) routeBlocked = true;
    if (best.label.box) {
      input.space.labels.push(best.label.box);
    } else if (relationship.label) {
      unresolvedLabels += 1;
    }
    edges.push({
      id: relationship.id,
      from: relationship.from,
      to: relationship.to,
      isRelationship: true,
      points: best.points,
      lengths: best.lengths,
      totalLength: best.totalLength,
      label: relationship.label,
      labelBox: best.label.box ?? undefined,
      relationshipType: relationship.type as RelationshipType | undefined,
    });
  }

  return { edges, unresolvedLabels, routeBlocked };
}
