import type {
  ConnectorType,
  MapRelationship,
  NodeShape,
  Point,
} from "../../model";
import type {
  AnimationOptions,
  LayoutKind,
  Theme,
} from "../options";
import type { StyleFlags } from "../styles";

export type MeasureText = (text: string, font: string) => number;

export type Box = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
};

export type Frame = { width: number; height: number };

export type Margins = {
  left: number;
  right: number;
  top: number;
  bottom: number;
};

export type RelationshipType = NonNullable<MapRelationship["type"]>;

export type StructureSignals = {
  kind: "hierarchy" | "sequence" | "network";
  nodeCount: number;
  maxDepth: number;
  branchCount: number;
  importance: Map<string, number>;
  relationshipDegree: Map<string, number>;
};

export type MeasuredNode = {
  id: string;
  parentId: string | null;
  depth: number;
  treeIndex: number;
  w: number;
  h: number;
  collapsed: boolean;
  offset?: Point;
  text: string;
  lines: string[];
  color: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  paddingX: number;
  shape: NodeShape;
  chartRatio?: number;
  connector?: ConnectorType;
  connectorLabel?: string;
  childIds: string[];
};

export type MeasuredDocument = {
  nodes: MeasuredNode[];
  byId: Map<string, MeasuredNode>;
};

export type PlacedNode = {
  id: string;
  parentId: string | null;
  depth: number;
  side: -1 | 0 | 1;
  x: number;
  y: number;
  w: number;
  h: number;
  treeIndex: number;
};

export type AnchorSide = "left" | "right" | "top" | "bottom";

export type RoutedEdge = {
  id: string;
  from: string;
  to: string;
  isRelationship: boolean;
  points: Point[];
  lengths: number[];
  totalLength: number;
  label?: string;
  labelBox?: Box;
  relationshipType?: RelationshipType;
};

export type StructureGroup = {
  key: string;
  title: string;
  subtitle: string;
  color: string;
  nodeIds: string[];
  focus: Box;
  followFocus: Box;
};

export type StructureMetricReport = {
  layout: LayoutKind;
  signalKind: StructureSignals["kind"];
  nodeCount: number;
  maxDepth: number;
  branchCount: number;
  crossings: number;
  branchImbalance: number;
  longestLabel: number;
  unresolvedLabels: number;
  occupancy: number;
  fitScale: number;
};

export type StructureNote = {
  code: string;
  severity: "info" | "warning";
  message: string;
};

export type StructurePlan = {
  layout: LayoutKind;
  nodes: PlacedNode[];
  edges: RoutedEdge[];
  groups: StructureGroup[];
  bounds: Box;
  metrics: StructureMetricReport;
  notes: StructureNote[];
};

export type LayoutDraft = {
  nodes: PlacedNode[];
  groups: StructureGroup[];
  spans: number[];
  notes: StructureNote[];
};

export type TreeIndex = {
  byId: Map<string, MeasuredNode>;
  root: MeasuredNode;
  childrenOf(id: string): MeasuredNode[];
  subtreeHeight(id: string): number;
  subtreeIds(id: string): string[];
  visibleDescendantCount(id: string): number;
  maxDepthBelow(id: string): number;
};

export type StructureBuildInput = {
  rootId: string;
  nodes: MeasuredNode[];
  index: TreeIndex;
  relationships: MapRelationship[];
  frame: Frame;
  margins: Margins;
  theme: Theme;
  options: AnimationOptions;
  layoutHint?: LayoutKind;
  signals: StructureSignals;
  measureText: MeasureText;
  style: StyleFlags;
  styleFallback: boolean;
};

export type LayoutStrategy = {
  kind: LayoutKind;
  build(input: StructureBuildInput): LayoutDraft;
};
