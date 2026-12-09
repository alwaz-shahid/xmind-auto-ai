import { effectiveOrder } from "../../options";
import { GAP_X, GAP_Y, ROOT_WIDTH, intersects, nodeBox } from "../measure";
import {
  assignSides,
  buildGroups,
  documentChildOrder,
  reduceCrossings,
  type ChildOrder,
} from "../order";
import type {
  LayoutDraft,
  LayoutStrategy,
  MeasuredNode,
  PlacedNode,
  StructureBuildInput,
  StructureNote,
} from "../types";

type Geometry = {
  nodes: PlacedNode[];
  sideHeights: { left: number; right: number };
};

function placeSubtree(
  input: StructureBuildInput,
  order: ChildOrder,
  nodes: PlacedNode[],
  node: MeasuredNode,
  x: number,
  y: number,
  side: -1 | 1,
  parentId: string,
): void {
  nodes.push({
    id: node.id,
    parentId,
    depth: node.depth,
    side,
    x,
    y,
    w: node.w,
    h: node.h,
    treeIndex: node.treeIndex,
  });
  const childIds = order.get(node.id) ?? node.childIds;
  const children = childIds
    .map((id) => input.index.byId.get(id))
    .filter((child): child is MeasuredNode => Boolean(child));
  if (children.length === 0) return;
  const total = children.reduce(
    (sum, child, index) =>
      sum + input.index.subtreeHeight(child.id) + (index > 0 ? GAP_Y : 0),
    0,
  );
  let cursor = y - total / 2;
  for (const child of children) {
    const height = input.index.subtreeHeight(child.id);
    const childY = cursor + height / 2;
    const childX = x + side * (node.w / 2 + GAP_X + child.w / 2);
    placeSubtree(
      input,
      order,
      nodes,
      child,
      childX,
      childY,
      side,
      node.id,
    );
    cursor += height + GAP_Y;
  }
}

function placeTwoSidedGeometry(
  input: StructureBuildInput,
  branchSides: Map<string, -1 | 1>,
  order: ChildOrder,
  applyOffsets: boolean,
): Geometry {
  const root = input.index.root;
  const nodes: PlacedNode[] = [
    {
      id: root.id,
      parentId: null,
      depth: 0,
      side: 0,
      x: 0,
      y: 0,
      w: root.w,
      h: root.h,
      treeIndex: root.treeIndex,
    },
  ];
  const sideHeights = { left: 0, right: 0 };
  const rootChildIds = order.get(root.id) ?? root.childIds;

  for (const side of [-1, 1] as const) {
    const ids = rootChildIds.filter(
      (id) => branchSides.get(id) === side,
    );
    const total = ids.reduce(
      (sum, id, index) =>
        sum + input.index.subtreeHeight(id) + (index > 0 ? GAP_Y : 0),
      0,
    );
    if (side === -1) sideHeights.left = total;
    else sideHeights.right = total;
    let cursor = -total / 2;
    for (const id of ids) {
      const branch = input.index.byId.get(id);
      if (!branch) continue;
      const height = input.index.subtreeHeight(id);
      placeSubtree(
        input,
        order,
        nodes,
        branch,
        side * (ROOT_WIDTH / 2 + GAP_X + branch.w / 2),
        cursor + height / 2,
        side,
        root.id,
      );
      cursor += height + GAP_Y;
    }
  }

  if (applyOffsets) {
    for (const placed of nodes) {
      const measured = input.index.byId.get(placed.id);
      if (!measured?.offset) continue;
      placed.x += measured.offset.x;
      placed.y += measured.offset.y;
    }
  }
  return { nodes, sideHeights };
}

function overlapNote(
  input: StructureBuildInput,
  nodes: PlacedNode[],
): StructureNote | undefined {
  const hasOffsets = input.nodes.some(
    (node) =>
      node.offset && (node.offset.x !== 0 || node.offset.y !== 0),
  );
  if (!hasOffsets) return undefined;
  for (let i = 0; i < nodes.length; i += 1) {
    for (let j = i + 1; j < nodes.length; j += 1) {
      if (
        intersects(nodeBox(nodes[i]!, 4), nodeBox(nodes[j]!, 4))
      ) {
        return {
          code: "manual-offset-overlap",
          severity: "warning",
          message: "Manual offsets make two topics overlap.",
        };
      }
    }
  }
  return undefined;
}

export const twoSidedStrategy: LayoutStrategy = {
  kind: "two-sided",
  build(input): LayoutDraft {
    const assignment = assignSides(input.index, input.relationships);
    const baseOrder = documentChildOrder(input.index);
    const reduced = reduceCrossings({
      order: baseOrder,
      relationships: input.relationships,
      sides: assignment.sides,
      positionsFor: (order) =>
        new Map(
          placeTwoSidedGeometry(
            input,
            assignment.sides,
            order,
            false,
          ).nodes.map((node) => [node.id, { x: node.x, y: node.y }]),
        ),
    });
    const geometry = placeTwoSidedGeometry(
      input,
      assignment.sides,
      reduced.order,
      true,
    );
    const groups = buildGroups({
      layout: "two-sided",
      order: effectiveOrder(input.options.order, "two-sided"),
      index: input.index,
      placed: geometry.nodes,
      rootColor: input.index.root.color,
    });
    const notes: StructureNote[] = [];
    if (reduced.skipped) {
      notes.push({
        code: "reorder-skipped",
        severity: "info",
        message:
          "More than 120 relationships; crossing reduction was skipped.",
      });
    }
    const overlap = overlapNote(input, geometry.nodes);
    if (overlap) notes.push(overlap);
    return {
      nodes: geometry.nodes,
      groups,
      spans: [geometry.sideHeights.left, geometry.sideHeights.right],
      notes,
    };
  },
};

export { placeTwoSidedGeometry };
