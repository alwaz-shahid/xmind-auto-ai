import type {
  JsonVisualType,
  MapRelationship,
} from "../../model";
import type {
  MeasuredNode,
  StructureSignals,
  TreeIndex,
} from "./types";

const ORDERED_MARKER =
  /^\s*(?:step|phase)\s*\d+\b|^\s*\d{4}\b|^\s*\d+[.)]\s|^\s*(?:first|second|third|next|then|finally)\b/i;

export function analyzeContent(
  nodes: MeasuredNode[],
  index: TreeIndex,
  relationships: MapRelationship[],
  visualization: JsonVisualType | undefined,
): StructureSignals {
  const degree = new Map(nodes.map((node) => [node.id, 0]));
  for (const relationship of relationships) {
    if (degree.has(relationship.from)) {
      degree.set(relationship.from, (degree.get(relationship.from) ?? 0) + 1);
    }
    if (degree.has(relationship.to)) {
      degree.set(relationship.to, (degree.get(relationship.to) ?? 0) + 1);
    }
  }

  const importance = new Map<string, number>();
  for (const node of nodes) {
    const isRoot = node.depth === 0;
    importance.set(
      node.id,
      1 +
        0.6 * index.visibleDescendantCount(node.id) +
        0.4 * index.maxDepthBelow(node.id) +
        0.9 * (degree.get(node.id) ?? 0) +
        (isRoot ? 4 : 0),
    );
  }

  const branchCount = index.root.childIds.length;
  const maxDepth = nodes.reduce(
    (value, node) => Math.max(value, node.depth),
    0,
  );
  const ordered =
    visualization === "timeline" ||
    index.root.childIds.some((id) =>
      ORDERED_MARKER.test(index.byId.get(id)?.text ?? ""),
    );
  const kind = ordered
    ? "sequence"
    : relationships.length >= 3 && branchCount <= 3
      ? "network"
      : "hierarchy";

  return {
    kind,
    nodeCount: nodes.length,
    maxDepth,
    branchCount,
    importance,
    relationshipDegree: degree,
  };
}
