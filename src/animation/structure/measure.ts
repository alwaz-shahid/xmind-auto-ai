import {
  layoutTree,
  type MindMapDocument,
  type MindMapNode,
  type NodeShape,
} from "../../model";
import {
  FONT_FAMILY,
  THEMES,
  type AnimationOptions,
} from "../options";
import { resolveStyle } from "../styles";
import type {
  Box,
  Frame,
  Margins,
  MeasureText,
  MeasuredDocument,
  MeasuredNode,
  PlacedNode,
  TreeIndex,
} from "./types";

export const ROOT_WIDTH = 264;
export const BRANCH_WIDTH = 224;
export const LEAF_WIDTH = 200;
export const ROOT_MIN_HEIGHT = 92;
export const NODE_MIN_HEIGHT = 64;
export const GAP_X = 62;
export const GAP_Y = 14;
export const BOUNDS_PADDING = 44;

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

export function fontSpec(weight: number, size: number): string {
  return `${weight} ${size}px ${FONT_FAMILY}`;
}

export function wrapText(
  text: string,
  maxWidth: number,
  font: string,
  measureText: MeasureText,
  maxLines = 4,
): string[] {
  const words = text
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  if (words.length === 0) return [""];

  const lines: string[] = [];
  let line = "";
  const push = (value: string) => {
    if (lines.length < maxLines) lines.push(value);
    line = "";
  };

  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (measureText(candidate, font) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) push(line);
    if (measureText(word, font) <= maxWidth) {
      line = word;
      continue;
    }
    let chunk = "";
    for (const character of word) {
      if (chunk && measureText(chunk + character, font) > maxWidth) {
        push(chunk);
        chunk = character;
      } else {
        chunk += character;
      }
    }
    line = chunk;
    if (lines.length >= maxLines) break;
  }
  if (line && lines.length < maxLines) lines.push(line);

  if (lines.length === maxLines && words.length > 0) {
    let last = lines[lines.length - 1] ?? "";
    if (measureText(last, font) > maxWidth) {
      while (last.length > 1 && measureText(`${last}…`, font) > maxWidth) {
        last = last.slice(0, -1);
      }
      lines[lines.length - 1] = `${last}…`;
    }
  }
  return lines.length ? lines : [""];
}

export function defaultMeasureText(): MeasureText {
  let context: CanvasRenderingContext2D | null = null;
  return (text, font) => {
    if (!context) {
      if (typeof document === "undefined") {
        return (
          text.length *
          Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 16) *
          0.55
        );
      }
      const canvas = document.createElement("canvas");
      context = canvas.getContext("2d");
      if (!context) return text.length * 16 * 0.55;
    }
    context.font = font;
    return context.measureText(text).width;
  };
}

export function measureDocument(
  doc: MindMapDocument,
  options: AnimationOptions,
  measureText: MeasureText,
): MeasuredDocument {
  const theme = THEMES[options.theme];
  const style = resolveStyle(options.presentation);
  const palette = new Map(
    layoutTree(doc.root).map((item) => [item.node.id, item.color] as const),
  );
  const rootColor = palette.get(doc.root.id) ?? theme.accent;
  const nodes: MeasuredNode[] = [];

  const visit = (
    node: MindMapNode,
    parentId: string | null,
    depth: number,
    inheritedColor: string,
  ): void => {
    const isRoot = depth === 0;
    const w = isRoot ? ROOT_WIDTH : depth === 1 ? BRANCH_WIDTH : LEAF_WIDTH;
    const fontSize = isRoot ? 24 : depth === 1 ? 19 : 18;
    const fontWeight = isRoot ? 700 : depth === 1 ? 600 : 500;
    const lineHeight = Math.round(fontSize * 1.32);
    const paddingX = isRoot ? 22 : 18;
    const paddingY = isRoot ? 20 : 14;
    const text = (node.text || "").trim() || "Untitled topic";
    const lines = wrapText(
      text,
      w - paddingX * 2,
      fontSpec(fontWeight, fontSize),
      measureText,
    );
    const h = Math.max(
      isRoot ? ROOT_MIN_HEIGHT : NODE_MIN_HEIGHT,
      lines.length * lineHeight + paddingY * 2,
    );
    const flowchart = style.recipe.flags.flowchartShapes;
    const shape: NodeShape = flowchart
      ? isRoot
        ? "pill"
        : /decision|condition|check|if|\?$|approved|valid/i.test(node.text)
          ? "diamond"
          : node.children.length > 0
            ? "rounded"
            : "ellipse"
      : node.shape ?? (isRoot ? "pill" : "rounded");
    const childIds = node.collapsed ? [] : node.children.map((child) => child.id);
    nodes.push({
      id: node.id,
      parentId,
      depth,
      treeIndex: nodes.length,
      w,
      h,
      collapsed: Boolean(node.collapsed),
      offset: node.offset ? { ...node.offset } : undefined,
      text,
      lines,
      color: node.color ?? palette.get(node.id) ?? inheritedColor,
      fontSize,
      fontWeight,
      lineHeight,
      paddingX,
      shape,
      chartRatio: node.chartRatio,
      connector: node.connector,
      connectorLabel: node.connectorLabel,
      childIds,
    });
    if (node.collapsed) return;
    const color = node.color ?? palette.get(node.id) ?? inheritedColor;
    for (const child of node.children) {
      visit(child, node.id, depth + 1, color);
    }
  };

  visit(doc.root, null, 0, rootColor);
  return { nodes, byId: new Map(nodes.map((node) => [node.id, node])) };
}

export function indexTree(
  nodes: MeasuredNode[],
  rootId: string,
): TreeIndex {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const root = byId.get(rootId);
  if (!root) throw new Error(`Structure root "${rootId}" is missing.`);

  const heightCache = new Map<string, number>();
  const subtreeHeight = (id: string): number => {
    const cached = heightCache.get(id);
    if (cached !== undefined) return cached;
    const node = byId.get(id);
    if (!node) return 0;
    let height = node.h;
    if (node.childIds.length > 0) {
      const childTotal = node.childIds.reduce(
        (sum, childId, index) =>
          sum + subtreeHeight(childId) + (index > 0 ? GAP_Y : 0),
        0,
      );
      height = Math.max(height, childTotal);
    }
    heightCache.set(id, height);
    return height;
  };

  const idsCache = new Map<string, string[]>();
  const subtreeIds = (id: string): string[] => {
    const cached = idsCache.get(id);
    if (cached) return cached;
    const ids: string[] = [];
    const walk = (currentId: string) => {
      const node = byId.get(currentId);
      if (!node) return;
      ids.push(currentId);
      for (const childId of node.childIds) walk(childId);
    };
    walk(id);
    idsCache.set(id, ids);
    return ids;
  };

  const depthCache = new Map<string, number>();
  const maxDepthBelow = (id: string): number => {
    const cached = depthCache.get(id);
    if (cached !== undefined) return cached;
    const node = byId.get(id);
    const value =
      node && node.childIds.length > 0
        ? 1 +
          Math.max(...node.childIds.map((childId) => maxDepthBelow(childId)))
        : 0;
    depthCache.set(id, value);
    return value;
  };

  return {
    byId,
    root,
    childrenOf: (id) =>
      (byId.get(id)?.childIds ?? [])
        .map((childId) => byId.get(childId))
        .filter((node): node is MeasuredNode => Boolean(node)),
    subtreeHeight,
    subtreeIds,
    visibleDescendantCount: (id) => Math.max(0, subtreeIds(id).length - 1),
    maxDepthBelow,
  };
}

export function nodeBox(
  node: Pick<PlacedNode, "x" | "y" | "w" | "h">,
  pad = 0,
): Box {
  const minX = node.x - node.w / 2 - pad;
  const minY = node.y - node.h / 2 - pad;
  const maxX = node.x + node.w / 2 + pad;
  const maxY = node.y + node.h / 2 + pad;
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

export function boxFromPlaced(
  nodes: Array<Pick<PlacedNode, "x" | "y" | "w" | "h">>,
  pad = 0,
): Box {
  if (nodes.length === 0) {
    return {
      minX: 0,
      minY: 0,
      maxX: 0,
      maxY: 0,
      width: 0,
      height: 0,
      cx: 0,
      cy: 0,
    };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    minX = Math.min(minX, node.x - node.w / 2);
    minY = Math.min(minY, node.y - node.h / 2);
    maxX = Math.max(maxX, node.x + node.w / 2);
    maxY = Math.max(maxY, node.y + node.h / 2);
  }
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

export function intersects(a: Box, b: Box): boolean {
  return (
    a.minX < b.maxX &&
    a.maxX > b.minX &&
    a.minY < b.maxY &&
    a.maxY > b.minY
  );
}

export function overviewLabelSpace(
  bounds: Box,
  frame: Frame,
  margins: Margins,
  options: AnimationOptions,
): { fitScale: number; safe: Box; reserved: Box[] } {
  const availWidth = frame.width - margins.left - margins.right;
  const availHeight = frame.height - margins.top - margins.bottom;
  const fitScale = clamp(
    Math.min(
      (availWidth * 0.92) / Math.max(1, bounds.width),
      (availHeight * 0.92) / Math.max(1, bounds.height),
    ),
    0.12,
    1.6,
  );
  const safeCenterX = margins.left + availWidth / 2;
  const safeCenterY = margins.top + availHeight / 2;

  const screenToMap = (rect: {
    x: number;
    y: number;
    w: number;
    h: number;
  }): Box => {
    const cx = bounds.cx + (rect.x + rect.w / 2 - safeCenterX) / fitScale;
    const cy = bounds.cy + (rect.y + rect.h / 2 - safeCenterY) / fitScale;
    const width = rect.w / fitScale;
    const height = rect.h / fitScale;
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
  };

  const safe = screenToMap({
    x: margins.left,
    y: margins.top,
    w: availWidth,
    h: availHeight,
  });
  const reserved: Box[] = [];
  if (options.chapterLabels) {
    reserved.push(
      screenToMap({
        x: margins.left * 0.82,
        y: margins.top * 0.52,
        w: frame.width * 0.6,
        h: 110,
      }),
    );
  }
  if (options.captions) {
    reserved.push(
      screenToMap({
        x: margins.left,
        y: frame.height - margins.bottom,
        w: availWidth,
        h: margins.bottom,
      }),
    );
  }
  if (options.titleCard || options.closingCard) {
    reserved.push(
      screenToMap({
        x: frame.width * 0.13,
        y: frame.height * 0.32,
        w: frame.width * 0.74,
        h: frame.height * 0.36,
      }),
    );
  }
  return { fitScale, safe, reserved };
}
