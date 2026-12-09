import { effectiveOrder } from "../../options";
import { buildGroups } from "../order";
import {
  flattenSubtree,
  offsetsIgnoredNote,
  rootPlacedNode,
  stackHeight,
  stackedIndent,
} from "../stack";
import type {
  LayoutDraft,
  LayoutStrategy,
  PlacedNode,
} from "../types";

const BAND_GAP = 72;
const BAND_PADDING = 26;
const ROW_GAP = 18;
const DESCENDANT_GAP_X = 44;
const INDENT = 28;
const INDENT_CAP = 56;

export const verticalStrategy: LayoutStrategy = {
  kind: "vertical",
  build(input): LayoutDraft {
    const placed: PlacedNode[] = [rootPlacedNode(input.index.root)];
    const spans: number[] = [];
    let cursor = input.index.root.h / 2 + BAND_GAP;

    for (const branchId of input.index.root.childIds) {
      const rows = flattenSubtree(input.index, branchId);
      const branch = rows[0]?.node;
      if (!branch) continue;
      const descendants = rows.slice(1);
      const columnHeight = stackHeight(descendants, ROW_GAP);
      const bandHeight = Math.max(branch.h, columnHeight) + BAND_PADDING;
      const bandTop = cursor;
      placed.push({
        id: branch.id,
        parentId: input.index.root.id,
        depth: branch.depth,
        side: 0,
        x: 0,
        y: bandTop + bandHeight / 2,
        w: branch.w,
        h: branch.h,
        treeIndex: branch.treeIndex,
      });
      let rowY = bandTop + (bandHeight - columnHeight) / 2;
      for (const row of descendants) {
        const indent = stackedIndent(row.depth, INDENT, INDENT_CAP);
        placed.push({
          id: row.node.id,
          parentId: row.node.parentId,
          depth: row.depth,
          side: 0,
          x:
            branch.w / 2 +
            DESCENDANT_GAP_X +
            indent +
            row.node.w / 2,
          y: rowY + row.node.h / 2,
          w: row.node.w,
          h: row.node.h,
          treeIndex: row.node.treeIndex,
        });
        rowY += row.node.h + ROW_GAP;
      }
      spans.push(bandHeight);
      cursor = bandTop + bandHeight + BAND_GAP;
    }

    return {
      nodes: placed,
      groups: buildGroups({
        layout: "vertical",
        order: effectiveOrder(input.options.order, "vertical"),
        index: input.index,
        placed,
        rootColor: input.index.root.color,
      }),
      spans,
      notes: offsetsIgnoredNote(input),
    };
  },
};
