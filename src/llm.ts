/**
 * LLM integration via Ollama local API.
 * Generates mind map JSON using qwen2.5-coder (or any available model).
 *
 * Design principles:
 * - Never mutates the existing map unless we have valid, parseable JSON.
 * - All validation happens here before returning to the caller.
 * - Streaming provides live preview without blocking the UI.
 */

const OLLAMA_BASE_URL = "http://localhost:11434";

export const DEFAULT_OLLAMA_MODEL = "qwen2.5-coder";

// Prompt engineered to minimise prose wrapping. The model is told the exact
// schema, shown a minimal example inline, and explicitly forbidden from adding
// any text outside the JSON object.
const SYSTEM_PROMPT = `You are a JSON generator. Output ONLY a single valid JSON object — no markdown, no code fences, no explanation, no text before or after.

The JSON must match this exact schema:
{
  "version": 1,
  "visualization": "mindmap",
  "updatedAt": "2026-01-01T00:00:00.000Z",
  "root": {
    "id": "root",
    "text": "Central Topic",
    "shape": "ellipse",
    "children": [
      {
        "id": "t1",
        "text": "Branch One",
        "shape": "pill",
        "connector": "curve",
        "connectorLabel": "optional short label",
        "children": [
          { "id": "t1a", "text": "Leaf", "shape": "rounded", "connector": "dashed", "children": [] }
        ]
      }
    ]
  },
  "relationships": [
    { "id": "r1", "from": "t1a", "to": "root", "type": "supports", "label": "why", "connector": "arrow", "color": "#8d70c7" }
  ]
}

Rules:
- Every node must have a unique string id, a text field, and a children array.
- Use 4+ different shapes across the map: rounded, pill, ellipse, diamond, note
- Use 4+ different connectors: curve, straight, elbow, dashed, dotted, arrow
- 8–16 topics total, varied depth (2–3 levels under root)
- 2–4 meaningful cross-topic relationships in the relationships array
- Relationship "from" and "to" must reference existing topic ids

Start your response with { and end with }. Nothing else.`;

export type OllamaModel = { name: string; modified_at: string; size: number };

export async function listOllamaModels(): Promise<OllamaModel[]> {
  try {
    const res = await fetch(`${OLLAMA_BASE_URL}/api/tags`, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return [];
    const data = (await res.json()) as { models?: OllamaModel[] };
    return data.models ?? [];
  } catch { return []; }
}

export async function isOllamaAvailable(): Promise<boolean> {
  try {
    const res = await fetch(`${OLLAMA_BASE_URL}/api/tags`, { signal: AbortSignal.timeout(2500) });
    return res.ok;
  } catch { return false; }
}

/**
 * Extract the first complete JSON object from a string that may contain
 * surrounding prose or markdown fences.
 */
function extractJson(raw: string): string {
  // Strip markdown code fences
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced?.[1]) return fenced[1].trim();

  // Find outermost { ... } balanced pair
  let depth = 0, start = -1;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (raw[i] === "}") {
      depth--;
      if (depth === 0 && start !== -1) {
        return raw.slice(start, i + 1);
      }
    }
  }
  return raw.trim();
}

/**
 * Validate that the extracted JSON is parseable and has the minimum required
 * structure (version, root.text, root.children). Returns the parsed object
 * or throws a descriptive error.
 */
function validateShape(json: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (err) {
    throw new Error(`The model returned malformed JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error("The model did not return a JSON object.");
  }
  const obj = parsed as Record<string, unknown>;
  if (obj["version"] !== 1) {
    // Allow missing version — we'll inject it
    obj["version"] = 1;
  }
  if (typeof obj["root"] !== "object" || obj["root"] === null) {
    throw new Error('The generated JSON is missing a "root" node.');
  }
  const root = obj["root"] as Record<string, unknown>;
  if (typeof root["text"] !== "string" || !root["text"]) {
    throw new Error('The generated root node is missing a "text" field.');
  }
  if (!Array.isArray(root["children"])) {
    root["children"] = [];
  }
  // Inject missing updatedAt
  if (!obj["updatedAt"]) obj["updatedAt"] = new Date().toISOString();
  // Ensure relationships is an array if present
  if (obj["relationships"] !== undefined && !Array.isArray(obj["relationships"])) {
    delete obj["relationships"];
  }
  return obj;
}

/**
 * Generate a mind map JSON document for the given topic using Ollama.
 * Streams tokens and calls onToken with the accumulated text for live preview.
 * Returns the validated JSON string — ready to pass to importJsonDocument.
 * Throws a descriptive Error if anything goes wrong, never returns bad JSON.
 */
export async function generateMapJson(
  topic: string,
  model = DEFAULT_OLLAMA_MODEL,
  onToken?: (partial: string) => void,
): Promise<string> {
  const res = await fetch(`${OLLAMA_BASE_URL}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      system: SYSTEM_PROMPT,
      prompt: `Generate a detailed mind map JSON document about: "${topic}"`,
      stream: true,
      options: { temperature: 0.65, top_p: 0.92, num_predict: 4096 },
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    if (res.status === 404) {
      throw new Error(
        `Model "${model}" is not installed. Run: ollama pull ${model}`,
      );
    }
    throw new Error(`Ollama error ${res.status}: ${text || res.statusText}`);
  }
  if (!res.body) throw new Error("Ollama returned no response body.");

  const reader  = res.body.getReader();
  const decoder = new TextDecoder();
  let accumulated = "";

  // Stream loop
  outer: while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });
    for (const line of chunk.split("\n")) {
      if (!line.trim()) continue;
      try {
        const msg = JSON.parse(line) as { response?: string; done?: boolean; error?: string };
        if (msg.error) throw new Error(`Ollama: ${msg.error}`);
        if (msg.response) {
          accumulated += msg.response;
          onToken?.(accumulated);
        }
        if (msg.done) break outer;
      } catch (e) {
        // If the parse failure is our own re-throw, propagate it
        if (e instanceof Error && e.message.startsWith("Ollama:")) throw e;
        // Otherwise it's an incomplete NDJSON line — skip
      }
    }
  }

  if (!accumulated.trim()) {
    throw new Error("The model returned an empty response. Try again.");
  }

  const jsonText = extractJson(accumulated);

  // Validate structure — throws with a clear message on bad output
  const validated = validateShape(jsonText);

  return JSON.stringify(validated);
}
