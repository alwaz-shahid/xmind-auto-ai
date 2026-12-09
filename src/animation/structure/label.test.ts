import { describe, expect, it } from "vitest";
import { labelBoxAt, labelSize, placeLabel } from "./label";
import type { LabelSpace } from "./label";
import { intersects } from "./measure";
import type { Box } from "./types";
import { measureText } from "../testing/fixtures";

const safe: Box = {
  minX: -1000,
  minY: -1000,
  maxX: 1000,
  maxY: 1000,
  width: 2000,
  height: 2000,
  cx: 0,
  cy: 0,
};

function box(cx: number, cy: number, width = 80, height = 24): Box {
  return {
    minX: cx - width / 2,
    minY: cy - height / 2,
    maxX: cx + width / 2,
    maxY: cy + height / 2,
    width,
    height,
    cx,
    cy,
  };
}

describe("label placement", () => {
  it("measures labels with the rendering font and padding", () => {
    const size = labelSize("hello", measureText);
    expect(size.height).toBe(24);
    expect(size.width).toBeGreaterThan(18);
  });

  it("moves a label away from a card", () => {
    const space = {
      nodes: [box(100, 0, 220, 8)],
      labels: [],
      safe,
      reserved: [],
    };
    const result = placeLabel({
      text: "relationship",
      points: [
        { x: 0, y: 0 },
        { x: 200, y: 0 },
      ],
      lengths: [200],
      totalLength: 200,
      measureText,
      space,
    });
    expect(result.box).not.toBeNull();
    expect(intersects(result.box!, space.nodes[0]!)).toBe(false);
  });

  it("keeps labels from overlapping each other", () => {
    const space: LabelSpace = {
      nodes: [],
      labels: [],
      safe,
      reserved: [],
    };
    const request = {
      text: "first label",
      points: [
        { x: 0, y: 0 },
        { x: 400, y: 0 },
      ],
      lengths: [400],
      totalLength: 400,
      measureText,
      space,
    };
    const first = placeLabel(request);
    expect(first.box).not.toBeNull();
    space.labels.push(first.box!);
    const second = placeLabel({ ...request, text: "second label" });
    expect(second.box).not.toBeNull();
    expect(intersects(first.box!, second.box!)).toBe(false);
  });

  it("rejects candidates outside the safe area", () => {
    const result = placeLabel({
      text: "label",
      points: [
        { x: 0, y: 0 },
        { x: 0.1, y: 0 },
      ],
      lengths: [0.1],
      totalLength: 0.1,
      measureText,
      space: {
        nodes: [],
        labels: [],
        safe: box(0, 0, 0.01, 0.01),
        reserved: [],
      },
    });
    expect(result.box).toBeNull();
    expect(result.crowded).toBe(true);
  });

  it("is deterministic", () => {
    const request = {
      text: "label",
      points: [
        { x: 0, y: 0 },
        { x: 200, y: 80 },
      ],
      lengths: [Math.hypot(200, 80)],
      totalLength: Math.hypot(200, 80),
      measureText,
      space: { nodes: [], labels: [], safe, reserved: [] },
    };
    expect(placeLabel(request)).toEqual(placeLabel(request));
  });

  it("keeps a fallback midpoint box available for tree labels", () => {
    const points = [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
    ];
    const fallback = labelBoxAt(
      points,
      [200],
      200,
      0.5,
      0,
      "tree label",
      measureText,
    );
    expect(fallback.cx).toBe(100);
  });
});
