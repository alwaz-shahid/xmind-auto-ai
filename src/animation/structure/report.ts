import type { LayoutKind } from "../options";
import type {
  Box,
  Frame,
  Margins,
  MeasuredNode,
  PlacedNode,
  StructureMetricReport,
  StructureNote,
  StructureSignals,
} from "./types";

export type ReportInput = {
  layout: LayoutKind;
  signals: StructureSignals;
  measured: Map<string, MeasuredNode>;
  nodes: PlacedNode[];
  bounds: Box;
  frame: Frame;
  margins: Margins;
  fitScale: number;
  spans: number[];
  crossings: number;
  relationshipCount: number;
  unresolvedRelationshipLabels: number;
  treeLabelCrowded: boolean;
  routeBlocked: boolean;
  offsetsIgnored: boolean;
  manualOffsetOverlap: boolean;
  reorderSkipped: boolean;
  styleFallback: boolean;
};

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

export function buildReport(input: ReportInput): {
  metrics: StructureMetricReport;
  notes: StructureNote[];
} {
  const positiveSpans = input.spans.filter((span) => span > 0);
  const branchImbalance =
    positiveSpans.length < 2
      ? 1
      : Math.max(...positiveSpans) /
        Math.max(1, Math.min(...positiveSpans));
  const longestLabel = input.nodes.reduce((longest, node) => {
    const measured = input.measured.get(node.id);
    return Math.max(longest, measured?.text.length ?? 0);
  }, 0);
  const availWidth =
    input.frame.width - input.margins.left - input.margins.right;
  const availHeight =
    input.frame.height - input.margins.top - input.margins.bottom;
  const occupancy = clamp(
    (input.bounds.width * input.fitScale * input.bounds.height * input.fitScale) /
      Math.max(1, availWidth * availHeight),
    0,
    2,
  );

  const metrics: StructureMetricReport = {
    layout: input.layout,
    signalKind: input.signals.kind,
    nodeCount: input.nodes.length,
    maxDepth: input.signals.maxDepth,
    branchCount: input.signals.branchCount,
    crossings: input.crossings,
    branchImbalance,
    longestLabel,
    unresolvedLabels: input.unresolvedRelationshipLabels,
    occupancy,
    fitScale: input.fitScale,
  };

  const notes: StructureNote[] = [];
  const note = (
    code: string,
    severity: StructureNote["severity"],
    message: string,
  ) => notes.push({ code, severity, message });

  if (branchImbalance > 2.4) {
    note(
      "branch-imbalance",
      "warning",
      `Branches are imbalanced; the largest is ${branchImbalance.toFixed(1)}x the smallest.`,
    );
  }
  if (longestLabel > 42) {
    note(
      "long-topic",
      "info",
      `The longest topic is ${longestLabel} characters and will wrap to several lines.`,
    );
  }
  if (
    input.crossings > Math.max(2, 2 * input.relationshipCount)
  ) {
    note(
      "relationship-crossings",
      "warning",
      `${input.crossings} relationship connections cross each other.`,
    );
  }
  if (input.unresolvedRelationshipLabels > 0) {
    note(
      "relationship-label-hidden",
      "warning",
      `${input.unresolvedRelationshipLabels} relationship label(s) could not be placed without overlap.`,
    );
  }
  if (input.treeLabelCrowded) {
    note(
      "tree-label-crowded",
      "info",
      "Some topic line labels were placed at their midpoint and may overlap.",
    );
  }
  if (input.routeBlocked) {
    note(
      "relationship-route-blocked",
      "warning",
      "Some relationship lines still cross topic cards.",
    );
  }
  if (occupancy < 0.32) {
    note(
      "frame-occupancy-low",
      "warning",
      `The map fills ${Math.round(occupancy * 100)}% of the frame.`,
    );
  }
  if (occupancy > 0.82) {
    note(
      "frame-occupancy-high",
      "warning",
      `The map fills ${Math.round(occupancy * 100)}% of the frame.`,
    );
  }
  if (input.fitScale < 0.3) {
    note(
      "fit-scale-small",
      "warning",
      `The map is scaled to ${Math.round(input.fitScale * 100)}% to fit; text may be small.`,
    );
  }
  if (input.offsetsIgnored) {
    note(
      "offsets-ignored",
      "info",
      "Manual topic offsets are ignored in stacked layouts.",
    );
  }
  if (input.manualOffsetOverlap) {
    note(
      "manual-offset-overlap",
      "warning",
      "Manual offsets make two topics overlap.",
    );
  }
  if (input.reorderSkipped) {
    note(
      "reorder-skipped",
      "info",
      "More than 120 relationships; crossing reduction was skipped.",
    );
  }
  if (input.styleFallback) {
    note(
      "style-fallback",
      "info",
      "This presentation is not implemented and uses the mind map style.",
    );
  }

  return { metrics, notes };
}
