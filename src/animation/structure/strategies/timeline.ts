import { effectiveOrder, timelineVertical } from "../../options";
import { ROOT_WIDTH } from "../measure";
import { buildGroups } from "../order";
import {
  flattenSubtree,
  offsetsIgnoredNote,
  rootPlacedNode,
  stackHeight,
  stackedIndent,
  type StackRow,
} from "../stack";
import type {
  LayoutDraft,
  LayoutStrategy,
  MeasuredNode,
  PlacedNode,
  StructureBuildInput,
} from "../types";

const RAIL_DROP = 26;
const STOP_LEAD = 72;
const STOP_GUTTER = 96;
const STOP_MIN = 300;
const CHILD_GAP = 16;
const CHILD_LEAD = 30;
const INDENT = 22;
const INDENT_CAP = 44;

type Block = {
  branch: MeasuredNode;
  rows: StackRow[];
  width: number;
  height: number;
};

function makeBlock(rows: StackRow[]): Block {
  const branch = rows[0]!.node;
  const descendants = rows.slice(1);
  const indentWidth = descendants.reduce(
    (widest, row) =>
      Math.max(
        widest,
        stackedIndent(row.depth, INDENT, INDENT_CAP) + row.node.w,
      ),
    0,
  );
  return {
    branch,
    rows,
    width: Math.max(branch.w, indentWidth),
    height:
      RAIL_DROP +
      branch.h +
      (descendants.length > 0
        ? CHILD_LEAD + stackHeight(descendants, CHILD_GAP)
        : 0),
  };
}

export const timelineStrategy: LayoutStrategy = {
  kind: "timeline",
  build(input): LayoutDraft {
    const blocks = input.index.root.childIds.map((branchId) =>
      makeBlock(flattenSubtree(input.index, branchId)),
    );
    if (timelineVertical(input.options.aspect)) {
      return buildVertical(input, blocks);
    }
    const blockWidth = blocks.reduce(
      (widest, block) => Math.max(widest, block.width),
      0,
    );
    const stopSpacing = Math.max(STOP_MIN, blockWidth + STOP_GUTTER);
    const firstStopX = ROOT_WIDTH / 2 + STOP_LEAD + blockWidth / 2;

    const placed: PlacedNode[] = [rootPlacedNode(input.index.root)];
    blocks.forEach((block, stopIndex) => {
      const stopX = firstStopX + stopIndex * stopSpacing;
      const branch = block.branch;
      placed.push({
        id: branch.id,
        parentId: input.index.root.id,
        depth: branch.depth,
        side: 1,
        x: stopX,
        y: RAIL_DROP + branch.h / 2,
        w: branch.w,
        h: branch.h,
        treeIndex: branch.treeIndex,
      });

      let rowTop = RAIL_DROP + branch.h + CHILD_LEAD;
      for (const row of block.rows.slice(1)) {
        const indent = stackedIndent(row.depth, INDENT, INDENT_CAP);
        placed.push({
          id: row.node.id,
          parentId: row.node.parentId,
          depth: row.depth,
          side: 1,
          x: stopX - blockWidth / 2 + indent + row.node.w / 2,
          y: rowTop + row.node.h / 2,
          w: row.node.w,
          h: row.node.h,
          treeIndex: row.node.treeIndex,
        });
        rowTop += row.node.h + CHILD_GAP;
      }
    });

    return {
      nodes: placed,
      groups: buildGroups({
        layout: "timeline",
        order: effectiveOrder(input.options.order, "timeline"),
        index: input.index,
        placed,
        rootColor: input.index.root.color,
      }),
      spans: blocks.map((block) => block.height),
      notes: offsetsIgnoredNote(input),
    };
  },
};

function buildVertical(
  input: StructureBuildInput,
  blocks: Block[],
): LayoutDraft {
  const placed: PlacedNode[] = [rootPlacedNode(input.index.root)];
  const spans: number[] = [];
  const blockLeft = STOP_LEAD;
  let cursor = input.index.root.h / 2 + STOP_LEAD;

  for (const block of blocks) {
    const branchTop = cursor;
    const branch = block.branch;
    placed.push({
      id: branch.id,
      parentId: input.index.root.id,
      depth: branch.depth,
      side: 1,
      x: blockLeft + branch.w / 2,
      y: branchTop + branch.h / 2,
      w: branch.w,
      h: branch.h,
      treeIndex: branch.treeIndex,
    });

    let rowTop = branchTop + branch.h + CHILD_LEAD;
    for (const row of block.rows.slice(1)) {
      const indent = stackedIndent(row.depth, INDENT, INDENT_CAP);
      placed.push({
        id: row.node.id,
        parentId: row.node.parentId,
        depth: row.depth,
        side: 1,
        x: blockLeft + indent + row.node.w / 2,
        y: rowTop + row.node.h / 2,
        w: row.node.w,
        h: row.node.h,
        treeIndex: row.node.treeIndex,
      });
      rowTop += row.node.h + CHILD_GAP;
    }

    const bottom =
      block.rows.length > 1 ? rowTop - CHILD_GAP : branchTop + branch.h;
    spans.push(bottom - branchTop);
    cursor = bottom + STOP_GUTTER;
  }

  return {
    nodes: placed,
    groups: buildGroups({
      layout: "timeline",
      order: effectiveOrder(input.options.order, "timeline"),
      index: input.index,
      placed,
      rootColor: input.index.root.color,
    }),
    spans,
    notes: offsetsIgnoredNote(input),
  };
}
