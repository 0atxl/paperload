import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import {
  ArrowLeft,
  Eraser,
  Hand,
  Pencil,
  Redo2,
  Sparkles,
  Trash2,
  Undo2,
} from "lucide-react";
import { CanvasStage, fitView } from "./CanvasStage";

type Point = { x: number; y: number };
type Stroke = { tool: "pen" | "eraser"; points: Point[] } | { tool: "clear" };
export type Drawing = { portrait: boolean; strokes: Stroke[] };
const paper = "#fffdf6";

function paint(ctx: CanvasRenderingContext2D, stroke: Stroke, start = 0) {
  if (stroke.tool === "clear") {
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    return;
  }
  const pen = stroke.tool === "pen";
  ctx.strokeStyle = pen ? "#173e86" : paper;
  ctx.lineWidth = pen ? 5 : 48;
  ctx.lineCap = ctx.lineJoin = "round";
  const first = stroke.points[start]!;
  ctx.beginPath();
  ctx.moveTo(first.x, first.y);
  if (stroke.points.length === 1) ctx.lineTo(first.x + 0.01, first.y);
  for (let i = start + 1; i < stroke.points.length; i++) {
    const p = stroke.points[i]!;
    ctx.lineTo(p.x, p.y);
  }
  ctx.stroke();
}

function point(e: PointerEvent<HTMLCanvasElement>) {
  const canvas = e.currentTarget;
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((e.clientX - rect.left) * canvas.width) / rect.width,
    y: ((e.clientY - rect.top) * canvas.height) / rect.height,
  };
}

export function FreeSketch({
  drawing,
  update,
  home,
  read,
}: {
  drawing: Drawing;
  update: (drawing: Drawing) => void;
  home: () => void;
  read: (file: File) => void;
}) {
  const { portrait, strokes } = drawing;
  const width = portrait ? 1100 : 1800;
  const height = portrait ? 1650 : 1000;
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState(fitView);
  const [tool, setTool] = useState<"pen" | "eraser" | "pan">("pen");
  const [redo, setRedo] = useState<Stroke[]>([]);
  const active = useRef<{
    id: number;
    stroke: Exclude<Stroke, { tool: "clear" }>;
  } | null>(null);
  const [hasInk, setHasInk] = useState(false);

  useLayoutEffect(() => {
    const ctx = canvas.current!.getContext("2d", { willReadFrequently: true })!;
    paint(ctx, { tool: "clear" });
    for (const stroke of strokes) paint(ctx, stroke);
    const last = strokes.at(-1);
    // An eraser may have removed the last mark.
    setHasInk(
      last?.tool === "pen" ||
        (last?.tool === "eraser" &&
          ctx
            .getImageData(0, 0, width, height)
            .data.some((value, i) => i % 4 === 0 && value < 200)),
    );
  }, [strokes, width, height]);

  function commit(stroke: Stroke) {
    setRedo([]);
    update({ ...drawing, strokes: [...strokes, stroke] });
  }
  function begin(e: PointerEvent<HTMLCanvasElement>) {
    if (tool === "pan" || !e.isPrimary || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const stroke = { tool, points: [point(e)] };
    active.current = { id: e.pointerId, stroke };
    paint(e.currentTarget.getContext("2d")!, stroke);
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    if (active.current?.id !== e.pointerId) return;
    const { stroke } = active.current;
    stroke.points.push(point(e));
    paint(e.currentTarget.getContext("2d")!, stroke, stroke.points.length - 2);
  }
  function finish(e: PointerEvent<HTMLCanvasElement>) {
    if (active.current?.id !== e.pointerId) return;
    commit(active.current.stroke);
    active.current = null;
  }
  function recognize() {
    const page = canvas.current!;
    page.toBlob((blob) => {
      if (blob && page === canvas.current)
        read(new File([blob], "free-sketch.png", { type: blob.type }));
    }, "image/png");
  }

  return (
    <main className="desk drawing-page">
      <header className="deskTop">
        <button onClick={home} aria-label="Paperload home">
          <ArrowLeft /> Free sketch
        </button>
        <div
          className="panel drawing-tools"
          role="group"
          aria-label="Drawing tools"
        >
          <button
            aria-label="Pen"
            title="Pen"
            aria-pressed={tool === "pen"}
            onClick={() => setTool("pen")}
          >
            <Pencil />
          </button>
          <button
            aria-label="Eraser"
            title="Eraser"
            aria-pressed={tool === "eraser"}
            onClick={() => setTool("eraser")}
          >
            <Eraser />
          </button>
          <button
            aria-label="Pan"
            title="Pan"
            aria-pressed={tool === "pan"}
            onClick={() => setTool("pan")}
          >
            <Hand />
          </button>
          <button
            aria-label="Undo"
            title="Undo"
            disabled={!strokes.length}
            onClick={() => {
              setRedo([...redo, strokes.at(-1)!]);
              update({ ...drawing, strokes: strokes.slice(0, -1) });
            }}
          >
            <Undo2 />
          </button>
          <button
            aria-label="Redo"
            title="Redo"
            disabled={!redo.length}
            onClick={() => {
              update({ ...drawing, strokes: [...strokes, redo.at(-1)!] });
              setRedo(redo.slice(0, -1));
            }}
          >
            <Redo2 />
          </button>
          <button
            aria-label="Clear canvas"
            title="Clear canvas"
            disabled={!hasInk}
            onClick={() => commit({ tool: "clear" })}
          >
            <Trash2 />
          </button>
        </div>
        <button className="primary" disabled={!hasInk} onClick={recognize}>
          <Sparkles /> Read with Gemma 4
        </button>
      </header>
      <CanvasStage
        aspect={width / height}
        frame={frame}
        view={view}
        setView={setView}
      >
        <canvas
          ref={canvas}
          width={width}
          height={height}
          aria-label="Free sketch canvas"
          data-drawing={tool === "pan" ? undefined : tool}
          onPointerDown={begin}
          onPointerMove={move}
          onPointerUp={finish}
          onPointerCancel={finish}
          onLostPointerCapture={finish}
        />
      </CanvasStage>
      <footer>
        <span className="tip">Draw shapes, labels and arrows.</span>
        <small>
          Read with Gemma 4 sends a resized copy to Google. Leave out private
          information.
        </small>
      </footer>
    </main>
  );
}
