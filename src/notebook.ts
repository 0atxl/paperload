import type {
  Box,
  Command,
  Component,
  Graph,
  Patch,
  Role,
  Rotation,
  Sim,
  Snapshot,
} from "../shared/types";
import { resolveRole } from "../shared/roles";
import {
  cafe,
  exampleGraph,
  pendulum,
  singleAsideGraph,
  singleSeriesGraph,
} from "../shared/demo";

export const subjects = {
  systems: "Systems",
  queues: "Queues",
  pendulum: "Physics",
  sketch: "Free sketch",
};
export const examples = [
  exampleGraph,
  cafe,
  pendulum,
  singleAsideGraph,
  singleSeriesGraph,
];
export const kinds = [
  "client",
  "lb",
  "api",
  "cache",
  "queue",
  "db",
  "external",
  "pivot",
  "bob",
  "object",
] as const;

export const queueRoles: { value: Role; label: string }[] = [
  { value: "crowd", label: "Arriving people" },
  { value: "line", label: "Standing line (waiting)" },
  { value: "waiting", label: "Waiting area / bench" },
  { value: "desk", label: "Service desk" },
  { value: "checkout", label: "Checkout / till" },
  { value: "balancer", label: "Host / dispatcher" },
];

export const emptySnapshot: Snapshot = {
  tick: 0,
  inputRps: 0,
  completedRps: 0,
  droppedRps: 0,
  nodes: {},
  edgeRps: [],
};
export const num = (v: number) => String(Math.round(v * 10) / 10);
export const label = (p: Patch, g: Graph) =>
  (p.action === "revive_node" ? "Restore " : p.factor + "× capacity · ") +
  (g.nodes.find((n) => n.id === p.target)?.label ?? "");

export const DEFAULT_PENDULUM_LENGTH = 1.2;
export const DEFAULT_PENDULUM_AMPLITUDE = 0.4;

export type RecognitionMeta = {
  model: string;
  elapsedMs: number;
  nodes: number;
  edges: number;
  domain: Graph["domain"];
};

export type InitialRunState = {
  sim?: Sim;
  load?: number;
  recent?: Command[];
  pendulumLength?: number;
  pendulumAmplitude?: number;
  pendulumGravity?: number;
};

export type Page = {
  graph: Graph;
  /** Displayed (possibly rotated) data URL for the canvas. */
  photo?: string;
  /** EXIF-normalized original photo kept locally so manual rotations never lose quality. */
  basePhoto?: string;
  /** Cumulative clockwise rotation applied relative to basePhoto. */
  rotation?: Rotation;
  /** Compact upright JPEG base64 sent with follow-up questions. */
  thumbnail?: string;
  aspect: number;
  source: string;
  warnings?: string[];
  autoRotated?: boolean;
  /** Real model metadata from live photo recognition or Re-read; omitted for built-in examples. */
  recognition?: RecognitionMeta;
  /** Carried-over scenario state when opening an active landing experiment. */
  initialRun?: InitialRunState;
};

export function formatModelAttribution(model: string): string {
  const trimmed = model.trim();
  if (!trimmed) return "Gemma 4";
  if (/^gemma-4-31b/i.test(trimmed)) return "Gemma 4 (31B)";
  if (/^gemma-4-26b/i.test(trimmed)) return "Gemma 4 (26B)";
  if (/^gemma-4$/i.test(trimmed)) return "Gemma 4";
  if (/^gemma-4-/i.test(trimmed))
    return `Gemma 4 (${trimmed.replace(/^gemma-4-/i, "")})`;
  return trimmed;
}

function pluralCount(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function domainCountNouns(domain: Graph["domain"]) {
  if (domain === "queues") {
    return {
      node: ["stage", "stages"],
      edge: ["connection", "connections"],
    } as const;
  }
  if (domain === "pendulum") {
    return {
      node: ["part", "parts"],
      edge: ["connection", "connections"],
    } as const;
  }
  if (domain === "sketch") {
    return {
      node: ["object", "objects"],
      edge: ["connection", "connections"],
    } as const;
  }
  return {
    node: ["component", "components"],
    edge: ["connection", "connections"],
  } as const;
}

export function formatRecognitionSummary(
  meta: RecognitionMeta,
  current?: Graph,
  edited = false,
): string {
  const model = formatModelAttribution(meta.model);
  const nouns = domainCountNouns(meta.domain);
  const origNodes = pluralCount(meta.nodes, nouns.node[0], nouns.node[1]);
  const origEdges = pluralCount(meta.edges, nouns.edge[0], nouns.edge[1]);
  const sec = (Math.max(0, meta.elapsedMs) / 1000).toFixed(1);
  if (!edited || !current) {
    return `${model} found ${origNodes} and ${origEdges} · ${sec}s`;
  }
  const countsChanged =
    current.nodes.length !== meta.nodes ||
    current.edges.length !== meta.edges ||
    current.domain !== meta.domain;
  if (!countsChanged) {
    return `${model} originally found ${origNodes} and ${origEdges} · ${sec}s · edited`;
  }
  const curNouns = domainCountNouns(current.domain);
  const curNodes = pluralCount(
    current.nodes.length,
    curNouns.node[0],
    curNouns.node[1],
  );
  const curEdges = pluralCount(
    current.edges.length,
    curNouns.edge[0],
    curNouns.edge[1],
  );
  return `${model} originally found ${origNodes} and ${origEdges} · ${sec}s · edited (${curNodes}, ${curEdges})`;
}

export type GemmaCreatureState = "thinking" | "recovered" | "partial" | "idle";

const activeGemmaThinking = new Set<symbol>();
let activeGemmaReaction: {
  state: "recovered" | "partial";
  token: symbol;
  timer?: ReturnType<typeof setTimeout>;
} | null = null;
let lastDispatchedGemmaState: GemmaCreatureState = "idle";

function syncGemmaCreatureState() {
  const next: GemmaCreatureState =
    activeGemmaThinking.size > 0
      ? "thinking"
      : (activeGemmaReaction?.state ?? "idle");
  if (next === lastDispatchedGemmaState) return;
  lastDispatchedGemmaState = next;
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("paperload:gemma-state", { detail: { state: next } }),
    );
  }
}

export function getGemmaCreatureState(): GemmaCreatureState {
  return lastDispatchedGemmaState;
}

export function beginGemmaThinking(): () => void {
  if (activeGemmaReaction) {
    clearTimeout(activeGemmaReaction.timer);
    activeGemmaReaction = null;
  }
  const token = Symbol("gemma-thinking");
  activeGemmaThinking.add(token);
  syncGemmaCreatureState();
  return () => {
    if (!activeGemmaThinking.delete(token)) return;
    syncGemmaCreatureState();
  };
}

export function triggerGemmaOutcome(
  state: "recovered" | "partial",
  durationMs = 5000,
): () => void {
  if (activeGemmaThinking.size > 0) return () => {};
  if (activeGemmaReaction) {
    clearTimeout(activeGemmaReaction.timer);
    activeGemmaReaction = null;
  }
  const token = Symbol("gemma-reaction");
  const timer = setTimeout(() => {
    if (activeGemmaReaction?.token !== token) return;
    activeGemmaReaction = null;
    syncGemmaCreatureState();
  }, durationMs);
  activeGemmaReaction = { state, token, timer };
  syncGemmaCreatureState();
  return () => {
    if (activeGemmaReaction?.token !== token) return;
    clearTimeout(activeGemmaReaction.timer);
    activeGemmaReaction = null;
    syncGemmaCreatureState();
  };
}

export function clearGemmaReaction() {
  if (!activeGemmaReaction) return;
  clearTimeout(activeGemmaReaction.timer);
  activeGemmaReaction = null;
  syncGemmaCreatureState();
}

export function normalizeRotation(deg: number): Rotation {
  const r = ((deg % 360) + 360) % 360;
  if (r === 90 || r === 180 || r === 270) return r;
  return 0;
}

/** Rotate a normalized [0..1000] bounding box clockwise by 0, 90, 180 or 270 degrees. */
export function rotateBox(box: Box, deg: Rotation): Box {
  const clamp = (v: number) => Math.max(0, Math.min(1000, Math.round(v * 100) / 100));
  if (deg === 90) {
    return {
      x: clamp(1000 - box.y - box.h),
      y: clamp(box.x),
      w: clamp(box.h),
      h: clamp(box.w),
    };
  }
  if (deg === 180) {
    return {
      x: clamp(1000 - box.x - box.w),
      y: clamp(1000 - box.y - box.h),
      w: clamp(box.w),
      h: clamp(box.h),
    };
  }
  if (deg === 270) {
    return {
      x: clamp(box.y),
      y: clamp(1000 - box.x - box.w),
      w: clamp(box.h),
      h: clamp(box.w),
    };
  }
  return { ...box };
}

export function rotateGraph(graph: Graph, deg: Rotation): Graph {
  if (deg === 0) return graph;
  return {
    ...graph,
    nodes: graph.nodes.map((n) => ({ ...n, box: rotateBox(n.box, deg) })),
  };
}

export function visualRole(node: Component, domain: Graph["domain"]): Role {
  return resolveRole(node, domain);
}

export function example(graph: Graph): Page {
  if (
    window.matchMedia("(max-width:720px) and (orientation:portrait)").matches &&
    graph.domain !== "pendulum"
  ) {
    const nodes = graph.nodes.map((n) => {
      const { x, y, w, h } = n.box;
      return {
        ...n,
        box: { x: y + h / 2 - 132, y: x + w / 2 - 50, w: 264, h: 100 },
      };
    });
    return { graph: { ...graph, nodes }, aspect: 0.69, source: "Example" };
  }
  return {
    graph,
    aspect: graph.domain === "pendulum" ? 1.55 : 2.38,
    source: "Example",
  };
}

function drawRotatedToCanvas(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  deg: Rotation,
  maxEdge: number,
) {
  const swapped = deg === 90 || deg === 270;
  const outW = swapped ? srcH : srcW;
  const outH = swapped ? srcW : srcH;
  const scale = Math.min(1, maxEdge / Math.max(outW, outH));
  const w = Math.max(1, Math.round(outW * scale));
  const h = Math.max(1, Math.round(outH * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate((deg * Math.PI) / 180);
  const drawW = swapped ? h : w;
  const drawH = swapped ? w : h;
  ctx.drawImage(source, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
  return { canvas, aspect: w / h };
}

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(Error("Could not load photo."));
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (v) => (v ? resolve(v) : reject(Error("Could not prepare photo."))),
      "image/jpeg",
      quality,
    ),
  );
}

/**
 * Render an EXIF-normalized local photo at a cumulative clockwise rotation.
 * Produces display JPEG (up to 2048px), extraction JPEG blob (up to 1024px),
 * and compact follow-up thumbnail base64 (up to 640px) with consistent orientation.
 */
export async function renderRotated(basePhoto: string, deg: Rotation) {
  const img = await loadImage(basePhoto);
  const { canvas: full, aspect } = drawRotatedToCanvas(
    img,
    img.naturalWidth,
    img.naturalHeight,
    deg,
    2048,
  );
  const photo = full.toDataURL("image/jpeg", 0.93);
  const { canvas: extractCanvas } = drawRotatedToCanvas(
    img,
    img.naturalWidth,
    img.naturalHeight,
    deg,
    1024,
  );
  const blob = await canvasToBlob(extractCanvas, 0.86);
  const { canvas: thumbCanvas } = drawRotatedToCanvas(
    img,
    img.naturalWidth,
    img.naturalHeight,
    deg,
    640,
  );
  const thumbnail = thumbCanvas.toDataURL("image/jpeg", 0.78).split(",")[1];
  return { photo, aspect, blob, thumbnail };
}

export async function prepare(file: File) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 20 * 1024 * 1024
  )
    throw Error("Choose a JPG, PNG or WebP under 20 MB.");
  // Normalize EXIF orientation exactly once.
  const bitmap = await createImageBitmap(file, {
    imageOrientation: "from-image",
  });
  try {
    const { canvas: full, aspect } = drawRotatedToCanvas(
      bitmap,
      bitmap.width,
      bitmap.height,
      0,
      2048,
    );
    const photo = full.toDataURL("image/jpeg", 0.93);
    const { canvas: extractCanvas } = drawRotatedToCanvas(
      bitmap,
      bitmap.width,
      bitmap.height,
      0,
      1024,
    );
    const blob = await canvasToBlob(extractCanvas, 0.86);
    const { canvas: thumbCanvas } = drawRotatedToCanvas(
      bitmap,
      bitmap.width,
      bitmap.height,
      0,
      640,
    );
    const thumbnail = thumbCanvas.toDataURL("image/jpeg", 0.78).split(",")[1];
    return { photo, basePhoto: photo, aspect, blob, thumbnail };
  } finally {
    bitmap.close();
  }
}

export function exportGraph(graph: Graph) {
  const a = document.createElement("a");
  a.download = "paperload.json";
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(graph, null, 2)], { type: "application/json" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
