import type { MindMapDocument, MindMapNode } from "../../model";
import {
  DEFAULT_ANIMATION_OPTIONS,
  frameMargins,
  frameSize,
  THEMES,
  type AnimationOptions,
} from "../options";
import { analyzeContent } from "../structure/analyze";
import { indexTree, measureDocument } from "../structure/measure";
import type { StructureBuildInput } from "../structure/types";
import { resolveStyle } from "../styles";

export const measureText = (text: string, font: string): number => {
  const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 16);
  return text.length * size * 0.55;
};

export function makeDoc(
  rootText: string,
  branches: Array<{ id: string; text: string; leaves: string[] }>,
): MindMapDocument {
  const root: MindMapNode = {
    id: "root",
    text: rootText,
    children: branches.map((branch) => ({
      id: branch.id,
      text: branch.text,
      children: branch.leaves.map((text, index) => ({
        id: `${branch.id}-${index + 1}`,
        text,
        children: [],
      })),
    })),
  };
  return {
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    root,
  };
}

export function smallDoc(): MindMapDocument {
  return makeDoc("Launch", [
    { id: "alpha", text: "Alpha", leaves: ["Alpha one", "Alpha two"] },
    { id: "beta", text: "Beta", leaves: ["Beta one", "Beta two"] },
    { id: "gamma", text: "Gamma", leaves: ["Gamma one", "Gamma two"] },
  ]);
}

export function wideDoc(): MindMapDocument {
  return makeDoc("Roadmap", [
    {
      id: "discover",
      text: "Discover",
      leaves: ["Interviews", "Survey", "Insights", "Personas"],
    },
    { id: "define", text: "Define", leaves: ["Brief"] },
    { id: "design", text: "Design", leaves: ["Flows", "Mockups"] },
    { id: "build", text: "Build", leaves: ["API"] },
    {
      id: "test",
      text: "Test",
      leaves: ["Usability", "Regression", "Accessibility"],
    },
    { id: "launch", text: "Launch", leaves: ["Announcement"] },
  ]);
}

export function deepDoc(): MindMapDocument {
  return {
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    root: {
      id: "root",
      text: "Deep map",
      children: ["left", "right"].map((side) => ({
        id: side,
        text: side,
        children: [
          {
            id: `${side}-1`,
            text: `${side} level two`,
            children: [
              {
                id: `${side}-1-1`,
                text: `${side} level three`,
                children: [],
              },
            ],
          },
        ],
      })),
    },
  };
}

export function linkedDoc(): MindMapDocument {
  const doc = makeDoc("Connected", [
    { id: "alpha", text: "Alpha", leaves: ["Alpha one", "Alpha two"] },
    { id: "beta", text: "Beta", leaves: ["Beta one"] },
    { id: "gamma", text: "Gamma", leaves: ["Gamma one"] },
  ]);
  doc.relationships = [
    {
      id: "r1",
      from: "alpha-1",
      to: "beta-1",
      type: "supports",
      label: "supports beta",
    },
    {
      id: "r2",
      from: "beta-1",
      to: "gamma-1",
      type: "depends",
      label: "depends on gamma",
    },
    {
      id: "r3",
      from: "alpha-1",
      to: "gamma-1",
      type: "blocks",
      label: "blocks gamma",
    },
  ];
  return doc;
}

export function collapsedDoc(): MindMapDocument {
  return {
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    root: {
      id: "root",
      text: "Collapsed",
      children: [
        {
          id: "branch",
          text: "Hidden branch",
          collapsed: true,
          children: [
            { id: "hidden-1", text: "Hidden one", children: [] },
            { id: "hidden-2", text: "Hidden two", children: [] },
          ],
        },
      ],
    },
  };
}

export function offsetDoc(): MindMapDocument {
  const doc = makeDoc("Offsets", [
    { id: "branch", text: "Branch", leaves: ["Left leaf", "Right leaf"] },
  ]);
  const branch = doc.root.children[0]!;
  branch.children[0]!.offset = { x: 0, y: 39 };
  branch.children[1]!.offset = { x: 0, y: -39 };
  return doc;
}

export function makeStructureInput(
  doc: MindMapDocument,
  overrides: Partial<AnimationOptions> = {},
): StructureBuildInput {
  const options: AnimationOptions = {
    ...DEFAULT_ANIMATION_OPTIONS,
    ...overrides,
  };
  const measured = measureDocument(doc, options, measureText);
  const index = indexTree(measured.nodes, doc.root.id);
  const style = resolveStyle(options.presentation);
  return {
    rootId: doc.root.id,
    nodes: measured.nodes,
    index,
    relationships: doc.relationships ?? [],
    frame: frameSize(options.aspect),
    margins: frameMargins(options.aspect),
    theme: THEMES[options.theme],
    options,
    layoutHint: style.recipe.layoutHint,
    signals: analyzeContent(
      measured.nodes,
      index,
      doc.relationships ?? [],
      doc.visualization,
    ),
    measureText,
    style: style.recipe.flags,
    styleFallback: style.fallback,
  };
}
