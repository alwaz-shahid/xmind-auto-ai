import { describe, expect, it } from "vitest";
import { buildReport, type ReportInput } from "./report";
import { makeStructureInput, smallDoc } from "../testing/fixtures";

function baseInput(overrides: Partial<ReportInput> = {}): ReportInput {
  const input = makeStructureInput(smallDoc());
  return {
    layout: "two-sided",
    signals: input.signals,
    measured: input.index.byId,
    nodes: input.nodes.map((node, index) => ({
      id: node.id,
      parentId: node.parentId,
      depth: node.depth,
      side: 0,
      x: index * 120,
      y: 0,
      w: node.w,
      h: node.h,
      treeIndex: node.treeIndex,
    })),
    bounds: {
      minX: -100,
      minY: -100,
      maxX: 1300,
      maxY: 660,
      width: 1400,
      height: 760,
      cx: 700,
      cy: 380,
    },
    frame: input.frame,
    margins: input.margins,
    fitScale: 1,
    spans: [100, 100],
    crossings: 0,
    relationshipCount: 0,
    unresolvedRelationshipLabels: 0,
    treeLabelCrowded: false,
    routeBlocked: false,
    offsetsIgnored: false,
    manualOffsetOverlap: false,
    reorderSkipped: false,
    styleFallback: false,
    ...overrides,
  };
}

describe("buildReport", () => {
  it("reports direct metrics and no warnings for a clean map", () => {
    const { metrics, notes } = buildReport(baseInput());
    expect(metrics.layout).toBe("two-sided");
    expect(metrics.signalKind).toBe("hierarchy");
    expect(metrics.nodeCount).toBe(10);
    expect(metrics.maxDepth).toBe(2);
    expect(metrics.branchCount).toBe(3);
    expect(metrics.crossings).toBe(0);
    expect(metrics.branchImbalance).toBe(1);
    expect(metrics.fitScale).toBe(1);
    expect(notes).toEqual([]);
  });

  it("reports imbalance, crossings, small text, and occupancy", () => {
    const { metrics, notes } = buildReport(
      baseInput({
        spans: [100, 400],
        crossings: 5,
        relationshipCount: 2,
        fitScale: 0.2,
        bounds: {
          minX: 0,
          minY: 0,
          maxX: 20000,
          maxY: 20000,
          width: 20000,
          height: 20000,
          cx: 10000,
          cy: 10000,
        },
      }),
    );
    expect(metrics.branchImbalance).toBe(4);
    expect(metrics.occupancy).toBe(2);
    const codes = notes.map((note) => note.code);
    expect(codes).toContain("branch-imbalance");
    expect(codes).toContain("relationship-crossings");
    expect(codes).toContain("fit-scale-small");
    expect(codes).toContain("frame-occupancy-high");
  });

  it("reports hidden labels, crowded labels, blocked routes, and offset issues", () => {
    const { notes } = buildReport(
      baseInput({
        unresolvedRelationshipLabels: 2,
        treeLabelCrowded: true,
        routeBlocked: true,
        offsetsIgnored: true,
        manualOffsetOverlap: true,
        reorderSkipped: true,
        styleFallback: true,
      }),
    );
    const codes = notes.map((note) => note.code);
    expect(codes).toContain("relationship-label-hidden");
    expect(codes).toContain("tree-label-crowded");
    expect(codes).toContain("relationship-route-blocked");
    expect(codes).toContain("offsets-ignored");
    expect(codes).toContain("manual-offset-overlap");
    expect(codes).toContain("reorder-skipped");
    expect(codes).toContain("style-fallback");
    expect(
      notes.find((note) => note.code === "relationship-route-blocked")
        ?.severity,
    ).toBe("warning");
  });

  it("reports long topics", () => {
    const input = makeStructureInput(smallDoc());
    const measured = new Map(input.index.byId);
    const root = measured.get("root");
    if (!root) throw new Error("missing root");
    measured.set("root", {
      ...root,
      text: "A very long topic label that is definitely longer than forty two characters",
    });
    const { metrics, notes } = buildReport(
      baseInput({ measured, signals: input.signals }),
    );
    expect(metrics.longestLabel).toBeGreaterThan(42);
    expect(notes.map((note) => note.code)).toContain("long-topic");
  });

  it("reports low occupancy", () => {
    const { notes } = buildReport(
      baseInput({
        bounds: {
          minX: 0,
          minY: 0,
          maxX: 100,
          maxY: 100,
          width: 100,
          height: 100,
          cx: 50,
          cy: 50,
        },
        fitScale: 0.4,
      }),
    );
    expect(notes.map((note) => note.code)).toContain("frame-occupancy-low");
  });
});
