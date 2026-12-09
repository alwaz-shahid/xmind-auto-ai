import type { MapRelationship, Point } from "../../model";
import { boxFromPlaced, GAP_Y } from "./measure";
import type {
  MeasuredNode,
  PlacedNode,
  StructureGroup,
  TreeIndex,
} from "./types";
import type { AnimationOrder, LayoutKind } from "../options";

export type ChildOrder = Map<string, string[]>;

export function documentChildOrder(index: TreeIndex): ChildOrder {
  const order: ChildOrder = new Map();
  for (const node of index.byId.values()) {
    if (node.childIds.length > 0) order.set(node.id, [...node.childIds]);
  }
  return order;
}

export function topLevelBranchId(
  index: TreeIndex,
  nodeId: string,
): string | undefined {
  let current = index.byId.get(nodeId);
  while (current && current.depth > 1) {
    current = current.parentId
      ? index.byId.get(current.parentId)
      : undefined;
  }
  return current && current.depth === 1 ? current.id : undefined;
}

export function scoreAssignment(
  heights: { left: number; right: number },
  crossSideLinks: number,
): number {
  const maxHeight = Math.max(1, heights.left, heights.right);
  return (
    (Math.abs(heights.left - heights.right) / maxHeight) * 100 +
    crossSideLinks * 8
  );
}

type BranchEntry = {
  id: string;
  height: number;
  degree: number;
  index: number;
};

function crossLinkCount(
  index: TreeIndex,
  relationships: MapRelationship[],
  sides: Map<string, -1 | 1>,
): number {
  let count = 0;
  for (const relationship of relationships) {
    const fromBranch = topLevelBranchId(index, relationship.from);
    const toBranch = topLevelBranchId(index, relationship.to);
    if (!fromBranch || !toBranch || fromBranch === toBranch) continue;
    const fromSide = sides.get(fromBranch);
    const toSide = sides.get(toBranch);
    if (fromSide !== undefined && toSide !== undefined && fromSide !== toSide) {
      count += 1;
    }
  }
  return count;
}

function greedySides(
  index: TreeIndex,
  relationships: MapRelationship[],
  entries: BranchEntry[],
  mode: "height" | "relationship",
): Map<string, -1 | 1> {
  const sorted = [...entries].sort((a, b) => {
    if (mode === "height" && a.height !== b.height) return b.height - a.height;
    if (mode === "relationship" && a.degree !== b.degree) {
      return b.degree - a.degree;
    }
    return a.index - b.index;
  });
  const sides = new Map<string, -1 | 1>();
  const heights = { left: 0, right: 0 };
  for (const entry of sorted) {
    if (mode === "height") {
      const side: -1 | 1 = heights.left <= heights.right ? -1 : 1;
      sides.set(entry.id, side);
      if (side === -1) heights.left += entry.height + GAP_Y;
      else heights.right += entry.height + GAP_Y;
      continue;
    }
    const leftHeights = {
      left: heights.left + entry.height + GAP_Y,
      right: heights.right,
    };
    const rightHeights = {
      left: heights.left,
      right: heights.right + entry.height + GAP_Y,
    };
    sides.set(entry.id, -1);
    const leftCross = crossLinkCount(index, relationships, sides);
    sides.set(entry.id, 1);
    const rightCross = crossLinkCount(index, relationships, sides);
    const leftScore = scoreAssignment(leftHeights, leftCross);
    const rightScore = scoreAssignment(rightHeights, rightCross);
    const side: -1 | 1 = leftScore <= rightScore ? -1 : 1;
    sides.set(entry.id, side);
    if (side === -1) heights.left += entry.height + GAP_Y;
    else heights.right += entry.height + GAP_Y;
  }
  return sides;
}

export function assignSides(
  index: TreeIndex,
  relationships: MapRelationship[],
): { sides: Map<string, -1 | 1>; candidate: "height" | "relationship" } {
  const branchIds = index.root.childIds;
  const degree = new Map(branchIds.map((id) => [id, 0]));
  for (const relationship of relationships) {
    const fromBranch = topLevelBranchId(index, relationship.from);
    const toBranch = topLevelBranchId(index, relationship.to);
    if (fromBranch && degree.has(fromBranch)) {
      degree.set(fromBranch, (degree.get(fromBranch) ?? 0) + 1);
    }
    if (toBranch && degree.has(toBranch)) {
      degree.set(toBranch, (degree.get(toBranch) ?? 0) + 1);
    }
  }
  const entries: BranchEntry[] = branchIds.map((id, orderIndex) => ({
    id,
    height: index.subtreeHeight(id),
    degree: degree.get(id) ?? 0,
    index: orderIndex,
  }));
  const heightSides = greedySides(index, relationships, entries, "height");
  const relationshipSides = greedySides(
    index,
    relationships,
    entries,
    "relationship",
  );
  const finalScore = (sides: Map<string, -1 | 1>) => {
    const heights = { left: 0, right: 0 };
    for (const entry of entries) {
      if (sides.get(entry.id) === -1) heights.left += entry.height + GAP_Y;
      else heights.right += entry.height + GAP_Y;
    }
    return scoreAssignment(
      heights,
      crossLinkCount(index, relationships, sides),
    );
  };
  const heightScore = finalScore(heightSides);
  const relationshipScore = finalScore(relationshipSides);
  return relationshipScore < heightScore
    ? { sides: relationshipSides, candidate: "relationship" }
    : { sides: heightSides, candidate: "height" };
}

function orientation(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function segmentsCross(
  a: Point,
  b: Point,
  c: Point,
  d: Point,
): boolean {
  const o1 = orientation(a, b, c);
  const o2 = orientation(a, b, d);
  const o3 = orientation(c, d, a);
  const o4 = orientation(c, d, b);
  return o1 * o2 < 0 && o3 * o4 < 0;
}

export function countCrossings(
  positions: Map<string, Point>,
  relationships: MapRelationship[],
): number {
  const edges = relationships
    .map((relationship) => ({
      relationship,
      from: positions.get(relationship.from),
      to: positions.get(relationship.to),
    }))
    .filter(
      (edge): edge is {
        relationship: MapRelationship;
        from: Point;
        to: Point;
      } => Boolean(edge.from && edge.to),
    );
  let crossings = 0;
  for (let i = 0; i < edges.length; i += 1) {
    for (let j = i + 1; j < edges.length; j += 1) {
      const first = edges[i]!;
      const second = edges[j]!;
      const ids = [
        first.relationship.from,
        first.relationship.to,
        second.relationship.from,
        second.relationship.to,
      ];
      if (new Set(ids).size < 4) continue;
      if (
        segmentsCross(first.from, first.to, second.from, second.to)
      ) {
        crossings += 1;
      }
    }
  }
  return crossings;
}

export type ReduceCrossingsInput = {
  order: ChildOrder;
  relationships: MapRelationship[];
  positionsFor: (order: ChildOrder) => Map<string, Point>;
  sides?: Map<string, -1 | 1>;
  maxRelationships?: number;
};

export function reduceCrossings(input: ReduceCrossingsInput): {
  order: ChildOrder;
  before: number;
  after: number;
  skipped: boolean;
} {
  const limit = input.maxRelationships ?? 120;
  const next: ChildOrder = new Map(
    [...input.order].map(([key, ids]) => [key, [...ids]]),
  );
  const crossingsOf = (order: ChildOrder) =>
    countCrossings(input.positionsFor(order), input.relationships);
  if (input.relationships.length > limit) {
    const count = crossingsOf(next);
    return { order: next, before: count, after: count, skipped: true };
  }
  let current = crossingsOf(next);
  const before = current;
  for (let pass = 0; pass < 2; pass += 1) {
    for (const ids of next.values()) {
      for (let i = 0; i + 1 < ids.length; i += 1) {
        const first = ids[i]!;
        const second = ids[i + 1]!;
        const firstSide = input.sides?.get(first);
        const secondSide = input.sides?.get(second);
        if (
          firstSide !== undefined &&
          secondSide !== undefined &&
          firstSide !== secondSide
        ) {
          continue;
        }
        [ids[i], ids[i + 1]] = [second, first];
        const candidate = crossingsOf(next);
        if (candidate < current) {
          current = candidate;
        } else {
          [ids[i], ids[i + 1]] = [first, second];
        }
      }
    }
  }
  const after = crossingsOf(next);
  return { order: next, before, after, skipped: false };
}

export function buildGroups(input: {
  layout: LayoutKind;
  order: AnimationOrder;
  index: TreeIndex;
  placed: PlacedNode[];
  rootColor: string;
}): StructureGroup[] {
  const { layout, order, index, placed, rootColor } = input;
  const placedById = new Map(placed.map((node) => [node.id, node]));
  const root = placedById.get(index.root.id);
  if (!root) return [];

  const visualIds = (ids: string[]): string[] => {
    const nodes = ids
      .map((id) => placedById.get(id))
      .filter((node): node is PlacedNode => Boolean(node));
    const sorted = [...nodes].sort((a, b) =>
      layout === "two-sided"
        ? a.treeIndex - b.treeIndex
        : a.y - b.y || a.x - b.x || a.treeIndex - b.treeIndex,
    );
    return sorted.map((node) => node.id);
  };

  const group = (
    key: string,
    title: string,
    subtitle: string,
    color: string,
    ids: string[],
    branch: MeasuredNode,
  ): StructureGroup => {
    const groupNodes = ids
      .map((id) => placedById.get(id))
      .filter((node): node is PlacedNode => Boolean(node));
    const focusNodes = [...groupNodes, root];
    const detachedFollow = layout === "vertical" || layout === "timeline";
    const followNodes = detachedFollow ? groupNodes : [...groupNodes, root];
    return {
      key,
      title: title || branch.text.trim() || branch.id,
      subtitle,
      color,
      nodeIds: visualIds(ids),
      focus: boxFromPlaced(focusNodes, 70),
      followFocus: boxFromPlaced(followNodes, detachedFollow ? 40 : 8),
    };
  };

  const branches = index.root.childIds
    .map((id) => index.byId.get(id))
    .filter((node): node is MeasuredNode => Boolean(node));

  if (order === "branches") {
    return branches.map((branch, indexValue) =>
      group(
        branch.id,
        branch.text.trim() || `Branch ${indexValue + 1}`,
        `Branch ${indexValue + 1} of ${branches.length}`,
        branch.color,
        index.subtreeIds(branch.id),
        branch,
      ),
    );
  }

  if (order === "depth") {
    const depths = [
      ...new Set(
        placed.filter((node) => node.depth > 0).map((node) => node.depth),
      ),
    ].sort((a, b) => a - b);
    return depths.map((depth) => {
      const ids = placed
        .filter((node) => node.depth === depth)
        .sort((a, b) => a.treeIndex - b.treeIndex)
        .map((node) => node.id);
      const first = index.byId.get(ids[0]!);
      return group(
        `depth-${depth}`,
        `Level ${depth}`,
        `Depth ${depth}`,
        first?.color ?? rootColor,
        ids,
        first ?? index.root,
      );
    });
  }

  const columns: number[] = [];
  for (const node of placed) {
    if (node.depth === 0) continue;
    if (!columns.some((value) => Math.abs(value - node.x) < 1.5)) {
      columns.push(node.x);
    }
  }
  columns.sort((a, b) => a - b);
  return columns.map((column, indexValue) => {
    const ids = placed
      .filter(
        (node) => node.depth > 0 && Math.abs(node.x - column) < 1.5,
      )
      .sort((a, b) => a.y - b.y || a.treeIndex - b.treeIndex)
      .map((node) => node.id);
    const first = index.byId.get(ids[0]!);
    return group(
      `column-${column}`,
      `Step ${indexValue + 1}`,
      `Column ${indexValue + 1} of ${columns.length}`,
      first?.color ?? rootColor,
      ids,
      first ?? index.root,
    );
  });
}
