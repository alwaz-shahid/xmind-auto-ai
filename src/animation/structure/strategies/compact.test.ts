import { describe, expect, it } from "vitest";
import { intersects, nodeBox } from "../measure";
import {
  makeStructureInput,
  offsetDoc,
  smallDoc,
} from "../../testing/fixtures";
import { compactStrategy } from "./compact";

function build(doc = smallDoc()) {
  return compactStrategy.build(makeStructureInput(doc));
}

describe("compactStrategy", () => {
  it("puts the root at the center and balances branches across columns", () => {
    const draft = build();
    const byId = new Map(draft.nodes.map((node) => [node.id, node]));
    expect(byId.get("root")?.x).toBe(0);
    expect(byId.get("root")?.y).toBe(0);
    expect(byId.get("alpha")?.side).toBe(-1);
    expect(byId.get("beta")?.side).toBe(1);
    expect(byId.get("gamma")?.side).toBe(-1);
  });

  it("keeps document order within each column", () => {
    const draft = build();
    const left = draft.nodes.filter(
      (node) => node.depth === 1 && node.side === -1,
    );
    expect(left.map((node) => node.id)).toEqual(["alpha", "gamma"]);
    expect(left[0]!.y).toBeLessThan(left[1]!.y);
  });

  it("stacks descendants beneath their branch", () => {
    const draft = build();
    const byId = new Map(draft.nodes.map((node) => [node.id, node]));
    expect(byId.get("alpha-1")!.y).toBeGreaterThan(byId.get("alpha")!.y);
    expect(byId.get("alpha-2")!.y).toBeGreaterThan(
      byId.get("alpha-1")!.y,
    );
  });

  it("keeps the map compact without overlaps", () => {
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
    const maxX = Math.max(...draft.nodes.map((node) => node.x + node.w / 2));
    expect(maxX).toBeLessThan(900);
  });

  it("includes the root in follow framing", () => {
    const draft = build();
    const root = draft.nodes.find((node) => node.depth === 0)!;
    for (const group of draft.groups) {
      expect(group.followFocus.minY).toBeLessThanOrEqual(root.y);
      expect(group.followFocus.maxY).toBeGreaterThanOrEqual(root.y);
    }
  });

  it("ignores offsets and reports it", () => {
    const draft = build(offsetDoc());
    expect(draft.notes.map((note) => note.code)).toContain(
      "offsets-ignored",
    );
  });

  it("reports two column spans", () => {
    const draft = build();
    expect(draft.spans).toHaveLength(2);
    expect(draft.spans.every((span) => span > 0)).toBe(true);
  });
});
