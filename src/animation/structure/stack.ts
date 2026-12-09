import type {
  MeasuredNode,
  PlacedNode,
  StructureBuildInput,
  StructureNote,
  TreeIndex,
} from "./types";

export type StackRow = {
  node: MeasuredNode;
  depth: number;
};

export function flattenSubtree(
  index: TreeIndex,
  branchId: string,
): StackRow[] {
  const rows: StackRow[] = [];
  const walk = (id: string) => {
    const node = index.byId.get(id);
    if (!node) return;
    rows.push({ node, depth: node.depth });
    for (const childId of node.childIds) walk(childId);
  };
  walk(branchId);
  return rows;
}

export function stackHeight(rows: StackRow[], gap: number): number {
  if (rows.length === 0) return 0;
  return rows.reduce(
    (sum, row, index) => sum + row.node.h + (index > 0 ? gap : 0),
    0,
  );
}

export function stackedIndent(
  depth: number,
  perLevel: number,
  cap: number,
): number {
  return Math.min(cap, Math.max(0, depth - 2) * perLevel);
}

export function rootPlacedNode(root: MeasuredNode): PlacedNode {
  return {
    id: root.id,
    parentId: null,
    depth: 0,
    side: 0,
    x: 0,
    y: 0,
    w: root.w,
    h: root.h,
    treeIndex: root.treeIndex,
  };
}

export function offsetsIgnoredNote(
  input: StructureBuildInput,
): StructureNote[] {
  const ignored = input.nodes.some(
    (node) =>
      node.offset && (node.offset.x !== 0 || node.offset.y !== 0),
  );
  return ignored
    ? [
        {
          code: "offsets-ignored",
          severity: "info",
          message:
            "Manual topic offsets are ignored in stacked and timeline layouts.",
        },
      ]
    : [];
}
