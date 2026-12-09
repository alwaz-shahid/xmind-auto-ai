# Mindful

A local-first mind-map editor built with React, TypeScript, and Vite. Maps are
saved in this browser with IndexedDB; no account or backend is required.

## Getting started

```sh
pnpm install
pnpm dev
```

## Development commands

```sh
pnpm test
pnpm build
```

## Editing

- Select a topic and press **Tab** to add a child or **Enter** to add a sibling.
- Double-click a topic or press **F2** to rename it. Press Enter to save or
  Shift+Enter to add a line.
- Drag topics to adjust their positions; a branch moves together with its
  descendants. Use **Reset layout** to clear manual positions.
- Drag the canvas to pan; use the wheel or toolbar to zoom.
- Use **Ctrl/Cmd+Z** and **Ctrl/Cmd+Shift+Z** to undo and redo.
- Import native JSON maps or visualize arbitrary nested JSON objects and arrays
  as editable topics; export maps as JSON, outlines as Markdown, and diagrams as
  SVG or PNG.
- Click **Paste JSON** to paste or type data, load one of the built-in examples,
  choose a visualization, and import it. You can also paste valid JSON directly
  onto the canvas; native Mindful map files keep their original structure.
- Change the selected topic's shape and incoming connector in the inspector.
  Connectors support curved, straight, right-angle, dashed, dotted, and arrow
  styles, with optional labels. These styles are saved and included in JSON,
  SVG/PNG exports, animation previews, and recorded videos.
- Click **Animate** to preview the drawing, pause, replay, and configure
  structure, reveal order, duration, aspect ratio, camera, theme, title cards,
  captions, focus, highlight, and brand text. Export an animated GIF or a
  deterministic WebM/MP4 video. WebM/MP4 can include an optional local audio
  track.
- Eight presentation styles are ready: **Mind map reveal**, **Camera journey**,
  **Timeline sequence**, **Flowchart steps**, **Whiteboard sketch**, **Kinetic
  typography**, **Motion graphics**, and **Cinematic depth**. Timeline switches
  to a rail of branch stops that runs left-to-right in wide and square frames
  and top-to-bottom in vertical frames; kinetic typography replaces the map with
  full-frame, word-by-word topic type; motion graphics adds ambient shapes,
  chapter wipes, and an overshoot entrance; cinematic depth (2.5D) shears the
  map plane with camera motion and staggers deeper cards without changing the
  layout.
- JSON visualization supports up to 500 topics and 16 nested levels; oversized
  or excessively deep files are rejected with an explanation.

## JSON visualization examples

Nested objects become branches, arrays become numbered branches, and scalar
values are included in each topic label for the **Mind map** and **Tree**
visualizations. For example:

```json
{
  "project": {
    "name": "Website launch",
    "owner": "Alex"
  },
  "tasks": ["Design", "Build", "Ship"],
  "published": false
}
```

This becomes a `JSON (object)` root with a `project (object)` branch and its
`name` and `owner` topics, a `tasks (array)` branch with `[0]`, `[1]`, and `[2]`
topics, and a `published: false` topic. Array entries can themselves contain
objects or arrays. Top-level arrays and primitive values are also supported.

Mindful's own JSON exports can be pasted or imported again without conversion.
The **Styled map: product launch** built-in example demonstrates varied topic
shapes, incoming connector styles, labeled parent lines, and separate
cross-topic relationships. Select it in **Paste JSON** to see the complete map.
You can also click **Copy AI prompt** to copy instructions for generating this
native format with an LLM.

The native format supports optional `shape`, `connector`, and
`connectorLabel` fields on each topic, plus a top-level `relationships` array.
For example:

```json
{
  "version": 1,
  "visualization": "mindmap",
  "updatedAt": "2026-10-05T00:00:00.000Z",
  "root": {
    "id": "launch",
    "text": "Product launch",
    "shape": "ellipse",
    "children": [
      {
        "id": "research",
        "text": "User research",
        "shape": "note",
        "connector": "dotted",
        "connectorLabel": "learn",
        "children": []
      },
      {
        "id": "prototype",
        "text": "Prototype",
        "shape": "diamond",
        "connector": "elbow",
        "children": []
      }
    ]
  },
  "relationships": [
    {
      "id": "research-supports-prototype",
      "from": "research",
      "to": "prototype",
      "type": "supports",
      "label": "findings guide design",
      "connector": "arrow",
      "color": "#8d70c7"
    }
  ]
}
```

Supported shape values are `rounded`, `pill`, `ellipse`, `diamond`, and `note`.
Connector values are `curve`, `straight`, `elbow`, `dashed`, `dotted`, and
`arrow`. Relationship types are `related`, `supports`, `depends`, and `blocks`;
their optional connector and color customize the rendered cross-link. All
relationship endpoint IDs must refer to existing, distinct topics.

The main editor implements a two-sided hierarchical mind-map layout. Other
JSON visualization types are also available:

- **Flowchart** turns nested values into process boxes and marks topics with
  decision-like names (for example `decision`, `condition`, or `if`) as diamonds.
- **Timeline** accepts an array of records with a date/time field and a title,
  name, event, label, or task field; entries are sorted chronologically and
  other record fields are retained as child topics.
- **Bar chart** accepts an array of records with a numeric field and a label-like
  field (`label`, `name`, `month`, `category`, `title`, or `date`). Values are
  shown as editable, proportional bars and remain labeled with their values.
- **Org chart** accepts an array with person names and optional `id` plus
  `reportsTo`, `managerId`, `parentId`, or `manager` references.
- **Network** accepts `{ "nodes": [...], "edges": [...] }`, where each edge
  connects known node IDs using `source`/`target` or `from`/`to`. Dashed
  relationship lines are preserved in SVG/PNG exports.

Example data for the specialized visualizations is available in the **Paste
JSON** dialog. These visual types are converted into editable map topics. The
editor currently uses its hierarchical layout for those topics; timeline and
org-chart do not yet use a calibrated timeline axis or dedicated org-chart
layout, and network nodes are arranged hierarchically with extra relationship
edges. Fishbone and matrix layouts remain future work.

Animation presentations are rendered locally from the same map content. The
**Mind map reveal** style is the reference implementation: a chaptered
branch-by-branch reveal with a follow camera that frames the root plus the active
branch, pulls in cross-topic partners that already appeared, then pulls back to
the whole map before the closing card. Partner framing is budgeted: at most
three linked topics, and only while the chapter keeps 55% of its own framing
zoom, so far links wait for the Connections chapter. Partner cards stay at 0.6
emphasis instead of 0.34, keeping one visible endpoint on the connection. Camera
journey follows the reveal across topics; flowchart steps use process shapes;
whiteboard sketch uses a paper treatment and hand-drawn line effect.

**Timeline sequence** lays branches on a rail with a dot per stop and stacks
each stop's descendants beside it. In wide and square frames the rail runs
left to right; in 9:16 it runs top to bottom with cards left-aligned to the
rail, so vertical video does not need rotated text. **Kinetic typography**
reuses the caption beat schedule to show one topic at a time as large centered
type, with a chapter kicker, word-by-word rise, and a branch-colored rule; it
has no map, camera, HUD, or caption pill. Captions fit the frame down to a
44 px floor, break long unspaced strings (URLs, CJK) character by character,
and truncate at four lines with an ellipsis rather than overflow. **Motion
graphics** keeps the selected map layout and adds soft ambient shapes, a
chapter wipe, and an overshoot card entrance. **Cinematic depth** adds a
bounded 2.5D camera tilt (plane shear up to 0.018), depth-staggered entrances
(up to 80 ms), deeper cards that rise further and cast smaller shadows, and
stronger background parallax — with no change to layout, text, or hit areas.
**3D orbit** projects the compiled cards through a slow bounded perspective
camera (yaw ±7°, pitch about 4.5°) and spaces tree layers backwards, so deeper
cards parallax sideways and shrink slightly while every card stays a crisp,
upright billboard; layout, routing, and export timing are unchanged.
Illustrated character scenes and narration-to-word timing are not currently
included.

### Animation pipeline

Preview and export share one path so what you see is what is encoded:

1. **Scene compiler** (`src/animation/scene.ts`) measures every topic, hands
   the measured tree to the structure pipeline (`src/animation/structure/`),
   splits the reveal into chapters, and samples the camera at 120 Hz. The
   structure pipeline analyzes the content, resolves the layout, orders
   branches, places cards, routes tree and relationship edges, and resolves
   labels. Given the same document and options it always produces the same
   scene.
2. **Renderer** (`src/animation/render.ts`) draws the background, grid, edges,
   cards, HUD, captions, and title/closing cards onto a Canvas 2D surface for a
   given time value. The preview calls it every frame; export calls it once per
   encoded frame.
3. **Exporter** (`src/animation/export.ts`) renders 30 fps frames and encodes
   them with WebCodecs through Mediabunny (H.264/AAC for MP4, VP9/Opus for
   WebM), falling back to MediaRecorder when WebCodecs is unavailable. GIF uses
   a fixed palette and 12.5 fps so frame delays land on exact centiseconds.

Export runs off the rendered preview (the preview pauses and the heavy encoder
is loaded on demand), so producing a video does not depend on real-time
playback. Audio stays local: it is decoded, trimmed to the selected duration,
and encoded into the container.

### Layouts and connection clarity

The compiler picks a structure from the video shape, and you can override it in
the studio:

| Video shape | Auto layout | Why |
| --- | --- | --- |
| 16:9 | Wide two-sided | Uses horizontal room; long branch labels read left to right |
| 1:1 | Compact | Stacks depth in columns instead of stretching wide |
| 9:16 | Vertical stack | Stacks branches top to bottom and keeps every card in frame |

The Timeline sequence style hints `timeline`; choosing the Timeline rail in the
Structure menu uses it with any style. Timeline treats "Left to right" reveal
order as stop order; in 9:16 the same stop order reads top to bottom. Kinetic
typography ignores the structure and camera, and those controls are disabled
while it is selected. The camera's smoothing time constant scales with video
duration, so a three-second clip settles on its targets instead of trailing
behind them.

### Presentation style acceptance gates

A style is ready only when it passes all of these:

1. **Every shape** — compiles and renders at 16:9, 1:1, and 9:16 with no
   clipped cards, captions, or title cards.
2. **Deterministic output** — the same document and options produce byte-equal
   scene data for every frame, including stress maps (200+ topics, 120
   relationships).
3. **Layout honesty** — style effects never move cards, text, or edges in a way
   that breaks alignment; depth/shear returns to zero at rest and under a
   static camera.
4. **Export parity** — WebM, MP4, and GIF come from the same scene the preview
   uses, at the same times.
5. **Studio truth** — controls that do not apply are disabled and the hint text
   names the layout or rail direction actually in use.

Layout selection compares both sides of the map. Branch ordering reduces edge
crossings (up to 120 manual relationships), relationships are routed around
card boxes as cubic detours or outside gutters, and every label is placed into
a free slot before the scene is built. The scene also carries a structure
report: crossings, branch balance, longest topic, unresolved link labels,
frame occupancy, and fit scale.

"Focus connections" keeps the active branch bright and dims unrelated cards.
The Connections chapter brings every topic and relationship back, and explains
the relationship line styles with a compact legend.

## Feature plan

| Block | Scope | Status |
| --- | --- | --- |
| 1. Foundation | React/TypeScript/Vite app, typed tree model, automatic layout | Done |
| 2. Editing | Add, rename, delete, collapse, move topics, shortcuts, undo/redo | Done |
| 3. Local-first data | IndexedDB autosave, restore, JSON file/paste import and examples | Done |
| 4. Interchange | JSON, Markdown, SVG, and PNG export | Done |
| 5. Quality baseline | Model tests, strict TypeScript check, production build | Done |
| 6. Topic presentation | Per-topic shapes, saved in map JSON and rendered in SVG/PNG | Done |
| 7. Animation Studio | Map, camera-journey, flowchart, and whiteboard previews; GIF/WebM/conditional MP4 export | Done |
| 8. JSON visual types | Flowchart, chronological timeline outline, proportional bars, org hierarchy, network links | Done |
| 9. Rich topics | Notes, links, icons, attachments, and presentation mode | Planned |
| 10. Optional AI | Validated tree generation from a prompt or document | Planned |
| 11. Structure & clarity | Content-aware layouts (two-sided, compact, vertical), crossing-aware ordering, obstacle-aware connections, label placement, focus emphasis, structure check | Done |
| 12. Presentation styles | Timeline rail (horizontal and portrait), kinetic typography, motion graphics, cinematic depth, style-aware studio controls | Done |
| 13. Camera & content intelligence | Link-aware chapter framing, partner emphasis, camera speed caps | Done |
| 14. 3D orbit | Bounded perspective camera with depth-layered billboards and parallax | Done |

Each later block should reuse the same validated map model and local save/export
pipeline. AI is optional and should produce structured topics, never rendered
map images.

## Create a drawing video

1. Build or import a map and arrange/color/style it the way you want.
2. Select **Animate**, configure the studio, then preview or replay.
3. Choose WebM, MP4, or GIF and export. Video export renders the selected
   duration deterministically rather than recording a live preview.

MP4 is encoded as H.264 with optional AAC audio and WebM as VP9 with optional
Opus audio. If WebCodecs is unavailable, export falls back to MediaRecorder;
unsupported formats produce an explicit error rather than a mislabeled file.
GIF export is silent, sampled at 12.5 fps, and rendered at 960 px wide (540 px
on portrait) to keep local processing and file size reasonable. Audio is
optional and stays in the browser. Static SVG/PNG exports remain available from
the main export menu.
