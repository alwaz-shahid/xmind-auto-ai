import { describe, expect, it } from "vitest";
import { intersects, nodeBox } from "../measure";
import {
  makeStructureInput,
  offsetDoc,
  smallDoc,
} from "../../testing/fixtures";
import { verticalStrategy } from "./vertical";

function build(doc = smallDoc()) {
  return verticalStrategy.build(makeStructureInput(doc));
}

describe("verticalStrategy", () => {
  it("places the root at the top and bands in document order", () => {
    const draft = build();
    const byId = new Map(draft.nodes.map((node) => [node.id, node]));
    const root = byId.get("root")!;
    const alpha = byId.get("alpha")!;
    const beta = byId.get("beta")!;
    const gamma = byId.get("gamma")!;
    expect(root.x).toBe(0);
    expect(root.y).toBe(0);
    expect(alpha.y).toBeLessThan(beta.y);
    expect(beta.y).toBeLessThan(gamma.y);
    expect(alpha.y - root.y).toBeGreaterThan(root.h / 2 + 60);
  });

  it("orders each group top-to-bottom", () => {
    const draft = build();
    const byId = new Map(draft.nodes.map((node) => [node.id, node]));
    for (const group of draft.groups) {
      const ys = group.nodeIds.map((id) => byId.get(id)!.y);
      expect(ys).toEqual([...ys].sort((a, b) => a - b));
    }
  });

  it("excludes the root from follow framing", () => {
    const draft = build();
    const root = draft.nodes.find((node) => node.depth === 0)!;
    for (const group of draft.groups) {
      expect(group.followFocus.minY).toBeGreaterThan(
        root.y + root.h / 2,
      );
    }
  });

  it("never overlaps automatically placed cards", () => {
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

  it("ignores offsets and reports it", () => {
    const draft = build(offsetDoc());
    expect(draft.notes.map((note) => note.code)).toContain(
      "offsets-ignored",
    );
    const leaves = draft.nodes.filter((node) => node.depth === 2);
    expect(leaves[0]!.y).not.toBe(leaves[1]!.y);
  });

  it("reports one span per band", () => {
    const draft = build();
    expect(draft.spans).toHaveLength(3);
    expect(draft.spans.every((span) => span > 0)).toBe(true);
  });
});
