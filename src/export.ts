import {
  layoutTree,
  NODE_HEIGHT,
  NODE_WIDTH,
  ROOT_HEIGHT,
  ROOT_WIDTH,
  connectorDashArray,
  createConnectorPath,
  toMarkdown,
  type MindMapDocument,
  type MindMapNode,
} from "./model";

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function wrapText(text: string, maxCharacters: number): string[] {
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

export function createSvg(document: MindMapDocument): string {
  const nodes = layoutTree(document.root);
  const byId = new Map(nodes.map((item) => [item.node.id, item]));
  const bounds = nodes.reduce(
    (box, item) => {
      const width = item.node.id === document.root.id ? ROOT_WIDTH : NODE_WIDTH;
      const height = item.node.id === document.root.id ? ROOT_HEIGHT : NODE_HEIGHT;
      return {
        minX: Math.min(box.minX, item.x - width / 2),
        minY: Math.min(box.minY, item.y - height / 2),
        maxX: Math.max(box.maxX, item.x + width / 2),
        maxY: Math.max(box.maxY, item.y + height / 2),
      };
    },
    { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
  );
  const padding = 72;
  const width = Math.max(500, bounds.maxX - bounds.minX + padding * 2);
  const height = Math.max(320, bounds.maxY - bounds.minY + padding * 2);
  const offsetX = padding - bounds.minX;
  const offsetY = padding - bounds.minY;
  const links = nodes
    .filter((item) => item.parentId)
    .map((item) => {
      const parent = byId.get(item.parentId!);
      if (!parent) return "";
      const direction = item.side;
      const parentWidth =
        parent.node.id === document.root.id ? ROOT_WIDTH : NODE_WIDTH;
      const x1 = parent.x + direction * (parentWidth / 2);
      const x2 = item.x - direction * (NODE_WIDTH / 2);
      const connector = item.node.connector ?? "curve";
      const dash = connectorDashArray(connector);
      const marker =
        connector === "arrow"
          ? ` marker-end="url(#arrow-${item.color.slice(1)})"`
          : "";
      const label = item.node.connectorLabel
        ? `<text class="connection-label" x="${(x1 + x2) / 2 + offsetX}" y="${(parent.y + item.y) / 2 + offsetY - 5}">${escapeXml(item.node.connectorLabel)}</text>`
        : "";
      return `<path d="${createConnectorPath(x1 + offsetX, parent.y + offsetY, x2 + offsetX, item.y + offsetY, connector)}" fill="none" stroke="${item.color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash}"` : ""}${marker}/>${label}`;
    })
    .join("");
  const relationshipMarkup = (document.relationships ?? [])
    .map((relationship) => {
      const from = byId.get(relationship.from);
      const to = byId.get(relationship.to);
      if (!from || !to) return "";
      const connector = relationship.connector ?? "dashed";
      const color = relationship.color ?? from.color;
      const dash = connectorDashArray(connector);
      const marker =
        connector === "arrow"
          ? ` marker-end="url(#arrow-${color.slice(1)})"`
          : "";
      const label = relationship.label
        ? `<text class="connection-label" x="${(from.x + to.x) / 2 + offsetX}" y="${(from.y + to.y) / 2 + offsetY - 7}">${escapeXml(relationship.label)}</text>`
        : "";
      return `<path d="${createConnectorPath(from.x + offsetX, from.y + offsetY, to.x + offsetX, to.y + offsetY, connector)}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash}"` : ""}${marker}/>${label}`;
    })
    .join("");
  const markerColors = new Set([
    ...nodes.filter((item) => item.node.connector === "arrow").map((item) => item.color),
    ...(document.relationships ?? [])
      .filter((relationship) => relationship.connector === "arrow")
      .map((relationship) =>
        relationship.color ??
        byId.get(relationship.from)?.color ??
        "#3976c7",
      ),
  ]);
  const markers = [...markerColors]
    .map(
      (color) =>
        `<marker id="arrow-${color.slice(1)}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="userSpaceOnUse"><path d="M 0 0 L 8 4 L 0 8 z" fill="${color}"/></marker>`,
    )
    .join("");
  const networkLinks =
    document.visualization === "network"
      ? nodes
          .flatMap((item) =>
            (item.node.connectedTo ?? [])
              .filter((targetId) => item.node.id.localeCompare(targetId) < 0)
              .map((targetId) => {
                const target = byId.get(targetId);
                if (!target) return "";
                const controlX = (item.x + target.x) / 2 + offsetX;
                const controlY = (item.y + target.y) / 2 - 26 + offsetY;
                return `<path d="M ${item.x + offsetX} ${item.y + offsetY} Q ${controlX} ${controlY} ${target.x + offsetX} ${target.y + offsetY}" fill="none" stroke="${item.color}" stroke-width="2" stroke-dasharray="6 5" opacity=".72"/>`;
              }),
          )
          .join("")
      : "";
  const topicNodes = nodes
    .map((item) => {
      const isRoot = item.node.id === document.root.id;
      const nodeWidth = isRoot ? ROOT_WIDTH : NODE_WIDTH;
      const nodeHeight = isRoot ? ROOT_HEIGHT : NODE_HEIGHT;
      const x = item.x + offsetX;
      const y = item.y + offsetY;
      const lines = wrapText(item.node.text, isRoot ? 24 : 21);
      const firstBaseline = y - ((lines.length - 1) * 17) / 2 + 5;
      const left = x - nodeWidth / 2;
      const top = y - nodeHeight / 2;
      const shape = item.node.shape ?? "rounded";
      const shapeMarkup =
        shape === "diamond"
          ? `<polygon points="${x},${top} ${left + nodeWidth},${y} ${x},${top + nodeHeight} ${left},${y}" fill="${isRoot ? item.color : "#ffffff"}" stroke="${item.color}" stroke-width="${isRoot ? 0 : 1.5}"/>`
          : shape === "ellipse"
            ? `<ellipse cx="${x}" cy="${y}" rx="${nodeWidth / 2}" ry="${nodeHeight / 2}" fill="${isRoot ? item.color : "#ffffff"}" stroke="${item.color}" stroke-width="${isRoot ? 0 : 1.5}"/>`
            : shape === "note"
              ? `<path d="M ${left + 13} ${top} H ${left + nodeWidth - 19} L ${left + nodeWidth} ${top + 19} V ${top + nodeHeight - 13} Q ${left + nodeWidth} ${top + nodeHeight} ${left + nodeWidth - 13} ${top + nodeHeight} H ${left + 13} Q ${left} ${top + nodeHeight} ${left} ${top + nodeHeight - 13} V ${top + 13} Q ${left} ${top} ${left + 13} ${top} Z M ${left + nodeWidth - 19} ${top} V ${top + 19} H ${left + nodeWidth}" fill="${isRoot ? item.color : "#ffffff"}" stroke="${item.color}" stroke-width="${isRoot ? 0 : 1.5}" stroke-linejoin="round"/>`
              : `<rect x="${left}" y="${top}" width="${nodeWidth}" height="${nodeHeight}" rx="${shape === "pill" ? nodeHeight / 2 : isRoot ? 18 : 13}" fill="${isRoot ? item.color : "#ffffff"}" stroke="${item.color}" stroke-width="${isRoot ? 0 : 1.5}"/>`;
      const text = lines
        .map(
          (line, index) =>
            `<tspan x="${x}" y="${firstBaseline + index * 17}">${escapeXml(line)}</tspan>`,
        )
        .join("");
      const chartBar =
        !isRoot && item.node.chartRatio !== undefined
          ? `<rect class="chart-bar" x="${left + 12}" y="${top + nodeHeight - 13}" width="${(nodeWidth - 24) * item.node.chartRatio}" height="4" rx="2" fill="${item.color}" opacity=".8"/>`
          : "";
      return `<g>${shapeMarkup}<text text-anchor="middle" dominant-baseline="middle" font-family="Inter, ui-sans-serif, system-ui, sans-serif" font-size="${isRoot ? 17 : 14}" font-weight="${isRoot ? 650 : 550}" fill="${isRoot ? "#ffffff" : "#263248"}">${text}</text>${chartBar}</g>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs>${markers}</defs><style>.connection-label{font:600 10px Inter,ui-sans-serif,system-ui,sans-serif;fill:#5d687b;stroke:#f8f9fc;stroke-width:4px;paint-order:stroke;text-anchor:middle}</style><rect width="100%" height="100%" fill="#f8f9fc"/>${links}${networkLinks}${relationshipMarkup}${topicNodes}</svg>`;
}

function download(contents: BlobPart, type: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const anchor = window.document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function exportJson(document: MindMapDocument): void {
  download(
    `${JSON.stringify(document, null, 2)}\n`,
    "application/json",
    "mind-map.json",
  );
}

export function exportMarkdown(root: MindMapNode): void {
  download(toMarkdown(root), "text/markdown;charset=utf-8", "mind-map.md");
}

export function exportSvg(document: MindMapDocument): void {
  download(createSvg(document), "image/svg+xml;charset=utf-8", "mind-map.svg");
}

export async function exportPng(document: MindMapDocument): Promise<void> {
  const svg = createSvg(document);
  const url = URL.createObjectURL(
    new Blob([svg], { type: "image/svg+xml;charset=utf-8" }),
  );
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = window.document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not create an image export canvas.");
    context.drawImage(image, 0, 0);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => {
        if (result) resolve(result);
        else reject(new Error("Could not create the PNG export."));
      }, "image/png");
    });
    download(blob, "image/png", "mind-map.png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function layoutDimensions(): { width: number; height: number } {
  return { width: ROOT_WIDTH + NODE_WIDTH, height: ROOT_HEIGHT + NODE_HEIGHT };
}
