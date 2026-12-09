import {
  connectorDashArray,
  type ConnectorType,
  type MapRelationship,
} from "../model";
import type { AnimationPresentation, LayoutKind } from "./options";

export type StyleStatus = "ready" | "planned";

export type StyleFlags = {
  sketch: boolean;
  flowchartShapes: boolean;
  journeyCamera: boolean;
  spatial: boolean;
};

export type StyleMotion = {
  entrance: "standard" | "overshoot" | "typed";
  accents: "none" | "shapes";
  wipes: boolean;
};

export type StylePresentation = {
  motion: StyleMotion;
  typography: "map" | "kinetic";
  depth: "none" | "cinematic";
};

export type SceneStyle = StyleFlags &
  StylePresentation & {
    rail: boolean;
  };

export type StyleRecipe = {
  id: AnimationPresentation;
  label: string;
  status: StyleStatus;
  flags: StyleFlags;
  layoutHint?: LayoutKind;
  motion: StyleMotion;
  typography: "map" | "kinetic";
  depth: "none" | "cinematic";
};

const NO_FLAGS: StyleFlags = {
  sketch: false,
  flowchartShapes: false,
  journeyCamera: false,
  spatial: false,
};

const STANDARD_MOTION: StyleMotion = {
  entrance: "standard",
  accents: "none",
  wipes: false,
};

export const STYLE_RECIPES: Record<AnimationPresentation, StyleRecipe> = {
  map: {
    id: "map",
    label: "Mind map reveal",
    status: "ready",
    flags: { ...NO_FLAGS },
    motion: { ...STANDARD_MOTION },
    typography: "map",
    depth: "none",
  },
  "camera-journey": {
    id: "camera-journey",
    label: "Camera journey",
    status: "ready",
    flags: { ...NO_FLAGS, journeyCamera: true },
    motion: { ...STANDARD_MOTION },
    typography: "map",
    depth: "none",
  },
  timeline: {
    id: "timeline",
    label: "Timeline sequence",
    status: "ready",
    flags: { ...NO_FLAGS },
    layoutHint: "timeline",
    motion: { ...STANDARD_MOTION },
    typography: "map",
    depth: "none",
  },
  flowchart: {
    id: "flowchart",
    label: "Flowchart steps",
    status: "ready",
    flags: { ...NO_FLAGS, flowchartShapes: true },
    motion: { ...STANDARD_MOTION },
    typography: "map",
    depth: "none",
  },
  whiteboard: {
    id: "whiteboard",
    label: "Whiteboard sketch",
    status: "ready",
    flags: { ...NO_FLAGS, sketch: true },
    motion: { ...STANDARD_MOTION },
    typography: "map",
    depth: "none",
  },
  kinetic: {
    id: "kinetic",
    label: "Kinetic typography",
    status: "ready",
    flags: { ...NO_FLAGS },
    motion: { entrance: "typed", accents: "none", wipes: false },
    typography: "kinetic",
    depth: "none",
  },
  "motion-graphics": {
    id: "motion-graphics",
    label: "Motion graphics",
    status: "ready",
    flags: { ...NO_FLAGS },
    motion: { entrance: "overshoot", accents: "shapes", wipes: true },
    typography: "map",
    depth: "none",
  },
  depth: {
    id: "depth",
    label: "Cinematic depth",
    status: "ready",
    flags: { ...NO_FLAGS },
    motion: { entrance: "overshoot", accents: "shapes", wipes: false },
    typography: "map",
    depth: "cinematic",
  },
  "3d": {
    id: "3d",
    label: "3D orbit",
    status: "ready",
    flags: { ...NO_FLAGS, spatial: true },
    motion: { ...STANDARD_MOTION },
    typography: "map",
    depth: "none",
  },
};

export function resolveStyle(presentation: AnimationPresentation): {
  recipe: StyleRecipe;
  fallback: boolean;
} {
  const recipe = (
    STYLE_RECIPES as Record<string, StyleRecipe | undefined>
  )[presentation];
  if (!recipe || recipe.status !== "ready") {
    return { recipe: STYLE_RECIPES.map, fallback: true };
  }
  return { recipe, fallback: false };
}

export function parseDash(value: string | undefined): number[] | null {
  if (!value) return null;
  const parsed = value
    .split(" ")
    .map((part) => Number(part))
    .filter((part) => Number.isFinite(part) && part > 0);
  return parsed.length ? parsed : null;
}

export function treeLine(
  connector: ConnectorType | undefined,
  flowchartShapes: boolean,
): { dash: number[] | null; arrow: boolean } {
  const effective = flowchartShapes ? "elbow" : connector ?? "curve";
  return {
    dash: parseDash(connectorDashArray(effective)),
    arrow: effective === "arrow",
  };
}

export function relationshipLine(
  type: MapRelationship["type"],
  connector?: ConnectorType,
): { dash: number[] | null; arrow: boolean } {
  const kind = type ?? "related";
  let dash: number[] | null =
    kind === "supports" ? null : kind === "blocks" ? [2, 5] : [8, 5];
  if (connector === "straight" || connector === "arrow") dash = null;
  if (connector === "dashed") dash = [8, 5];
  if (connector === "dotted") dash = [2, 5];
  return {
    dash,
    arrow: connector === "arrow" || kind !== "related",
  };
}
