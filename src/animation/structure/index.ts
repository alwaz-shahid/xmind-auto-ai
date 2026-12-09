import { resolveLayout, type LayoutKind } from "../options";
import {
  boxFromPlaced,
  nodeBox,
  overviewLabelSpace,
} from "./measure";
import { countCrossings } from "./order";
import { buildReport } from "./report";
import {
  routeRelationships,
  routeTreeEdges,
  type RouteInput,
} from "./routing";
import { compactStrategy } from "./strategies/compact";
import { timelineStrategy } from "./strategies/timeline";
import { twoSidedStrategy } from "./strategies/two-sided";
import { verticalStrategy } from "./strategies/vertical";
import type { LabelSpace } from "./label";
import type {
  LayoutStrategy,
  StructureBuildInput,
  StructureNote,
  StructurePlan,
} from "./types";

export const STRATEGIES: Record<LayoutKind, LayoutStrategy> = {
  "two-sided": twoSidedStrategy,
  vertical: verticalStrategy,
  compact: compactStrategy,
  timeline: timelineStrategy,
};

export function resolveStrategy(input: StructureBuildInput): LayoutStrategy {
  const kind = resolveLayout(
    input.options.aspect,
    input.options.layout,
    input.layoutHint,
  );
  return STRATEGIES[kind];
}

function uniqueNotes(notes: StructureNote[]): StructureNote[] {
  const seen = new Set<string>();
  const result: StructureNote[] = [];
  for (const note of notes) {
    if (seen.has(note.code)) continue;
    seen.add(note.code);
    result.push(note);
  }
  return result;
}

export function buildStructure(
  input: StructureBuildInput,
): StructurePlan {
  const strategy = resolveStrategy(input);
  const draft = strategy.build(input);
  const bounds = boxFromPlaced(draft.nodes, 44);
  const overview = overviewLabelSpace(
    bounds,
    input.frame,
    input.margins,
    input.options,
  );
  const space: LabelSpace = {
    nodes: draft.nodes.map((node) => nodeBox(node)),
    labels: [],
    safe: overview.safe,
    reserved: overview.reserved,
  };
  const routeInput: RouteInput = {
    layout: strategy.kind,
    nodes: draft.nodes,
    index: input.index,
    relationships: input.relationships,
    options: input.options,
    style: input.style,
    measureText: input.measureText,
    space,
  };
  const relationshipRoutes = routeRelationships(routeInput);
  const treeRoutes = routeTreeEdges(routeInput);
  const crossings = countCrossings(
    new Map(
      draft.nodes.map((node) => [node.id, { x: node.x, y: node.y }]),
    ),
    input.relationships,
  );
  const report = buildReport({
    layout: strategy.kind,
    signals: input.signals,
    measured: input.index.byId,
    nodes: draft.nodes,
    bounds,
    frame: input.frame,
    margins: input.margins,
    fitScale: overview.fitScale,
    spans: draft.spans,
    crossings,
    relationshipCount: input.relationships.length,
    unresolvedRelationshipLabels: relationshipRoutes.unresolvedLabels,
    treeLabelCrowded: treeRoutes.treeLabelCrowded,
    routeBlocked: relationshipRoutes.routeBlocked,
    offsetsIgnored: draft.notes.some(
      (note) => note.code === "offsets-ignored",
    ),
    manualOffsetOverlap: draft.notes.some(
      (note) => note.code === "manual-offset-overlap",
    ),
    reorderSkipped: draft.notes.some(
      (note) => note.code === "reorder-skipped",
    ),
    styleFallback: input.styleFallback,
  });

  return {
    layout: strategy.kind,
    nodes: draft.nodes,
    edges: [...relationshipRoutes.edges, ...treeRoutes.edges],
    groups: draft.groups,
    bounds,
    metrics: report.metrics,
    notes: uniqueNotes([...draft.notes, ...report.notes]),
  };
}
