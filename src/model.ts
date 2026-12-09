export type Point = { x: number; y: number };
export type NodeShape = "rounded" | "pill" | "ellipse" | "diamond" | "note";
export type ConnectorType =
  | "curve"
  | "straight"
  | "elbow"
  | "dashed"
  | "dotted"
  | "arrow";

export type MapRelationship = {
  id: string;
  from: string;
  to: string;
  label?: string;
  type?: "related" | "supports" | "depends" | "blocks";
  connector?: ConnectorType;
  color?: string;
};

export type MindMapNode = {
  id: string;
  text: string;
  children: MindMapNode[];
  collapsed?: boolean;
  color?: string;
  shape?: NodeShape;
  connector?: ConnectorType;
  connectorLabel?: string;
  chartValue?: number;
  chartRatio?: number;
  connectedTo?: string[];
  offset?: Point;
};

export type MindMapDocument = {
  version: 1;
  root: MindMapNode;
  updatedAt: string;
  visualization?: JsonVisualType;
  relationships?: MapRelationship[];
};

export type JsonVisualType =
  | "mindmap"
  | "tree"
  | "flowchart"
  | "timeline"
  | "chart"
  | "orgchart"
  | "network";

export type LayoutNode = {
  node: MindMapNode;
  x: number;
  y: number;
  side: -1 | 0 | 1;
  color: string;
  parentId: string | null;
};

export const NODE_WIDTH = 176;
export const NODE_HEIGHT = 52;
export const ROOT_WIDTH = 196;
export const ROOT_HEIGHT = 62;

const BRANCH_COLORS = [
  "#3f7cce",
  "#df8a38",
  "#41a287",
  "#8d70c7",
  "#db6471",
  "#5599b6",
];
const ROOT_COLOR = "#3976c7";
const VERTICAL_GAP = 22;
const HORIZONTAL_GAP = 48;

export function createId(): string {
  return globalThis.crypto?.randomUUID?.() ??
    `node-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function createDocument(): MindMapDocument {
  return {
    version: 1,
    root: { id: createId(), text: "My Mind Map", children: [] },
    updatedAt: new Date().toISOString(),
  };
}

export function createConnectorPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  connector: ConnectorType = "curve",
): string {
  if (connector === "straight") {
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }
  if (connector === "elbow") {
    const middleX = (x1 + x2) / 2;
    return `M ${x1} ${y1} H ${middleX} V ${y2} H ${x2}`;
  }
  const direction = x2 < x1 ? -1 : 1;
  const control = Math.max(30, Math.abs(x2 - x1) * 0.45);
  return `M ${x1} ${y1} C ${x1 + direction * control} ${y1}, ${x2 - direction * control} ${y2}, ${x2} ${y2}`;
}

export function connectorDashArray(
  connector: ConnectorType | undefined,
): string | undefined {
  if (connector === "dashed") return "8 5";
  if (connector === "dotted") return "2 5";
  return undefined;
}

const JSON_MAX_DEPTH = 16;
const JSON_MAX_TOPICS = 500;

function formatJsonScalar(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value === null) return "null";
  throw new Error("JSON contains a value that cannot be visualized.");
}

export function jsonToMindMap(value: unknown, title = "JSON"): MindMapDocument {
  let count = 1;
  function convert(key: string, child: unknown, depth: number): MindMapNode {
    count += 1;
    if (depth > JSON_MAX_DEPTH) {
      throw new Error(`JSON is too deeply nested (maximum ${JSON_MAX_DEPTH} levels).`);
    }
    if (count > JSON_MAX_TOPICS) {
      throw new Error(`JSON is too large to visualize (maximum ${JSON_MAX_TOPICS} topics).`);
    }
    if (Array.isArray(child)) {
      return {
        id: createId(),
        text: `${key} (array)`,
        children: child.map((item, index) => convert(`[${index}]`, item, depth + 1)),
      };
    }
    if (typeof child === "object" && child !== null) {
      return {
        id: createId(),
        text: `${key} (object)`,
        children: Object.entries(child).map(([childKey, item]) =>
          convert(childKey, item, depth + 1),
        ),
      };
    }
    return { id: createId(), text: `${key}: ${formatJsonScalar(child)}`, children: [] };
  }
  let root: MindMapNode;
  if (Array.isArray(value)) {
    root = {
      id: createId(),
      text: `${title} (array)`,
      children: value.map((item, index) => convert(`[${index}]`, item, 1)),
    };
  } else if (typeof value === "object" && value !== null) {
    root = {
      id: createId(),
      text: `${title} (object)`,
      children: Object.entries(value).map(([key, child]) => convert(key, child, 1)),
    };
  } else {
    root = { id: createId(), text: `${title}: ${formatJsonScalar(value)}`, children: [] };
  }
  return { version: 1, root, updatedAt: new Date().toISOString() };
}

function objectRecords(value: unknown): Record<string, unknown>[] {
  const records =
    Array.isArray(value)
      ? value
      : typeof value === "object" && value !== null
        ? Object.values(value).find(Array.isArray)
        : undefined;
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error("This visual type needs a non-empty array of JSON records.");
  }
  if (records.length + 1 > JSON_MAX_TOPICS) {
    throw new Error(`JSON is too large to visualize (maximum ${JSON_MAX_TOPICS} topics).`);
  }
  if (records.some((item) => typeof item !== "object" || item === null || Array.isArray(item))) {
    throw new Error("This visual type needs each array item to be an object.");
  }
  return records as Record<string, unknown>[];
}

function firstString(
  record: Record<string, unknown>,
  keys: string[],
): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" || typeof value === "number") return String(value);
  }
  return undefined;
}

function makeTopic(
  text: string,
  children: MindMapNode[] = [],
  shape?: NodeShape,
): MindMapNode {
  return { id: createId(), text, children, ...(shape ? { shape } : {}) };
}

function convertJsonValue(
  key: string,
  value: unknown,
  depth: number,
  budget: { count: number },
): MindMapNode {
  if (depth > JSON_MAX_DEPTH) {
    throw new Error(`JSON is too deeply nested (maximum ${JSON_MAX_DEPTH} levels).`);
  }
  budget.count += 1;
  if (budget.count > JSON_MAX_TOPICS) {
    throw new Error(`JSON is too large to visualize (maximum ${JSON_MAX_TOPICS} topics).`);
  }
  if (Array.isArray(value)) {
    return makeTopic(
      `${key} (array)`,
      value.map((item, index) =>
        convertJsonValue(`[${index}]`, item, depth + 1, budget),
      ),
    );
  }
  if (typeof value === "object" && value !== null) {
    return makeTopic(
      `${key} (object)`,
      Object.entries(value).map(([childKey, item]) =>
        convertJsonValue(childKey, item, depth + 1, budget),
      ),
    );
  }
  return makeTopic(`${key}: ${formatJsonScalar(value)}`);
}

function jsonToTimeline(value: unknown, title: string): MindMapNode {
  const budget = { count: 1 };
  const events = objectRecords(value)
    .map((record, index) => {
      const dateKey = Object.keys(record).find((key) => /date|time|start|when/i.test(key));
      const date = dateKey ? String(record[dateKey]) : "";
      const label = firstString(record, ["title", "name", "event", "label", "task"]) ??
        `Event ${index + 1}`;
      return { record, date, dateKey, label, timestamp: Date.parse(date), index };
    })
    .sort((a, b) =>
      Number.isFinite(a.timestamp) && Number.isFinite(b.timestamp)
        ? a.timestamp - b.timestamp
        : a.index - b.index,
    );
  return makeTopic(
    title,
    events.map((event, index) => {
      budget.count += 1;
      if (budget.count > JSON_MAX_TOPICS) {
        throw new Error(`JSON is too large to visualize (maximum ${JSON_MAX_TOPICS} topics).`);
      }
      const details = Object.entries(event.record)
        .filter(([key]) =>
          key !== event.dateKey &&
          !/^(title|name|event|label|task)$/i.test(key),
        )
        .map(([key, item]) => convertJsonValue(key, item, 1, budget));
      return makeTopic(
        `${index + 1}. ${event.date ? `${event.date} · ` : ""}${event.label}`,
        details,
        "note",
      );
    }),
    "pill",
  );
}

function jsonToChart(value: unknown, title: string): MindMapNode {
  const records = objectRecords(value);
  const numericKey = Object.keys(records[0]).find(
    (key) => typeof records[0][key] === "number" && Number.isFinite(records[0][key]),
  );
  if (
    !numericKey ||
    records.some(
      (record) =>
        typeof record[numericKey] !== "number" ||
        !Number.isFinite(record[numericKey]),
    )
  ) {
    throw new Error("Chart visualization needs a numeric field in every record.");
  }
  const values = records.map((record) => Number(record[numericKey]));
  const maximum = Math.max(...values.map(Math.abs), 1);
  const labelKeys = ["label", "name", "month", "category", "title", "date"];
  const root = makeTopic(
    `${title} · ${numericKey}`,
    records.map((record, index) => {
      const label = firstString(record, labelKeys) ?? `Item ${index + 1}`;
      const value = Number(record[numericKey]);
      const topic = makeTopic(`${label} · ${value}`, [], "pill");
      topic.chartValue = value;
      topic.chartRatio = Math.abs(value) / maximum;
      return topic;
    }),
    "ellipse",
  );
  return root;
}

function jsonToOrgChart(value: unknown, title: string): MindMapNode {
  const people = objectRecords(value).map((record, index) => ({
    record,
    id: firstString(record, ["id", "employeeId", "key"]) ?? `record-${index}`,
    name: firstString(record, ["name", "title", "label"]) ?? `Person ${index + 1}`,
    parent: firstString(record, ["reportsTo", "managerId", "parentId", "manager"]),
  }));
  if (new Set(people.map((person) => person.id)).size !== people.length) {
    throw new Error("Org chart records must have unique person IDs.");
  }
  if (people.length + 1 > JSON_MAX_TOPICS) {
    throw new Error(`JSON is too large to visualize (maximum ${JSON_MAX_TOPICS} topics).`);
  }
  const byId = new Map(people.map((person) => [person.id, person]));
  const children = new Map<string, string[]>();
  const roots: string[] = [];
  for (const person of people) {
    if (person.parent && byId.has(person.parent) && person.parent !== person.id) {
      children.set(person.parent, [...(children.get(person.parent) ?? []), person.id]);
    } else {
      roots.push(person.id);
    }
  }
  if (!roots.length) throw new Error("Org chart records contain a reporting cycle.");
  const visited = new Set<string>();
  const budget = { count: 1 };
  const build = (id: string, depth: number): MindMapNode => {
    if (depth > JSON_MAX_DEPTH || visited.has(id)) {
      throw new Error("Org chart contains a reporting cycle or is too deep.");
    }
    visited.add(id);
    budget.count += 1;
    if (budget.count > JSON_MAX_TOPICS) {
      throw new Error(`JSON is too large to visualize (maximum ${JSON_MAX_TOPICS} topics).`);
    }
    const person = byId.get(id)!;
    const details = Object.entries(person.record)
      .filter(([key]) =>
        !/^(id|employeeId|key|name|title|label|reportsTo|managerId|parentId|manager)$/i.test(key),
      )
      .map(([key, item]) => convertJsonValue(key, item, depth + 1, budget));
    return makeTopic(person.name, [
      ...details,
      ...(children.get(id) ?? []).map((child) => build(child, depth + 1)),
    ]);
  };
  const branches = roots.map((id) => build(id, 0));
  for (const person of people) {
    if (!visited.has(person.id)) branches.push(build(person.id, 0));
  }
  return makeTopic(title, branches, "pill");
}

function jsonToNetwork(
  value: unknown,
  title: string,
): { root: MindMapNode; relationships: MapRelationship[] } {
  if (typeof value !== "object" || value === null || !("nodes" in value) || !Array.isArray(value.nodes)) {
    throw new Error('Network visualization expects { "nodes": [...], "edges": [...] }.');
  }
  if (value.nodes.length + 1 > JSON_MAX_TOPICS) {
    throw new Error(`JSON is too large to visualize (maximum ${JSON_MAX_TOPICS} topics).`);
  }
  const labels = new Map<string, string>();
  value.nodes.forEach((node, index) => {
    const record = typeof node === "object" && node !== null
      ? node as Record<string, unknown>
      : { id: String(node), label: String(node) };
    const id = firstString(record, ["id", "key"]) ?? `node-${index + 1}`;
    if (labels.has(id)) {
      throw new Error(`Network nodes must have unique IDs; duplicate "${id}".`);
    }
    labels.set(id, firstString(record, ["label", "name", "title"]) ?? id);
  });
  const relationships: MapRelationship[] = [];
  const edges = "edges" in value && Array.isArray(value.edges) ? value.edges : [];
  if (edges.length > 1000) {
    throw new Error("Network visualization supports at most 1000 relationships.");
  }
  const relationshipIds = new Set<string>();
  for (const [index, edge] of edges.entries()) {
    if (typeof edge !== "object" || edge === null) {
      throw new Error("Each network edge must have source/target or from/to values.");
    }
    const record = edge as Record<string, unknown>;
    const from = firstString(record, ["source", "from"]);
    const to = firstString(record, ["target", "to"]);
    if (!from || !to || !labels.has(from) || !labels.has(to)) {
      throw new Error("Network edges must reference known nodes with source/target or from/to.");
    }
    const connectorValue = firstString(record, ["connector", "line", "style"]);
    const connector: ConnectorType | undefined =
      connectorValue === "curve" ||
      connectorValue === "straight" ||
      connectorValue === "elbow" ||
      connectorValue === "dashed" ||
      connectorValue === "dotted" ||
      connectorValue === "arrow"
        ? connectorValue
        : undefined;
    const relationshipType =
      record.type === "related" ||
      record.type === "supports" ||
      record.type === "depends" ||
      record.type === "blocks"
        ? record.type
        : undefined;
    const relationshipId =
      firstString(record, ["id"]) ?? `edge-${index + 1}`;
    if (relationshipIds.has(relationshipId)) {
      throw new Error(`Network relationships must have unique IDs; duplicate "${relationshipId}".`);
    }
    relationshipIds.add(relationshipId);
    relationships.push({
      id: relationshipId,
      from,
      to,
      ...(firstString(record, ["label", "name"])
        ? { label: firstString(record, ["label", "name"]) }
        : {}),
      ...(relationshipType ? { type: relationshipType } : {}),
      ...(connector ? { connector } : {}),
      ...(typeof record.color === "string" &&
      /^#[0-9a-fA-F]{6}$/.test(record.color)
        ? { color: record.color }
        : {}),
    });
  }
  const branches = [...labels].map(([id, label]) => {
    const topic = makeTopic(label, [], "ellipse");
    topic.id = id;
    return topic;
  });
  return { root: makeTopic(title, branches, "pill"), relationships };
}

function jsonToFlowchart(value: unknown, title: string): MindMapNode {
  const root = jsonToMindMap(value, title).root;
  const applyShapes = (
    node: MindMapNode,
    isRoot: boolean,
    label = "",
  ): MindMapNode => {
    const condition =
      /decision|condition|check|if|approved|valid/i.test(label) ||
      /:\s*(true|false)$/i.test(node.text);
    return {
      ...node,
      shape: isRoot ? "pill" : condition ? "diamond" : "rounded",
      children: node.children.map((child) =>
        applyShapes(child, false, child.text),
      ),
    };
  };
  return applyShapes(root, true);
}

function countTopics(root: MindMapNode): number {
  return 1 + root.children.reduce((sum, child) => sum + countTopics(child), 0);
}

function validateVisualizationSize(root: MindMapNode): void {
  if (countTopics(root) > JSON_MAX_TOPICS) {
    throw new Error(`JSON is too large to visualize (maximum ${JSON_MAX_TOPICS} topics).`);
  }
}

export function jsonToVisualization(
  value: unknown,
  title = "JSON",
  visualType: JsonVisualType = "mindmap",
): MindMapDocument {
  if (visualType === "mindmap" || visualType === "tree") {
    const document = jsonToMindMap(value, title);
    const root =
      visualType === "tree"
        ? { ...document.root, shape: "pill" as const }
        : document.root;
    return { ...document, root, visualization: visualType };
  }
  const isNetwork = visualType === "network";
  const network =
    isNetwork ? jsonToNetwork(value, title) : undefined;
  const root =
    network?.root ??
    (visualType === "flowchart"
      ? jsonToFlowchart(value, title)
      : visualType === "timeline"
        ? jsonToTimeline(value, title)
        : visualType === "chart"
          ? jsonToChart(value, title)
          : jsonToOrgChart(value, title));
  validateVisualizationSize(root);
  return {
    version: 1,
    root,
    updatedAt: new Date().toISOString(),
    visualization: visualType,
    ...(network?.relationships.length
      ? { relationships: network.relationships }
      : {}),
  };
}

export function findNode(
  root: MindMapNode,
  id: string,
): MindMapNode | undefined {
  if (root.id === id) return root;
  for (const child of root.children) {
    const match = findNode(child, id);
    if (match) return match;
  }
  return undefined;
}

export function findParent(
  root: MindMapNode,
  id: string,
): MindMapNode | undefined {
  for (const child of root.children) {
    if (child.id === id) return root;
    const match = findParent(child, id);
    if (match) return match;
  }
  return undefined;
}

function updateTree(
  node: MindMapNode,
  id: string,
  update: (target: MindMapNode) => MindMapNode,
): MindMapNode {
  if (node.id === id) return update(node);
  const children = node.children.map((child) => updateTree(child, id, update));
  if (children.every((child, index) => child === node.children[index])) {
    return node;
  }
  return {
    ...node,
    children,
  };
}

export function renameNode(
  root: MindMapNode,
  id: string,
  text: string,
): MindMapNode {
  const value = text.trim();
  if (!value) return root;
  return updateTree(root, id, (node) =>
    node.text === value ? node : { ...node, text: value },
  );
}

export function addChild(
  root: MindMapNode,
  parentId: string,
  id = createId(),
): MindMapNode {
  const child: MindMapNode = {
    id,
    text: "New topic",
    children: [],
  };
  return updateTree(root, parentId, (node) => ({
    ...node,
    collapsed: false,
    children: [...node.children, child],
  }));
}

export function addSibling(
  root: MindMapNode,
  nodeId: string,
  id = createId(),
): MindMapNode {
  if (root.id === nodeId) return addChild(root, root.id, id);
  const parent = findParent(root, nodeId);
  if (!parent) return root;
  const sibling: MindMapNode = {
    id,
    text: "New topic",
    children: [],
  };
  return updateTree(root, parent.id, (node) => ({
    ...node,
    children: node.children.flatMap((child) =>
      child.id === nodeId ? [child, sibling] : [child],
    ),
  }));
}

export function deleteNode(
  root: MindMapNode,
  nodeId: string,
): MindMapNode {
  if (root.id === nodeId) return root;
  const parent = findParent(root, nodeId);
  if (!parent) return root;
  return updateTree(root, parent.id, (node) => ({
    ...node,
    children: node.children.filter((child) => child.id !== nodeId),
  }));
}

export function toggleCollapsed(
  root: MindMapNode,
  nodeId: string,
): MindMapNode {
  return updateTree(root, nodeId, (node) => ({
    ...node,
    collapsed: !node.collapsed,
  }));
}

export function setNodeColor(
  root: MindMapNode,
  nodeId: string,
  color: string | undefined,
): MindMapNode {
  return updateTree(root, nodeId, (node) => {
    if (node.color === color) return node;
    const next = { ...node };
    if (color) next.color = color;
    else delete next.color;
    return next;
  });
}

export function setNodeShape(
  root: MindMapNode,
  nodeId: string,
  shape: NodeShape | undefined,
): MindMapNode {
  return updateTree(root, nodeId, (node) => {
    if (node.shape === shape) return node;
    const next = { ...node };
    if (shape) next.shape = shape;
    else delete next.shape;
    return next;
  });
}

export function setNodeConnector(
  root: MindMapNode,
  nodeId: string,
  connector: ConnectorType | undefined,
  label?: string,
): MindMapNode {
  return updateTree(root, nodeId, (node) => {
    const labelValue = label?.trim().slice(0, 200) || undefined;
    if (node.connector === connector && node.connectorLabel === labelValue) {
      return node;
    }
    const next = { ...node };
    if (connector) next.connector = connector;
    else delete next.connector;
    if (labelValue) next.connectorLabel = labelValue;
    else delete next.connectorLabel;
    return next;
  });
}

export function moveSubtree(
  root: MindMapNode,
  nodeId: string,
  delta: Point,
): MindMapNode {
  return updateTree(root, nodeId, (node) => shiftSubtree(node, delta));
}

function shiftSubtree(node: MindMapNode, delta: Point): MindMapNode {
  return {
    ...node,
    offset: {
      x: (node.offset?.x ?? 0) + delta.x,
      y: (node.offset?.y ?? 0) + delta.y,
    },
    children: node.children.map((child) => shiftSubtree(child, delta)),
  };
}

export function resetLayout(root: MindMapNode): MindMapNode {
  const children = root.children.map(resetLayout);
  if (!root.offset && children.every((child, index) => child === root.children[index])) {
    return root;
  }
  const next = { ...root, children };
  delete next.offset;
  return next;
}

function subtreeHeight(node: MindMapNode): number {
  if (node.collapsed || node.children.length === 0) return NODE_HEIGHT;
  const childrenHeight =
    node.children.reduce((sum, child) => sum + subtreeHeight(child), 0) +
    VERTICAL_GAP * (node.children.length - 1);
  return Math.max(NODE_HEIGHT, childrenHeight);
}

export function layoutTree(root: MindMapNode): LayoutNode[] {
  const result: LayoutNode[] = [
    {
      node: root,
      x: root.offset?.x ?? 0,
      y: root.offset?.y ?? 0,
      side: 0,
      color: root.color ?? ROOT_COLOR,
      parentId: null,
    },
  ];
  if (root.collapsed || root.children.length === 0) return result;

  const branches: { node: MindMapNode; side: -1 | 1; height: number; color: string }[] =
    [];
  const sideHeights: Record<-1 | 1, number> = { "-1": 0, 1: 0 };
  for (let index = 0; index < root.children.length; index += 1) {
    const node = root.children[index];
    const side: -1 | 1 = sideHeights[-1] <= sideHeights[1] ? -1 : 1;
    const height = subtreeHeight(node);
    branches.push({
      node,
      side,
      height,
      color: node.color ?? BRANCH_COLORS[index % BRANCH_COLORS.length],
    });
    sideHeights[side] += height + VERTICAL_GAP;
  }

  for (const side of [-1, 1] as const) {
    const onSide = branches.filter((branch) => branch.side === side);
    const totalHeight =
      onSide.reduce((sum, branch) => sum + branch.height, 0) +
      VERTICAL_GAP * Math.max(0, onSide.length - 1);
    let cursor = -totalHeight / 2;
    for (const branch of onSide) {
      const y = cursor + branch.height / 2;
      placeBranch(
        branch.node,
        side * (ROOT_WIDTH / 2 + HORIZONTAL_GAP + NODE_WIDTH / 2),
        y,
        side,
        branch.color,
        root.id,
        result,
      );
      cursor += branch.height + VERTICAL_GAP;
    }
  }
  return result;
}

function placeBranch(
  node: MindMapNode,
  x: number,
  y: number,
  side: -1 | 1,
  inheritedColor: string,
  parentId: string,
  result: LayoutNode[],
): void {
  const actualX = x + (node.offset?.x ?? 0);
  const actualY = y + (node.offset?.y ?? 0);
  result.push({
    node,
    x: actualX,
    y: actualY,
    side,
    color: node.color ?? inheritedColor,
    parentId,
  });
  if (node.collapsed || node.children.length === 0) return;
  const totalHeight =
    node.children.reduce((sum, child) => sum + subtreeHeight(child), 0) +
    VERTICAL_GAP * (node.children.length - 1);
  let cursor = actualY - totalHeight / 2;
  for (const child of node.children) {
    const height = subtreeHeight(child);
    const childY = cursor + height / 2;
    placeBranch(
      child,
      actualX +
        side * (NODE_WIDTH + HORIZONTAL_GAP),
      childY,
      side,
      node.color ?? inheritedColor,
      node.id,
      result,
    );
    cursor += height + VERTICAL_GAP;
  }
}

export function validateDocument(value: unknown): MindMapDocument {
  if (
    typeof value !== "object" ||
    value === null ||
    !("version" in value) ||
    value.version !== 1 ||
    !("root" in value)
  ) {
    throw new Error("This file is not a supported mind map.");
  }
  const ids = new Set<string>();
  function validateNode(candidate: unknown): MindMapNode {
    if (
      typeof candidate !== "object" ||
      candidate === null ||
      !("id" in candidate) ||
      typeof candidate.id !== "string" ||
      !candidate.id ||
      ids.has(candidate.id) ||
      !("text" in candidate) ||
      typeof candidate.text !== "string" ||
      !("children" in candidate) ||
      !Array.isArray(candidate.children)
    ) {
      throw new Error("The map contains an invalid or duplicate topic.");
    }
    ids.add(candidate.id);
    const node = candidate as Record<string, unknown>;
    const result: MindMapNode = {
      id: candidate.id,
      text: candidate.text,
      children: candidate.children.map(validateNode),
    };
    if (typeof node.collapsed === "boolean") result.collapsed = node.collapsed;
    if (
      typeof node.color === "string" &&
      /^#[0-9a-fA-F]{6}$/.test(node.color)
    ) {
      result.color = node.color;
    }
    if (
      typeof node.chartValue === "number" &&
      Number.isFinite(node.chartValue)
    ) {
      result.chartValue = node.chartValue;
    }
    if (
      typeof node.chartRatio === "number" &&
      Number.isFinite(node.chartRatio) &&
      node.chartRatio >= 0 &&
      node.chartRatio <= 1
    ) {
      result.chartRatio = node.chartRatio;
    }
    if (Array.isArray(node.connectedTo) && node.connectedTo.every(
      (connection) => typeof connection === "string",
    )) {
      result.connectedTo = [...node.connectedTo];
    }
    if (
      node.shape === "rounded" ||
      node.shape === "pill" ||
      node.shape === "ellipse" ||
      node.shape === "diamond" ||
      node.shape === "note"
    ) {
      result.shape = node.shape;
    }
    if (
      node.connector === "curve" ||
      node.connector === "straight" ||
      node.connector === "elbow" ||
      node.connector === "dashed" ||
      node.connector === "dotted" ||
      node.connector === "arrow"
    ) {
      result.connector = node.connector;
    }
    if (typeof node.connectorLabel === "string" && node.connectorLabel.trim()) {
      result.connectorLabel = node.connectorLabel.slice(0, 200);
    }
    if (
      typeof node.offset === "object" &&
      node.offset !== null &&
      "x" in node.offset &&
      "y" in node.offset &&
      typeof node.offset.x === "number" &&
      Number.isFinite(node.offset.x) &&
      typeof node.offset.y === "number" &&
      Number.isFinite(node.offset.y)
    ) {
      result.offset = { x: node.offset.x, y: node.offset.y };
    }
    return result;
  }

  const root = validateNode(value.root);
  const relationships: MapRelationship[] = [];
  const relationshipIds = new Set<string>();
  if ("relationships" in value && value.relationships !== undefined) {
    if (!Array.isArray(value.relationships) || value.relationships.length > 1000) {
      throw new Error("Map relationships must be an array with at most 1000 entries.");
    }
    for (const candidate of value.relationships) {
      if (typeof candidate !== "object" || candidate === null) {
        throw new Error("The map contains an invalid relationship.");
      }
      const relationship = candidate as Record<string, unknown>;
      if (
        typeof relationship.id !== "string" ||
        !relationship.id ||
        relationshipIds.has(relationship.id) ||
        typeof relationship.from !== "string" ||
        typeof relationship.to !== "string" ||
        relationship.from === relationship.to ||
        !ids.has(relationship.from) ||
        !ids.has(relationship.to)
      ) {
        throw new Error("Each relationship must connect two different existing topic IDs.");
      }
      relationshipIds.add(relationship.id);
      const type =
        relationship.type === "related" ||
        relationship.type === "supports" ||
        relationship.type === "depends" ||
        relationship.type === "blocks"
          ? relationship.type
          : undefined;
      const connector =
        relationship.connector === "curve" ||
        relationship.connector === "straight" ||
        relationship.connector === "elbow" ||
        relationship.connector === "dashed" ||
        relationship.connector === "dotted" ||
        relationship.connector === "arrow"
          ? relationship.connector
          : undefined;
      relationships.push({
        id: relationship.id,
        from: relationship.from,
        to: relationship.to,
        ...(typeof relationship.label === "string" && relationship.label.trim()
          ? { label: relationship.label.slice(0, 200) }
          : {}),
        ...(type ? { type } : {}),
        ...(connector ? { connector } : {}),
        ...(typeof relationship.color === "string" &&
        /^#[0-9a-fA-F]{6}$/.test(relationship.color)
          ? { color: relationship.color }
          : {}),
      });
    }
  }
  const visualization =
    "visualization" in value &&
    (value.visualization === "mindmap" ||
      value.visualization === "tree" ||
      value.visualization === "flowchart" ||
      value.visualization === "timeline" ||
      value.visualization === "chart" ||
      value.visualization === "orgchart" ||
      value.visualization === "network")
      ? value.visualization
      : undefined;
  return {
    version: 1,
    root,
    updatedAt: new Date().toISOString(),
    ...(visualization ? { visualization } : {}),
    ...(relationships.length ? { relationships } : {}),
  };
}

export function isMindMapDocument(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    "version" in value &&
    value.version === 1 &&
    "root" in value &&
    typeof value.root === "object" &&
    value.root !== null &&
    "id" in value.root &&
    typeof value.root.id === "string" &&
    "text" in value.root &&
    typeof value.root.text === "string" &&
    "children" in value.root &&
    Array.isArray(value.root.children)
  );
}

export function importJsonDocument(
  value: unknown,
  title = "JSON",
  visualType: JsonVisualType = "mindmap",
): MindMapDocument {
  return isMindMapDocument(value)
    ? validateDocument(value)
    : jsonToVisualization(value, title, visualType);
}

export function toMarkdown(root: MindMapNode): string {
  function render(node: MindMapNode, depth: number): string[] {
    return [
      `${"  ".repeat(depth)}- ${node.text.replace(/\r?\n/g, " ")}`,
      ...node.children.flatMap((child) => render(child, depth + 1)),
    ];
  }
  return `${render(root, 0).join("\n")}\n`;
}
