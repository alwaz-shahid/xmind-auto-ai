import { describe, expect, it } from "vitest";
import { intersects, nodeBox } from "../measure";
import {
  deepDoc,
  makeDoc,
  makeStructureInput,
  offsetDoc,
  smallDoc,
} from "../../testing/fixtures";
import { timelineStrategy } from "./timeline";

const RAIL_DROP = 26;
const STOP_LEAD = 72;

function build(doc = smallDoc()) {
  return timelineStrategy.build(
    makeStructureInput(doc, { layout: "timeline" }),
  );
}

function buildPortrait(doc = smallDoc()) {
  return timelineStrategy.build(
    makeStructureInput(doc, { layout: "timeline", aspect: "9:16" }),
  );
}

function byId(draft: ReturnType<typeof build>) {
  return new Map(draft.nodes.map((node) => [node.id, node]));
}

describe("timelineStrategy", () => {
  it("puts the root on the rail and stops in document order", () => {
    const draft = build();
    const nodes = byId(draft);
    const root = nodes.get("root")!;
    const alpha = nodes.get("alpha")!;
    const beta = nodes.get("beta")!;
    const gamma = nodes.get("gamma")!;

    expect(root.x).toBe(0);
    expect(root.y).toBe(0);
    expect(root.side).toBe(0);
    expect(alpha.x).toBeLessThan(beta.x);
    expect(beta.x).toBeLessThan(gamma.x);
    expect(beta.x - alpha.x).toBeCloseTo(gamma.x - beta.x, 6);
    for (const stop of [alpha, beta, gamma]) {
      expect(stop.side).toBe(1);
      expect(stop.y - stop.h / 2).toBeCloseTo(RAIL_DROP, 6);
    }
  });

  it("stacks descendants beneath their stop with depth indentation", () => {
    const draft = build(deepDoc());
    const nodes = byId(draft);
    const left = nodes.get("left")!;
    const leftTwo = nodes.get("left-1")!;
    const leftThree = nodes.get("left-1-1")!;

    expect(leftTwo.y).toBeGreaterThan(left.y + left.h / 2);
    expect(leftThree.y).toBeGreaterThan(leftTwo.y + leftTwo.h / 2);
    expect(
      leftThree.x - leftThree.w / 2 - (leftTwo.x - leftTwo.w / 2),
    ).toBeCloseTo(22, 6);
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

  it("keeps all placed cards inside the draft bounds", () => {
    const draft = build();
    for (const node of draft.nodes) {
      expect(node.x - node.w / 2).toBeGreaterThanOrEqual(-1000);
      expect(node.x + node.w / 2).toBeLessThanOrEqual(3000);
    }
  });

  it("builds one chapter per stop whose follow framing excludes the root", () => {
    const draft = build();
    const root = draft.nodes.find((node) => node.depth === 0)!;
    expect(draft.groups).toHaveLength(3);
    expect(draft.groups.map((group) => group.key)).toEqual([
      "alpha",
      "beta",
      "gamma",
    ]);
    for (const group of draft.groups) {
      expect(group.nodeIds).toContain(group.key);
      expect(group.followFocus.minX).toBeGreaterThan(
        root.x + root.w / 2,
      );
    }
  });

  it("ignores offsets and reports it", () => {
    const draft = build(offsetDoc());
    expect(draft.notes.map((note) => note.code)).toContain("offsets-ignored");
  });

  it("reports one height span per stop", () => {
    const draft = build();
    expect(draft.spans).toHaveLength(3);
    expect(draft.spans.every((span) => span > RAIL_DROP)).toBe(true);
  });

  it("handles a document with no branches", () => {
    const draft = build(makeDoc("Only root", []));
    expect(draft.nodes).toHaveLength(1);
    expect(draft.spans).toEqual([]);
    expect(draft.groups).toEqual([]);
  });

  it("stacks stops down a vertical rail for portrait video", () => {
    const draft = buildPortrait();
    const nodes = byId(draft);
    const root = nodes.get("root")!;
    const stops = ["alpha", "beta", "gamma"].map((id) => nodes.get(id)!);

    expect(root.x).toBe(0);
    expect(root.y).toBe(0);
    expect(stops[0]!.y).toBeGreaterThan(root.y + root.h / 2 + STOP_LEAD);
    expect(stops[0]!.y).toBeLessThan(stops[1]!.y);
    expect(stops[1]!.y).toBeLessThan(stops[2]!.y);
    for (const stop of stops) {
      expect(stop.side).toBe(1);
      expect(stop.x - stop.w / 2).toBeCloseTo(STOP_LEAD, 6);
    }
  });

  it("indents portrait descendants to the right below each stop", () => {
    const draft = buildPortrait(deepDoc());
    const nodes = byId(draft);
    const left = nodes.get("left")!;
    const leftTwo = nodes.get("left-1")!;
    const leftThree = nodes.get("left-1-1")!;

    expect(leftTwo.y).toBeGreaterThan(left.y + left.h / 2);
    expect(leftThree.y).toBeGreaterThan(leftTwo.y + leftTwo.h / 2);
    expect(leftTwo.x - leftTwo.w / 2).toBeCloseTo(STOP_LEAD, 6);
    expect(
      leftThree.x - leftThree.w / 2 - (leftTwo.x - leftTwo.w / 2),
    ).toBeCloseTo(22, 6);
    expect(leftThree.x + leftThree.w / 2).toBeLessThan(1200);
  });

  it("never overlaps cards in a portrait rail", () => {
    const draft = buildPortrait(deepDoc());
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

  it("frames portrait stops without the root and reports one span each", () => {
    const draft = buildPortrait();
    const root = draft.nodes.find((node) => node.depth === 0)!;
    expect(draft.groups).toHaveLength(3);
    expect(draft.spans).toHaveLength(3);
    expect(draft.spans.every((span) => span > 0)).toBe(true);
    for (const group of draft.groups) {
      expect(group.followFocus.minY).toBeGreaterThan(root.y + root.h / 2);
    }
  });
});
