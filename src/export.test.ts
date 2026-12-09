import { describe, expect, it } from "vitest";
import { createSvg } from "./export";
import { jsonToMindMap, jsonToVisualization, setNodeShape } from "./model";

describe("mind map image export", () => {
  it("renders converted JSON as an escaped, connected SVG graphic", () => {
    const document = jsonToMindMap(
      { greeting: "<hello & goodbye>" },
      "sample",
    );
    const svg = createSvg(document);

    expect(svg).toContain("<svg");
    expect(svg).toContain("<path");
    expect(svg).toContain("sample (object)");
    expect(svg).toContain("greeting: &quot;&lt;hello &amp;");
    expect(svg).toContain("goodbye&gt;&quot;");
    expect(svg).not.toContain('greeting: "<hello & goodbye>"');
  });

  it.each([
    ["rounded", '<rect x="'],
    ["pill", 'rx="26"'],
    ["ellipse", "<ellipse"],
    ["diamond", "<polygon"],
    ["note", "<path d="],
  ] as const)("exports the %s topic shape", (shape, expectedMarkup) => {
    const document = jsonToMindMap({ task: "Review" }, "shapes");
    const root = setNodeShape(document.root, document.root.children[0].id, shape);

    expect(createSvg({ ...document, root })).toContain(expectedMarkup);
  });

  it("exports proportional chart bars and network relationship edges", () => {
    const chart = jsonToVisualization(
      [{ month: "Jan", value: 5 }, { month: "Feb", value: 10 }],
      "Sales",
      "chart",
    );
    const network = jsonToVisualization(
      {
        nodes: [{ id: "app", label: "App" }, { id: "api", label: "API" }],
        edges: [
          {
            source: "app",
            target: "api",
            type: "depends",
            label: "calls",
            connector: "dotted",
          },
        ],
      },
      "Services",
      "network",
    );

    expect(createSvg(chart)).toContain('class="chart-bar"');
    expect(createSvg(network)).toContain('stroke-dasharray="2 5"');
    expect(createSvg(network)).toContain(">calls</text>");
  });

  it("exports topic line styles, labels, arrows, and colored cross-links", () => {
    const document = jsonToMindMap({ step: "Review" }, "Process");
    const rootId = document.root.id;
    const childId = document.root.children[0].id;
    const valid = {
      ...document,
      relationships: [
        {
          id: "rel",
          from: rootId,
          to: childId,
          label: "supports",
          type: "supports" as const,
          connector: "arrow" as const,
          color: "#db6471",
        },
      ],
      root: {
        ...document.root,
        children: [
          {
            ...document.root.children[0],
            connector: "elbow" as const,
            connectorLabel: "next",
          },
        ],
      },
    };
    const svg = createSvg(valid);

    expect(svg).toContain(" V ");
    expect(svg).toContain(">next</text>");
    expect(svg).toContain(">supports</text>");
    expect(svg).toContain('marker-end="url(#arrow-db6471)"');
  });
});
