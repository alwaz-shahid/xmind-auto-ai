import { describe, expect, it } from "vitest";
import {
  DEFAULT_ANIMATION_OPTIONS,
  LAYOUT_LABELS,
  effectiveOrder,
  resolveLayout,
} from "./options";
import {
  STYLE_RECIPES,
  relationshipLine,
  resolveStyle,
  treeLine,
} from "./styles";

describe("layout options", () => {
  it("defaults to auto layout and focused connections", () => {
    expect(DEFAULT_ANIMATION_OPTIONS.layout).toBe("auto");
    expect(DEFAULT_ANIMATION_OPTIONS.focusConnections).toBe(true);
  });

  it("resolves auto layout from the frame shape", () => {
    expect(resolveLayout("16:9", "auto")).toBe("two-sided");
    expect(resolveLayout("1:1", "auto")).toBe("compact");
    expect(resolveLayout("9:16", "auto")).toBe("vertical");
  });

  it("lets a style hint choose the layout for auto, but not override an explicit choice", () => {
    expect(resolveLayout("16:9", "auto", "timeline")).toBe("timeline");
    expect(resolveLayout("9:16", "auto", "timeline")).toBe("timeline");
    expect(resolveLayout("16:9", "compact", "timeline")).toBe("compact");
    expect(resolveLayout("16:9", "auto")).toBe("two-sided");
  });

  it("lets an explicit layout override the frame shape", () => {
    expect(resolveLayout("9:16", "compact")).toBe("compact");
    expect(resolveLayout("16:9", "vertical")).toBe("vertical");
    expect(resolveLayout("16:9", "timeline")).toBe("timeline");
  });

  it("coerces left-to-right ordering for layouts that already read left to right", () => {
    expect(effectiveOrder("left-right", "two-sided")).toBe("left-right");
    expect(effectiveOrder("left-right", "vertical")).toBe("branches");
    expect(effectiveOrder("left-right", "compact")).toBe("branches");
    expect(effectiveOrder("left-right", "timeline")).toBe("branches");
    expect(effectiveOrder("depth", "vertical")).toBe("depth");
  });

  it("labels every layout", () => {
    expect(LAYOUT_LABELS["two-sided"]).toBe("Wide two-sided");
    expect(LAYOUT_LABELS.vertical).toBe("Vertical stack");
    expect(LAYOUT_LABELS.compact).toBe("Compact");
    expect(LAYOUT_LABELS.timeline).toBe("Timeline rail");
  });
});

describe("style registry", () => {
  it("marks every presentation as ready", () => {
    const ready = Object.values(STYLE_RECIPES)
      .filter((recipe) => recipe.status === "ready")
      .map((recipe) => recipe.id);
    expect(ready).toEqual([
      "map",
      "camera-journey",
      "timeline",
      "flowchart",
      "whiteboard",
      "kinetic",
      "motion-graphics",
      "depth",
      "3d",
    ]);
  });

  it("exposes the style flags used by the renderer", () => {
    expect(resolveStyle("map").recipe.flags).toEqual({
      sketch: false,
      flowchartShapes: false,
      journeyCamera: false,
      spatial: false,
    });
    expect(resolveStyle("whiteboard").recipe.flags.sketch).toBe(true);
    expect(resolveStyle("flowchart").recipe.flags.flowchartShapes).toBe(true);
    expect(resolveStyle("camera-journey").recipe.flags.journeyCamera).toBe(true);
    expect(resolveStyle("3d").recipe.flags.spatial).toBe(true);
  });

  it("describes each presentation's layout, typography, and motion", () => {
    expect(resolveStyle("timeline").recipe.layoutHint).toBe("timeline");
    expect(resolveStyle("kinetic").recipe.typography).toBe("kinetic");
    expect(resolveStyle("kinetic").recipe.motion.entrance).toBe("typed");
    expect(resolveStyle("motion-graphics").recipe.motion).toEqual({
      entrance: "overshoot",
      accents: "shapes",
      wipes: true,
    });
    expect(resolveStyle("map").recipe.typography).toBe("map");
    expect(resolveStyle("map").recipe.motion).toEqual({
      entrance: "standard",
      accents: "none",
      wipes: false,
    });
  });

  it("resolves every known presentation without falling back", () => {
    for (const presentation of Object.keys(STYLE_RECIPES)) {
      const resolved = resolveStyle(
        presentation as keyof typeof STYLE_RECIPES,
      );
      expect(resolved.fallback).toBe(false);
      expect(resolved.recipe.id).toBe(presentation);
    }
  });

  it("falls back to the map recipe for an unknown presentation", () => {
    const resolved = resolveStyle("unknown" as never);
    expect(resolved.fallback).toBe(true);
    expect(resolved.recipe.id).toBe("map");
  });

  it("maps relationship types to line and arrow semantics", () => {
    expect(relationshipLine(undefined)).toEqual({ dash: [8, 5], arrow: false });
    expect(relationshipLine("related")).toEqual({ dash: [8, 5], arrow: false });
    expect(relationshipLine("supports")).toEqual({ dash: null, arrow: true });
    expect(relationshipLine("depends")).toEqual({ dash: [8, 5], arrow: true });
    expect(relationshipLine("blocks")).toEqual({ dash: [2, 5], arrow: true });
    expect(relationshipLine("related", "dotted")).toEqual({
      dash: [2, 5],
      arrow: false,
    });
    expect(relationshipLine("related", "arrow")).toEqual({
      dash: null,
      arrow: true,
    });
  });

  it("maps tree connectors to dash and arrow behavior", () => {
    expect(treeLine("dotted", false)).toEqual({ dash: [2, 5], arrow: false });
    expect(treeLine("arrow", false)).toEqual({ dash: null, arrow: true });
    expect(treeLine("curve", true)).toEqual({ dash: null, arrow: false });
  });
});
