import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type WheelEvent,
} from "react";
import {
  addChild,
  addSibling,
  connectorDashArray,
  createConnectorPath,
  createDocument,
  createId,
  deleteNode,
  findNode,
  findParent,
  importJsonDocument,
  isMindMapDocument,
  layoutTree,
  moveSubtree,
  setNodeConnector,
  setNodeShape,
  NODE_HEIGHT,
  NODE_WIDTH,
  renameNode,
  resetLayout,
  setNodeColor,
  toggleCollapsed,
  type MindMapDocument,
  type MindMapNode,
  type JsonVisualType,
  type ConnectorType,
  type NodeShape,
  type Point,
} from "./model";
import { exportJson, exportMarkdown, exportPng, exportSvg } from "./export";
import {
  DEFAULT_ANIMATION_OPTIONS,
  LAYOUT_LABELS,
  resolveLayout,
  timelineVertical,
  type AnimationOptions,
  type VideoFormat,
} from "./animation/options";
import { AnimationPreview } from "./animation/AnimationPreview";
import type { StructureReport } from "./animation/scene";
import { STYLE_RECIPES, resolveStyle } from "./animation/styles";
import {
  generateMapJson,
  isOllamaAvailable,
  listOllamaModels,
  DEFAULT_OLLAMA_MODEL,
  type OllamaModel,
} from "./llm";
import { loadDocument, saveDocument } from "./storage";

type EditorState = {
  document: MindMapDocument;
  past: MindMapDocument[];
  future: MindMapDocument[];
};

type EditorAction =
  | { type: "load"; document: MindMapDocument }
  | { type: "replace"; document: MindMapDocument }
  | { type: "update"; update: (root: MindMapNode) => MindMapNode }
  | { type: "undo" }
  | { type: "redo" };

type DragState = {
  pointerId: number;
  nodeId: string | null;
  start: Point;
  delta: Point;
  startPan: Point;
  moved: boolean;
};

const COLORS = [
  "#3f7cce",
  "#df8a38",
  "#41a287",
  "#8d70c7",
  "#db6471",
  "#5599b6",
];

const JSON_EXAMPLES = {
  "Styled map: product launch": {
    version: 1,
    visualization: "mindmap",
    updatedAt: "2026-10-05T00:00:00.000Z",
    root: {
      id: "launch",
      text: "Product launch",
      shape: "ellipse",
      children: [
        {
          id: "audience",
          text: "Audience",
          shape: "pill",
          connector: "curve",
          connectorLabel: "who",
          children: [
            {
              id: "research",
              text: "User research",
              shape: "note",
              connector: "dotted",
              children: [],
            },
          ],
        },
        {
          id: "product",
          text: "Product",
          shape: "diamond",
          connector: "straight",
          connectorLabel: "what",
          children: [
            {
              id: "prototype",
              text: "Prototype",
              shape: "rounded",
              connector: "elbow",
              children: [],
            },
          ],
        },
        {
          id: "marketing",
          text: "Marketing",
          shape: "note",
          connector: "dashed",
          connectorLabel: "reach",
          children: [
            {
              id: "campaign",
              text: "Launch campaign",
              shape: "pill",
              connector: "arrow",
              children: [],
            },
          ],
        },
        {
          id: "success",
          text: "Success measures",
          shape: "rounded",
          connector: "dotted",
          connectorLabel: "measure",
          children: [],
        },
      ],
    },
    relationships: [
      {
        id: "rel-research-product",
        from: "research",
        to: "prototype",
        type: "supports",
        label: "research informs design",
        connector: "dashed",
        color: "#8d70c7",
      },
      {
        id: "rel-product-marketing",
        from: "prototype",
        to: "campaign",
        type: "depends",
        label: "demo needed before launch",
        connector: "arrow",
        color: "#db6471",
      },
      {
        id: "rel-audience-success",
        from: "audience",
        to: "success",
        type: "related",
        label: "validate with users",
        connector: "dotted",
        color: "#41a287",
      },
    ],
  },
  "Project plan": {
    project: "Website launch",
    milestones: [
      { name: "Research", tasks: ["Interview users", "Review competitors"] },
      { name: "Build", tasks: ["Design", "Implement", "Test"] },
      { name: "Launch", owner: "Marketing", complete: false },
    ],
  },
  "API response": {
    status: "success",
    data: {
      user: { name: "Alex", role: "designer" },
      preferences: { theme: "light", notifications: true },
    },
    tags: ["product", "design", "research"],
  },
  "Array of records": [
    { name: "Design", priority: 1, done: true },
    { name: "Build", priority: 2, done: false },
    { name: "Ship", priority: 3, done: false },
  ],
  "Timeline": [
    { date: "2026-04-10", title: "Research", owner: "Alex" },
    { date: "2026-05-02", title: "Build", owner: "Sam" },
    { date: "2026-06-18", title: "Launch", owner: "Team" },
  ],
  "Sales chart": [
    { month: "Jan", sales: 12 },
    { month: "Feb", sales: 19 },
    { month: "Mar", sales: 8 },
  ],
  "Org chart": [
    { id: "ceo", name: "Jordan Lee", role: "CEO" },
    { id: "design", name: "Ari Kim", reportsTo: "ceo" },
    { id: "engineering", name: "Morgan Chen", reportsTo: "ceo" },
    { id: "frontend", name: "Riley Patel", reportsTo: "engineering" },
  ],
  "Network graph": {
    nodes: [
      { id: "app", label: "App" },
      { id: "api", label: "API" },
      { id: "db", label: "Database" },
    ],
    edges: [
      { source: "app", target: "api", type: "depends", label: "HTTPS", connector: "arrow" },
      { source: "api", target: "db", type: "depends", label: "SQL", connector: "dashed" },
      { source: "app", target: "db", type: "related", label: "cache invalidation", connector: "dotted" },
    ],
  },
} satisfies Record<string, unknown>;

const EXAMPLE_VISUALS: Partial<Record<keyof typeof JSON_EXAMPLES, JsonVisualType>> = {
  "Timeline": "timeline",
  "Sales chart": "chart",
  "Org chart": "orgchart",
  "Network graph": "network",
};

const AI_JSON_PROMPT = `Create a rich, useful mind map JSON document for the user's topic. Return JSON only; do not use markdown fences.
Use this exact document structure: {"version":1,"visualization":"mindmap","updatedAt":"ISO-8601 timestamp","root":{"id":"unique-id","text":"Central idea","shape":"ellipse","children":[...]},"relationships":[...]}.
Every topic has a unique string id, text, children array, and may have shape (rounded, pill, ellipse, diamond, note), connector (curve, straight, elbow, dashed, dotted, arrow) for its incoming parent line, and connectorLabel for a short label on that line.
Use at least 4 different topic shapes and at least 4 connector styles across the map when suitable. Create meaningful cross-topic relationships in the top-level relationships array. Each relationship uses {"id":"unique-id","from":"existing-topic-id","to":"different-existing-topic-id","type":"related|supports|depends|blocks","label":"why they connect","connector":"curve|straight|elbow|dashed|dotted|arrow","color":"#RRGGBB"}. Relationship endpoints must refer to topic IDs in the tree. Prefer 8-15 informative topics, non-generic labels, and varied depth. Do not invent unsupported properties.`;

function arrowMarkerId(color: string): string {
  return `arrow-${color.replace("#", "")}`;
}

const JSON_VISUALS: { value: JsonVisualType; label: string }[] = [
  { value: "mindmap", label: "Mind map" },
  { value: "tree", label: "Tree" },
  { value: "flowchart", label: "Flowchart" },
  { value: "timeline", label: "Timeline" },
  { value: "chart", label: "Bar chart" },
  { value: "orgchart", label: "Org chart" },
  { value: "network", label: "Network" },
];
const SHAPES: { value: NodeShape | ""; label: string }[] = [
  { value: "", label: "Inherit / rounded" },
  { value: "rounded", label: "Rounded rectangle" },
  { value: "pill", label: "Pill" },
  { value: "ellipse", label: "Ellipse" },
  { value: "diamond", label: "Diamond" },
  { value: "note", label: "Note" },
];
const CONNECTORS: { value: ConnectorType | ""; label: string }[] = [
  { value: "", label: "Curved solid" },
  { value: "curve", label: "Curved solid" },
  { value: "straight", label: "Straight solid" },
  { value: "elbow", label: "Right-angle" },
  { value: "dashed", label: "Curved dashed" },
  { value: "dotted", label: "Curved dotted" },
  { value: "arrow", label: "Curved arrow" },
];

function editorReducer(state: EditorState, action: EditorAction): EditorState {
  if (action.type === "load") {
    return { document: action.document, past: [], future: [] };
  }
  if (action.type === "replace") {
    return {
      document: { ...action.document, updatedAt: new Date().toISOString() },
      past: [...state.past.slice(-99), state.document],
      future: [],
    };
  }
  if (action.type === "undo") {
    const previous = state.past.at(-1);
    if (!previous) return state;
    return {
      document: previous,
      past: state.past.slice(0, -1),
      future: [state.document, ...state.future],
    };
  }
  if (action.type === "redo") {
    const next = state.future[0];
    if (!next) return state;
    return {
      document: next,
      past: [...state.past, state.document],
      future: state.future.slice(1),
    };
  }
  const root = action.update(state.document.root);
  if (root === state.document.root) return state;
  const relationships = state.document.relationships?.filter(
    (relationship) =>
      findNode(root, relationship.from) && findNode(root, relationship.to),
  );
  return {
    document: {
      ...state.document,
      root,
      ...(relationships?.length ? { relationships } : { relationships: undefined }),
      updatedAt: new Date().toISOString(),
    },
    past: [...state.past.slice(-99), state.document],
    future: [],
  };
}

function initialEditorState(): EditorState {
  return { document: createDocument(), past: [], future: [] };
}

function wrappedLines(text: string, maxCharacters: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (line && `${line} ${word}`.length > maxCharacters) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

function TopicShape({
  shape,
  width,
  height,
  color,
  isRoot,
}: {
  shape: NodeShape;
  width: number;
  height: number;
  color: string;
  isRoot: boolean;
}) {
  const fill = isRoot ? color : "#ffffff";
  const strokeWidth = isRoot ? 0 : 1.5;
  if (shape === "diamond") {
    return (
      <polygon
        className="topic-card"
        points={`0,${-height / 2} ${width / 2},0 0,${height / 2} ${-width / 2},0`}
        fill={fill}
        stroke={color}
        strokeWidth={strokeWidth}
      />
    );
  }
  if (shape === "ellipse") {
    return (
      <ellipse
        className="topic-card"
        rx={width / 2}
        ry={height / 2}
        fill={fill}
        stroke={color}
        strokeWidth={strokeWidth}
      />
    );
  }
  if (shape === "note") {
    const left = -width / 2;
    const top = -height / 2;
    return (
      <path
        className="topic-card"
        d={`M ${left + 13} ${top} H ${left + width - 19} L ${width / 2} ${top + 19} V ${height / 2 - 13} Q ${width / 2} ${height / 2} ${width / 2 - 13} ${height / 2} H ${left + 13} Q ${left} ${height / 2} ${left} ${height / 2 - 13} V ${top + 13} Q ${left} ${top} ${left + 13} ${top} Z M ${left + width - 19} ${top} V ${top + 19} H ${width / 2}`}
        fill={fill}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
    );
  }
  return (
    <rect
      className="topic-card"
      x={-width / 2}
      y={-height / 2}
      width={width}
      height={height}
      rx={shape === "pill" ? height / 2 : isRoot ? 18 : 13}
      fill={fill}
      stroke={color}
      strokeWidth={strokeWidth}
    />
  );
}

function Topic({
  item,
  selected,
  editing,
  onSelect,
  onEdit,
  onCommit,
  onToggle,
  onPointerDown,
}: {
  item: ReturnType<typeof layoutTree>[number];
  selected: boolean;
  editing: boolean;
  onSelect: (id: string) => void;
  onEdit: (id: string, text: string) => void;
  onCommit: (id: string, text: string) => void;
  onToggle: (id: string) => void;
  onPointerDown: (event: PointerEvent<SVGGElement>, id: string) => void;
}) {
  const isRoot = item.parentId === null;
  const width = isRoot ? 196 : NODE_WIDTH;
  const height = isRoot ? 62 : NODE_HEIGHT;
  const [draft, setDraft] = useState(item.node.text);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const committedRef = useRef(false);
  useEffect(() => {
    setDraft(item.node.text);
  }, [item.node.text]);
  useEffect(() => {
    if (editing) {
      committedRef.current = false;
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);
  const finishEditing = (text: string) => {
    if (committedRef.current) return;
    committedRef.current = true;
    onCommit(item.node.id, text);
  };
  const lines = wrappedLines(item.node.text, isRoot ? 24 : 21);

  return (
    <g
      className={`topic-node${selected ? " is-selected" : ""}`}
      transform={`translate(${item.x} ${item.y})`}
      onPointerDown={(event) => onPointerDown(event, item.node.id)}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(item.node.id);
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
        onEdit(item.node.id, item.node.text);
      }}
    >
      <TopicShape
        shape={item.node.shape ?? "rounded"}
        width={width}
        height={height}
        color={item.color}
        isRoot={isRoot}
      />
      {editing ? (
        <foreignObject
          x={-width / 2 + 10}
          y={-height / 2 + 5}
          width={width - 20}
          height={height - 10}
        >
          <textarea
            ref={inputRef}
            className={`topic-editor${isRoot ? " root-editor" : ""}`}
            value={draft}
            rows={2}
            aria-label="Topic text"
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => finishEditing(draft)}
            onKeyDown={(event: KeyboardEvent<HTMLTextAreaElement>) => {
              event.stopPropagation();
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                finishEditing(draft);
              } else if (event.key === "Escape") {
                event.preventDefault();
                setDraft(item.node.text);
                finishEditing(item.node.text);
              }
            }}
          />
        </foreignObject>
      ) : (
        <foreignObject
          x={-width / 2 + 9}
          y={-height / 2 + 3}
          width={width - 18}
          height={height - (item.node.chartRatio === undefined ? 6 : 15)}
          pointerEvents="none"
        >
          <div
            className={`topic-label${isRoot ? " root-label" : ""}`}
          >
            {lines.map((line, index) => (
              <span key={`${line}-${index}`}>{line}</span>
            ))}
          </div>
        </foreignObject>
      )}
      {!editing && item.node.chartRatio !== undefined && (
        <rect
          className="chart-bar"
          x={-width / 2 + 12}
          y={height / 2 - 9}
          width={(width - 24) * item.node.chartRatio}
          height={4}
          rx={2}
          fill={item.color}
          opacity={0.8}
          pointerEvents="none"
        />
      )}
      {item.node.children.length > 0 && (
        <g
          className="collapse-control"
          transform={`translate(${item.side < 0 ? -width / 2 - 5 : width / 2 + 5} 0)`}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onToggle(item.node.id);
          }}
        >
          <circle r="10" fill="#ffffff" stroke={item.color} strokeWidth="1.5" />
          <text y="4" textAnchor="middle">
            {item.node.collapsed ? "+" : "−"}
          </text>
        </g>
      )}
      {selected && !isRoot && (
        <circle
          className="topic-selection"
          cx={width / 2 - 5}
          cy={height / 2 - 5}
          r="3"
        />
      )}
    </g>
  );
}

function App() {
  const [state, dispatch] = useReducer(editorReducer, undefined, initialEditorState);
  const [selectedId, setSelectedId] = useState(state.document.root.id);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [saveStatus, setSaveStatus] = useState("Loading your map…");
  const [error, setError] = useState<string | null>(null);
  const [pasteDialogOpen, setPasteDialogOpen] = useState(false);
  const [jsonDraft, setJsonDraft] = useState("");
  const [jsonVisualType, setJsonVisualType] =
    useState<JsonVisualType>("mindmap");
  const [animationOpen, setAnimationOpen] = useState(false);
  const [animationOptions, setAnimationOptions] = useState<AnimationOptions>(
    DEFAULT_ANIMATION_OPTIONS,
  );
  const [videoFormat, setVideoFormat] = useState<VideoFormat>("webm");
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [videoProgress, setVideoProgress] = useState<number | null>(null);
  const [structureReport, setStructureReport] = useState<StructureReport | null>(null);
  // AI generation state
  const [aiDialogOpen, setAiDialogOpen] = useState(false);
  const [aiTopic, setAiTopic] = useState("");
  const [aiModel, setAiModel] = useState(DEFAULT_OLLAMA_MODEL);
  const [aiModels, setAiModels] = useState<OllamaModel[]>([]);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiPartial, setAiPartial] = useState("");
  const [aiError, setAiError] = useState<string | null>(null);
  // Duration input as string for free-form editing (e.g. "7.2")
  const [durationInput, setDurationInput] = useState(String(DEFAULT_ANIMATION_OPTIONS.durationSeconds));
  const audioInputRef = useRef<HTMLInputElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [drag, setDrag] = useState<DragState | null>(null);
  const [viewport, setViewport] = useState({ width: 1000, height: 700 });
  const svgRef = useRef<SVGSVGElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const layout = useMemo(() => layoutTree(state.document.root), [state.document.root]);
  const selectedNode = findNode(state.document.root, selectedId) ?? state.document.root;
  const canUndo = state.past.length > 0;
  const canRedo = state.future.length > 0;
  const structureWarnings =
    structureReport?.notes.filter((note) => note.severity === "warning").length ?? 0;
  const resolvedPresentation = resolveStyle(animationOptions.presentation);
  const isKinetic = resolvedPresentation.recipe.typography === "kinetic";
  const resolvedLayout = resolveLayout(
    animationOptions.aspect,
    animationOptions.layout,
    resolvedPresentation.recipe.layoutHint,
  );

  useEffect(() => {
    let active = true;
    loadDocument()
      .then((document) => {
        if (!active) return;
        if (document) {
          dispatch({ type: "load", document });
          setSelectedId(document.root.id);
        }
        setLoaded(true);
        setSaveStatus(document ? "All changes saved" : "Ready");
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setLoaded(true);
        setError(
          `Could not load your local map: ${reason instanceof Error ? reason.message : String(reason)}`,
        );
        setSaveStatus("Local storage unavailable");
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const element = svgRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      setViewport({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!loaded) return;
    setSaveStatus("Saving…");
    const timeout = window.setTimeout(() => {
      saveDocument(state.document)
        .then(() => {
          setSaveStatus("All changes saved");
          setError(null);
        })
        .catch((reason: unknown) => {
          setSaveStatus("Save failed");
          setError(
            `Could not save your map locally: ${reason instanceof Error ? reason.message : String(reason)}`,
          );
        });
    }, 450);
    return () => window.clearTimeout(timeout);
  }, [loaded, state.document]);

  useEffect(() => {
    if (!findNode(state.document.root, selectedId)) {
      setSelectedId(state.document.root.id);
    }
  }, [selectedId, state.document.root]);

  const commitEdit = useCallback(
    (id: string, text: string) => {
      dispatch({ type: "update", update: (root) => renameNode(root, id, text) });
      setEditingId(null);
    },
    [],
  );

  const addTopic = useCallback(
    (kind: "child" | "sibling") => {
      const id = createId();
      dispatch({
        type: "update",
        update: (root) =>
          kind === "child"
            ? addChild(root, selectedId, id)
            : addSibling(root, selectedId, id),
      });
      setSelectedId(id);
      setEditingId(id);
    },
    [selectedId],
  );

  const removeSelected = useCallback(() => {
    if (selectedId === state.document.root.id) return;
    const parent = findParent(state.document.root, selectedId);
    dispatch({
      type: "update",
      update: (root) => deleteNode(root, selectedId),
    });
    if (parent) setSelectedId(parent.id);
    setEditingId(null);
  }, [selectedId, state.document.root]);

  const fitTopicsToScreen = useCallback((topics: ReturnType<typeof layoutTree>) => {
    const box = topics.reduce(
      (bounds, item) => ({
        minX: Math.min(bounds.minX, item.x - NODE_WIDTH / 2),
        minY: Math.min(bounds.minY, item.y - NODE_HEIGHT / 2),
        maxX: Math.max(bounds.maxX, item.x + NODE_WIDTH / 2),
        maxY: Math.max(bounds.maxY, item.y + NODE_HEIGHT / 2),
      }),
      { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
    );
    const contentWidth = Math.max(1, box.maxX - box.minX + 100);
    const contentHeight = Math.max(1, box.maxY - box.minY + 100);
    const nextZoom = Math.min(
      1.5,
      (viewport.width - 80) / contentWidth,
      (viewport.height - 80) / contentHeight,
    );
    setZoom(Math.max(0.25, nextZoom));
    setPan({
      x: -((box.minX + box.maxX) / 2) * Math.max(0.25, nextZoom),
      y: -((box.minY + box.maxY) / 2) * Math.max(0.25, nextZoom),
    });
  }, [viewport.height, viewport.width]);

  const fitToScreen = useCallback(
    () => fitTopicsToScreen(layout),
    [fitTopicsToScreen, layout],
  );

  const startTopicDrag = useCallback(
    (event: PointerEvent<SVGGElement>, nodeId: string) => {
      if (
        editingId === nodeId ||
        (event.target instanceof Element &&
          event.target.closest(".collapse-control"))
      ) {
        return;
      }
      event.stopPropagation();
      setSelectedId(nodeId);
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({
        pointerId: event.pointerId,
        nodeId,
        start: { x: event.clientX, y: event.clientY },
        delta: { x: 0, y: 0 },
        startPan: pan,
        moved: false,
      });
    },
    [editingId, pan],
  );

  const startPanDrag = (event: PointerEvent<SVGSVGElement>) => {
    const target = event.target;
    if (target instanceof Element && target.closest(".topic-node")) return;
    setSelectedId(state.document.root.id);
    setEditingId(null);
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({
      pointerId: event.pointerId,
      nodeId: null,
      start: { x: event.clientX, y: event.clientY },
      delta: { x: 0, y: 0 },
      startPan: pan,
      moved: false,
    });
  };

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const delta = {
      x: event.clientX - drag.start.x,
      y: event.clientY - drag.start.y,
    };
    setDrag({
      ...drag,
      delta,
      moved: drag.moved || Math.abs(delta.x) + Math.abs(delta.y) > 3,
    });
    if (!drag.nodeId) {
      setPan({ x: drag.startPan.x + delta.x, y: drag.startPan.y + delta.y });
    }
  };

  const finishPointer = (event: PointerEvent<SVGSVGElement>) => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.nodeId && drag.moved) {
      dispatch({
        type: "update",
        update: (root) =>
          moveSubtree(root, drag.nodeId!, {
            x: drag.delta.x / zoom,
            y: drag.delta.y / zoom,
          }),
      });
    }
    setDrag(null);
  };

  const onWheel = (event: WheelEvent<SVGSVGElement>) => {
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const cursor = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    const factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
    const nextZoom = Math.min(3, Math.max(0.25, zoom * factor));
    const origin = {
      x: viewport.width / 2 + pan.x,
      y: viewport.height / 2 + pan.y,
    };
    setPan({
      x: cursor.x - (cursor.x - origin.x) * (nextZoom / zoom) - viewport.width / 2,
      y: cursor.y - (cursor.y - origin.y) * (nextZoom / zoom) - viewport.height / 2,
    });
    setZoom(nextZoom);
  };

  const importJsonText = (contents: string, title = "JSON") => {
    try {
      const value = JSON.parse(contents) as unknown;
      const isMindMap = isMindMapDocument(value);
      const document = importJsonDocument(value, title, jsonVisualType);
      dispatch({ type: "replace", document });
      setSelectedId(document.root.id);
      setEditingId(null);
      setError(null);
      setSaveStatus(isMindMap ? "Imported map" : "Visualized JSON");
      setPasteDialogOpen(false);
      window.requestAnimationFrame(() =>
        fitTopicsToScreen(layoutTree(document.root)),
      );
    } catch (reason) {
      setError(
        `Could not parse or visualize JSON: ${reason instanceof Error ? reason.message : String(reason)}`,
      );
    }
  };

  const importFile = async (file: File) => {
    try {
      importJsonText(await file.text(), file.name.replace(/\.json$/i, "") || "JSON");
    } catch (reason) {
      setError(
        `Could not read that JSON file: ${reason instanceof Error ? reason.message : String(reason)}`,
      );
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const pasteFromClipboard = async () => {
    try {
      const contents = await navigator.clipboard.readText();
      if (!contents.trim()) throw new Error("The clipboard is empty.");
      setJsonDraft(contents);
      setError(null);
    } catch (reason) {
      setError(
        `Could not read the clipboard. Paste into the text area instead. ${reason instanceof Error ? reason.message : String(reason)}`,
      );
    }
  };

  const copyAiPrompt = async () => {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard access is not available in this browser.");
      }
      await navigator.clipboard.writeText(AI_JSON_PROMPT);
      setError(null);
    } catch (reason) {
      setError(
        `Could not copy the AI prompt. ${reason instanceof Error ? reason.message : String(reason)}`,
      );
    }
  };

  const recordDrawingVideo = async () => {
    setVideoProgress(0);
    setError(null);
    try {
      const reportProgress = (progress: number) =>
        setVideoProgress(Math.min(0.99, Math.floor(progress * 100) / 100));
      const { exportAnimation } = await import("./animation/export");
      await exportAnimation(
        state.document,
        animationOptions,
        videoFormat,
        reportProgress,
        audioFile,
      );
      setVideoProgress(1);
    } catch (reason) {
      setError(
        `Could not create the video: ${reason instanceof Error ? reason.message : String(reason)}`,
      );
    } finally {
      window.setTimeout(() => setVideoProgress(null), 1600);
    }
  };

  const openAiDialog = async () => {
    setAiError(null);
    setAiPartial("");
    setAiDialogOpen(true);
    // Check availability and load models in the background
    const available = await isOllamaAvailable();
    if (!available) {
      setAiError("Ollama is not running. Start it with: ollama serve");
      return;
    }
    const models = await listOllamaModels();
    setAiModels(models);
    // Pick qwen2.5-coder if available, otherwise default to first model
    const preferred = models.find(
      (m) => m.name.toLowerCase().includes("qwen") && m.name.toLowerCase().includes("coder"),
    );
    if (preferred) setAiModel(preferred.name);
    else if (models.length > 0 && models[0]) setAiModel(models[0].name);
  };

  const runAiGenerate = async () => {
    if (!aiTopic.trim() || aiGenerating) return;
    setAiGenerating(true);
    setAiError(null);
    setAiPartial("");
    try {
      const json = await generateMapJson(aiTopic.trim(), aiModel, (partial) => {
        setAiPartial(partial);
      });
      importJsonText(json, aiTopic.trim());
      setAiDialogOpen(false);
      setAiTopic("");
      setAiPartial("");
    } catch (reason) {
      setAiError(
        reason instanceof Error ? reason.message : String(reason),
      );
    } finally {
      setAiGenerating(false);
    }
  };

  useEffect(() => {
    const onPaste = (event: globalThis.ClipboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      ) {
        return;
      }
      const contents = event.clipboardData?.getData("text");
      if (!contents?.trim()) return;
      try {
        JSON.parse(contents);
        event.preventDefault();
        importJsonText(contents);
      } catch {
        if (/^\s*[\[{]/.test(contents)) {
          event.preventDefault();
          setError("Could not parse pasted JSON. Check the JSON syntax and try again.");
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"].includes(
            target.tagName,
          ))
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === "z") {
        event.preventDefault();
        dispatch({ type: event.shiftKey ? "redo" : "undo" });
      } else if ((event.ctrlKey || event.metaKey) && key === "y") {
        event.preventDefault();
        dispatch({ type: "redo" });
      } else if (key === "tab") {
        event.preventDefault();
        addTopic("child");
      } else if (key === "enter") {
        event.preventDefault();
        addTopic("sibling");
      } else if (key === "f2") {
        event.preventDefault();
        setEditingId(selectedId);
      } else if (key === "delete" || key === "backspace") {
        event.preventDefault();
        removeSelected();
      } else if (key === "escape") {
        setEditingId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [addTopic, removeSelected, selectedId]);

  const rootIsEmpty = state.document.root.children.length === 0;
  const movedIds = new Set<string>();
  if (drag?.nodeId) {
    const movedNode = findNode(state.document.root, drag.nodeId);
    const collectIds = (node: MindMapNode) => {
      movedIds.add(node.id);
      node.children.forEach(collectIds);
    };
    if (movedNode) collectIds(movedNode);
  }
  const previewLayout = drag?.nodeId
    ? layout.map((item) =>
        movedIds.has(item.node.id)
          ? {
              ...item,
              x: item.x + drag.delta.x / zoom,
              y: item.y + drag.delta.y / zoom,
            }
          : item,
      )
    : layout;

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="Mindful home">
          <span className="brand-mark" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
          <span>mindful</span>
        </a>
        <div className="topbar-divider" />
        <div className="file-title">
          <span className="file-title-text">{state.document.root.text}</span>
          <span className={`save-state${error ? " has-error" : ""}`}>
            <span className="save-dot" />
            {saveStatus}
          </span>
        </div>
        <div className="topbar-spacer" />
        <button
          className="button button-quiet animate-button"
          title="Preview the map drawing itself"
          onClick={() => {
            setError(null);
            setAnimationOpen(true);
          }}
        >
          <span aria-hidden="true">▶</span> Animate
        </button>
        <button
          className="button button-quiet"
          title="Generate a mind map with AI (requires Ollama)"
          onClick={() => void openAiDialog()}
        >
          <span aria-hidden="true">✦</span> AI Generate
        </button>
        <button
          className="button button-quiet paste-json-button"
          title="Paste or type JSON to visualize it"
          onClick={() => {
            setError(null);
            setPasteDialogOpen(true);
          }}
        >
          <span className="paste-button-label">Paste JSON</span>
        </button>
        <button
          className="button button-quiet"
          title="Import a mind map or visualize any JSON file"
          onClick={() => fileInputRef.current?.click()}
        >
          <span aria-hidden="true">↑</span> Import
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void importFile(file);
          }}
        />
        <div className="export-menu">
          <button className="button button-primary" onClick={() => exportJson(state.document)}>
            Export <span aria-hidden="true">⌄</span>
          </button>
          <div className="export-options">
            <button onClick={() => exportJson(state.document)}>JSON map</button>
            <button onClick={() => exportMarkdown(state.document.root)}>Markdown outline</button>
            <button onClick={() => exportSvg(state.document)}>SVG image</button>
            <button
              onClick={() =>
                void exportPng(state.document).catch((reason: unknown) =>
                  setError(
                    `Could not export PNG: ${reason instanceof Error ? reason.message : String(reason)}`,
                  ),
                )
              }
            >
              PNG image
            </button>
          </div>
        </div>
      </header>

      {pasteDialogOpen && (
        <div
          className="dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPasteDialogOpen(false);
          }}
        >
          <section
            className="json-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="json-dialog-title"
          >
            <div className="json-dialog-heading">
              <div>
                <h2 id="json-dialog-title">Turn JSON into a mind map</h2>
                <p>Paste an object, array, or saved Mindful map.</p>
              </div>
              <button
                className="dialog-close"
                aria-label="Close dialog"
                onClick={() => setPasteDialogOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="json-dialog-tools">
              <label className="example-select-label">
                Try an example
                <select
                  defaultValue=""
                  onChange={(event) => {
                    const example = event.target.value;
                    if (example in JSON_EXAMPLES) {
                      const key = example as keyof typeof JSON_EXAMPLES;
                      setJsonDraft(
                        JSON.stringify(
                          JSON_EXAMPLES[key],
                          null,
                          2,
                        ),
                      );
                      const visual = EXAMPLE_VISUALS[key];
                      if (visual) setJsonVisualType(visual);
                      else if (key === "Styled map: product launch") {
                        setJsonVisualType("mindmap");
                      }
                    }
                  }}
                >
                  <option value="" disabled>Select a JSON example</option>
                  {Object.keys(JSON_EXAMPLES).map((example) => (
                    <option key={example} value={example}>{example}</option>
                  ))}
                </select>
              </label>
              <label className="example-select-label">
                Visualize as
                <select
                  value={jsonVisualType}
                  onChange={(event) => {
                    const visual = JSON_VISUALS.find(
                      (item) => item.value === event.target.value,
                    );
                    if (visual) setJsonVisualType(visual.value);
                  }}
                >
                  {JSON_VISUALS.map((visual) => (
                    <option key={visual.value} value={visual.value}>
                      {visual.label}
                    </option>
                  ))}
                </select>
              </label>
              <button className="button button-quiet" onClick={() => void pasteFromClipboard()}>
                Paste from clipboard
              </button>
              <button
                className="button button-quiet"
                onClick={() => void copyAiPrompt()}
              >
                Copy AI prompt
              </button>
            </div>
            <p className="json-schema-hint">
              The styled-map example demonstrates varied shapes, six connector
              styles, labeled lines, and cross-topic relationships. Use **Copy AI
              prompt** to ask an LLM for this richer native JSON format.
            </p>
            <textarea
              className="json-input"
              autoFocus
              spellCheck={false}
              aria-label="Paste JSON"
              placeholder={'Paste JSON here, for example:\n{\n  "project": "Website launch",\n  "tasks": ["Design", "Build", "Ship"]\n}'}
              value={jsonDraft}
              onChange={(event) => setJsonDraft(event.target.value)}
            />
            {error && <div className="dialog-error" role="alert">{error}</div>}
            <div className="json-dialog-footer">
              <span>Visual types format records for editing and export</span>
              <div>
                <button className="button button-quiet" onClick={() => setPasteDialogOpen(false)}>
                  Cancel
                </button>
                <button
                  className="button button-primary"
                  disabled={!jsonDraft.trim()}
                  onClick={() => importJsonText(jsonDraft)}
                >
                  Visualize JSON
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {aiDialogOpen && (
        <div
          className="dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !aiGenerating) setAiDialogOpen(false);
          }}
        >
          <section
            className="json-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ai-dialog-title"
          >
            <div className="json-dialog-heading">
              <div>
                <h2 id="ai-dialog-title">AI Generate Mind Map</h2>
                <p>Uses Ollama locally — your data never leaves your machine.</p>
              </div>
              <button
                className="dialog-close"
                aria-label="Close AI dialog"
                disabled={aiGenerating}
                onClick={() => { if (!aiGenerating) setAiDialogOpen(false); }}
              >
                ×
              </button>
            </div>
            <div className="json-dialog-tools">
              <label className="example-select-label">
                Model
                <select
                  value={aiModel}
                  disabled={aiGenerating}
                  onChange={(event) => setAiModel(event.target.value)}
                >
                  {aiModels.length > 0
                    ? aiModels.map((m) => (
                        <option key={m.name} value={m.name}>{m.name}</option>
                      ))
                    : <option value={aiModel}>{aiModel}</option>
                  }
                </select>
              </label>
            </div>
            <textarea
              className="json-input"
              autoFocus
              spellCheck={false}
              disabled={aiGenerating}
              aria-label="Topic to generate a mind map for"
              placeholder={"Describe what you want a mind map about, e.g.:\n  Product launch strategy\n  How photosynthesis works\n  Agile software development"}
              value={aiTopic}
              onChange={(event) => setAiTopic(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault();
                  void runAiGenerate();
                }
              }}
            />
            {aiGenerating && aiPartial && (
              <pre className="ai-partial-preview" aria-live="polite">
                {aiPartial.slice(0, 300)}{aiPartial.length > 300 ? "…" : ""}
              </pre>
            )}
            {aiError && <div className="dialog-error" role="alert">{aiError}</div>}
            <div className="json-dialog-footer">
              <span>Runs qwen2.5-coder locally via Ollama</span>
              <div>
                <button
                  className="button button-quiet"
                  disabled={aiGenerating}
                  onClick={() => setAiDialogOpen(false)}
                >
                  Cancel
                </button>
                <button
                  className="button button-primary"
                  disabled={!aiTopic.trim() || aiGenerating}
                  onClick={() => void runAiGenerate()}
                >
                  {aiGenerating ? "Generating…" : "Generate map"}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {animationOpen && (
        <div
          className="dialog-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setAnimationOpen(false);
          }}
        >
          <section
            className="animation-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="animation-dialog-title"
          >
            <div className="json-dialog-heading">
              <div>
                <h2 id="animation-dialog-title">Watch your map draw</h2>
                <p>Direct the reveal, style the video, then export or add audio.</p>
              </div>
              <button
                className="dialog-close"
                aria-label="Close animation preview"
                onClick={() => setAnimationOpen(false)}
              >
                ×
              </button>
            </div>
            <AnimationPreview
              document={state.document}
              options={animationOptions}
              suspended={videoProgress !== null}
              onStructureChange={setStructureReport}
            />
            {videoProgress !== null && (
              <div className="video-progress" role="status">
                <span>
                  {videoProgress >= 1
                    ? "Video downloaded"
                    : `${videoFormat === "gif" ? "Rendering GIF" : "Rendering video"}… ${Math.round(videoProgress * 100)}%`}
                </span>
                <progress max="1" value={videoProgress} />
              </div>
            )}
            {error && <div className="dialog-error" role="alert">{error}</div>}
            {structureReport && !isKinetic && (
              <details className="structure-check">
                <summary>
                  Structure check
                  <span
                    className={`structure-badge${
                      structureWarnings ? " structure-badge-warning" : ""
                    }`}
                  >
                    {structureWarnings
                      ? `${structureWarnings} to review`
                      : "Clear"}
                  </span>
                </summary>
                <div className="structure-body">
                  <dl className="structure-metrics">
                    <div>
                      <dt>Layout</dt>
                      <dd>{LAYOUT_LABELS[structureReport.layout]}</dd>
                    </div>
                    <div>
                      <dt>Depth</dt>
                      <dd>{structureReport.metrics.maxDepth}</dd>
                    </div>
                    <div>
                      <dt>Branches</dt>
                      <dd>{structureReport.metrics.branchCount}</dd>
                    </div>
                    <div>
                      <dt>Crossings</dt>
                      <dd>{structureReport.metrics.crossings}</dd>
                    </div>
                    <div>
                      <dt>Balance</dt>
                      <dd>{structureReport.metrics.branchImbalance.toFixed(1)}×</dd>
                    </div>
                    <div>
                      <dt>Longest topic</dt>
                      <dd>{structureReport.metrics.longestLabel} chars</dd>
                    </div>
                    <div>
                      <dt>Unlabeled links</dt>
                      <dd>{structureReport.metrics.unresolvedLabels}</dd>
                    </div>
                    <div>
                      <dt>Map scale</dt>
                      <dd>{structureReport.metrics.fitScale.toFixed(2)}×</dd>
                    </div>
                    <div>
                      <dt>Frame fill</dt>
                      <dd>
                        {Math.round(structureReport.metrics.occupancy * 100)}%
                      </dd>
                    </div>
                  </dl>
                  {structureReport.notes.length > 0 ? (
                    <ul className="structure-notes">
                      {structureReport.notes.map((note, index) => (
                        <li
                          key={`${note.code}-${index}`}
                          className={
                            note.severity === "warning"
                              ? "structure-warning"
                              : undefined
                          }
                        >
                          {note.message}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="structure-empty">
                      No layout or connection issues found.
                    </p>
                  )}
                </div>
              </details>
            )}
            <div className="studio-options">
              <label className="example-select-label">
                Presentation style
                <select
                  value={animationOptions.presentation}
                  onChange={(event) =>
                    setAnimationOptions((options) => ({
                      ...options,
                      presentation:
                        event.target.value as AnimationOptions["presentation"],
                    }))
                  }
                >
                  {Object.values(STYLE_RECIPES).map((recipe) => (
                    <option
                      key={recipe.id}
                      value={recipe.id}
                      disabled={recipe.status === "planned"}
                    >
                      {recipe.label}
                      {recipe.status === "planned" ? " — Coming soon" : ""}
                    </option>
                  ))}
                </select>
                {isKinetic && (
                  <span className="studio-note">
                    Kinetic typography turns topics into full-frame type;
                    structure and camera controls do not apply.
                  </span>
                )}
                {resolvedPresentation.recipe.depth === "cinematic" && (
                  <span className="studio-note">
                    Cinematic depth tilts the map plane with the camera and
                    staggers deeper cards; layout and text stay unchanged.
                  </span>
                )}
                {resolvedPresentation.recipe.flags.spatial && (
                  <span className="studio-note">
                    3D orbit pushes deeper cards back through a slow perspective
                    camera; text stays upright and layout is unchanged.
                  </span>
                )}
              </label>
              <label className="example-select-label">
                Duration (seconds)
                <input
                  className="studio-text-input"
                  type="number"
                  min="1"
                  max="120"
                  step="0.1"
                  value={durationInput}
                  disabled={videoProgress !== null}
                  onChange={(event) => {
                    const raw = event.target.value;
                    setDurationInput(raw);
                    const parsed = parseFloat(raw);
                    if (Number.isFinite(parsed) && parsed >= 0.5 && parsed <= 120) {
                      setAnimationOptions((options) => ({
                        ...options,
                        durationSeconds: Math.round(parsed * 10) / 10,
                      }));
                    }
                  }}
                  onBlur={() => {
                    // Snap display to actual value
                    setDurationInput(String(animationOptions.durationSeconds));
                  }}
                  aria-label="Animation duration in seconds"
                />
              </label>
              <label className="example-select-label">
                Reveal order
                <select
                  value={animationOptions.order}
                  onChange={(event) =>
                    setAnimationOptions((options) => ({
                      ...options,
                      order: event.target.value as AnimationOptions["order"],
                    }))
                  }
                >
                  <option value="branches">Branch by branch</option>
                  <option value="depth">Depth by depth</option>
                  <option
                    value="left-right"
                    disabled={
                      resolvedLayout !== "two-sided" &&
                      resolvedLayout !== "timeline"
                    }
                  >
                    Left to right
                  </option>
                </select>
                {resolvedLayout === "timeline" ? (
                  <span className="studio-note">
                    The rail already reads{" "}
                    {timelineVertical(animationOptions.aspect)
                      ? "top to bottom"
                      : "left to right"}
                    , so this follows stop order.
                  </span>
                ) : resolvedLayout !== "two-sided" ? (
                  <span className="studio-note">
                    Left-to-right is only used by the wide two-sided and
                    timeline layouts.
                  </span>
                ) : null}
              </label>
              <label className="example-select-label">
                Video shape
                <select
                  value={animationOptions.aspect}
                  onChange={(event) =>
                    setAnimationOptions((options) => ({
                      ...options,
                      aspect: event.target.value as AnimationOptions["aspect"],
                    }))
                  }
                >
                  <option value="16:9">Wide · 16:9</option>
                  <option value="1:1">Square · 1:1</option>
                  <option value="9:16">Vertical · 9:16</option>
                </select>
              </label>
              <label className="example-select-label">
                Structure
                <select
                  value={animationOptions.layout}
                  disabled={isKinetic}
                  onChange={(event) =>
                    setAnimationOptions((options) => ({
                      ...options,
                      layout: event.target.value as AnimationOptions["layout"],
                    }))
                  }
                >
                  <option value="auto">
                    Auto — {LAYOUT_LABELS[resolvedLayout]}
                  </option>
                  <option value="two-sided">Wide two-sided</option>
                  <option value="vertical">Vertical stack</option>
                  <option value="compact">Compact</option>
                  <option value="timeline">Timeline rail</option>
                </select>
                {isKinetic && (
                  <span className="studio-note">
                    Kinetic typography does not use a map layout.
                  </span>
                )}
              </label>
              <label className="example-select-label">
                Camera
                <select
                  value={animationOptions.camera}
                  disabled={isKinetic}
                  onChange={(event) =>
                    setAnimationOptions((options) => ({
                      ...options,
                      camera: event.target.value as AnimationOptions["camera"],
                    }))
                  }
                >
                  <option value="static">Show full map</option>
                  <option value="follow">Follow branches</option>
                </select>
              </label>
              <label className="example-select-label">
                Theme
                <select
                  value={animationOptions.theme}
                  onChange={(event) =>
                    setAnimationOptions((options) => ({
                      ...options,
                      theme: event.target.value as AnimationOptions["theme"],
                    }))
                  }
                >
                  <option value="light">Cloud light</option>
                  <option value="dark">Midnight</option>
                  <option value="paper">Warm paper</option>
                </select>
              </label>
              <label className="example-select-label">
                Export format
                <select
                  value={videoFormat}
                  disabled={videoProgress !== null}
                  onChange={(event) => {
                    const format = event.target.value;
                    if (
                      format === "webm" ||
                      format === "mp4" ||
                      format === "gif"
                    ) {
                      setVideoFormat(format);
                      setError(null);
                    }
                  }}
                >
                  <option value="webm">WebM video</option>
                  <option value="mp4">MP4 video (browser support)</option>
                  <option value="gif">Animated GIF</option>
                </select>
              </label>
            </div>
            <div className="studio-extra-options">
              <label className="studio-checkbox">
                <input
                  type="checkbox"
                  checked={animationOptions.titleCard}
                  onChange={(event) =>
                    setAnimationOptions((options) => ({
                      ...options,
                      titleCard: event.target.checked,
                    }))
                  }
                />
                Opening title
              </label>
              <label className="studio-checkbox">
                <input
                  type="checkbox"
                  checked={animationOptions.closingCard}
                  onChange={(event) =>
                    setAnimationOptions((options) => ({
                      ...options,
                      closingCard: event.target.checked,
                    }))
                  }
                />
                Closing slide
              </label>
              <label className="studio-checkbox">
                <input
                  type="checkbox"
                  checked={animationOptions.captions}
                  disabled={isKinetic}
                  onChange={(event) =>
                    setAnimationOptions((options) => ({
                      ...options,
                      captions: event.target.checked,
                    }))
                  }
                />
                Topic captions
              </label>
              <label className="studio-checkbox">
                <input
                  type="checkbox"
                  checked={animationOptions.highlight}
                  disabled={isKinetic}
                  onChange={(event) =>
                    setAnimationOptions((options) => ({
                      ...options,
                      highlight: event.target.checked,
                    }))
                  }
                />
                Highlight current topic
              </label>
              <label className="studio-checkbox">
                <input
                  type="checkbox"
                  checked={animationOptions.focusConnections}
                  disabled={isKinetic}
                  onChange={(event) =>
                    setAnimationOptions((options) => ({
                      ...options,
                      focusConnections: event.target.checked,
                    }))
                  }
                />
                Focus connections
              </label>
              <label className="studio-checkbox">
                <input
                  type="checkbox"
                  checked={animationOptions.chapterLabels}
                  disabled={isKinetic}
                  onChange={(event) =>
                    setAnimationOptions((options) => ({
                      ...options,
                      chapterLabels: event.target.checked,
                    }))
                  }
                />
                Chapter labels
              </label>
              <label className="example-select-label">
                Opening title text
                <input
                  className="studio-text-input"
                  value={animationOptions.title}
                  placeholder={state.document.root.text}
                  onChange={(event) =>
                    setAnimationOptions((options) => ({
                      ...options,
                      title: event.target.value,
                    }))
                  }
                />
              </label>
              <label className="example-select-label">
                Closing text
                <input
                  className="studio-text-input"
                  value={animationOptions.closingText}
                  onChange={(event) =>
                    setAnimationOptions((options) => ({
                      ...options,
                      closingText: event.target.value,
                    }))
                  }
                />
              </label>
              <label className="example-select-label">
                Small brand label
                <input
                  className="studio-text-input"
                  value={animationOptions.logoText}
                  placeholder="Optional"
                  onChange={(event) =>
                    setAnimationOptions((options) => ({
                      ...options,
                      logoText: event.target.value,
                    }))
                  }
                />
              </label>
              <div className="audio-picker">
                <input
                  ref={audioInputRef}
                  type="file"
                  accept="audio/*"
                  hidden
                  onChange={(event) => {
                    setAudioFile(event.target.files?.[0] ?? null);
                    event.target.value = "";
                  }}
                />
                <button
                  className="button button-quiet"
                  disabled={videoFormat === "gif"}
                  onClick={() => audioInputRef.current?.click()}
                >
                  {audioFile ? "Replace audio" : "Add narration or music"}
                </button>
                {audioFile && (
                  <button
                    className="audio-remove"
                    aria-label="Remove audio"
                    onClick={() => setAudioFile(null)}
                  >
                    {audioFile.name} ×
                  </button>
                )}
              </div>
            </div>
            <div className="animation-controls">
              <div className="animation-buttons">
                <button
                  className="button button-primary"
                  disabled={videoProgress !== null}
                  onClick={() => void recordDrawingVideo()}
                >
                  {videoProgress !== null && videoProgress < 1
                    ? videoFormat === "gif" ? "Rendering GIF…" : "Rendering video…"
                    : `Export ${videoFormat.toUpperCase()}`}
                </button>
              </div>
            </div>
            <p className="video-format-hint">
              GIF is silent and rendered locally. WebM and supported MP4 exports
              can include one selected narration or music track.
            </p>
          </section>
        </div>
      )}

      <nav className="toolbar" aria-label="Map editing tools">
        <div className="toolbar-group">
          <button
            className="icon-button"
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
            disabled={!canUndo}
            onClick={() => dispatch({ type: "undo" })}
          >
            ↶
          </button>
          <button
            className="icon-button"
            aria-label="Redo"
            title="Redo (Ctrl+Shift+Z)"
            disabled={!canRedo}
            onClick={() => dispatch({ type: "redo" })}
          >
            ↷
          </button>
        </div>
        <span className="toolbar-separator" />
        <div className="toolbar-group">
          <button className="tool-button" onClick={() => addTopic("child")}>
            <b>＋</b> Child topic
          </button>
          <button className="tool-button" onClick={() => addTopic("sibling")}>
            <b>↳</b> Sibling
          </button>
          <button
            className="tool-button tool-danger"
            disabled={selectedId === state.document.root.id}
            onClick={removeSelected}
          >
            <b>−</b> Delete
          </button>
        </div>
        <span className="toolbar-separator" />
        <button
          className="tool-button"
          title="Clear manual topic positions"
          onClick={() =>
            dispatch({
              type: "update",
              update: (root) => resetLayout(root),
            })
          }
        >
          <b>⟳</b> Reset layout
        </button>
        <div className="toolbar-spacer" />
        <div className="zoom-tools">
          <button
            className="icon-button"
            aria-label="Zoom out"
            onClick={() => setZoom((value) => Math.max(0.25, value / 1.15))}
          >
            −
          </button>
          <button className="zoom-value" onClick={fitToScreen}>
            {Math.round(zoom * 100)}%
          </button>
          <button
            className="icon-button"
            aria-label="Zoom in"
            onClick={() => setZoom((value) => Math.min(3, value * 1.15))}
          >
            +
          </button>
          <span className="toolbar-separator" />
          <button className="fit-button" onClick={fitToScreen}>
            Fit
          </button>
        </div>
      </nav>

      <main className="workspace">
        <section className="canvas-wrap" aria-label="Mind map canvas">
          <svg
            ref={svgRef}
            className={`map-canvas${drag ? (drag.nodeId ? " dragging-topic" : " panning") : ""}`}
            role="application"
            aria-label="Mind map editor. Use Tab to add a child and Enter to add a sibling."
            onPointerDown={startPanDrag}
            onPointerMove={onPointerMove}
            onPointerUp={finishPointer}
            onPointerCancel={finishPointer}
            onWheel={onWheel}
          >
            <defs>
              {[...new Set([
                ...previewLayout.map((item) => item.color),
                ...(state.document.relationships ?? []).flatMap((relationship) =>
                  relationship.color ? [relationship.color] : [],
                ),
              ])].map((color) => (
                <marker
                  key={color}
                  id={arrowMarkerId(color)}
                  markerWidth="8"
                  markerHeight="8"
                  refX="7"
                  refY="4"
                  orient="auto"
                  markerUnits="userSpaceOnUse"
                >
                  <path d="M 0 0 L 8 4 L 0 8 z" fill={color} />
                </marker>
              ))}
            </defs>
            <rect className="canvas-background" width="100%" height="100%" />
            <g
              transform={`translate(${viewport.width / 2 + pan.x} ${viewport.height / 2 + pan.y}) scale(${zoom})`}
            >
              {previewLayout
                .filter((item) => item.parentId)
                .map((item) => {
                  const parent = previewLayout.find(
                    (entry) => entry.node.id === item.parentId,
                  );
                  if (!parent) return null;
                  const side = item.side;
                  const parentWidth = parent.parentId === null ? 196 : NODE_WIDTH;
                  const startX = parent.x + side * (parentWidth / 2);
                  const endX = item.x - side * (NODE_WIDTH / 2);
                  const connector = item.node.connector ?? "curve";
                  return (
                    <g key={`${parent.node.id}-${item.node.id}`}>
                      <path
                        className="map-connection"
                        d={createConnectorPath(startX, parent.y, endX, item.y, connector)}
                        stroke={item.color}
                        strokeDasharray={connectorDashArray(connector)}
                        markerEnd={connector === "arrow" ? `url(#${arrowMarkerId(item.color)})` : undefined}
                      />
                      {item.node.connectorLabel && (
                        <text
                          className="connection-label"
                          x={(startX + endX) / 2}
                          y={(parent.y + item.y) / 2 - 5}
                        >
                          {item.node.connectorLabel}
                        </text>
                      )}
                    </g>
                  );
                })}
              {(state.document.relationships ?? []).map((relationship) => {
                const from = previewLayout.find(
                  (item) => item.node.id === relationship.from,
                );
                const to = previewLayout.find(
                  (item) => item.node.id === relationship.to,
                );
                if (!from || !to) return null;
                const connector = relationship.connector ?? "dashed";
                const color = relationship.color ?? from.color;
                const middleX = (from.x + to.x) / 2;
                const middleY = (from.y + to.y) / 2;
                return (
                  <g key={relationship.id} className="relationship-link">
                    <path
                      d={createConnectorPath(from.x, from.y, to.x, to.y, connector)}
                      stroke={color}
                      strokeDasharray={connectorDashArray(connector)}
                      markerEnd={connector === "arrow" ? `url(#${arrowMarkerId(color)})` : undefined}
                    />
                    {relationship.label && (
                      <text className="connection-label" x={middleX} y={middleY - 7}>
                        {relationship.label}
                      </text>
                    )}
                  </g>
                );
              })}
              {state.document.visualization === "network" &&
                previewLayout.flatMap((item) =>
                  (item.node.connectedTo ?? [])
                    .filter((targetId) => item.node.id.localeCompare(targetId) < 0)
                    .map((targetId) => {
                      const target = previewLayout.find(
                        (entry) => entry.node.id === targetId,
                      );
                      if (!target) return null;
                      const bendY = (item.y + target.y) / 2;
                      return (
                        <path
                          key={`network-${item.node.id}-${targetId}`}
                          className="network-connection"
                          d={`M ${item.x} ${item.y} Q ${(item.x + target.x) / 2} ${bendY - 26} ${target.x} ${target.y}`}
                          stroke={item.color}
                        />
                      );
                    }),
                )}
              {previewLayout.map((item) => (
                <Topic
                  key={item.node.id}
                  item={item}
                  selected={selectedId === item.node.id}
                  editing={editingId === item.node.id}
                  onSelect={(id) => {
                    setSelectedId(id);
                    setEditingId(null);
                  }}
                  onEdit={(id) => {
                    setSelectedId(id);
                    setEditingId(id);
                  }}
                  onCommit={commitEdit}
                  onToggle={(id) =>
                    dispatch({
                      type: "update",
                      update: (root) => toggleCollapsed(root, id),
                    })
                  }
                  onPointerDown={startTopicDrag}
                />
              ))}
            </g>
          </svg>
          {rootIsEmpty && (
            <div className="empty-hint" onClick={() => addTopic("child")}>
              <span className="hint-icon">↳</span>
              <span>
                <strong>Your map starts here</strong>
                <small>Add a child topic to start branching out</small>
              </span>
              <kbd>Tab</kbd>
            </div>
          )}
          <div className="canvas-help">
            <span><kbd>Tab</kbd> child</span>
            <span><kbd>Enter</kbd> sibling</span>
            <span><kbd>F2</kbd> edit</span>
            <span>Drag canvas to pan</span>
          </div>
          {error && (
            <div className="error-banner" role="alert">
              <span>{error}</span>
              <button aria-label="Dismiss message" onClick={() => setError(null)}>×</button>
            </div>
          )}
        </section>

        <aside className="inspector" aria-label="Topic formatting">
          <div className="inspector-heading">
            <span className="inspector-eyebrow">TOPIC</span>
            <button
              className="text-button"
              onClick={() => setEditingId(selectedId)}
            >
              Edit
            </button>
          </div>
          <div className="selected-topic">
            <span
              className="topic-color-chip"
              style={{
                backgroundColor:
                  layout.find((item) => item.node.id === selectedId)?.color ??
                  "#3976c7",
              }}
            />
            <span className="selected-topic-name">{selectedNode.text}</span>
          </div>
          <div className="inspector-rule" />
          <span className="inspector-label">Branch color</span>
          <div className="color-palette" role="group" aria-label="Branch color">
            {COLORS.map((color) => (
              <button
                key={color}
                className={`color-swatch${selectedNode.color === color ? " active" : ""}`}
                style={{ backgroundColor: color }}
                aria-label={`Set branch color ${color}`}
                title={color}
                onClick={() =>
                  dispatch({
                    type: "update",
                    update: (root) => setNodeColor(root, selectedId, color),
                  })
                }
              />
            ))}
            <button
              className="color-reset"
              aria-label="Use inherited color"
              title="Use inherited color"
              onClick={() =>
                dispatch({
                  type: "update",
                  update: (root) => setNodeColor(root, selectedId, undefined),
                })
              }
            >
              ↺
            </button>
          </div>
          <div className="inspector-rule" />
          <label className="inspector-label shape-label" htmlFor="topic-shape">
            Topic shape
          </label>
          <select
            id="topic-shape"
            className="shape-select"
            value={selectedNode.shape ?? ""}
            onChange={(event) =>
              dispatch({
                type: "update",
                update: (root) => {
                  const selectedShape = SHAPES.find(
                    (shape) => shape.value === event.target.value,
                  );
                  return setNodeShape(
                    root,
                    selectedId,
                    selectedShape?.value || undefined,
                  );
                },
              })
            }
          >
            {SHAPES.map((shape) => (
              <option key={shape.value} value={shape.value}>{shape.label}</option>
            ))}
          </select>
          <div className="inspector-rule" />
          <label className="inspector-label shape-label" htmlFor="topic-connector">
            Incoming relationship
          </label>
          <select
            id="topic-connector"
            className="shape-select"
            value={selectedNode.connector ?? ""}
            disabled={selectedId === state.document.root.id}
            onChange={(event) => {
              const connector = CONNECTORS.find(
                (item) => item.value === event.target.value,
              )?.value;
              dispatch({
                type: "update",
                update: (root) =>
                  setNodeConnector(
                    root,
                    selectedId,
                    connector || undefined,
                    selectedNode.connectorLabel,
                  ),
              });
            }}
          >
            {CONNECTORS.map((connector) => (
              <option key={connector.value} value={connector.value}>
                {connector.label}
              </option>
            ))}
          </select>
          <label className="inspector-label connector-label" htmlFor="connector-label">
            Line label
          </label>
          <input
            id="connector-label"
            className="studio-text-input"
            value={selectedNode.connectorLabel ?? ""}
            placeholder={selectedId === state.document.root.id ? "Root has no incoming line" : "Optional relationship label"}
            disabled={selectedId === state.document.root.id}
            maxLength={200}
            onChange={(event) =>
              dispatch({
                type: "update",
                update: (root) =>
                  setNodeConnector(
                    root,
                    selectedId,
                    selectedNode.connector,
                    event.target.value,
                  ),
              })
            }
          />
          <div className="inspector-rule" />
          <div className="shortcut-heading">SHORTCUTS</div>
          <div className="shortcut-row"><span>Add child</span><kbd>Tab</kbd></div>
          <div className="shortcut-row"><span>Add sibling</span><kbd>Enter</kbd></div>
          <div className="shortcut-row"><span>Rename topic</span><kbd>F2</kbd></div>
          <div className="shortcut-row"><span>Undo</span><kbd>Ctrl Z</kbd></div>
          <div className="shortcut-row"><span>Delete topic</span><kbd>Del</kbd></div>
          <div className="inspector-footer">
            <span className="local-lock">⌑</span>
            <span>Stored on this device<br /><small>No account required</small></span>
          </div>
        </aside>
      </main>
    </div>
  );
}

export default App;
