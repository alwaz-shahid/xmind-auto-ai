import { describe, expect, it } from "vitest";
import {
  addChild,
  addSibling,
  createDocument,
  createConnectorPath,
  deleteNode,
  findNode,
  importJsonDocument,
  isMindMapDocument,
  jsonToMindMap,
  jsonToVisualization,
  layoutTree,
  moveSubtree,
  renameNode,
  resetLayout,
  setNodeShape,
  toMarkdown,
  validateDocument,
} from "./model";

describe("mind map model", () => {
  it("adds children and siblings without losing existing branches", () => {
    const document = createDocument();
    const withChild = addChild(document.root, document.root.id);
    const first = withChild.children[0];
    const withSibling = addSibling(withChild, first.id);

    expect(withSibling.children).toHaveLength(2);
    expect(withSibling.children[0].id).toBe(first.id);
    expect(withSibling.children[1].text).toBe("New topic");
  });

  it("deletes a full subtree and keeps the root", () => {
    const document = createDocument();
    const withChild = addChild(document.root, document.root.id);
    const child = withChild.children[0];
    const withGrandchild = addChild(withChild, child.id);
    const deleted = deleteNode(withGrandchild, child.id);

    expect(deleted.id).toBe(document.root.id);
    expect(deleted.children).toHaveLength(0);
  });

  it("lays out every expanded topic and hides collapsed descendants", () => {
    const document = createDocument();
    const withChild = addChild(document.root, document.root.id);
    const child = withChild.children[0];
    const withGrandchild = addChild(withChild, child.id);
    const expanded = layoutTree(withGrandchild);
    const collapsed = layoutTree({
      ...withGrandchild,
      children: [{ ...withGrandchild.children[0], collapsed: true }],
    });

    expect(expanded).toHaveLength(3);
    expect(collapsed).toHaveLength(2);
  });

  it("moves a topic and descendants together", () => {
    const document = createDocument();
    const withChild = addChild(document.root, document.root.id);
    const child = withChild.children[0];
    const withGrandchild = addChild(withChild, child.id);
    const grandchild = withGrandchild.children[0].children[0];
    const moved = moveSubtree(withGrandchild, child.id, { x: 12, y: -4 });

    expect(findNode(moved, child.id)?.offset).toEqual({ x: 12, y: -4 });
    expect(findNode(moved, grandchild.id)?.offset).toEqual({
      x: 12,
      y: -4,
    });
  });

  it("validates imported maps and exports nested Markdown", () => {
    const document = createDocument();
    const withChild = addChild(document.root, document.root.id);
    const imported = validateDocument(JSON.parse(JSON.stringify({
      version: 1,
      root: withChild,
    })));

    expect(toMarkdown(imported.root)).toContain("- My Mind Map\n  - New topic");
    expect(() => validateDocument({ version: 99 })).toThrow(
      "This file is not a supported mind map.",
    );
  });

  it("balances root branches across the left and right sides", () => {
    const document = createDocument();
    let root = document.root;
    for (let index = 0; index < 4; index += 1) {
      root = addChild(root, root.id);
    }

    const sides = layoutTree(root)
      .filter((item) => item.parentId === root.id)
      .map((item) => item.side);
    expect(sides).toContain(-1);
    expect(sides).toContain(1);
    expect(sides.filter((side) => side === -1)).toHaveLength(2);
    expect(sides.filter((side) => side === 1)).toHaveLength(2);
  });

  it("keeps unchanged maps intact and clears manual offsets", () => {
    const document = createDocument();
    const withChild = addChild(document.root, document.root.id);
    const child = withChild.children[0];
    const moved = moveSubtree(withChild, child.id, { x: 24, y: 8 });

    expect(renameNode(moved, child.id, child.text)).toBe(moved);
    expect(findNode(resetLayout(moved), child.id)?.offset).toBeUndefined();
    expect(resetLayout(withChild)).toBe(withChild);
  });

  it("converts nested objects and arrays into labeled visual topics", () => {
    const document = jsonToMindMap(
      {
        project: { name: "Mindful", active: true },
        milestones: ["Plan", { title: "Build", done: false }],
      },
      "roadmap",
    );
    const root = document.root;
    const project = root.children[0];
    const milestones = root.children[1];

    expect(root.text).toBe("roadmap (object)");
    expect(project.text).toBe("project (object)");
    expect(project.children.map((node) => node.text)).toEqual([
      'name: "Mindful"',
      "active: true",
    ]);
    expect(milestones.text).toBe("milestones (array)");
    expect(milestones.children[0].text).toBe('[0]: "Plan"');
    expect(milestones.children[1].text).toBe("[1] (object)");
    expect(milestones.children[1].children[0].text).toBe("title: \"Build\"");
  });

  it("visualizes primitive roots and rejects excessive JSON size or depth", () => {
    expect(jsonToMindMap(null, "empty.json").root.text).toBe("empty.json: null");
    let deeplyNested: unknown = 1;
    for (let index = 0; index < 17; index += 1) {
      deeplyNested = { child: deeplyNested };
    }
    expect(() => jsonToMindMap(deeplyNested)).toThrow(
      "JSON is too deeply nested",
    );
    expect(() => jsonToMindMap(Array.from({ length: 500 }, (_, index) => index))).toThrow(
      "JSON is too large to visualize",
    );
  });

  it("preserves native mind-map imports and converts other JSON structures", () => {
    const saved = createDocument();
    const native = importJsonDocument(saved, "saved");
    const ordinary = { version: 1, root: "ordinary data" };
    const visualized = importJsonDocument(ordinary);

    expect(native.root.id).toBe(saved.root.id);
    expect(isMindMapDocument(saved)).toBe(true);
    expect(isMindMapDocument(ordinary)).toBe(false);
    expect(visualized.root.text).toBe("JSON (object)");
    expect(visualized.root.children.map((node) => node.text)).toEqual([
      "version: 1",
      'root: "ordinary data"',
    ]);
  });

  it("sets, resets, and validates supported topic shapes", () => {
    const document = createDocument();
    const withChild = addChild(document.root, document.root.id);
    const childId = withChild.children[0].id;
    const shaped = setNodeShape(withChild, childId, "diamond");
    const imported = validateDocument({
      version: 1,
      root: shaped,
    });
    const invalidShape = validateDocument({
      version: 1,
      root: {
        ...shaped,
        children: [{ ...shaped.children[0], shape: "hexagon" }],
      },
    });

    expect(findNode(imported.root, childId)?.shape).toBe("diamond");
    expect(findNode(invalidShape.root, childId)?.shape).toBeUndefined();
    expect(findNode(setNodeShape(shaped, childId, undefined), childId)?.shape)
      .toBeUndefined();
  });

  it("visualizes JSON as flowcharts, timelines, charts, and org charts", () => {
    const flowchart = jsonToVisualization(
      { start: "Begin", decision: { ready: true } },
      "Process",
      "flowchart",
    ).root;
    const decision = flowchart.children.find((node) =>
      node.text.toLowerCase().includes("decision"),
    );
    const timeline = jsonToVisualization(
      [
        { date: "2026-06-01", title: "Ship" },
        { date: "2026-01-01", title: "Plan" },
      ],
      "Roadmap",
      "timeline",
    ).root;
    const chart = jsonToVisualization(
      [{ month: "Jan", sales: 4 }, { month: "Feb", sales: 10 }],
      "Sales",
      "chart",
    ).root;
    const orgChart = jsonToVisualization(
      [
        { id: "lead", name: "Lead", role: "Director" },
        { id: "dev", name: "Developer", role: "Engineer", reportsTo: "lead" },
      ],
      "Team",
      "orgchart",
    ).root;

    expect(flowchart.shape).toBe("pill");
    expect(decision?.shape).toBe("diamond");
    expect(timeline.children.map((node) => node.text)).toEqual([
      "1. 2026-01-01 · Plan",
      "2. 2026-06-01 · Ship",
    ]);
    expect(chart.text).toBe("Sales · sales");
    expect(chart.children[1].text).toContain("Feb");
    expect(chart.children[1].text).toContain("10");
    expect(chart.children[1].chartValue).toBe(10);
    expect(chart.children[1].chartRatio).toBe(1);
    const developer = orgChart.children[0].children.find((node) =>
      node.text.startsWith("Developer"),
    );
    expect(developer?.children[0].text).toBe('role: "Engineer"');
  });

  it("visualizes explicit network connections and rejects malformed chart data", () => {
    const networkDocument = jsonToVisualization(
      {
        nodes: [{ id: "app", label: "App" }, { id: "api", label: "API" }],
        edges: [
          {
            source: "app",
            target: "api",
            type: "depends",
            label: "HTTPS",
            connector: "arrow",
          },
        ],
      },
      "Services",
      "network",
    );
    const network = networkDocument.root;

    expect(network.children.map((node) => node.text)).toEqual(["App", "API"]);
    expect(networkDocument.relationships?.[0]).toMatchObject({
      from: "app",
      to: "api",
      connector: "arrow",
      label: "HTTPS",
      type: "depends",
    });
    const restored = importJsonDocument(networkDocument);
    expect(restored.visualization).toBe("network");
    expect(restored.relationships?.[0].label).toBe("HTTPS");
    expect(() =>
      jsonToVisualization(
        { nodes: [{ id: "same" }, { id: "same" }], edges: [] },
        "Broken",
        "network",
      ),
    ).toThrow("unique IDs");
    expect(() =>
      jsonToVisualization([{ label: "Jan", value: "not numeric" }], "Data", "chart"),
    ).toThrow("numeric field");
    expect(() =>
      jsonToVisualization(
        { nodes: [{ id: "one" }], edges: [{ from: "one", to: "missing" }] },
        "Broken",
        "network",
      ),
    ).toThrow("Network edges must reference known nodes");
  });

  it("validates and preserves styled parent connectors and cross-topic relationships", () => {
    const map = {
      version: 1,
      root: {
        id: "root",
        text: "Root",
        shape: "ellipse",
        children: [
          {
            id: "first",
            text: "First",
            shape: "diamond",
            connector: "elbow",
            connectorLabel: "starts",
            children: [],
          },
          { id: "second", text: "Second", shape: "note", children: [] },
        ],
      },
      relationships: [
        {
          id: "link",
          from: "first",
          to: "second",
          type: "supports",
          label: "explains",
          connector: "dotted",
          color: "#8d70c7",
        },
      ],
    };
    const imported = importJsonDocument(map);
    expect(imported.root.children[0].connector).toBe("elbow");
    expect(imported.relationships?.[0].connector).toBe("dotted");
    expect(() =>
      importJsonDocument({
        ...map,
        relationships: [{ id: "bad", from: "first", to: "unknown" }],
      }),
    ).toThrow("existing topic IDs");
  });

  it("generates curve, straight, and elbow connector paths", () => {
    expect(createConnectorPath(0, 0, 100, 50, "straight")).toBe("M 0 0 L 100 50");
    expect(createConnectorPath(0, 0, 100, 50, "elbow")).toBe(
      "M 0 0 H 50 V 50 H 100",
    );
    expect(createConnectorPath(0, 0, 100, 50, "curve")).toContain(" C ");
  });

  it("rejects chart records with missing or non-finite values", () => {
    expect(() =>
      jsonToVisualization(
        [{ label: "Jan", value: 4 }, { label: "Feb" }],
        "Data",
        "chart",
      ),
    ).toThrow("numeric field in every record");
    expect(() =>
      jsonToVisualization(
        [{ label: "Jan", value: Number.POSITIVE_INFINITY }],
        "Data",
        "chart",
      ),
    ).toThrow("numeric field in every record");
  });

  it("enforces visualization limits when timeline records contain large details", () => {
    const details = Object.fromEntries(
      Array.from({ length: 500 }, (_, index) => [`field${index}`, index]),
    );
    expect(() =>
      jsonToVisualization(
        [{ date: "2026-01-01", title: "Launch", details }],
        "Timeline",
        "timeline",
      ),
    ).toThrow("maximum 500 topics");
  });
});
