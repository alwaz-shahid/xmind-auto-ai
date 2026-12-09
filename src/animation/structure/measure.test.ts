import { describe, expect, it } from "vitest";
import {
  DEFAULT_ANIMATION_OPTIONS,
  frameMargins,
  frameSize,
} from "../options";
import {
  boxFromPlaced,
  indexTree,
  measureDocument,
  overviewLabelSpace,
} from "./measure";
import {
  collapsedDoc,
  measureText,
  smallDoc,
} from "../testing/fixtures";

describe("measureDocument", () => {
  it("measures root, branch, and leaf cards at the documented widths", () => {
    const measured = measureDocument(
      smallDoc(),
      DEFAULT_ANIMATION_OPTIONS,
      measureText,
    );
    expect(measured.byId.get("root")?.w).toBe(264);
    expect(measured.byId.get("alpha")?.w).toBe(224);
    expect(measured.byId.get("alpha-1")?.w).toBe(200);
    expect(measured.byId.get("root")?.lines.length).toBeGreaterThan(0);
  });

  it("drops descendants of collapsed nodes", () => {
    const measured = measureDocument(
      collapsedDoc(),
      DEFAULT_ANIMATION_OPTIONS,
      measureText,
    );
    expect(measured.nodes.map((node) => node.id)).toEqual(["root", "branch"]);
    expect(measured.byId.get("branch")?.collapsed).toBe(true);
    expect(measured.byId.get("branch")?.childIds).toEqual([]);
  });

  it("is deterministic", () => {
    const first = measureDocument(
      smallDoc(),
      DEFAULT_ANIMATION_OPTIONS,
      measureText,
    ).nodes;
    const second = measureDocument(
      smallDoc(),
      DEFAULT_ANIMATION_OPTIONS,
      measureText,
    ).nodes;
    expect(second).toEqual(first);
  });
});

describe("indexTree", () => {
  it("computes subtree heights and pre-order ids", () => {
    const measured = measureDocument(
      smallDoc(),
      DEFAULT_ANIMATION_OPTIONS,
      measureText,
    );
    const index = indexTree(measured.nodes, "root");
    expect(index.root.childIds).toEqual(["alpha", "beta", "gamma"]);
    expect(index.subtreeHeight("alpha")).toBe(142);
    expect(index.subtreeIds("alpha")).toEqual(["alpha", "alpha-1", "alpha-2"]);
    expect(index.visibleDescendantCount("alpha")).toBe(2);
    expect(index.maxDepthBelow("alpha")).toBe(1);
  });
});

describe("overviewLabelSpace", () => {
  it("derives fit scale, safe area, and reserved overlay zones", () => {
    const measured = measureDocument(
      smallDoc(),
      DEFAULT_ANIMATION_OPTIONS,
      measureText,
    );
    const bounds = boxFromPlaced(
      measured.nodes.map((node, i) => ({
        id: node.id,
        parentId: node.parentId,
        depth: node.depth,
        side: 0 as const,
        x: i * 420,
        y: 0,
        w: node.w,
        h: node.h,
        treeIndex: node.treeIndex,
      })),
      44,
    );
    const frame = frameSize("16:9");
    const space = overviewLabelSpace(
      bounds,
      frame,
      frameMargins("16:9"),
      DEFAULT_ANIMATION_OPTIONS,
    );
    expect(space.fitScale).toBeGreaterThanOrEqual(0.12);
    expect(space.fitScale).toBeLessThanOrEqual(1.6);
    expect(space.safe.width).toBeGreaterThan(0);
    expect(space.reserved).toHaveLength(1);

    const withOverlays = overviewLabelSpace(
      bounds,
      frame,
      frameMargins("16:9"),
      {
        ...DEFAULT_ANIMATION_OPTIONS,
        titleCard: true,
        captions: true,
      },
    );
    expect(withOverlays.reserved).toHaveLength(3);
  });
});
