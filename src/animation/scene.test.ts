import { describe, expect, it } from "vitest";
import type { MindMapDocument } from "../model";
import {
  DEFAULT_ANIMATION_OPTIONS,
  frameMargins,
  type AnimationOptions,
} from "./options";
import {
  cameraAt,
  compileScene,
  emphasisAt,
  type MeasureText,
} from "./scene";
import { wideDoc } from "./testing/fixtures";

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

function node(scene: ReturnType<typeof compileScene>, id: string) {
  const found = scene.nodes.find((item) => item.id === id);
  if (!found) throw new Error(`missing node ${id}`);
  return found;
}

function largeDoc(branches = 20, leaves = 9): MindMapDocument {
  const doc: MindMapDocument = {
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    root: {
      id: "root",
      text: "Large map",
      children: Array.from({ length: branches }, (_, branch) => ({
        id: `b${branch}`,
        text: `Branch ${branch + 1}`,
        children: Array.from({ length: leaves }, (_, leaf) => ({
          id: `b${branch}-${leaf}`,
          text: `Topic ${branch + 1}.${leaf + 1}`,
          children: [],
        })),
      })),
    },
  };
  doc.relationships = Array.from({ length: 120 }, (_, index) => ({
    id: `r${index}`,
    from: `b${index % branches}-${index % leaves}`,
    to: `b${(index + 1) % branches}-${(index + 3) % leaves}`,
    label: index % 3 === 0 ? `link ${index}` : undefined,
  }));
  return doc;
}

describe("compileScene", () => {
  it("uses a 1080p frame for every aspect", () => {
    expect(compileScene(makeDoc(), options(), { measureText }).frame).toEqual({
      width: 1920,
      height: 1080,
    });
    expect(
      compileScene(makeDoc(), options({ aspect: "1:1" }), { measureText }).frame,
    ).toEqual({ width: 1080, height: 1080 });
    expect(
      compileScene(makeDoc(), options({ aspect: "9:16" }), { measureText }).frame,
    ).toEqual({ width: 1080, height: 1920 });
  });

  it("places every topic with finite geometry and reveal timing", () => {
    const scene = compileScene(makeDoc(), options({ durationSeconds: 12 }), {
      measureText,
    });

    expect(scene.nodes).toHaveLength(6);
    for (const item of scene.nodes) {
      expect(Number.isFinite(item.x)).toBe(true);
      expect(Number.isFinite(item.y)).toBe(true);
      expect(item.w).toBeGreaterThan(0);
      expect(item.h).toBeGreaterThan(0);
      expect(item.revealStart).toBeGreaterThanOrEqual(0);
      expect(item.revealEnd).toBeLessThanOrEqual(12.0001);
      expect(item.revealEnd).toBeGreaterThan(item.revealStart);
      expect(item.lines.length).toBeGreaterThan(0);
    }
    expect(scene.duration).toBe(12);
  });

  it("reveals every parent before its children", () => {
    const scene = compileScene(makeDoc(), options(), { measureText });
    const index = new Map(scene.nodes.map((item, i) => [item.id, i]));

    for (const item of scene.nodes) {
      if (!item.parentId) continue;
      expect(index.get(item.id)!).toBeGreaterThan(index.get(item.parentId)!);
      expect(item.revealStart).toBeGreaterThanOrEqual(
        node(scene, item.parentId).revealStart,
      );
    }
  });

  it("keeps branch chapters contiguous and ordered", () => {
    const scene = compileScene(makeDoc(), options(), { measureText });

    expect(scene.chapters.map((chapter) => chapter.title)).toEqual([
      "Research",
      "Design",
    ]);
    expect(scene.chapters[0]!.start).toBeGreaterThan(0);
    expect(scene.chapters[0]!.end).toBeLessThanOrEqual(
      scene.chapters[1]!.start,
    );
    expect(scene.chapters[1]!.end).toBeLessThanOrEqual(scene.duration);

    const research = scene.nodes.filter((item) =>
      ["research", "interviews", "competitors"].includes(item.id),
    );
    const design = scene.nodes.filter((item) =>
      ["design", "wireframes"].includes(item.id),
    );
    expect(Math.max(...research.map((item) => item.revealEnd))).toBeLessThanOrEqual(
      Math.min(...design.map((item) => item.revealStart)) + 0.0001,
    );
  });

  it("orders depth reveals level by level", () => {
    const scene = compileScene(makeDoc(), options({ order: "depth" }), {
      measureText,
    });
    const depth = (id: string) => {
      let value = 0;
      let current = node(scene, id);
      while (current.parentId) {
        value += 1;
        current = node(scene, current.parentId);
      }
      return value;
    };

    const deepestStart = Math.min(
      ...scene.nodes.filter((item) => depth(item.id) === 2).map((item) => item.revealStart),
    );
    const firstLevelEnd = Math.max(
      ...scene.nodes.filter((item) => depth(item.id) === 1).map((item) => item.revealEnd),
    );
    expect(deepestStart).toBeGreaterThanOrEqual(firstLevelEnd - 0.0001);
  });

  it("orders left-to-right reveals by horizontal position", () => {
    const scene = compileScene(makeDoc(), options({ order: "left-right" }), {
      measureText,
    });
    const levelOne = scene.nodes
      .filter((item) => item.parentId === "root")
      .sort((a, b) => a.x - b.x);
    expect(levelOne[0]!.revealStart).toBeLessThan(levelOne[1]!.revealStart);
  });

  it("wraps long labels instead of clipping them", () => {
    const doc = makeDoc();
    doc.root.text =
      "A very long product launch title that should wrap onto several lines";
    const scene = compileScene(doc, options(), { measureText });
    const root = node(scene, "root");

    expect(root.lines.length).toBeGreaterThan(1);
    for (const line of root.lines) {
      expect(measureText(line, `600 ${root.fontSize}px Inter`)).toBeLessThanOrEqual(
        root.w - root.paddingX * 2 + 1,
      );
    }
    expect(root.h).toBeGreaterThan(root.lineHeight);
  });

  function screenBounds(
    scene: ReturnType<typeof compileScene>,
    ids: string[],
    camera: { cx: number; cy: number; zoom: number },
  ) {
    const zoom = scene.mapScale * camera.zoom;
    const nodes = ids
      .map((id) => scene.nodes.find((item) => item.id === id))
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
    return {
      left: Math.min(
        ...nodes.map((item) => scene.safeCenter.x + (item.x - item.w / 2 - camera.cx) * zoom),
      ),
      right: Math.max(
        ...nodes.map((item) => scene.safeCenter.x + (item.x + item.w / 2 - camera.cx) * zoom),
      ),
      top: Math.min(
        ...nodes.map((item) => scene.safeCenter.y + (item.y - item.h / 2 - camera.cy) * zoom),
      ),
      bottom: Math.max(
        ...nodes.map((item) => scene.safeCenter.y + (item.y + item.h / 2 - camera.cy) * zoom),
      ),
      zoom,
    };
  }

  it("keeps the active branch and root framed while following", () => {
    const scene = compileScene(
      makeDoc(),
      options({ camera: "follow", order: "branches" }),
      { measureText },
    );
    for (const chapter of scene.chapters) {
      const t = chapter.start + (chapter.end - chapter.start) * 0.4;
      const bounds = screenBounds(
        scene,
        [scene.rootId, ...chapter.nodeIds],
        cameraAt(scene, t),
      );
      expect(bounds.left).toBeGreaterThanOrEqual(-1);
      expect(bounds.right).toBeLessThanOrEqual(scene.frame.width + 1);
      expect(bounds.top).toBeGreaterThanOrEqual(-1);
      expect(bounds.bottom).toBeLessThanOrEqual(scene.frame.height + 1);
      expect(bounds.right - bounds.left).toBeGreaterThan(scene.frame.width * 0.55);
      expect(bounds.right - bounds.left).toBeGreaterThan(scene.frame.width * 0.58);
    }
  });

  it("frames a linked partner alongside the active chapter", () => {
    const doc = makeDoc();
    doc.relationships = [
      { id: "r1", from: "interviews", to: "wireframes", type: "supports" },
    ];
    const scene = compileScene(doc, options({ camera: "follow" }), {
      measureText,
    });
    const research = scene.chapters.find((chapter) =>
      chapter.nodeIds.includes("interviews"),
    )!;
    const design = scene.chapters.find((chapter) =>
      chapter.nodeIds.includes("wireframes"),
    )!;

    expect(research.partnerIds).toEqual([]);
    expect(design.partnerIds).toEqual(["interviews"]);
    const bounds = screenBounds(
      scene,
      [...design.nodeIds, ...design.partnerIds],
      cameraAt(scene, design.start + (design.end - design.start) * 0.4),
    );
    expect(bounds.left).toBeGreaterThanOrEqual(-1);
    expect(bounds.right).toBeLessThanOrEqual(scene.frame.width + 1);
    expect(bounds.top).toBeGreaterThanOrEqual(-1);
    expect(bounds.bottom).toBeLessThanOrEqual(scene.frame.height + 1);
  });

  it("keeps a linked partner readable while its chapter is active", () => {
    const doc = makeDoc();
    doc.relationships = [
      { id: "r1", from: "interviews", to: "wireframes", type: "supports" },
    ];
    const scene = compileScene(doc, options({ camera: "follow" }), {
      measureText,
    });
    const design = scene.chapters.find((chapter) =>
      chapter.nodeIds.includes("wireframes"),
    )!;
    const time = design.start + (design.end - design.start) * 0.4;

    expect(emphasisAt(scene, "wireframes", time)).toBeCloseTo(1, 5);
    expect(emphasisAt(scene, "interviews", time)).toBeGreaterThanOrEqual(0.6);
    expect(emphasisAt(scene, "competitors", time)).toBeLessThan(0.4);
  });

  it("only frames linking partners that stay near the chapter", () => {
    const doc = largeDoc();
    const scene = compileScene(
      doc,
      options({ camera: "follow", durationSeconds: 24 }),
      { measureText },
    );
    const chapterByNode = new Map(
      scene.chapters.flatMap((chapter) =>
        chapter.nodeIds.map((id) => [id, chapter] as const),
      ),
    );
    const rawPartners = new Map(
      scene.chapters.map((chapter) => [chapter, new Set<string>()]),
    );
    for (const relationship of doc.relationships ?? []) {
      const fromChapter = chapterByNode.get(relationship.from);
      const toChapter = chapterByNode.get(relationship.to);
      if (!fromChapter || !toChapter || fromChapter === toChapter) continue;
      rawPartners.get(fromChapter)!.add(relationship.to);
      rawPartners.get(toChapter)!.add(relationship.from);
    }
    const crossLinked = [...rawPartners.values()].some(
      (partners) => partners.size > 0,
    );
    expect(crossLinked).toBe(true);

    for (const chapter of scene.chapters) {
      if (chapter.kind !== "group") continue;
      expect(chapter.partnerIds.length).toBeLessThanOrEqual(3);
      expect(new Set(chapter.partnerIds).size).toBe(chapter.partnerIds.length);
      for (const id of chapter.partnerIds) {
        expect(rawPartners.get(chapter)?.has(id)).toBe(true);
      }
    }
    const trimmed = scene.chapters.filter(
      (chapter) =>
        chapter.kind === "group" &&
        chapter.partnerIds.length < (rawPartners.get(chapter)?.size ?? 0),
    );
    expect(trimmed.length).toBeGreaterThan(0);
  });

  it("caps whip pans and zoom jumps", () => {
    const scene = compileScene(
      largeDoc(),
      options({ camera: "follow", durationSeconds: 12 }),
      { measureText },
    );
    const margins = frameMargins(scene.options.aspect);
    const availWidth = scene.frame.width - margins.left - margins.right;
    const dt = scene.duration / Math.max(1, scene.camera.length - 1);
    let maxScreens = 0;
    let maxZoomSpeed = 0;
    for (let index = 1; index < scene.camera.length; index += 1) {
      const previous = scene.camera[index - 1]!;
      const sample = scene.camera[index]!;
      const worldStep = Math.hypot(
        sample.cx - previous.cx,
        sample.cy - previous.cy,
      );
      maxScreens = Math.max(
        maxScreens,
        (worldStep * scene.mapScale * sample.zoom) / availWidth / dt,
      );
      maxZoomSpeed = Math.max(
        maxZoomSpeed,
        Math.abs(Math.log(sample.zoom) - Math.log(previous.zoom)) / dt,
      );
    }

    expect(maxScreens).toBeGreaterThan(0.5);
    expect(maxScreens).toBeLessThanOrEqual(1.8);
    expect(maxZoomSpeed).toBeLessThanOrEqual(1.15);
  });

  it("pulls back to show the whole map before the video ends", () => {
    const scene = compileScene(
      makeDoc(),
      options({ camera: "follow", order: "branches" }),
      { measureText },
    );
    const bounds = screenBounds(
      scene,
      scene.nodes.map((item) => item.id),
      cameraAt(scene, scene.duration - 0.05),
    );
    expect(bounds.left).toBeGreaterThanOrEqual(-1);
    expect(bounds.right).toBeLessThanOrEqual(scene.frame.width + 1);
    expect(bounds.top).toBeGreaterThanOrEqual(-1);
    expect(bounds.bottom).toBeLessThanOrEqual(scene.frame.height + 1);
  });

  it("settles the camera before a short video ends", () => {
    const scene = compileScene(
      wideDoc(),
      options({ camera: "follow", durationSeconds: 3 }),
      { measureText },
    );
    const peak = Math.max(...scene.camera.map((sample) => sample.zoom));
    const end = scene.camera.at(-1)!;
    const bounds = screenBounds(
      scene,
      scene.nodes.map((item) => item.id),
      cameraAt(scene, scene.duration - 0.05),
    );

    expect(peak).toBeGreaterThan(1.1);
    expect(end.zoom).toBeLessThan(1.04);
    expect(bounds.left).toBeGreaterThanOrEqual(-1);
    expect(bounds.right).toBeLessThanOrEqual(scene.frame.width + 1);
    expect(bounds.top).toBeGreaterThanOrEqual(-1);
    expect(bounds.bottom).toBeLessThanOrEqual(scene.frame.height + 1);
  });

  it("produces a continuous follow camera without dead stops", () => {
    const scene = compileScene(makeDoc(), options({ camera: "follow" }), {
      measureText,
    });

    expect(scene.camera.length).toBeGreaterThan(20);
    for (let i = 0; i < scene.camera.length; i += 1) {
      const sample = scene.camera[i]!;
      expect(Number.isFinite(sample.cx)).toBe(true);
      expect(Number.isFinite(sample.cy)).toBe(true);
      expect(sample.zoom).toBeGreaterThan(0.9);
      expect(sample.zoom).toBeLessThan(4);
      if (i === 0) continue;
      const previous = scene.camera[i - 1]!;
      expect(Math.hypot(sample.cx - previous.cx, sample.cy - previous.cy)).toBeLessThan(90);
      expect(Math.abs(sample.zoom - previous.zoom)).toBeLessThan(0.12);
    }
  });

  it("keeps the static camera still and centered", () => {
    const scene = compileScene(makeDoc(), options({ camera: "static" }), {
      measureText,
    });
    const cx = scene.camera.map((sample) => sample.cx);
    expect(Math.max(...cx) - Math.min(...cx)).toBeLessThan(0.01);
    expect(scene.camera[0]!.zoom).toBeCloseTo(1, 1);
  });

  it("is deterministic", () => {
    const first = compileScene(makeDoc(), options(), { measureText });
    const second = compileScene(makeDoc(), options(), { measureText });
    expect(second.nodes).toEqual(first.nodes);
    expect(second.edges).toEqual(first.edges);
    expect(second.camera).toEqual(first.camera);
    expect(second.chapters).toEqual(first.chapters);
  });

  it("fits any duration, including short ones", () => {
    for (const durationSeconds of [4, 12, 40]) {
      const scene = compileScene(makeDoc(), options({ durationSeconds }), {
        measureText,
      });
      expect(scene.duration).toBe(durationSeconds);
      expect(scene.chapters[0]!.start).toBeGreaterThanOrEqual(0);
      expect(scene.chapters.at(-1)!.end).toBeLessThanOrEqual(durationSeconds);
      for (const item of scene.nodes) {
        expect(item.revealEnd).toBeLessThanOrEqual(durationSeconds + 0.0001);
      }
    }
  });

  it("reserves time for title and closing cards", () => {
    const scene = compileScene(
      makeDoc(),
      options({ durationSeconds: 12, titleCard: true, closingCard: true }),
      { measureText },
    );
    expect(scene.title?.start).toBe(0);
    expect(scene.title?.end).toBeGreaterThan(0.6);
    expect(scene.closing?.start).toBeGreaterThanOrEqual(scene.contentEnd);
    expect(scene.closing?.end).toBe(12);
    expect(scene.contentStart).toBeGreaterThanOrEqual(scene.title!.end);
    expect(scene.contentEnd).toBeLessThanOrEqual(scene.closing!.start);
  });

  it("uses relationship edges with their own reveal timing", () => {
    const doc = makeDoc();
    doc.relationships = [
      {
        id: "r1",
        from: "interviews",
        to: "wireframes",
        type: "supports",
        label: "findings shape design",
        connector: "arrow",
        color: "#8d70c7",
      },
    ];
    const scene = compileScene(doc, options(), { measureText });
    const edge = scene.edges.find((item) => item.id === "r1");

    expect(edge?.isRelationship).toBe(true);
    expect(edge?.arrow).toBe(true);
    expect(edge?.label).toBe("findings shape design");
    expect(edge!.revealStart).toBeGreaterThan(0);
  });

  it("resolves a layout from the video shape", () => {
    expect(compileScene(makeDoc(), options(), { measureText }).layout).toBe(
      "two-sided",
    );
    expect(
      compileScene(makeDoc(), options({ aspect: "1:1" }), { measureText })
        .layout,
    ).toBe("compact");
    expect(
      compileScene(makeDoc(), options({ aspect: "9:16" }), { measureText })
        .layout,
    ).toBe("vertical");
  });

  it("exposes structure metrics, style flags, and importance", () => {
    const scene = compileScene(makeDoc(), options(), { measureText });
    expect(scene.metrics.layout).toBe("two-sided");
    expect(scene.metrics.nodeCount).toBe(6);
    expect(scene.metrics.fitScale).toBe(scene.mapScale);
    expect(scene.style).toEqual({
      sketch: false,
      flowchartShapes: false,
      journeyCamera: false,
      spatial: false,
      motion: { entrance: "standard", accents: "none", wipes: false },
      typography: "map",
      rail: false,
      depth: "none",
    });
    expect(node(scene, "root").importance).toBeGreaterThan(
      node(scene, "wireframes").importance,
    );
    expect(Array.isArray(scene.structureNotes)).toBe(true);
  });

  it("honors the timeline style's layout hint and marks the rail", () => {
    const scene = compileScene(
      makeDoc(),
      options({ presentation: "timeline" }),
      { measureText },
    );
    expect(scene.layout).toBe("timeline");
    expect(scene.style.rail).toBe(true);
    expect(scene.structureNotes.map((item) => item.code)).not.toContain(
      "style-fallback",
    );
  });

  it("lets an explicit structure override the timeline hint", () => {
    const scene = compileScene(
      makeDoc(),
      options({ presentation: "timeline", layout: "compact" }),
      { measureText },
    );
    expect(scene.layout).toBe("compact");
    expect(scene.style.rail).toBe(false);
  });

  it("falls back to the map style for an unknown presentation", () => {
    const scene = compileScene(
      makeDoc(),
      options({ presentation: "unknown" as never }),
      { measureText },
    );
    expect(scene.style.flowchartShapes).toBe(false);
    expect(scene.structureNotes.map((item) => item.code)).toContain(
      "style-fallback",
    );
  });

  it("does not overlap automatically placed cards in stacked layouts", () => {
    for (const aspect of ["1:1", "9:16"] as const) {
      const scene = compileScene(makeDoc(), options({ aspect }), {
        measureText,
      });
      for (let i = 0; i < scene.nodes.length; i += 1) {
        for (let j = i + 1; j < scene.nodes.length; j += 1) {
          const a = scene.nodes[i]!;
          const b = scene.nodes[j]!;
          const overlap =
            Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 4 &&
            Math.abs(a.y - b.y) < (a.h + b.h) / 2 - 4;
          expect(overlap).toBe(false);
        }
      }
    }
  });

  it("anchors relationship routes on card borders and keeps their type", () => {
    const doc = makeDoc();
    doc.relationships = [
      {
        id: "r1",
        from: "interviews",
        to: "wireframes",
        type: "supports",
        label: "findings shape design",
      },
    ];
    const scene = compileScene(doc, options(), { measureText });
    const edge = scene.edges.find((item) => item.id === "r1")!;
    const from = node(scene, "interviews");
    const start = edge.points[0]!;
    expect(
      Math.min(
        Math.abs(start.x - (from.x - from.w / 2)),
        Math.abs(start.x - (from.x + from.w / 2)),
        Math.abs(start.y - (from.y - from.h / 2)),
        Math.abs(start.y - (from.y + from.h / 2)),
      ),
    ).toBeLessThan(1);
    expect(edge.relationshipType).toBe("supports");
    expect(edge.labelBox).toBeDefined();
  });

  it("builds kinetic beats from the caption schedule", () => {
    const scene = compileScene(
      makeDoc(),
      options({ presentation: "kinetic" }),
      { measureText },
    );
    const kinetic = scene.kinetic!;
    expect(kinetic.beats).toHaveLength(scene.captions.length);
    const beat = kinetic.beats[0]!;
    const caption = scene.captions[0]!;
    const words = beat.lines.flatMap((line) => line.words);
    expect(words.map((word) => word.text).join(" ")).toBe(caption.text);
    expect(words.map((word) => word.order)).toEqual(
      words.map((_, index) => index),
    );
    expect(beat.start).toBe(caption.start);
    expect(beat.end).toBe(caption.end);
    expect(beat.kicker).toBe("Introduction");
    expect(beat.color).toBe(caption.color);
    expect(beat.lines.length).toBeGreaterThan(0);
    expect(beat.lines.length).toBeLessThanOrEqual(4);
    for (const line of beat.lines) {
      expect(Number.isFinite(line.y)).toBe(true);
      for (const word of line.words) {
        expect(Number.isFinite(word.x)).toBe(true);
      }
    }
  });

  it("fits long kinetic topics inside the frame", () => {
    const doc = makeDoc();
    doc.root.children[0]!.children[0]!.text =
      "A much longer topic that must wrap across several large lines without losing any word";
    const scene = compileScene(
      doc,
      options({ presentation: "kinetic" }),
      { measureText },
    );
    for (const beat of scene.kinetic!.beats) {
      const words = beat.lines.flatMap((line) => line.words);
      const source = scene.captions.find(
        (caption) => caption.nodeId === beat.nodeId,
      )!;
      expect(words.map((word) => word.text).join(" ")).toBe(source.text);
      expect(beat.fontSize).toBeGreaterThanOrEqual(44);
      expect(beat.fontSize).toBeLessThanOrEqual(96);
      expect(beat.lines.length * beat.lineHeight).toBeLessThanOrEqual(
        scene.frame.height * 0.45,
      );
    }
  });

  it("character-breaks unspaced kinetic text inside the frame", () => {
    const doc = makeDoc();
    doc.root.children[0]!.children[0]!.text =
      "可视化结构清晰度与连接可读性".repeat(3);
    const scene = compileScene(
      doc,
      options({ presentation: "kinetic", aspect: "9:16" }),
      { measureText },
    );
    const beat = scene.kinetic!.beats.find(
      (item) => item.nodeId === "interviews",
    )!;
    const maxWidth = scene.frame.width * 0.78;

    expect(beat.lines.length).toBeGreaterThan(1);
    for (const line of beat.lines) {
      const text = line.words.map((word) => word.text).join("");
      expect(
        measureText(text, `700 ${beat.fontSize}px Inter`),
      ).toBeLessThanOrEqual(maxWidth + 1);
    }
    expect(beat.lines.length * beat.lineHeight).toBeLessThanOrEqual(
      scene.frame.height * 0.45,
    );
  });

  it("truncates extreme kinetic captions at the four-line floor", () => {
    const doc = makeDoc();
    doc.root.text = `https://example.com/${"a".repeat(160)}`;
    const scene = compileScene(
      doc,
      options({ presentation: "kinetic", aspect: "9:16" }),
      { measureText },
    );
    const beat = scene.kinetic!.beats.find(
      (item) => item.nodeId === "root",
    )!;
    const last = beat.lines[3]!.words.map((word) => word.text).join(" ");

    expect(beat.lines).toHaveLength(4);
    expect(last.endsWith("…")).toBe(true);
    expect(measureText(last, `700 ${beat.fontSize}px Inter`)).toBeLessThanOrEqual(
      scene.frame.width * 0.78 + 1,
    );
  });

  it("leaves kinetic undefined for map typography and compiles deterministically", () => {
    const map = compileScene(makeDoc(), options(), { measureText });
    expect(map.kinetic).toBeUndefined();
    const first = compileScene(
      makeDoc(),
      options({ presentation: "kinetic" }),
      { measureText },
    );
    const second = compileScene(
      makeDoc(),
      options({ presentation: "kinetic" }),
      { measureText },
    );
    expect(first.kinetic).toEqual(second.kinetic);
  });

  it("tags the Connections chapter with its own kind", () => {
    const doc = makeDoc();
    doc.relationships = [
      { id: "r1", from: "interviews", to: "wireframes" },
    ];
    const scene = compileScene(doc, options(), { measureText });
    expect(
      scene.chapters.filter((chapter) => chapter.kind === "group"),
    ).toHaveLength(2);
    expect(scene.chapters.at(-1)?.kind).toBe("connections");
    expect(scene.chapters.at(-1)?.followFocus).toEqual(scene.mapBounds);
  });

  it("assigns cinematic depth ratios without changing layout", () => {
    const depthScene = compileScene(
      makeDoc(),
      options({ presentation: "depth" }),
      { measureText },
    );
    const mapScene = compileScene(makeDoc(), options(), { measureText });

    expect(depthScene.style.depth).toBe("cinematic");
    expect(mapScene.style.depth).toBe("none");
    expect(depthScene.style.typography).toBe("map");
    expect(node(depthScene, "root").depthRatio).toBe(0);
    expect(Math.max(...depthScene.nodes.map((item) => item.depthRatio))).toBe(
      1,
    );
    expect(
      depthScene.nodes.map((item) => [item.id, item.x, item.y]),
    ).toEqual(mapScene.nodes.map((item) => [item.id, item.x, item.y]));
  });

  it("compiles a root-only map without chapters or edges", () => {
    const doc: MindMapDocument = {
      version: 1,
      updatedAt: "2026-01-01T00:00:00.000Z",
      root: { id: "root", text: "Only topic", children: [] },
    };
    const scene = compileScene(doc, options({ durationSeconds: 2 }), {
      measureText,
    });

    expect(scene.nodes).toHaveLength(1);
    expect(scene.edges).toHaveLength(0);
    expect(scene.chapters).toHaveLength(0);
    expect(scene.camera.length).toBeGreaterThan(2);
    expect(scene.camera.every((sample) => Number.isFinite(sample.zoom))).toBe(
      true,
    );
  });

  it("compiles a 201-topic map with 120 relationships deterministically", () => {
    const start = performance.now();
    const first = compileScene(largeDoc(), options({ durationSeconds: 10 }), {
      measureText,
    });
    const elapsed = performance.now() - start;
    const second = compileScene(largeDoc(), options({ durationSeconds: 10 }), {
      measureText,
    });

    expect(first.nodes).toHaveLength(201);
    expect(first.edges.filter((edge) => edge.isRelationship)).toHaveLength(
      120,
    );
    expect(second.nodes).toEqual(first.nodes);
    expect(second.edges).toEqual(first.edges);
    expect(second.camera).toEqual(first.camera);
    expect(elapsed).toBeLessThan(2000);
  });

  it("compiles stress maps in every aspect", () => {
    for (const aspect of ["16:9", "1:1", "9:16"] as const) {
      const scene = compileScene(
        largeDoc(12, 4),
        options({ aspect, durationSeconds: 8 }),
        { measureText },
      );
      expect(scene.nodes).toHaveLength(61);
      expect(scene.metrics.fitScale).toBeGreaterThan(0);
      expect(Number.isFinite(scene.mapScale)).toBe(true);
    }
  });
});
