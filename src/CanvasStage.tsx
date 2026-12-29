import {
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react";
import { Minus, Plus, Scan } from "lucide-react";

export const fitView = { x: 0, y: 0, zoom: 1 };
type View = typeof fitView;
type Point = { x: number; y: number };
const clamp = (v: number, range: number) =>
  Math.max(-range, Math.min(v, range));

// Keep part of the page within reach, even when a side panel changes the viewport.
function constrain(view: View, stage: HTMLElement, frame: HTMLElement) {
  const x = clamp(
    view.x,
    (stage.clientWidth + frame.offsetWidth * view.zoom) * 0.4,
  );
  const y = clamp(
    view.y,
    (stage.clientHeight + frame.offsetHeight * view.zoom) * 0.4,
  );
  return x === view.x && y === view.y ? view : { ...view, x, y };
}

function gesture(points: Map<number, Point>) {
  const [a, b] = points.values();
  if (!b) return { ...a!, distance: 1 };
  return {
    x: (a!.x + b.x) / 2,
    y: (a!.y + b.y) / 2,
    distance: Math.max(1, Math.hypot(a!.x - b.x, a!.y - b.y)),
  };
}

export function CanvasStage({
  aspect,
  frame,
  view,
  setView,
  children,
}: {
  aspect: number;
  frame: RefObject<HTMLDivElement | null>;
  view: View;
  setView: Dispatch<SetStateAction<View>>;
  children: ReactNode;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const points = useRef(new Map<number, Point>());
  const [panning, setPanning] = useState(false);

  // Anchor the same spot on the drawing under the pointer or pinch midpoint.
  function transform(factor: number, from?: Point, to = from) {
    const el = stage.current!,
      page = frame.current!;
    const rect = el.getBoundingClientRect();
    const ax = from
      ? from.x - rect.left - page.offsetLeft - page.offsetWidth / 2
      : 0;
    const ay = from
      ? from.y - rect.top - page.offsetTop - page.offsetHeight / 2
      : 0;
    const dx = from && to ? to.x - from.x : 0;
    const dy = from && to ? to.y - from.y : 0;
    setView((old) => {
      const zoom = Math.max(0.5, Math.min(4, old.zoom * factor));
      const ratio = zoom / old.zoom;
      return constrain(
        {
          zoom,
          x: ax + (old.x - ax) * ratio + dx,
          y: ay + (old.y - ay) * ratio + dy,
        },
        el,
        page,
      );
    });
  }

  useLayoutEffect(() => {
    const el = stage.current!,
      page = frame.current!;
    const wheel = (e: WheelEvent) => {
      if (!e.deltaY) return;
      e.preventDefault();
      const delta =
        e.deltaY *
        (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1);
      transform(Math.exp(-clamp(delta, 240) * 0.002), {
        x: e.clientX,
        y: e.clientY,
      });
    };
    const resize = new ResizeObserver(() =>
      setView((v) => constrain(v, el, page)),
    );
    resize.observe(el);
    resize.observe(page);
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      resize.disconnect();
      el.removeEventListener("wheel", wheel);
    };
  }, [frame, setView]);

  function start(e: PointerEvent<HTMLDivElement>) {
    const target = e.target as Element;
    if (target.closest(".canvas-tools") || points.current.size >= 2) return;
    if (e.button !== 1 && (e.button !== 0 || target.closest('[role="button"], [data-drawing]')))
      return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    points.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setPanning(true);
  }

  function move(e: PointerEvent<HTMLDivElement>) {
    const active = points.current;
    if (!active.has(e.pointerId)) return;
    const before = gesture(active);
    active.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const after = gesture(active);
    transform(after.distance / before.distance, before, after);
  }

  function end(e: PointerEvent<HTMLDivElement>) {
    if (points.current.delete(e.pointerId) && !points.current.size)
      setPanning(false);
  }

  return (
    <div
      className={"stage" + (panning ? " panning" : "")}
      ref={stage}
      onPointerDownCapture={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      <div
        ref={frame}
        className="frame"
        style={{
          aspectRatio: aspect,
          width: "min(100%, " + aspect * 100 + "cqh)",
          translate: `${view.x}px ${view.y}px`,
          scale: view.zoom,
        }}
      >
        {children}
      </div>
      <div className="panel canvas-tools" role="group" aria-label="Canvas view">
        <button
          aria-label="Zoom out"
          title="Zoom out"
          disabled={view.zoom <= 0.5}
          onClick={() => transform(0.8)}
        >
          <Minus />
        </button>
        <button
          aria-label="Fit to canvas"
          title="Fit to canvas · Drag the background to pan"
          onClick={() => setView(fitView)}
        >
          <Scan />
          {Math.round(view.zoom * 100)}%
        </button>
        <button
          aria-label="Zoom in"
          title="Zoom in"
          disabled={view.zoom >= 4}
          onClick={() => transform(1.25)}
        >
          <Plus />
        </button>
      </div>
    </div>
  );
}
