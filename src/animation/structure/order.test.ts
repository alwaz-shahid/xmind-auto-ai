import { describe, expect, it } from "vitest";
import type { MapRelationship } from "../../model";
import {
  assignSides,
  buildGroups,
  countCrossings,
  documentChildOrder,
  reduceCrossings,
  scoreAssignment,
} from "./order";
import { indexTree, measureDocument } from "./measure";
import type { PlacedNode } from "./types";
import { DEFAULT_ANIMATION_OPTIONS } from "../options";
import { measureText, smallDoc } from "../testing/fixtures";

function smallIndex() {
  const measured = measureDocument(
    smallDoc(),
    DEFAULT_ANIMATION_OPTIONS,
    measureText,
  );
  return indexTree(measured.nodes, "root");
}

describe("document child order", () => {
  it("starts from document order for every parent", () => {
    const index = smallIndex();
    const order = documentChildOrder(index);
    expect(order.get("root")).toEqual(["alpha", "beta", "gamma"]);
    expect(order.get("alpha")).toEqual(["alpha-1", "alpha-2"]);
  });
});

describe("side assignment", () => {
  it("alternates equal-height branches starting on the left", () => {
    const index = smallIndex();
    const { sides, candidate } = assignSides(index, []);
    expect(sides.get("alpha")).toBe(-1);
    expect(sides.get("beta")).toBe(1);
    expect(sides.get("gamma")).toBe(-1);
    expect(candidate).toBe("height");
  });

  it("scores imbalance and cross-side links", () => {
    expect(scoreAssignment({ left: 100, right: 100 }, 0)).toBe(0);
    expect(scoreAssignment({ left: 300, right: 100 }, 0)).toBeCloseTo(66.666, 2);
    expect(scoreAssignment({ left: 100, right: 100 }, 2)).toBe(16);
  });

  it("is deterministic", () => {
    const index = smallIndex();
    expect(assignSides(index, [])).toEqual(assignSides(index, []));
  });
});

describe("crossing counts", () => {
  const relation = (
    id: string,
    from: string,
    to: string,
  ): MapRelationship => ({ id, from, to });

  it("counts crossing segments but not shared endpoints", () => {
    const positions = new Map([
      ["a1", { x: 0, y: 0 }],
      ["a2", { x: 0, y: 100 }],
      ["b1", { x: 100, y: 0 }],
      ["b2", { x: 100, y: 100 }],
    ]);
    expect(
      countCrossings(positions, [
        relation("r1", "a1", "b2"),
        relation("r2", "a2", "b1"),
      ]),
    ).toBe(1);
    expect(
      countCrossings(positions, [
        relation("r1", "a1", "b1"),
        relation("r2", "a1", "b2"),
      ]),
    ).toBe(0);
  });

  it("ignores missing endpoints", () => {
    expect(
      countCrossings(new Map([["a", { x: 0, y: 0 }]]), [
        relation("r1", "a", "missing"),
      ]),
    ).toBe(0);
  });
});

describe("reduceCrossings", () => {
  const relation = (
    id: string,
    from: string,
    to: string,
  ): MapRelationship => ({ id, from, to });

  it("swaps adjacent siblings when crossings strictly decrease", () => {
    const order = new Map([
      ["root", ["a", "b"]],
      ["a", ["a1", "a2"]],
      ["b", ["b1", "b2"]],
    ]);
    const result = reduceCrossings({
      order,
      sides: new Map([
        ["a", -1 as const],
        ["b", 1 as const],
        ["a1", -1 as const],
        ["a2", -1 as const],
        ["b1", 1 as const],
        ["b2", 1 as const],
      ]),
      relationships: [
        relation("r1", "a1", "b2"),
        relation("r2", "a2", "b1"),
      ],
      positionsFor: (candidate) => {
        const positions = new Map([
          ["a1", { x: 0, y: 0 }],
          ["a2", { x: 0, y: 100 }],
        ]);
        (candidate.get("b") ?? []).forEach((id, index) => {
          positions.set(id, { x: 100, y: index * 100 });
        });
        return positions;
      },
    });
    expect(result.before).toBe(1);
    expect(result.after).toBe(0);
    expect(result.skipped).toBe(false);
    expect(result.order.get("b")).toEqual(["b2", "b1"]);
  });

  it("skips reordering above 120 relationships", () => {
    const relationships = Array.from({ length: 121 }, (_, index) =>
      relation(`r-${index}`, "a1", "b1"),
    );
    const result = reduceCrossings({
      order: new Map([["root", ["a", "b"]]]),
      relationships,
      positionsFor: () =>
        new Map([
          ["a1", { x: 0, y: 0 }],
          ["b1", { x: 100, y: 0 }],
        ]),
    });
    expect(result.skipped).toBe(true);
    expect(result.order.get("root")).toEqual(["a", "b"]);
  });
});

describe("buildGroups", () => {
  const index = smallIndex();
  const placements = (): PlacedNode[] => {
    const result: PlacedNode[] = [];
    const visit = (
      id: string,
      depth: number,
      side: -1 | 0 | 1,
      y: number,
    ): void => {
      const node = index.byId.get(id);
      if (!node) return;
      result.push({
        id,
        parentId: node.parentId,
        depth,
        side,
        x: side === -1 ? -200 : side === 1 ? 200 : 0,
        y,
        w: node.w,
        h: node.h,
        treeIndex: result.length,
      });
      node.childIds.forEach((childId, childIndex) =>
        visit(childId, depth + 1, side, y + childIndex * 80),
      );
    };
    visit("root", 0, 0, 0);
    return result;
  };

  it("makes branch groups for branch order on a stacked layout", () => {
    const groups = buildGroups({
      layout: "vertical",
      order: "branches",
      index,
      placed: placements(),
      rootColor: "#3976c7",
    });
    expect(groups.map((group) => group.title)).toEqual([
      "Alpha",
      "Beta",
      "Gamma",
    ]);
  });

  it("makes depth groups for depth order even when stacked", () => {
    const groups = buildGroups({
      layout: "vertical",
      order: "depth",
      index,
      placed: placements(),
      rootColor: "#3976c7",
    });
    expect(groups.map((group) => group.title)).toEqual(["Level 1", "Level 2"]);
  });
});
