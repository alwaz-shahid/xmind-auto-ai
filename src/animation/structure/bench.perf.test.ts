import { describe, expect, it } from "vitest";
import { DEFAULT_ANIMATION_OPTIONS } from "../options";
import { compileScene } from "../scene";
import { measureText, smallDoc } from "../testing/fixtures";
import type { MapRelationship, MindMapDocument, MindMapNode } from "../../model";

function benchmarkDoc(): MindMapDocument {
  const leaves: MindMapNode[] = Array.from({ length: 399 }, (_, index) => ({
    id: `leaf-${index}`,
    text: `Detail ${index + 1}`,
    children: [],
  }));
  let cursor = 0;
  const branches: MindMapNode[] = Array.from({ length: 20 }, (_, branch) => ({
    id: `branch-${branch}`,
    text: `Branch ${branch + 1}`,
    children: Array.from({ length: 4 }, (_, group) => {
      const children = leaves.slice(cursor, cursor + 5);
      cursor += 5;
      return {
        id: `group-${branch}-${group}`,
        text: `Group ${branch + 1}.${group + 1}`,
        children,
      };
    }),
  }));
  const relationships: MapRelationship[] = Array.from(
    { length: 50 },
    (_, index) => ({
      id: `rel-${index}`,
      from: branches[index % branches.length].id,
      to: branches[(index + 3) % branches.length].id,
      label: `Link ${index + 1}`,
    }),
  );
  return {
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    root: { id: "root", text: "Benchmark", children: branches },
    relationships,
  };
}

const benchEnabled = Boolean(
  (globalThis as { process?: { env?: Record<string, string | undefined> } })
    .process?.env?.STRUCTURE_BENCH,
);

describe.skipIf(!benchEnabled)("structure benchmark", () => {
  it("compiles 500 nodes and 50 relationships under 250 ms", () => {
    const options = {
      ...DEFAULT_ANIMATION_OPTIONS,
      aspect: "16:9" as const,
      layout: "two-sided" as const,
      durationSeconds: 10,
    };
    compileScene(smallDoc(), options, { measureText });
    const doc = benchmarkDoc();
    const started = performance.now();
    const scene = compileScene(doc, options, { measureText });
    const elapsed = performance.now() - started;
    expect(scene.nodes.length).toBe(500);
    expect(scene.edges.filter((edge) => edge.isRelationship)).toHaveLength(50);
    expect(elapsed).toBeLessThan(250);
  });
});
