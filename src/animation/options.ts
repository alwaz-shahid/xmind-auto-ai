export type AnimationOrder = "branches" | "depth" | "left-right";
export type AnimationAspect = "16:9" | "1:1" | "9:16";
export type AnimationCamera = "static" | "follow";
export type AnimationTheme = "light" | "dark" | "paper";
export type AnimationPresentation =
  | "map"
  | "camera-journey"
  | "timeline"
  | "flowchart"
  | "whiteboard"
  | "kinetic"
  | "motion-graphics"
  | "depth"
  | "3d";
export type VideoFormat = "webm" | "mp4" | "gif";

export type LayoutKind = "two-sided" | "vertical" | "compact" | "timeline";
export type LayoutPreference = "auto" | LayoutKind;

export type AnimationOptions = {
  presentation: AnimationPresentation;
  durationSeconds: number;
  order: AnimationOrder;
  layout: LayoutPreference;
  aspect: AnimationAspect;
  focusConnections: boolean;
  camera: AnimationCamera;
  theme: AnimationTheme;
  titleCard: boolean;
  closingCard: boolean;
  captions: boolean;
  highlight: boolean;
  chapterLabels: boolean;
  title: string;
  closingText: string;
  logoText: string;
};

export const DEFAULT_ANIMATION_OPTIONS: AnimationOptions = {
  presentation: "map",
  durationSeconds: 10,
  order: "branches",
  layout: "auto",
  aspect: "16:9",
  camera: "follow",
  theme: "light",
  titleCard: false,
  closingCard: false,
  captions: false,
  highlight: false,
  focusConnections: true,
  chapterLabels: true,
  title: "",
  closingText: "Thanks for watching",
  logoText: "",
};

export type Theme = {
  background: string;
  backgroundAlt: string;
  foreground: string;
  muted: string;
  card: string;
  cardBorder: string;
  grid: string;
  shadow: string;
  vignette: string;
  accent: string;
  isPaper: boolean;
};

export const THEMES: Record<AnimationTheme, Theme> = {
  light: {
    background: "#f7f9fd",
    backgroundAlt: "#e9eef8",
    foreground: "#1e293b",
    muted: "#64748b",
    card: "#ffffff",
    cardBorder: "#dbe3ef",
    grid: "rgba(30, 41, 59, 0.055)",
    shadow: "rgba(15, 23, 42, 0.13)",
    vignette: "rgba(15, 23, 42, 0.06)",
    accent: "#3976c7",
    isPaper: false,
  },
  dark: {
    background: "#0b1220",
    backgroundAlt: "#16223a",
    foreground: "#e8eef9",
    muted: "#9aa9c0",
    card: "#16233a",
    cardBorder: "#2b3d5b",
    grid: "rgba(232, 238, 249, 0.05)",
    shadow: "rgba(0, 0, 0, 0.38)",
    vignette: "rgba(0, 0, 0, 0.3)",
    accent: "#6ea8ff",
    isPaper: false,
  },
  paper: {
    background: "#f7f0e2",
    backgroundAlt: "#ece0cb",
    foreground: "#3d342a",
    muted: "#7a6a58",
    card: "#fffdf7",
    cardBorder: "#d8c9b2",
    grid: "rgba(61, 52, 42, 0.06)",
    shadow: "rgba(61, 52, 42, 0.15)",
    vignette: "rgba(61, 52, 42, 0.06)",
    accent: "#b07a3f",
    isPaper: true,
  },
};

export const FONT_FAMILY =
  '"Inter Variable", Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';

export function frameSize(aspect: AnimationAspect): { width: number; height: number } {
  if (aspect === "1:1") return { width: 1080, height: 1080 };
  if (aspect === "9:16") return { width: 1080, height: 1920 };
  return { width: 1920, height: 1080 };
}

export function frameMargins(aspect: AnimationAspect): {
  left: number;
  right: number;
  top: number;
  bottom: number;
} {
  if (aspect === "1:1") return { left: 86, right: 86, top: 92, bottom: 138 };
  if (aspect === "9:16") return { left: 72, right: 72, top: 170, bottom: 280 };
  return { left: 100, right: 100, top: 92, bottom: 132 };
}

export const LAYOUT_LABELS: Record<LayoutKind, string> = {
  "two-sided": "Wide two-sided",
  vertical: "Vertical stack",
  compact: "Compact",
  timeline: "Timeline rail",
};

export function resolveLayout(
  aspect: AnimationAspect,
  preference: LayoutPreference,
  hint?: LayoutKind,
): LayoutKind {
  if (preference !== "auto") return preference;
  if (hint) return hint;
  if (aspect === "1:1") return "compact";
  if (aspect === "9:16") return "vertical";
  return "two-sided";
}

export function effectiveOrder(
  order: AnimationOrder,
  layout: LayoutKind,
): AnimationOrder {
  if (layout !== "two-sided" && order === "left-right") return "branches";
  return order;
}

export function timelineVertical(aspect: AnimationAspect): boolean {
  return aspect === "9:16";
}
