import { describe, expect, it } from "vitest";
import { buildStructure, STRATEGIES } from "./index";
import { boxFromPlaced } from "./measure";
import {
  linkedDoc,
  makeStructureInput,
  offsetDoc,
  smallDoc,
} from "../testing/fixtures";

describe("buildStructure", () => {
  it("selects a strategy from the frame shape", () => {
    expect(
      buildStructure(makeStructureInput(smallDoc(), { aspect: "16:9" }))
        .layout,
    ).toBe("two-sided");
    expect(
      buildStructure(makeStructureInput(smallDoc(), { aspect: "1:1" }))
        .layout,
    ).toBe("compact");
    expect(
      buildStructure(makeStructureInput(smallDoc(), { aspect: "9:16" }))
        .layout,
    ).toBe("vertical");
  });

  it("honors an explicit layout override", () => {
    expect(
      buildStructure(
        makeStructureInput(smallDoc(), {
          aspect: "16:9",
          layout: "vertical",
        }),
      ).layout,
    ).toBe("vertical");
  });

  it("keeps every placed card inside the padded bounds", () => {
    for (const aspect of ["16:9", "1:1", "9:16"] as const) {
      const input = makeStructureInput(smallDoc(), { aspect });
      const plan = buildStructure(input);
      for (const node of plan.nodes) {
        const box = {
          minX: node.x - node.w / 2,
          minY: node.y - node.h / 2,
          maxX: node.x + node.w / 2,
          maxY: node.y + node.h / 2,
          width: node.w,
          height: node.h,
          cx: node.x,
          cy: node.y,
        };
        expect(box.minX).toBeGreaterThanOrEqual(plan.bounds.minX);
        expect(box.maxX).toBeLessThanOrEqual(plan.bounds.maxX);
        expect(box.minY).toBeGreaterThanOrEqual(plan.bounds.minY);
        expect(box.maxY).toBeLessThanOrEqual(plan.bounds.maxY);
      }
      expect(plan.metrics.fitScale).toBeGreaterThanOrEqual(0.12);
      expect(plan.metrics.fitScale).toBeLessThanOrEqual(1.6);
    }
  });

  it("routes one tree edge per non-root node plus every relationship", () => {
    const input = makeStructureInput(linkedDoc());
    const plan = buildStructure(input);
    expect(plan.edges).toHaveLength(input.nodes.length - 1 + 3);
    expect(plan.edges.filter((edge) => edge.isRelationship)).toHaveLength(3);
  });

  it("reports offsets ignored in stacked layouts", () => {
    for (const aspect of ["1:1", "9:16"] as const) {
      const plan = buildStructure(
        makeStructureInput(offsetDoc(), { aspect }),
      );
      expect(plan.notes.map((note) => note.code)).toContain(
        "offsets-ignored",
      );
    }
  });

  it("surfaces the style fallback in notes", () => {
    const plan = buildStructure(
      makeStructureInput(smallDoc(), {
        presentation: "unknown" as never,
      }),
    );
    expect(plan.notes.map((note) => note.code)).toContain(
      "style-fallback",
    );
  });

  it("uses the timeline rail for the timeline style", () => {
    const plan = buildStructure(
      makeStructureInput(smallDoc(), { presentation: "timeline" }),
    );
    expect(plan.layout).toBe("timeline");
    expect(plan.notes.map((note) => note.code)).not.toContain(
      "style-fallback",
    );
  });

  it("does not mutate the document or options", () => {
    const doc = offsetDoc();
    const snapshot = JSON.stringify(doc);
    const input = makeStructureInput(doc, {
      aspect: "9:16",
      order: "left-right",
    });
    const optionsBefore = JSON.stringify(input.options);
    buildStructure(input);
    expect(JSON.stringify(doc)).toBe(snapshot);
    expect(JSON.stringify(input.options)).toBe(optionsBefore);
  });

  it("is deterministic for every layout", () => {
    for (const aspect of ["16:9", "1:1", "9:16"] as const) {
      const input = makeStructureInput(linkedDoc(), { aspect });
      expect(buildStructure(input)).toEqual(buildStructure(input));
    }
  });

  it("exposes one strategy per layout kind", () => {
    expect(Object.keys(STRATEGIES).sort()).toEqual([
      "compact",
      "timeline",
      "two-sided",
      "vertical",
    ]);
  });

  it("computes bounds from placed cards with the shared padding", () => {
    const plan = buildStructure(makeStructureInput(smallDoc()));
    expect(boxFromPlaced(plan.nodes, 44)).toEqual(plan.bounds);
  });
});
