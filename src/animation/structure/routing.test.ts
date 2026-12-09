import { describe, expect, it } from "vitest";
import { twoSidedStrategy } from "./strategies/two-sided";
import { verticalStrategy } from "./strategies/vertical";
import { compactStrategy } from "./strategies/compact";
import { timelineStrategy } from "./strategies/timeline";
import {
  boxFromPlaced,
  intersects,
  nodeBox,
  overviewLabelSpace,
} from "./measure";
import {
  makeStructureInput,
  linkedDoc,
  measureText,
} from "../testing/fixtures";
import {
  BoxGrid,
  clipToBox,
  countCardHits,
  relationshipCandidates,
  roundedOrthogonal,
  routeRelationships,
  routeTreeEdges,
  type RouteInput,
} from "./routing";
import type { LabelSpace } from "./label";
import type { LayoutStrategy, PlacedNode } from "./types";
import type { AnimationOptions } from "../options";

function routeInput(
  strategy: LayoutStrategy,
  doc = linkedDoc(),
  overrides: Partial<AnimationOptions> = {},
): RouteInput {
  const input = makeStructureInput(doc, overrides);
  const draft = strategy.build(input);
  const bounds = boxFromPlaced(draft.nodes, 44);
  const overview = overviewLabelSpace(
    bounds,
    input.frame,
    input.margins,
    input.options,
  );
  const space: LabelSpace = {
    nodes: draft.nodes.map((node) => nodeBox(node)),
    labels: [],
    safe: overview.safe,
    reserved: overview.reserved,
  };
  return {
    layout: strategy.kind,
    nodes: draft.nodes,
    index: input.index,
    relationships: input.relationships,
    options: input.options,
    style: input.style,
    measureText,
    space,
  };
}

describe("clipToBox", () => {
  it("returns a point on the card boundary toward the target", () => {
    const box = nodeBox({ x: 0, y: 0, w: 200, h: 100 });
    const point = clipToBox(
      { x: 0, y: 0 },
      { x: 300, y: 0 },
      box,
    );
    expect(point.x).toBeCloseTo(100, 5);
    expect(point.y).toBeCloseTo(0, 5);
  });
});

describe("routeTreeEdges", () => {
  it("uses card boundaries for two-sided tree edges", () => {
    const input = routeInput(twoSidedStrategy);
    const result = routeTreeEdges(input);
    expect(result.edges).toHaveLength(input.nodes.length - 1);
    for (const edge of result.edges) {
      const start = edge.points[0]!;
      const end = edge.points[edge.points.length - 1]!;
      expect(Number.isFinite(start.x)).toBe(true);
      expect(Number.isFinite(end.x)).toBe(true);
    }
  });

  it("routes every stacked layout without throwing", () => {
    for (const strategy of [verticalStrategy, compactStrategy]) {
      const input = routeInput(strategy);
      const result = routeTreeEdges(input);
      expect(result.edges).toHaveLength(input.nodes.length - 1);
      for (const edge of result.edges) {
        expect(edge.totalLength).toBeGreaterThan(0);
        expect(edge.points.length).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it("runs root-to-stop edges along the timeline rail and drops into the card", () => {
    const input = routeInput(timelineStrategy);
    const result = routeTreeEdges(input);
    const root = input.nodes.find((node) => node.depth === 0)!;
    const stops = input.nodes.filter((node) => node.parentId === root.id);

    for (const stop of stops) {
      const edge = result.edges.find((item) => item.to === stop.id)!;
      expect(edge.points[0]).toEqual({
        x: root.x + root.w / 2,
        y: root.y,
      });
      expect(edge.points.some((point) => point.x === stop.x && point.y === 0))
        .toBe(true);
      expect(edge.points.at(-1)).toEqual({
        x: stop.x,
        y: stop.y - stop.h / 2,
      });
    }
  });

  it("routes timeline descendants from the parent bottom to the child top", () => {
    const input = routeInput(timelineStrategy);
    const result = routeTreeEdges(input);
    for (const edge of result.edges) {
      const from = input.nodes.find((node) => node.id === edge.from)!;
      if (from.depth === 0) continue;
      const to = input.nodes.find((node) => node.id === edge.to)!;
      expect(edge.points[0]).toEqual({ x: from.x, y: from.y + from.h / 2 });
      expect(edge.points.at(-1)).toEqual({ x: to.x, y: to.y - to.h / 2 });
    }
  });

  it("drops down a portrait rail from the root into each stop", () => {
    const input = routeInput(timelineStrategy, linkedDoc(), {
      aspect: "9:16",
    });
    const result = routeTreeEdges(input);
    const root = input.nodes.find((node) => node.depth === 0)!;
    const stops = input.nodes.filter((node) => node.parentId === root.id);

    expect(stops.length).toBeGreaterThan(1);
    for (const stop of stops) {
      const edge = result.edges.find((item) => item.to === stop.id)!;
      expect(edge.points[0]).toEqual({
        x: root.x,
        y: root.y + root.h / 2,
      });
      expect(
        edge.points.some((point) => point.x === 0 && point.y === stop.y),
      ).toBe(true);
      expect(edge.points.at(-1)).toEqual({
        x: stop.x - stop.w / 2,
        y: stop.y,
      });
    }
  });
});

describe("routeRelationships", () => {
  it("clips relationship endpoints to the source and target cards", () => {
    const input = routeInput(twoSidedStrategy);
    const result = routeRelationships(input);
    expect(result.edges).toHaveLength(3);
    for (const edge of result.edges) {
      const from = input.nodes.find((node) => node.id === edge.from)!;
      const to = input.nodes.find((node) => node.id === edge.to)!;
      const start = edge.points[0]!;
      const end = edge.points[edge.points.length - 1]!;
      const fromBox = nodeBox(from);
      const toBox = nodeBox(to);
      expect(
        Math.min(
          Math.abs(start.x - fromBox.minX),
          Math.abs(start.x - fromBox.maxX),
          Math.abs(start.y - fromBox.minY),
          Math.abs(start.y - fromBox.maxY),
        ),
      ).toBeLessThan(1);
      expect(
        Math.min(
          Math.abs(end.x - toBox.minX),
          Math.abs(end.x - toBox.maxX),
          Math.abs(end.y - toBox.minY),
          Math.abs(end.y - toBox.maxY),
        ),
      ).toBeLessThan(1);
    }
  });

  it("places labels that fit and reports the ones that cannot", () => {
    const input = routeInput(twoSidedStrategy);
    const result = routeRelationships(input);
    const labelled = result.edges.filter((edge) => Boolean(edge.label));
    const placed = labelled.filter((edge) => Boolean(edge.labelBox));
    expect(labelled).toHaveLength(3);
    expect(placed.length).toBeGreaterThan(0);
    expect(result.unresolvedLabels).toBe(labelled.length - placed.length);
    for (const edge of placed) {
      expect(
        input.space.nodes.some((node) => intersects(edge.labelBox!, node)),
      ).toBe(false);
    }
  });

  it("is deterministic", () => {
    const first = routeRelationships(routeInput(twoSidedStrategy));
    const second = routeRelationships(routeInput(twoSidedStrategy));
    expect(second).toEqual(first);
  });
});

function customInput(blocker = true): RouteInput {
  const base = makeStructureInput(linkedDoc());
  const nodes: PlacedNode[] = [
    {
      id: "a",
      parentId: "root",
      depth: 1,
      side: -1,
      x: -400,
      y: 0,
      w: 200,
      h: 64,
      treeIndex: 1,
    },
    {
      id: "b",
      parentId: "root",
      depth: 1,
      side: 1,
      x: 400,
      y: 0,
      w: 200,
      h: 64,
      treeIndex: 2,
    },
  ];
  if (blocker) {
    nodes.push({
      id: "blocker",
      parentId: "root",
      depth: 1,
      side: 1,
      x: 0,
      y: 0,
      w: 260,
      h: 90,
      treeIndex: 3,
    });
  }
  const bounds = boxFromPlaced(nodes, 44);
  const overview = overviewLabelSpace(
    bounds,
    base.frame,
    base.margins,
    base.options,
  );
  const space: LabelSpace = {
    nodes: nodes.map((node) => nodeBox(node)),
    labels: [],
    safe: overview.safe,
    reserved: overview.reserved,
  };
  return {
    ...base,
    layout: "two-sided",
    nodes,
    relationships: [{ id: "ab", from: "a", to: "b", label: "crosses" }],
    space,
  };
}

describe("relationship candidates", () => {
  const start = { x: -200, y: 0 };
  const end = { x: 200, y: 0 };

  it("generates five curves and four gutters in a stable order", () => {
    const candidates = relationshipCandidates(start, end);
    expect(candidates).toHaveLength(9);
    for (const candidate of candidates) {
      expect(candidate.points[0]).toEqual(start);
      expect(candidate.points.at(-1)).toEqual(end);
    }
    expect(
      candidates.slice(0, 5).every((candidate) => candidate.bends === 0),
    ).toBe(true);
    expect(
      candidates.slice(5).every((candidate) => candidate.bends === 2),
    ).toBe(true);
  });

  it("routes a gutter outside the endpoint union", () => {
    const points = relationshipCandidates(start, end)[5]!.points;
    expect(Math.min(...points.map((point) => point.y))).toBeLessThan(-30);
  });

  it("rounds orthogonal corners", () => {
    const points = roundedOrthogonal([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ]);
    expect(points.length).toBeGreaterThan(3);
    expect(points[1]!.x).toBeLessThan(100);
  });
});

describe("BoxGrid", () => {
  it("finds boxes in 64-unit cells", () => {
    const box = nodeBox({ x: 0, y: 0, w: 100, h: 100 });
    const grid = new BoxGrid([box]);
    expect(grid.at(0, 0)).toEqual([0]);
    expect(grid.at(500, 500)).toEqual([]);
  });

  it("ignores sampled points near the endpoints", () => {
    const box = nodeBox({ x: 0, y: 0, w: 100, h: 100 });
    const grid = new BoxGrid([box]);
    expect(
      countCardHits(
        [{ x: 0, y: 0 }],
        grid,
        { x: 0, y: 0 },
        { x: 400, y: 0 },
        new Set(),
      ),
    ).toBe(0);
    expect(
      countCardHits(
        [{ x: 0, y: 0 }],
        grid,
        { x: -400, y: 0 },
        { x: 400, y: 0 },
        new Set(),
      ),
    ).toBe(1);
  });
});

describe("obstacle-aware relationship routing", () => {
  it("chooses the straight curve in open space", () => {
    const result = routeRelationships(customInput(false));
    expect(result.edges[0]!.points).toHaveLength(25);
  });

  it("chooses a route that avoids an intervening card", () => {
    const input = customInput();
    const result = routeRelationships(input);
    const blocker = nodeBox(input.nodes[2]!);
    expect(result.routeBlocked).toBe(false);
    for (const point of result.edges[0]!.points) {
      const inside =
        point.x > blocker.minX &&
        point.x < blocker.maxX &&
        point.y > blocker.minY &&
        point.y < blocker.maxY;
      expect(inside).toBe(false);
    }
  });

  it("reports a blocked route when every candidate crosses a card", () => {
    const input = customInput();
    input.nodes = [
      ...input.nodes.slice(0, 2),
      {
        id: "blocker",
        parentId: "root",
        depth: 1,
        side: 1,
        x: 0,
        y: 0,
        w: 2000,
        h: 2000,
        treeIndex: 3,
      },
    ];
    input.space.nodes = input.nodes.map((node) => nodeBox(node));
    const result = routeRelationships(input);
    expect(result.routeBlocked).toBe(true);
  });

  it("hides a relationship label when no candidate can place it", () => {
    const input = customInput();
    input.space.safe = {
      minX: -10,
      minY: -10,
      maxX: 10,
      maxY: 10,
      width: 20,
      height: 20,
      cx: 0,
      cy: 0,
    };
    const result = routeRelationships(input);
    expect(result.unresolvedLabels).toBe(1);
    expect(result.edges[0]!.labelBox).toBeUndefined();
  });
});
