import type { MindMapDocument, NodeShape } from "../model";
import {
  FONT_FAMILY,
  THEMES,
  frameMargins,
  frameSize,
  type AnimationOptions,
  type LayoutKind,
  type Theme,
} from "./options";
import {
  relationshipLine,
  resolveStyle,
  treeLine,
  type SceneStyle,
} from "./styles";
import { analyzeContent } from "./structure/analyze";
import { buildStructure } from "./structure";
import {
  defaultMeasureText,
  indexTree,
  measureDocument,
} from "./structure/measure";
import type {
  Box,
  MeasureText,
  RelationshipType,
  StructureGroup,
  StructureMetricReport,
  StructureNote,
} from "./structure/types";

export type { Box, MeasureText } from "./structure/types";

export type SceneNode = {
  id: string;
  text: string;
  lines: string[];
  x: number;
  y: number;
  w: number;
  h: number;
  shape: NodeShape;
  color: string;
  isRoot: boolean;
  depth: number;
  parentId: string | null;
  side: -1 | 0 | 1;
  chapter: number;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  paddingX: number;
  revealStart: number;
  revealEnd: number;
  chartRatio?: number;
  importance: number;
  depthRatio: number;
};

export type SceneEdge = {
  id: string;
  from: string;
  to: string;
  color: string;
  width: number;
  dash: number[] | null;
  arrow: boolean;
  points: { x: number; y: number }[];
  lengths: number[];
  totalLength: number;
  revealStart: number;
  revealEnd: number;
  label?: string;
  labelBox?: Box;
  labelStart: number;
  isRelationship: boolean;
  relationshipType?: RelationshipType;
};

export type Chapter = {
  index: number;
  title: string;
  subtitle: string;
  color: string;
  start: number;
  end: number;
  nodeIds: string[];
  partnerIds: string[];
  focus: Box;
  followFocus: Box;
  kind: "group" | "connections";
};

export type Caption = {
  text: string;
  nodeId: string;
  chapter: number;
  start: number;
  end: number;
  color: string;
};

export type KineticWord = { text: string; x: number; order: number };
export type KineticLine = { y: number; words: KineticWord[] };
export type KineticBeat = {
  nodeId: string;
  kicker: string;
  color: string;
  start: number;
  end: number;
  fontSize: number;
  lineHeight: number;
  lines: KineticLine[];
};
export type KineticSequence = { beats: KineticBeat[] };

export type CameraSample = { t: number; cx: number; cy: number; zoom: number };

export type SceneText = { text: string; lines: string[]; start: number; end: number };

export type Scene = {
  frame: { width: number; height: number };
  theme: Theme;
  options: AnimationOptions;
  nodes: SceneNode[];
  edges: SceneEdge[];
  chapters: Chapter[];
  captions: Caption[];
  camera: CameraSample[];
  duration: number;
  contentStart: number;
  contentEnd: number;
  title?: SceneText;
  closing?: SceneText;
  brand?: string;
  sequence: string[];
  kinetic?: KineticSequence;
  mapBounds: Box;
  mapCenter: { x: number; y: number };
  mapScale: number;
  safeCenter: { x: number; y: number };
  rootId: string;
  layout: LayoutKind;
  style: SceneStyle;
  metrics: StructureMetricReport;
  structureNotes: StructureNote[];
  meta: {
    presentation: AnimationOptions["presentation"];
    aspect: AnimationOptions["aspect"];
    order: AnimationOptions["order"];
    camera: AnimationOptions["camera"];
    nodeCount: number;
  };
};

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const LINK_PARTNER_BUDGET = 0.55;
const MAX_LINK_PARTNERS = 3;
const CAMERA_MAX_SCREEN_SPEED = 1.75;
const CAMERA_MAX_LOG_ZOOM_SPEED = 1.1;

function fontSpec(weight: number, size: number): string {
  return `${weight} ${size}px ${FONT_FAMILY}`;
}

function wrapText(
  text: string,
  maxWidth: number,
  font: string,
  measureText: MeasureText,
  maxLines = 4,
): string[] {
  const words = text
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  if (words.length === 0) return [""];

  const lines: string[] = [];
  let line = "";
  const push = (value: string) => {
    if (lines.length < maxLines) lines.push(value);
    line = "";
  };

  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (measureText(candidate, font) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) push(line);
    if (measureText(word, font) <= maxWidth) {
      line = word;
      continue;
    }
    let chunk = "";
    for (const character of word) {
      if (chunk && measureText(chunk + character, font) > maxWidth) {
        push(chunk);
        chunk = character;
      } else {
        chunk += character;
      }
    }
    line = chunk;
    if (lines.length >= maxLines) break;
  }
  if (line && lines.length < maxLines) lines.push(line);

  if (lines.length === maxLines && words.length > 0) {
    let last = lines[lines.length - 1] ?? "";
    if (measureText(last, font) > maxWidth) {
      while (last.length > 1 && measureText(`${last}…`, font) > maxWidth) {
        last = last.slice(0, -1);
      }
      lines[lines.length - 1] = `${last}…`;
    }
  }
  return lines.length ? lines : [""];
}

function wrapAllWords(
  words: string[],
  maxWidth: number,
  font: string,
  measureText: MeasureText,
): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (measureText(word, font) <= maxWidth) {
      const candidate = line ? `${line} ${word}` : word;
      if (!line || measureText(candidate, font) <= maxWidth) {
        line = candidate;
      } else {
        lines.push(line);
        line = word;
      }
      continue;
    }
    if (line) {
      lines.push(line);
      line = "";
    }
    let chunk = "";
    for (const character of word) {
      if (chunk && measureText(chunk + character, font) > maxWidth) {
        lines.push(chunk);
        chunk = character;
      } else {
        chunk += character;
      }
    }
    line = chunk;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

function ellipsizeText(
  text: string,
  maxWidth: number,
  font: string,
  measureText: MeasureText,
): string {
  if (measureText(text, font) <= maxWidth) return text;
  const characters = [...text];
  while (
    characters.length > 0 &&
    measureText(`${characters.join("")}…`, font) > maxWidth
  ) {
    characters.pop();
  }
  return `${characters.join("")}…`;
}

function buildKinetic(
  captions: Caption[],
  chapters: Chapter[],
  frame: { width: number; height: number },
  measureText: MeasureText,
): KineticSequence {
  const maxWidth = frame.width * 0.78;
  const maxHeight = frame.height * 0.45;

  const beats = captions.map((caption): KineticBeat => {
    const words = caption.text
      .replace(/\s+/g, " ")
      .trim()
      .split(" ")
      .filter(Boolean);
    if (words.length === 0) words.push("");

    let fontSize = 44;
    let lineHeight = Math.round(fontSize * 1.16);
    let wrapped: string[] = [];

    for (let size = 96; size >= 44; size -= 4) {
      const candidateHeight = Math.round(size * 1.16);
      const lines = wrapAllWords(
        words,
        maxWidth,
        fontSpec(700, size),
        measureText,
      );
      if (
        lines.length <= 3 &&
        lines.length * candidateHeight <= maxHeight
      ) {
        fontSize = size;
        lineHeight = candidateHeight;
        wrapped = lines;
        break;
      }
    }
    if (wrapped.length === 0) {
      const lines = wrapAllWords(
        words,
        maxWidth,
        fontSpec(700, 44),
        measureText,
      );
      wrapped =
        lines.length > 4
          ? [
              ...lines.slice(0, 3),
              ellipsizeText(
                lines.slice(3).join(" "),
                maxWidth,
                fontSpec(700, 44),
                measureText,
              ),
            ]
          : lines;
    }

    const spec = fontSpec(700, fontSize);
    const spaceWidth = measureText(" ", spec);
    const wordLines = wrapped.map((line) => line.split(" "));
    const blockHeight = lineHeight * wordLines.length;
    let order = 0;
    const lines: KineticLine[] = wordLines.map((lineWords, lineIndex) => {
      const widths = lineWords.map((word) => measureText(word, spec));
      const total =
        widths.reduce((sum, width) => sum + width, 0) +
        spaceWidth * Math.max(0, widths.length - 1);
      let cursor = -total / 2;
      const placed = lineWords.map((text, wordIndex) => {
        const width = widths[wordIndex]!;
        const x = cursor + width / 2;
        cursor += width + spaceWidth;
        const word: KineticWord = { text, x, order };
        order += 1;
        return word;
      });
      return {
        y: -blockHeight / 2 + lineHeight * (lineIndex + 0.5),
        words: placed,
      };
    });

    const chapter =
      caption.chapter >= 0 ? chapters[caption.chapter] : undefined;
    return {
      nodeId: caption.nodeId,
      kicker: chapter?.title ?? "Introduction",
      color: caption.color,
      start: caption.start,
      end: caption.end,
      fontSize,
      lineHeight,
      lines,
    };
  });

  return { beats };
}

function boxFromNodes(nodes: SceneNode[], pad = 0): Box {
  if (nodes.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0, cx: 0, cy: 0 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const item of nodes) {
    minX = Math.min(minX, item.x - item.w / 2);
    minY = Math.min(minY, item.y - item.h / 2);
    maxX = Math.max(maxX, item.x + item.w / 2);
    maxY = Math.max(maxY, item.y + item.h / 2);
  }
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

function unionBox(a: Box, b: Box): Box {
  const minX = Math.min(a.minX, b.minX);
  const minY = Math.min(a.minY, b.minY);
  const maxX = Math.max(a.maxX, b.maxX);
  const maxY = Math.max(a.maxY, b.maxY);
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

function frameZoom(
  box: Box,
  availWidth: number,
  availHeight: number,
  mapScale: number,
): number {
  return Math.min(
    (availWidth * 0.9) / Math.max(1, box.width * mapScale),
    (availHeight * 0.9) / Math.max(1, box.height * mapScale),
  );
}

function frameLinkedPartners(input: {
  chapterNodes: SceneNode[];
  partners: SceneNode[];
  focus: Box;
  followFocus: Box;
  availWidth: number;
  availHeight: number;
  mapScale: number;
  mode: "static" | "follow" | "journey";
}): { partnerIds: string[]; focus: Box; followFocus: Box } {
  const unchanged = {
    partnerIds: [] as string[],
    focus: input.focus,
    followFocus: input.followFocus,
  };
  if (input.partners.length === 0) return unchanged;

  const maxTotalScale = input.mode === "journey" ? 2.3 : 2.1;
  const maxZoom = Math.max(1, maxTotalScale / Math.max(0.001, input.mapScale));
  const fitOf = (box: Box) =>
    clamp(
      frameZoom(box, input.availWidth, input.availHeight, input.mapScale),
      1,
      maxZoom,
    );
  const anchor = boxFromNodes(input.chapterNodes, 8);
  const baseZoom = fitOf(input.followFocus);
  const ranked = [...input.partners].sort(
    (a, b) =>
      Math.hypot(a.x - anchor.cx, a.y - anchor.cy) -
        Math.hypot(b.x - anchor.cx, b.y - anchor.cy) ||
      a.id.localeCompare(b.id),
  );
  const chosen: SceneNode[] = [];
  for (const partner of ranked) {
    if (chosen.length >= MAX_LINK_PARTNERS) break;
    const partnerBox = boxFromNodes([...chosen, partner], 20);
    const expanded = unionBox(input.followFocus, partnerBox);
    const raw = frameZoom(
      expanded,
      input.availWidth,
      input.availHeight,
      input.mapScale,
    );
    const zoom = clamp(raw, 1, maxZoom);
    if (zoom >= baseZoom * LINK_PARTNER_BUDGET && raw >= zoom * 0.9) {
      chosen.push(partner);
    }
  }
  if (chosen.length === 0) return unchanged;

  const partnerBox = boxFromNodes(chosen, 20);
  return {
    partnerIds: chosen.map((item) => item.id),
    focus: unionBox(input.focus, partnerBox),
    followFocus: unionBox(input.followFocus, partnerBox),
  };
}

export function compileScene(
  doc: MindMapDocument,
  options: AnimationOptions,
  deps: { measureText?: MeasureText } = {},
): Scene {
  const measureText = deps.measureText ?? defaultMeasureText();
  const frame = frameSize(options.aspect);
  const margins = frameMargins(options.aspect);
  const theme = THEMES[options.theme];
  const duration = Math.max(0.5, options.durationSeconds);
  const resolvedStyle = resolveStyle(options.presentation);
  const cameraMode = resolvedStyle.recipe.flags.journeyCamera
    ? "journey"
    : options.camera;
  const measured = measureDocument(doc, options, measureText);
  const index = indexTree(measured.nodes, doc.root.id);
  const relationships = doc.relationships ?? [];
  const signals = analyzeContent(
    measured.nodes,
    index,
    relationships,
    doc.visualization,
  );
  const plan = buildStructure({
    rootId: doc.root.id,
    nodes: measured.nodes,
    index,
    relationships,
    frame,
    margins,
    theme,
    options,
    layoutHint: resolvedStyle.recipe.layoutHint,
    signals,
    measureText,
    style: resolvedStyle.recipe.flags,
    styleFallback: resolvedStyle.fallback,
  });

  const nodes: SceneNode[] = plan.nodes.map((placed) => {
    const source = measured.byId.get(placed.id);
    if (!source) {
      throw new Error(`Measured node "${placed.id}" is missing.`);
    }
    return {
      id: placed.id,
      text: source.text,
      lines: source.lines,
      x: placed.x,
      y: placed.y,
      w: placed.w,
      h: placed.h,
      shape: source.shape,
      color: source.color,
      isRoot: placed.depth === 0,
      depth: placed.depth,
      parentId: placed.parentId,
      side: placed.side,
      chapter: -1,
      fontSize: source.fontSize,
      fontWeight: source.fontWeight,
      lineHeight: source.lineHeight,
      paddingX: source.paddingX,
      revealStart: 0,
      revealEnd: 0,
      chartRatio: source.chartRatio,
      importance: signals.importance.get(placed.id) ?? 1,
      depthRatio:
        signals.maxDepth > 0 ? placed.depth / signals.maxDepth : 0,
    };
  });
  const nodesById = new Map(nodes.map((item) => [item.id, item]));
  const rootNode = nodesById.get(doc.root.id);

  plan.groups.forEach((group, chapterIndex) => {
    for (const id of group.nodeIds) {
      const item = nodesById.get(id);
      if (item) item.chapter = chapterIndex;
    }
  });

  const mapBounds = plan.bounds;
  const mapCenter = { x: mapBounds.cx, y: mapBounds.cy };
  const availWidth = frame.width - margins.left - margins.right;
  const availHeight = frame.height - margins.top - margins.bottom;
  const mapScale = plan.metrics.fitScale;
  const safeCenter = {
    x: margins.left + availWidth / 2,
    y: margins.top + availHeight / 2,
  };

  const intro = options.titleCard
    ? clamp(duration * 0.1, 1.2, 3)
    : 0;
  const outro = options.closingCard
    ? clamp(duration * 0.12, 1.4, 3.2)
    : 0;
  const contentStart = intro;
  const contentEnd = Math.max(contentStart + 0.4, duration - outro);

  type Step = {
    kind: "root" | "chapter" | "links" | "finale";
    ids: string[];
    group?: StructureGroup;
    weight: number;
    start: number;
    end: number;
  };
  const steps: Step[] = [
    { kind: "root", ids: [doc.root.id], weight: 1.15, start: 0, end: 0 },
    ...plan.groups.map(
      (group): Step => ({
        kind: "chapter",
        ids: group.nodeIds,
        group,
        weight: 0.38 + 0.95 * group.nodeIds.length,
        start: 0,
        end: 0,
      }),
    ),
  ];
  if (relationships.length > 0) {
    steps.push({
      kind: "links",
      ids: [],
      weight: 0.75 + 0.3 * relationships.length,
      start: 0,
      end: 0,
    });
  }
  steps.push({ kind: "finale", ids: [], weight: 0.85, start: 0, end: 0 });

  const contentSpan = contentEnd - contentStart;
  const totalWeight = steps.reduce((sum, step) => sum + step.weight, 0);
  const rawDurations = steps.map(
    (step) => (step.weight / totalWeight) * contentSpan,
  );
  const capped = rawDurations.map((value, index) => {
    const step = steps[index]!;
    if (step.kind === "root") return Math.min(value, 1.6);
    if (step.kind === "chapter") {
      return Math.min(value, 1.0 + 0.55 * step.ids.length + 0.7);
    }
    return value;
  });
  const nonFinale = capped.slice(0, -1);
  let used = nonFinale.reduce((sum, value) => sum + value, 0);
  const minimumFinale = 0.4;
  if (used + minimumFinale > contentSpan) {
    const scale = Math.max(
      0.15,
      (contentSpan - minimumFinale) / Math.max(0.001, used),
    );
    for (let index = 0; index < nonFinale.length; index += 1) {
      nonFinale[index] = (nonFinale[index] ?? 0) * scale;
    }
    used = nonFinale.reduce((sum, value) => sum + value, 0);
  }
  let cursor = contentStart;
  for (let index = 0; index < nonFinale.length; index += 1) {
    const step = steps[index]!;
    const stepDuration = nonFinale[index] ?? 0;
    step.start = cursor;
    step.end = cursor + stepDuration;
    cursor = step.end;
  }
  const finale = steps[steps.length - 1]!;
  finale.start = cursor;
  finale.end = contentEnd;

  if (rootNode) {
    const rootStep = steps[0]!;
    const revealDuration = Math.min(
      0.7,
      Math.max(0.35, (rootStep.end - rootStep.start) * 0.55),
    );
    rootNode.revealStart =
      rootStep.start +
      Math.min(0.12, (rootStep.end - rootStep.start) * 0.1);
    rootNode.revealEnd = Math.min(
      rootStep.end - 0.05,
      rootNode.revealStart + revealDuration,
    );
  }

  const chapters: Chapter[] = [];
  for (const step of steps) {
    if (step.kind !== "chapter" || !step.group) continue;
    const stepDuration = step.end - step.start;
    const count = step.ids.length;
    const introPad = clamp(stepDuration * 0.12, 0.08, 0.45);
    const revealDuration = clamp(stepDuration * 0.18, 0.28, 0.65);
    const available = Math.max(
      0.08,
      stepDuration - introPad - revealDuration - 0.12,
    );
    const stagger = Math.min(0.45, available / Math.max(1, count - 1));
    step.ids.forEach((id, index) => {
      const item = nodesById.get(id);
      if (!item) return;
      const start = step.start + introPad + index * stagger;
      item.revealStart = start;
      item.revealEnd = Math.min(step.end - 0.05, start + revealDuration);
    });
    chapters.push({
      index: chapters.length,
      title: step.group.title,
      subtitle: step.group.subtitle,
      color: step.group.color,
      start: step.start,
      end: step.end,
      nodeIds: step.ids,
      partnerIds: [],
      focus: step.group.focus,
      followFocus: step.group.followFocus,
      kind: "group",
    });
  }

  const linksStep = steps.find((step) => step.kind === "links");
  if (linksStep && relationships.length > 0) {
    chapters.push({
      index: chapters.length,
      title: "Connections",
      subtitle: "Cross-links",
      color: theme.accent,
      start: linksStep.start,
      end: linksStep.end,
      nodeIds: [],
      partnerIds: [],
      focus: mapBounds,
      followFocus: mapBounds,
      kind: "connections",
    });
  }

  for (const chapter of chapters) {
    if (chapter.kind !== "group") continue;
    const members = new Set(chapter.nodeIds);
    const candidates = new Set<string>();
    for (const relationship of relationships) {
      const fromInside = members.has(relationship.from);
      const toInside = members.has(relationship.to);
      if (fromInside === toInside) continue;
      const other = fromInside ? relationship.to : relationship.from;
      if (other === doc.root.id || !nodesById.has(other)) continue;
      const partner = nodesById.get(other)!;
      if (partner.revealStart > chapter.start + 0.001) continue;
      candidates.add(other);
    }
    if (candidates.size === 0) continue;
    const chapterNodes = chapter.nodeIds
      .map((id) => nodesById.get(id))
      .filter((item): item is SceneNode => Boolean(item));
    const partners = [...candidates]
      .map((id) => nodesById.get(id))
      .filter((item): item is SceneNode => Boolean(item));
    const framed = frameLinkedPartners({
      chapterNodes,
      partners,
      focus: chapter.focus,
      followFocus: chapter.followFocus,
      availWidth,
      availHeight,
      mapScale,
      mode: cameraMode,
    });
    chapter.partnerIds = framed.partnerIds;
    chapter.focus = framed.focus;
    chapter.followFocus = framed.followFocus;
  }

  const sequence: string[] = [];
  for (const step of steps) {
    if (step.kind === "finale") continue;
    sequence.push(...step.ids);
  }

  const relationshipById = new Map(
    relationships.map((relationship) => [relationship.id, relationship]),
  );
  const linksDuration = linksStep ? linksStep.end - linksStep.start : 0.6;
  const linksStart = linksStep?.start ?? contentEnd - 0.6;
  const perLink = Math.min(
    0.4,
    Math.max(
      0.12,
      (linksDuration - 0.4) / Math.max(1, relationships.length),
    ),
  );
  let relationshipIndex = 0;
  const edges: SceneEdge[] = [];
  for (const route of plan.edges) {
    const from = nodesById.get(route.from);
    const to = nodesById.get(route.to);
    if (!from || !to) continue;
    if (route.isRelationship) {
      const relationship = relationshipById.get(route.id);
      const line = relationshipLine(
        relationship?.type,
        relationship?.connector,
      );
      const revealStart = linksStart + 0.1 + relationshipIndex * perLink;
      const revealEnd = Math.min(
        contentEnd,
        revealStart + Math.min(0.5, linksDuration * 0.45),
      );
      edges.push({
        id: route.id,
        from: route.from,
        to: route.to,
        color: relationship?.color ?? from.color,
        width: 2,
        dash: line.dash,
        arrow: line.arrow,
        points: route.points,
        lengths: route.lengths,
        totalLength: route.totalLength,
        revealStart,
        revealEnd,
        label: route.label,
        labelBox: route.labelBox,
        labelStart: revealEnd,
        isRelationship: true,
        relationshipType: route.relationshipType,
      });
      relationshipIndex += 1;
      continue;
    }
    const measuredChild = measured.byId.get(route.to);
    const line = treeLine(
      measuredChild?.connector,
      resolvedStyle.recipe.flags.flowchartShapes,
    );
    const revealStart = Math.max(
      contentStart,
      to.revealStart - (to.revealEnd - to.revealStart) * 0.65,
    );
    edges.push({
      id: route.id,
      from: route.from,
      to: route.to,
      color: to.color,
      width: from.isRoot ? 2.8 : 2.2,
      dash: line.dash,
      arrow: line.arrow,
      points: route.points,
      lengths: route.lengths,
      totalLength: route.totalLength,
      revealStart,
      revealEnd: Math.min(
        contentEnd,
        to.revealStart + (to.revealEnd - to.revealStart) * 0.5,
      ),
      label: route.label,
      labelBox: route.labelBox,
      labelStart: to.revealEnd,
      isRelationship: false,
    });
  }

  const captions: Caption[] = [];
  const orderedForCaptions = [
    ...(rootNode ? [rootNode] : []),
    ...chapters.flatMap((chapter) =>
      chapter.nodeIds
        .map((id) => nodesById.get(id))
        .filter((item): item is SceneNode => Boolean(item)),
    ),
  ];
  for (let index = 0; index < orderedForCaptions.length; index += 1) {
    const item = orderedForCaptions[index]!;
    const next = orderedForCaptions[index + 1];
    const start = item.revealStart + (item.revealEnd - item.revealStart) * 0.45;
    const end = next
      ? next.revealStart + (next.revealEnd - next.revealStart) * 0.45
      : contentEnd;
    if (end - start < 0.18) continue;
    captions.push({
      text: item.text,
      nodeId: item.id,
      chapter: item.chapter,
      start,
      end: Math.min(contentEnd, end),
      color: item.color,
    });
  }

  const kinetic =
    resolvedStyle.recipe.typography === "kinetic"
      ? buildKinetic(captions, chapters, frame, measureText)
      : undefined;

  const camera = buildCamera({
    frame,
    availWidth,
    availHeight,
    mapScale,
    mapBounds,
    mapCenter,
    duration,
    contentStart,
    contentEnd,
    chapters,
    nodesById,
    rootId: doc.root.id,
    mode: cameraMode,
  });

  const titleLines = wrapText(
    options.title.trim() || doc.root.text,
    frame.width * 0.74,
    fontSpec(700, 58),
    measureText,
    3,
  );
  const closingLines = wrapText(
    options.closingText.trim() || "Thanks for watching",
    frame.width * 0.74,
    fontSpec(700, 54),
    measureText,
    3,
  );

  return {
    frame,
    theme,
    options,
    nodes,
    edges,
    chapters,
    captions,
    camera,
    duration,
    contentStart,
    contentEnd,
    title: options.titleCard
      ? {
          text: options.title.trim() || doc.root.text,
          lines: titleLines,
          start: 0,
          end: intro,
        }
      : undefined,
    closing: options.closingCard
      ? {
          text: options.closingText.trim() || "Thanks for watching",
          lines: closingLines,
          start: contentEnd,
          end: duration,
        }
      : undefined,
    brand: options.logoText.trim() || undefined,
    sequence,
    kinetic,
    mapBounds,
    mapCenter,
    mapScale,
    safeCenter,
    rootId: doc.root.id,
    layout: plan.layout,
    style: {
      ...resolvedStyle.recipe.flags,
      motion: { ...resolvedStyle.recipe.motion },
      typography: resolvedStyle.recipe.typography,
      depth: resolvedStyle.recipe.depth,
      rail: plan.layout === "timeline",
    },
    metrics: plan.metrics,
    structureNotes: plan.notes,
    meta: {
      presentation: options.presentation,
      aspect: options.aspect,
      order: options.order,
      camera: options.camera,
      nodeCount: nodes.length,
    },
  };
}

type CameraBuildInput = {
  frame: { width: number; height: number };
  availWidth: number;
  availHeight: number;
  mapScale: number;
  mapBounds: Box;
  mapCenter: { x: number; y: number };
  duration: number;
  contentStart: number;
  contentEnd: number;
  chapters: Chapter[];
  nodesById: Map<string, SceneNode>;
  rootId: string;
  mode: "static" | "follow" | "journey";
};

function fitZoom(
  box: Box,
  input: Pick<CameraBuildInput, "availWidth" | "availHeight" | "mapScale" | "mode">,
): number {
  const fit = frameZoom(box, input.availWidth, input.availHeight, input.mapScale);
  const maxTotalScale = input.mode === "journey" ? 2.3 : 2.1;
  const maxZoom = Math.max(1, maxTotalScale / Math.max(0.001, input.mapScale));
  return clamp(fit, 1, maxZoom);
}

function clampTargetCenter(
  box: Box,
  zoom: number,
  input: CameraBuildInput,
): { cx: number; cy: number } {
  const viewWidth = input.availWidth / Math.max(0.001, input.mapScale * zoom);
  const viewHeight = input.availHeight / Math.max(0.001, input.mapScale * zoom);
  const bounds = input.mapBounds;
  const cx =
    bounds.width + 80 > viewWidth
      ? clamp(box.cx, bounds.minX - 40 + viewWidth / 2, bounds.maxX + 40 - viewWidth / 2)
      : input.mapCenter.x;
  const cy =
    bounds.height + 80 > viewHeight
      ? clamp(box.cy, bounds.minY - 40 + viewHeight / 2, bounds.maxY + 40 - viewHeight / 2)
      : input.mapCenter.y;
  return { cx, cy };
}

function buildCamera(input: CameraBuildInput): CameraSample[] {
  const samples: CameraSample[] = [];
  const hz = 120;
  const count = Math.max(2, Math.round(input.duration * hz) + 1);

  if (input.mode === "static") {
    for (let index = 0; index < count; index += 1) {
      const t = (index / (count - 1)) * input.duration;
      const progress = t / Math.max(0.001, input.duration);
      samples.push({
        t,
        cx: input.mapCenter.x,
        cy: input.mapCenter.y,
        zoom: 1 + Math.sin(Math.PI * progress) * 0.012,
      });
    }
    return samples;
  }

  type Target = { t: number; box: Box };
  const rootNode = input.nodesById.get(input.rootId);
  const rootBox = rootNode ? boxFromNodes([rootNode], 8) : input.mapBounds;
  const targets: Target[] = [
    { t: 0, box: input.mode === "follow" ? rootBox : input.mapBounds },
  ];
  if (input.mode === "follow") {
    for (const chapter of input.chapters) {
      if (chapter.nodeIds.length === 0) {
        targets.push({
          t: Math.max(input.contentStart + 0.12, chapter.start - 0.55),
          box: input.mapBounds,
        });
        continue;
      }
      targets.push({
        t: Math.max(input.contentStart + 0.12, chapter.start - 0.7),
        box: chapter.followFocus,
      });
    }
  } else {
    if (rootNode) {
      targets.push({
        t: Math.max(input.contentStart + 0.12, rootNode.revealStart - 0.2),
        box: boxFromNodes([rootNode], 90),
      });
    }
    for (const chapter of input.chapters) {
      const chapterNodes = chapter.nodeIds
        .map((id) => input.nodesById.get(id))
        .filter((item): item is SceneNode => Boolean(item));
      if (chapterNodes.length === 0) continue;
      targets.push({
        t: Math.max(input.contentStart + 0.15, chapter.start - 0.5),
        box: chapter.focus,
      });
      const last = chapterNodes[chapterNodes.length - 1]!;
      const point = Math.max(chapter.start + 0.4, chapter.start + (chapter.end - chapter.start) * 0.58);
      targets.push({
        t: Math.min(chapter.end - 0.15, point),
        box: boxFromNodes([last], 90),
      });
    }
  }
  const overviewLead = Math.max(
    1.2,
    (input.contentEnd - input.contentStart) * 0.16,
  );
  targets.push({
    t: Math.max(input.contentStart + 0.2, input.contentEnd - overviewLead),
    box: input.mapBounds,
  });

  targets.sort((a, b) => a.t - b.t);
  const deduped: Target[] = [];
  for (const target of targets) {
    const previous = deduped[deduped.length - 1];
    if (previous && target.t - previous.t < 0.25) {
      deduped[deduped.length - 1] = target;
    } else {
      deduped.push(target);
    }
  }
  if (deduped[0] && deduped[0].t > 0) deduped.unshift({ t: 0, box: input.mapBounds });

  const settle = clamp(input.duration / 8, 0.35, 1);
  const tauPosition = (input.mode === "journey" ? 0.36 : 0.5) * settle;
  const tauZoom = (input.mode === "journey" ? 0.42 : 0.6) * settle;
  const alphaPosition = 1 - Math.exp(-(1 / hz) / tauPosition);
  const alphaZoom = 1 - Math.exp(-(1 / hz) / tauZoom);
  const step = input.duration / Math.max(1, count - 1);
  const maxPanScreens = CAMERA_MAX_SCREEN_SPEED * step;
  const maxZoomStep = CAMERA_MAX_LOG_ZOOM_SPEED * step;

  let targetIndex = 0;
  const firstZoom = fitZoom(deduped[0]?.box ?? input.mapBounds, input);
  const firstCenter = clampTargetCenter(deduped[0]?.box ?? input.mapBounds, firstZoom, input);
  let cx = firstCenter.cx;
  let cy = firstCenter.cy;
  let logZoom = Math.log(firstZoom);
  let lastCx = cx;
  let lastCy = cy;
  let lastLogZoom = logZoom;

  for (let index = 0; index < count; index += 1) {
    const t = (index / (count - 1)) * input.duration;
    while (
      targetIndex + 1 < deduped.length &&
      (deduped[targetIndex + 1]?.t ?? Infinity) <= t
    ) {
      targetIndex += 1;
    }
    const target = deduped[targetIndex] ?? { t: 0, box: input.mapBounds };
    const zoomTarget = fitZoom(target.box, input);
    const centerTarget = clampTargetCenter(target.box, zoomTarget, input);
    cx += (centerTarget.cx - cx) * alphaPosition;
    cy += (centerTarget.cy - cy) * alphaPosition;
    logZoom += (Math.log(zoomTarget) - logZoom) * alphaZoom;

    const viewWidth =
      input.availWidth /
      Math.max(0.001, input.mapScale * Math.exp(logZoom));
    const maxPan = viewWidth * maxPanScreens;
    const dx = cx - lastCx;
    const dy = cy - lastCy;
    const distance = Math.hypot(dx, dy);
    if (distance > maxPan && distance > 1e-9) {
      const scale = maxPan / distance;
      cx = lastCx + dx * scale;
      cy = lastCy + dy * scale;
    }
    logZoom = clamp(
      logZoom,
      lastLogZoom - maxZoomStep,
      lastLogZoom + maxZoomStep,
    );
    lastCx = cx;
    lastCy = cy;
    lastLogZoom = logZoom;

    const breath = 1 + Math.sin(t * 0.9) * 0.004;
    samples.push({
      t,
      cx,
      cy,
      zoom: clamp(Math.exp(logZoom) * breath, 1, 3.6),
    });
  }
  return samples;
}

export type StructureReport = {
  layout: LayoutKind;
  metrics: StructureMetricReport;
  notes: StructureNote[];
};

const chapterMembers = new WeakMap<Chapter, Set<string>>();
const chapterPartners = new WeakMap<Chapter, Set<string>>();

function chapterHas(chapter: Chapter, nodeId: string): boolean {
  let members = chapterMembers.get(chapter);
  if (!members) {
    members = new Set(chapter.nodeIds);
    chapterMembers.set(chapter, members);
  }
  return members.has(nodeId);
}

function chapterLinks(chapter: Chapter, nodeId: string): boolean {
  let partners = chapterPartners.get(chapter);
  if (!partners) {
    partners = new Set(chapter.partnerIds);
    chapterPartners.set(chapter, partners);
  }
  return partners.has(nodeId);
}

function nodeAlphaFor(
  scene: Scene,
  chapter: Chapter | undefined,
  nodeId: string,
): number {
  if (!chapter) return 1;
  if (chapter.kind === "connections") return 1;
  if (nodeId === scene.rootId) return 1;
  if (chapterHas(chapter, nodeId)) return 1;
  if (chapterLinks(chapter, nodeId)) return 0.6;
  return 0.34;
}

export function emphasisAt(
  scene: Scene,
  nodeId: string,
  time: number,
): number {
  if (!scene.options.focusConnections) return 1;
  if (time < scene.contentStart || time >= scene.contentEnd) return 1;
  const now = activeChapter(scene, time);
  const before = activeChapter(scene, time - 0.24);
  const aNow = nodeAlphaFor(scene, now, nodeId);
  const aBefore = nodeAlphaFor(scene, before, nodeId);
  if (aNow === aBefore) return aNow;
  const boundary = now?.start ?? before?.end ?? scene.contentEnd;
  const progress = Math.max(0, Math.min(1, (time - boundary) / 0.24));
  return lerp(aBefore, aNow, progress * progress * (3 - 2 * progress));
}

export function edgeEmphasisAt(
  scene: Scene,
  edge: SceneEdge,
  time: number,
): number {
  if (!edge.isRelationship) {
    return Math.min(
      emphasisAt(scene, edge.from, time),
      emphasisAt(scene, edge.to, time),
    );
  }
  const chapter = activeChapter(scene, time);
  if (chapter?.kind === "connections") return 1;
  if (time < scene.contentStart || time >= scene.contentEnd) return 0.55;
  if (!scene.options.focusConnections) return 0.8;
  const active =
    Boolean(chapter) &&
    (chapterHas(chapter!, edge.from) || chapterHas(chapter!, edge.to));
  return active ? 0.7 : 0.3;
}

export function cameraAt(scene: Scene, time: number): { cx: number; cy: number; zoom: number } {
  const samples = scene.camera;
  if (samples.length === 0) return { cx: scene.mapCenter.x, cy: scene.mapCenter.y, zoom: 1 };
  const t = clamp(time, 0, scene.duration);
  let low = 0;
  let high = samples.length - 1;
  while (low < high - 1) {
    const mid = (low + high) >> 1;
    if ((samples[mid]?.t ?? 0) <= t) low = mid;
    else high = mid;
  }
  const a = samples[low]!;
  const b = samples[high]!;
  const span = Math.max(1e-6, b.t - a.t);
  const local = clamp((t - a.t) / span, 0, 1);
  return {
    cx: lerp(a.cx, b.cx, local),
    cy: lerp(a.cy, b.cy, local),
    zoom: lerp(a.zoom, b.zoom, local),
  };
}

export function activeChapter(scene: Scene, time: number): Chapter | undefined {
  return scene.chapters.find((chapter) => time >= chapter.start && time < chapter.end);
}

export function activeCaption(scene: Scene, time: number): Caption | undefined {
  return scene.captions.find((caption) => time >= caption.start && time < caption.end);
}

export { boxFromNodes };
