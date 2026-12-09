import { describe, expect, it } from "vitest";
import type { MindMapDocument } from "../model";
import { DEFAULT_ANIMATION_OPTIONS, type AnimationOptions } from "./options";
import { compileScene, type MeasureText } from "./scene";
import { renderSceneFrame } from "./render";

const measureText: MeasureText = (text, font) => {
  const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 16);
  return text.length * size * 0.55;
};

function makeDoc(): MindMapDocument {
  return {
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    root: {
      id: "root",
      text: "Product launch",
      children: [
        {
          id: "research",
          text: "Research",
          children: [
            { id: "interviews", text: "User interviews", children: [] },
            { id: "competitors", text: "Competitor review", children: [] },
          ],
        },
        {
          id: "design",
          text: "Design",
          children: [{ id: "wireframes", text: "Wireframes", children: [] }],
        },
      ],
    },
  };
}

function options(overrides: Partial<AnimationOptions> = {}): AnimationOptions {
  return { ...DEFAULT_ANIMATION_OPTIONS, ...overrides };
}

type Gradient = { addColorStop: (offset: number, color: string) => void };

class FakeContext {
  ops: string[] = [];
  texts: string[] = [];
  alphaStack: number[] = [];
  textOps: {
    text: string;
    x: number;
    y: number;
    align: CanvasTextAlign;
    alpha: number;
  }[] = [];
  measured: string[] = [];
  globalAlpha = 1;
  fillStyle: string | Gradient = "#000";
  strokeStyle: string | Gradient = "#000";
  lineWidth = 1;
  lineCap: CanvasLineCap = "butt";
  lineJoin: CanvasLineJoin = "miter";
  font = "16px sans-serif";
  textAlign: CanvasTextAlign = "start";
  textBaseline: CanvasTextBaseline = "alphabetic";
  shadowColor = "transparent";
  shadowBlur = 0;
  shadowOffsetX = 0;
  shadowOffsetY = 0;
  miterLimit = 10;
  lineDashOffset = 0;

  save() {
    this.ops.push("save");
    this.alphaStack.push(this.globalAlpha);
  }
  restore() {
    this.ops.push("restore");
    const previous = this.alphaStack.pop();
    if (previous !== undefined) this.globalAlpha = previous;
  }
  beginPath() { this.ops.push("beginPath"); }
  closePath() { this.ops.push("closePath"); }
  moveTo(x: number, y: number) { this.ops.push(`moveTo:${round(x)},${round(y)}`); }
  lineTo(x: number, y: number) { this.ops.push(`lineTo:${round(x)},${round(y)}`); }
  quadraticCurveTo(...values: number[]) { this.ops.push(`quadratic:${values.map(round).join(",")}`); }
  bezierCurveTo(...values: number[]) { this.ops.push(`bezier:${values.map(round).join(",")}`); }
  arc(...values: number[]) { this.ops.push(`arc:${values.map(round).join(",")}`); }
  ellipse(...values: number[]) { this.ops.push(`ellipse:${values.map(round).join(",")}`); }
  rect(...values: number[]) { this.ops.push(`rect:${values.map(round).join(",")}`); }
  fill() { this.ops.push("fill"); }
  stroke() { this.ops.push("stroke"); }
  clip() { this.ops.push("clip"); }
  translate(x: number, y: number) { this.ops.push(`translate:${round(x)},${round(y)}`); }
  scale(x: number, y: number) { this.ops.push(`scale:${round(x)},${round(y)}`); }
  transform(...values: number[]) {
    this.ops.push(
      `transform:${values
        .map((value) => Math.round(value * 10000) / 10000)
        .join(",")}`,
    );
  }
  rotate(angle: number) { this.ops.push(`rotate:${round(angle)}`); }
  setTransform(...values: number[]) { this.ops.push(`setTransform:${values.map(round).join(",")}`); }
  resetTransform() { this.ops.push("resetTransform"); }
  clearRect(x: number, y: number, w: number, h: number) {
    this.ops.push(`clearRect:${round(x)},${round(y)},${round(w)},${round(h)}`);
  }
  fillRect(x: number, y: number, w: number, h: number) {
    this.ops.push(`fillRect:${round(x)},${round(y)},${round(w)},${round(h)}`);
  }
  strokeRect(...values: number[]) { this.ops.push(`strokeRect:${values.map(round).join(",")}`); }
  fillText(text: string, x: number, y: number) {
    this.ops.push(`fillText:${text}@${round(x)},${round(y)}`);
    this.texts.push(text);
    this.textOps.push({
      text,
      x,
      y,
      align: this.textAlign,
      alpha: this.globalAlpha,
    });
  }
  strokeText(text: string, x: number, y: number) {
    this.ops.push(`strokeText:${text}@${round(x)},${round(y)}`);
  }
  measureText(text: string) {
    this.measured.push(text);
    return { width: text.length * 8 };
  }
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): Gradient {
    this.ops.push(`linear:${round(x0)},${round(y0)},${round(x1)},${round(y1)}`);
    return { addColorStop: () => undefined };
  }
  createRadialGradient(...values: number[]): Gradient {
    this.ops.push(`radial:${values.map(round).join(",")}`);
    return { addColorStop: () => undefined };
  }
  setLineDash(values: number[]) { this.ops.push(`dash:${values.map(round).join(",")}`); }
  getLineDash() { return []; }
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function stage(scene: ReturnType<typeof compileScene>, time: number) {
  const context = new FakeContext();
  renderSceneFrame(context as unknown as CanvasRenderingContext2D, scene, time);
  return context;
}

function makeEmphasisDoc(): MindMapDocument {
  return {
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    root: {
      id: "root",
      text: "Product launch",
      children: ["Alpha", "Beta", "Gamma"].map((title) => ({
        id: title.toLowerCase(),
        text: title,
        children: [
          {
            id: `${title.toLowerCase()}-leaf`,
            text: `${title} detail`,
            children: [],
          },
        ],
      })),
    },
    relationships: [
      {
        id: "across",
        from: "alpha-leaf",
        to: "beta-leaf",
        label: "links across",
        type: "supports",
      },
    ],
  };
}

describe("renderSceneFrame", () => {
  it("draws nothing but the backdrop before the reveal and the whole map at the end", () => {
    const scene = compileScene(makeDoc(), options(), { measureText });
    const start = stage(scene, 0);
    expect(start.ops).toContain("clearRect:0,0,1920,1080");
    expect(start.texts).toEqual([]);

    const end = stage(scene, scene.duration);
    for (const node of scene.nodes) {
      expect(end.texts).toContain(node.lines[0]);
    }
    expect(end.ops.filter((op) => op === "stroke").length).toBeGreaterThanOrEqual(
      scene.edges.length,
    );
  });

  it("renders the same time identically", () => {
    const scene = compileScene(makeDoc(), options(), { measureText });
    const first = stage(scene, 4.2);
    const second = stage(scene, 4.2);
    expect(second.ops).toEqual(first.ops);
  });

  it("draws title and closing cards when requested", () => {
    const scene = compileScene(
      makeDoc(),
      options({ titleCard: true, closingCard: true, durationSeconds: 12 }),
      { measureText },
    );
    const opening = stage(scene, 0.3);
    expect(opening.texts).toContain(scene.title!.lines[0]);
    const closing = stage(scene, scene.duration - 0.2);
    expect(closing.texts).toContain(scene.closing!.lines[0]);
  });

  it("renders every presentation, theme and aspect without failing", () => {
    const doc = makeDoc();
    for (const presentation of [
      "map",
      "camera-journey",
      "timeline",
      "flowchart",
      "whiteboard",
      "kinetic",
      "motion-graphics",
      "depth",
      "3d",
    ] as const) {
      for (const theme of ["light", "dark", "paper"] as const) {
        for (const aspect of ["16:9", "1:1", "9:16"] as const) {
          const scene = compileScene(
            doc,
            options({ presentation, theme, aspect, durationSeconds: 6 }),
            { measureText },
          );
          for (const time of [0, 1.5, 3, 5.9]) {
            expect(() => stage(scene, time)).not.toThrow();
          }
          const context = stage(scene, 3);
          expect(context.ops).toContain(
            `clearRect:0,0,${scene.frame.width},${scene.frame.height}`,
          );
        }
      }
    }
  });

  it("projects 3d cards through a perspective camera", () => {
    const scene = compileScene(
      makeDoc(),
      options({ presentation: "3d" }),
      { measureText },
    );
    expect(scene.style.spatial).toBe(true);
    const context = stage(scene, 4.2);
    for (const node of scene.nodes) {
      if (node.revealEnd > 4.2) continue;
      expect(context.texts).toContain(node.lines[0]);
    }
    expect(stage(scene, 4.2).ops).toEqual(context.ops);

    const flat = compileScene(makeDoc(), options(), { measureText });
    expect(context.ops).not.toEqual(stage(flat, 4.2).ops);
  });

  it("keeps the caption inside the frame", () => {
    const scene = compileScene(
      makeDoc(),
      options({ captions: true, chapterLabels: false, aspect: "9:16" }),
      { measureText },
    );
    const caption = scene.captions[Math.floor(scene.captions.length / 2)]!;
    const time = (caption.start + caption.end) / 2;
    const context = stage(scene, time);
    const captionOp = context.textOps.find(
      (op) => op.align === "left" && op.text === caption.text,
    );
    expect(captionOp).toBeDefined();
    expect(captionOp!.y).toBeGreaterThan(scene.frame.height * 0.8);
    expect(captionOp!.y).toBeLessThan(scene.frame.height);
    expect(captionOp!.x).toBeGreaterThan(0);
    expect(captionOp!.x).toBeLessThan(scene.frame.width);
  });

  it("dims inactive nodes and restores the overview", () => {
    const scene = compileScene(makeEmphasisDoc(), options(), { measureText });
    const gamma = scene.chapters.find((chapter) => chapter.title === "Gamma")!;
    const time = gamma.start + (gamma.end - gamma.start) * 0.6;
    const context = stage(scene, time);
    const centered = (text: string) =>
      context.textOps.find(
        (op) => op.align === "center" && op.text === text,
      );
    expect(centered("Alpha")!.alpha).toBeCloseTo(0.34, 2);
    expect(centered("Beta")!.alpha).toBeCloseTo(0.34, 2);
    expect(centered("Gamma")!.alpha).toBeCloseTo(1, 2);
    expect(centered("Product launch")!.alpha).toBeCloseTo(1, 2);

    const overview = stage(scene, scene.contentEnd - 0.01);
    expect(
      overview.textOps.find(
        (op) => op.align === "center" && op.text === "Alpha",
      )!.alpha,
    ).toBeCloseTo(1, 2);
  });

  it("hides relationship labels outside the connections chapter", () => {
    const scene = compileScene(makeEmphasisDoc(), options(), { measureText });
    const relationship = scene.edges.find((edge) => edge.id === "across")!;
    expect(relationship.labelBox).toBeDefined();
    const gamma = scene.chapters.find((chapter) => chapter.title === "Gamma")!;
    const hidden = stage(scene, gamma.start + (gamma.end - gamma.start) * 0.6);
    expect(hidden.texts).not.toContain("links across");

    const connections = scene.chapters.find(
      (chapter) => chapter.kind === "connections",
    )!;
    const shown = stage(
      scene,
      connections.start + (connections.end - connections.start) * 0.6,
    );
    expect(shown.texts).toContain("links across");
  });

  it("draws the relationship legend only during Connections", () => {
    const scene = compileScene(makeEmphasisDoc(), options(), { measureText });
    const gamma = scene.chapters.find((chapter) => chapter.title === "Gamma")!;
    const quiet = stage(scene, gamma.start + (gamma.end - gamma.start) * 0.6);
    expect(quiet.texts).not.toContain("related");

    const connections = scene.chapters.find(
      (chapter) => chapter.kind === "connections",
    )!;
    const legend = stage(
      scene,
      connections.start + (connections.end - connections.start) * 0.6,
    );
    for (const label of ["related", "supports", "depends", "blocks"]) {
      expect(legend.texts).toContain(label);
    }
  });

  it("draws rail stop dots only for the timeline layout", () => {
    const timeline = compileScene(
      makeDoc(),
      options({ presentation: "timeline" }),
      { measureText },
    );
    const twoSided = compileScene(makeDoc(), options(), { measureText });
    const time = timeline.contentEnd - 0.05;
    const dotArcs = (scene: typeof timeline) =>
      stage(scene, time).ops.filter((op) => {
        if (!op.startsWith("arc:")) return false;
        return op.slice(4).split(",")[2] === "6";
      }).length;
    expect(dotArcs(timeline)).toBeGreaterThanOrEqual(2);
    expect(dotArcs(twoSided)).toBe(0);
  });

  it("draws rail stop dots for a portrait timeline", () => {
    const scene = compileScene(
      makeDoc(),
      options({ presentation: "timeline", aspect: "9:16" }),
      { measureText },
    );
    const time = scene.contentEnd - 0.05;
    const dots = stage(scene, time).ops.filter(
      (op) => op.startsWith("arc:") && op.slice(4).split(",")[2] === "6",
    ).length;
    expect(dots).toBeGreaterThanOrEqual(2);
  });

  it("tilts the map plane only for the cinematic depth style", () => {
    const depthScene = compileScene(
      makeDoc(),
      options({ presentation: "depth", durationSeconds: 10 }),
      { measureText },
    );
    const mapScene = compileScene(makeDoc(), options(), { measureText });
    const times = [1, 2, 3, 4, 5, 6];
    const shearOps = (scene: typeof depthScene) =>
      times.flatMap((time) =>
        stage(scene, time).ops.filter((op) => op.startsWith("transform:")),
      );

    const depthOps = shearOps(depthScene);
    expect(shearOps(mapScene)).toHaveLength(0);
    expect(depthOps.length).toBeGreaterThan(0);
    for (const op of depthOps) {
      const values = op.slice("transform:".length).split(",").map(Number);
      expect(Math.abs(values[1]!)).toBeLessThanOrEqual(0.018);
      expect(Math.abs(values[2]!)).toBeLessThanOrEqual(0.018);
      expect(values[0]).toBe(1);
      expect(values[3]).toBe(1);
    }
  });

  it("adds ambient shapes and a chapter wipe for motion graphics", () => {
    const plainScene = compileScene(makeDoc(), options(), { measureText });
    const motionScene = compileScene(
      makeDoc(),
      options({ presentation: "motion-graphics" }),
      { measureText },
    );
    const time = motionScene.chapters[0]!.start + 0.2;
    const plain = stage(plainScene, time);
    const motion = stage(motionScene, time);
    expect(
      motion.ops.filter((op) => op.startsWith("radial:")).length,
    ).toBeGreaterThan(
      plain.ops.filter((op) => op.startsWith("radial:")).length,
    );
    expect(
      motion.ops.filter((op) => op.startsWith("fillRect:")).length,
    ).toBeGreaterThan(
      plain.ops.filter((op) => op.startsWith("fillRect:")).length,
    );
  });

  it("draws kinetic words instead of cards, edges, and chrome", () => {
    const scene = compileScene(
      makeDoc(),
      options({ presentation: "kinetic", chapterLabels: true, captions: true }),
      { measureText },
    );
    const beat = scene.kinetic!.beats[0]!;
    const context = stage(scene, beat.start + 0.5);
    const firstLine = beat.lines[0]!.words;
    expect(context.texts).toContain(firstLine[0]!.text);
    for (const node of scene.nodes) {
      if (node.id === beat.nodeId) continue;
      for (const line of node.lines) {
        expect(context.texts).not.toContain(line);
      }
    }
    expect(context.texts).toContain(beat.kicker);
    expect(
      context.ops.filter((op) => op.startsWith("radial:")).length,
    ).toBeLessThan(3);
  });

  it("keeps kinetic words hidden until their beat starts", () => {
    const scene = compileScene(
      makeDoc(),
      options({ presentation: "kinetic" }),
      { measureText },
    );
    const beat = scene.kinetic!.beats[0]!;
    const before = stage(scene, beat.start - 0.1);
    expect(before.texts).toEqual([]);
    const after = stage(scene, beat.end + 0.2);
    const firstWord = beat.lines[0]!.words[0]!.text;
    expect(after.texts).not.toContain(firstWord);
  });

  it("does not measure edge labels while rendering", () => {
    const scene = compileScene(makeEmphasisDoc(), options(), { measureText });
    const connections = scene.chapters.find(
      (chapter) => chapter.kind === "connections",
    )!;
    const context = stage(
      scene,
      connections.start + (connections.end - connections.start) * 0.6,
    );
    expect(context.measured).not.toContain("links across");
  });
});
