import { describe, expect, it } from "vitest";
import { analyzeContent } from "./analyze";
import { indexTree, measureDocument } from "./measure";
import { DEFAULT_ANIMATION_OPTIONS } from "../options";
import {
  collapsedDoc,
  linkedDoc,
  measureText,
  smallDoc,
} from "../testing/fixtures";

function signalsFor(
  doc: ReturnType<typeof smallDoc>,
  visualization?: "timeline",
) {
  doc.visualization = visualization;
  const measured = measureDocument(doc, DEFAULT_ANIMATION_OPTIONS, measureText);
  const index = indexTree(measured.nodes, doc.root.id);
  return {
    measured,
    index,
    signals: analyzeContent(
      measured.nodes,
      index,
      doc.relationships ?? [],
      doc.visualization,
    ),
  };
}

describe("analyzeContent", () => {
  it("scores root importance from visible descendants and depth", () => {
    const { signals } = signalsFor(smallDoc());
    expect(signals.nodeCount).toBe(10);
    expect(signals.maxDepth).toBe(2);
    expect(signals.branchCount).toBe(3);
    expect(signals.importance.get("root")).toBeCloseTo(11.2, 5);
    expect(signals.importance.get("alpha")).toBeCloseTo(2.6, 5);
    expect(signals.importance.get("alpha-1")).toBeCloseTo(1, 5);
  });

  it("adds relationship degree to importance", () => {
    const { signals } = signalsFor(linkedDoc());
    expect(signals.relationshipDegree.get("alpha-1")).toBe(2);
    expect(signals.relationshipDegree.get("beta-1")).toBe(2);
    expect(signals.relationshipDegree.get("gamma-1")).toBe(2);
    expect(signals.importance.get("alpha-1")).toBeCloseTo(2.8, 5);
  });

  it("does not count hidden descendants", () => {
    const { signals } = signalsFor(collapsedDoc());
    expect(signals.importance.get("branch")).toBeCloseTo(1, 5);
    expect(signals.nodeCount).toBe(2);
  });

  it("classifies timelines and ordered top-level labels as sequences", () => {
    expect(signalsFor(smallDoc(), "timeline").signals.kind).toBe("sequence");
    const doc = smallDoc();
    doc.root.children[0]!.text = "Step 1";
    doc.root.children[1]!.text = "Step 2";
    doc.root.children[2]!.text = "Step 3";
    expect(signalsFor(doc).signals.kind).toBe("sequence");
  });

  it("classifies three or more links with few branches as a network", () => {
    expect(signalsFor(linkedDoc()).signals.kind).toBe("network");
  });

  it("defaults to hierarchy", () => {
    expect(signalsFor(smallDoc()).signals.kind).toBe("hierarchy");
  });
});
