import { effectiveOrder } from "../../options";
import {
  GAP_X,
  ROOT_WIDTH,
} from "../measure";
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
} from "../types";

const ROW_GAP = 18;
const BLOCK_GAP = 20;
const INDENT = 24;
const INDENT_CAP = 48;

type Block = {
  branch: MeasuredNode;
  rows: StackRow[];
  height: number;
  width: number;
};

type Column = {
  side: -1 | 1;
  blocks: Block[];
  height: number;
  width: number;
};

function makeBlock(rows: StackRow[]): Block {
  const branch = rows[0]!.node;
  const descendants = rows.slice(1);
  const descendantHeight = stackHeight(descendants, ROW_GAP);
  const halfWidth = Math.max(
    branch.w / 2,
    ...descendants.map(
      (row) =>
        stackedIndent(row.depth, INDENT, INDENT_CAP) +
        row.node.w / 2,
    ),
  );
  return {
    branch,
    rows,
    height:
      branch.h +
      (descendants.length > 0 ? ROW_GAP + descendantHeight : 0),
    width: halfWidth * 2,
  };
}

export const compactStrategy: LayoutStrategy = {
  kind: "compact",
  build(input): LayoutDraft {
    const blocks = input.index.root.childIds.map((branchId) =>
      makeBlock(flattenSubtree(input.index, branchId)),
    );
    const columns: Column[] = [
      { side: -1, blocks: [], height: 0, width: 0 },
      { side: 1, blocks: [], height: 0, width: 0 },
    ];
    for (const block of blocks) {
      const target =
        columns[0]!.height <= columns[1]!.height
          ? columns[0]!
          : columns[1]!;
      target.height +=
        (target.blocks.length > 0 ? BLOCK_GAP : 0) + block.height;
      target.width = Math.max(target.width, block.width);
      target.blocks.push(block);
    }

    const placed: PlacedNode[] = [rootPlacedNode(input.index.root)];
    for (const column of columns) {
      if (column.blocks.length === 0) continue;
      const centerX =
        column.side * (ROOT_WIDTH / 2 + GAP_X + column.width / 2);
      let top = -column.height / 2;
      for (const block of column.blocks) {
        placed.push({
          id: block.branch.id,
          parentId: input.index.root.id,
          depth: block.branch.depth,
          side: column.side,
          x: centerX,
          y: top + block.branch.h / 2,
          w: block.branch.w,
          h: block.branch.h,
          treeIndex: block.branch.treeIndex,
        });
        let rowY = top + block.branch.h + ROW_GAP;
        for (const row of block.rows.slice(1)) {
          const indent = stackedIndent(row.depth, INDENT, INDENT_CAP);
          placed.push({
            id: row.node.id,
            parentId: row.node.parentId,
            depth: row.depth,
            side: column.side,
            x: centerX + indent,
            y: rowY + row.node.h / 2,
            w: row.node.w,
            h: row.node.h,
            treeIndex: row.node.treeIndex,
          });
          rowY += row.node.h + ROW_GAP;
        }
        top += block.height + BLOCK_GAP;
      }
    }

    return {
      nodes: placed,
      groups: buildGroups({
        layout: "compact",
        order: effectiveOrder(input.options.order, "compact"),
        index: input.index,
        placed,
        rootColor: input.index.root.color,
      }),
      spans: columns.map((column) => column.height),
      notes: offsetsIgnoredNote(input),
    };
  },
};
