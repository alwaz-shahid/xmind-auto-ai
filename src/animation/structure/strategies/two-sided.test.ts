import { describe, expect, it } from "vitest";
import { intersects, nodeBox } from "../measure";
import {
  makeStructureInput,
  offsetDoc,
  smallDoc,
} from "../../testing/fixtures";
import { twoSidedStrategy } from "./two-sided";

function build(doc = smallDoc()) {
  return twoSidedStrategy.build(makeStructureInput(doc));
}

describe("twoSidedStrategy", () => {
  it("places the root at the origin and alternates equal branches", () => {
    const draft = build();
    const byId = new Map(draft.nodes.map((node) => [node.id, node]));
    expect(byId.get("root")?.x).toBe(0);
    expect(byId.get("root")?.y).toBe(0);
    expect(byId.get("alpha")?.side).toBe(-1);
    expect(byId.get("beta")?.side).toBe(1);
    expect(byId.get("gamma")?.side).toBe(-1);
  });

  it("keeps every parent before its children", () => {
    const draft = build();
    const order = new Map(draft.nodes.map((node, index) => [node.id, index]));
    for (const node of draft.nodes) {
      if (!node.parentId) continue;
      expect(order.get(node.id)!).toBeGreaterThan(order.get(node.parentId)!);
    }
  });

  it("places automatically without overlapping cards", () => {
    const draft = build();
    for (let i = 0; i < draft.nodes.length; i += 1) {
      for (let j = i + 1; j < draft.nodes.length; j += 1) {
        expect(
          intersects(
            nodeBox(draft.nodes[i]!, 4),
            nodeBox(draft.nodes[j]!, 4),
          ),
        ).toBe(false);
      }
    }
  });

  it("builds one branch group per top-level branch in document order", () => {
    const draft = build();
    expect(draft.groups.map((group) => group.title)).toEqual([
      "Alpha",
      "Beta",
      "Gamma",
    ]);
    expect(draft.groups[0]!.nodeIds[0]).toBe("alpha");
    expect(draft.groups[0]!.followFocus.minX).toBeGreaterThan(
      draft.groups[0]!.focus.minX,
    );
    expect(draft.groups[0]!.followFocus.width).toBeLessThan(
      draft.groups[0]!.focus.width,
    );
  });

  it("honors manual offsets and reports overlaps they introduce", () => {
    const draft = build(offsetDoc());
    const byId = new Map(draft.nodes.map((node) => [node.id, node]));
    expect(byId.get("branch-1")?.y).toBe(byId.get("branch-2")?.y);
    expect(draft.notes.map((note) => note.code)).toContain(
      "manual-offset-overlap",
    );
  });

  it("reports spans for the two sides", () => {
    const draft = build();
    expect(draft.spans).toHaveLength(2);
    expect(draft.spans.every((span) => span > 0)).toBe(true);
  });

  it("is deterministic", () => {
    expect(build()).toEqual(build());
  });
});
