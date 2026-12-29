import type { Graph, Patch, Snapshot } from "../shared/types";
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
export type Page = {
  graph: Graph;
  photo?: string;
  thumbnail?: string;
  aspect: number;
  source: string;
  warnings?: string[];
};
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
export async function prepare(file: File) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 20 * 1024 * 1024
  )
    throw Error("Choose a JPG, PNG or WebP under 20 MB.");
  const bitmap = await createImageBitmap(file, {
    imageOrientation: "from-image",
  });
  const canvas = document.createElement("canvas");
  const aspect = bitmap.width / bitmap.height;
  const ctx = canvas.getContext("2d")!;
  function draw(max: number) {
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  }
  draw(2048);
  const photo = canvas.toDataURL("image/jpeg", 0.93);
  draw(1024);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (v) => (v ? resolve(v) : reject(Error("Could not prepare photo."))),
      "image/jpeg",
      0.86,
    ),
  );
  const thumbnail = canvas.toDataURL("image/jpeg", 0.86).split(",")[1];
  return { photo, aspect, blob, thumbnail };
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
