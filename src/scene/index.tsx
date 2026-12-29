import {
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type KeyboardEvent,
} from "react";
import type { Graph, Box, Snapshot, Component } from "../../shared/types";
import { arrow, bound, center, project, type Point } from "./ink";
import { NodeInk, Letter, blue, red } from "./marks";
import "./scene.css";

export type SceneProps = {
  graph: Graph;
  snapshot?: Snapshot;
  paused: boolean;
  selected?: string;
  onNode: (id: string) => void;
  onMove?: (id: string, box: Box) => void;
  onEdge?: (index: number) => void;
  photo?: string;
  aspect: number;
  connecting?: string;
  angle?: number;
};

function activate(event: KeyboardEvent, action: () => void) {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) action();
  }
}

function FlowArrow({
  start,
  end,
  rate,
  input,
  bypass,
  label,
  unit,
  activateEdge,
  countLimit,
}: {
  start: Box;
  end: Box;
  rate?: number;
  input?: number;
  bypass: boolean;
  label: string;
  unit: string;
  activateEdge?: () => void;
  countLimit: number;
}) {
  const { main, echo, mid, t, rotate, span } = arrow(start, end, bypass);
  const large = start.w >= 220 && end.w >= 220;
  const color = bypass ? red : blue;
  const flowing = rate !== undefined && rate > 0.00001;
  const ratio = Math.min(1, (rate || 0) / (input || 1));
  const sampleCount = flowing
    ? Math.min(countLimit, 1 + Math.floor((span * ratio) / 82))
    : 0;
  const duration = Math.max(0.8, span / 100) / (0.55 + ratio * 0.6);
  return (
    <g
      className="pl-route"
      role={activateEdge ? "button" : undefined}
      tabIndex={activateEdge ? 0 : undefined}
      aria-label={label}
      onClick={
        activateEdge &&
        ((e) => {
          e.stopPropagation();
          activateEdge();
        })
      }
      onKeyDown={activateEdge && ((e) => activate(e, activateEdge))}
    >
      <title>{label}</title>
      <path
        className="pl-route-hit"
        stroke="transparent"
        strokeWidth="22"
        fill="none"
        d={main}
      />
      <g
        pointerEvents="none"
        stroke={color}
        strokeWidth="2.1"
        fill="none"
        opacity={rate === undefined || flowing ? 1 : 0.32}
      >
        <path
          className={bypass ? undefined : "pl-trace"}
          strokeDasharray={bypass ? "6 6" : undefined}
          d={main}
          pathLength={bypass ? undefined : 1}
        />
        {!bypass && (
          <path
            className="pl-trace"
            d={echo}
            pathLength="1"
            strokeWidth="1"
            opacity=".64"
          />
        )}
        <path
          d="M-10 -5 Q-6 -2 0 0 Q-5 2 -10 5"
          transform={`translate(${t.x} ${t.y}) rotate(${rotate})`}
        />
      </g>
      {flowing && (
        <g pointerEvents="none">
          {Array.from({ length: sampleCount }, (_, i) => (
            <g className="pl-mail" key={i}>
              <Letter
                color={color}
                size={Math.min(large ? 1.65 : 1.05, span / 35)}
              />
              <animateMotion
                path={main}
                dur={`${duration}s`}
                repeatCount="indefinite"
                begin={`-${(duration * (i + 0.38)) / sampleCount}s`}
              />
            </g>
          ))}
          {span > 43 && (
            <text
              className="pl-halo"
              x={mid.x + (large ? 58 : 0)}
              y={mid.y - (large ? 5 : 15)}
              fill={color}
              textAnchor="middle"
              fontSize={large ? 24 : 14}
            >
              {Number(rate.toFixed(1))}
              {unit}
            </text>
          )}
        </g>
      )}
    </g>
  );
}

function PendulumInk({
  rect,
  pivot,
  label,
}: {
  rect: Box;
  pivot: boolean;
  label: string;
}) {
  const r = Math.min(rect.w, rect.h) * 0.48;
  return (
    <>
      <rect
        className="pl-focus"
        x={-rect.w / 2}
        y={-rect.h / 2}
        width={rect.w}
        height={rect.h}
        rx={6}
        stroke="transparent"
        fill="transparent"
      />
      {pivot ? (
        <g stroke={blue} strokeWidth="2">
          <path d="M-49 -1 Q-4 1 49 -1" fill="none" />
          {Array.from({ length: 12 }, (_, i) => (
            <path key={i} d={`M${-48 + i * 8} -2 l6 -6`} strokeWidth="1.3" />
          ))}
          <circle r="5" fill="#fff9eb" />
        </g>
      ) : (
        <g stroke={blue} strokeWidth="2">
          <circle r={r} fill="#f1f3ff" />
          <ellipse rx={r + 1.3} ry={r - 0.62} fill="none" strokeWidth="1" />
          <g transform={`scale(${r / 29})`} fill={blue}>
            <circle cx="-9" cy="-3" r="1.2" />
            <circle cx="9" cy="-3" r="1.2" />
            <path d="M-4 4 Q0 10 4 4" fill="none" />
          </g>
        </g>
      )}
      <text
        className="pl-halo"
        x={pivot ? 59 : r + 12}
        y="6"
        fontSize="16"
        fill={blue}
      >
        {label}
      </text>
    </>
  );
}

type Drag = { id: string; x: number; y: number; box: Box; moved: boolean };
function shift(box: Box, dx: number, dy: number): Box {
  return {
    ...box,
    x: bound(box.x + dx, 1000 - box.w),
    y: bound(box.y + dy, 1000 - box.h),
  };
}

export function Scene({
  graph,
  snapshot,
  paused,
  selected,
  onNode,
  onMove,
  onEdge,
  photo,
  aspect,
  connecting,
  angle,
}: SceneProps) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<{ id: string; box: Box }>();
  const [pointer, setPointer] = useState<Point>();
  const suppressClick = useRef(false);
  const unit = graph.domain === "queues" ? "/min" : "/s";
  const moving = !!snapshot || angle !== undefined;
  const height = 1000 / aspect;
  const layout = new Map(
    graph.nodes.map((node) => [
      node.id,
      project(preview?.id === node.id ? preview.box : node.box, aspect),
    ]),
  );

  // Native SVG handles envelope interpolation. No simulation ticks are driven here.
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => {
      if (paused || motion.matches) svg.current?.pauseAnimations();
      else svg.current?.unpauseAnimations();
    };
    apply();
    motion.addEventListener("change", apply);
    return () => motion.removeEventListener("change", apply);
  }, [paused]);

  const pivot = graph.nodes.find((n) => n.kind === "pivot");
  const bob = graph.nodes.find((n) => n.kind === "bob");
  const p = pivot && center(layout.get(pivot.id)!);
  const b = bob && layout.get(bob.id);
  const pendulum = graph.domain === "pendulum" && p && b && bob;
  const radius = p && b ? Math.hypot(center(b).x - p.x, center(b).y - p.y) : 0;
  if (pendulum && angle !== undefined) {
    b.x = p.x + radius * Math.sin(angle) - b.w / 2;
    b.y = p.y + radius * Math.cos(angle) - b.h / 2;
  }
  const connectStart = connecting && layout.get(connecting);

  function begin(e: PointerEvent<SVGGElement>, node: Component) {
    suppressClick.current = false;
    if (!onMove || connecting || !e.isPrimary || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      id: node.id,
      x: e.clientX,
      y: e.clientY,
      box: node.box,
      moved: false,
    };
  }

  function move(e: PointerEvent<SVGSVGElement>) {
    const bounds = e.currentTarget.getBoundingClientRect();
    if (connecting)
      setPointer({
        x: ((e.clientX - bounds.left) * 1000) / bounds.width,
        y: ((e.clientY - bounds.top) * height) / bounds.height,
      });
    const origin = drag.current;
    if (!origin || !e.isPrimary) return;
    const dx = e.clientX - origin.x,
      dy = e.clientY - origin.y;
    if (Math.hypot(dx, dy) <= 4 && !origin.moved) return;
    origin.moved = true;
    setPreview({
      id: origin.id,
      box: shift(
        origin.box,
        (dx * 1000) / bounds.width,
        (dy * 1000) / bounds.height,
      ),
    });
  }

  function finish(commit: boolean) {
    if (!drag.current) return;
    suppressClick.current = drag.current.moved;
    if (commit && preview) onMove?.(preview.id, preview.box);
    drag.current = null;
    setPreview(undefined);
  }

  function key(e: KeyboardEvent, node: Component) {
    activate(e, () => onNode(node.id));
    if (!onMove || connecting || !e.key.startsWith("Arrow")) return;
    e.preventDefault();
    e.stopPropagation();
    const delta = e.shiftKey ? 20 : 5;
    onMove(
      node.id,
      shift(
        node.box,
        e.key === "ArrowLeft" ? -delta : e.key === "ArrowRight" ? delta : 0,
        e.key === "ArrowUp" ? -delta : e.key === "ArrowDown" ? delta : 0,
      ),
    );
  }

  return (
    <svg
      ref={svg}
      width="100%"
      height="100%"
      viewBox={`0 0 1000 ${height}`}
      className={`pl-ink${moving ? " pl-awake" : ""}${paused ? " pl-still" : ""}`}
      aria-label={graph.title}
      role="group"
      onPointerMove={move}
      onPointerLeave={() => setPointer(undefined)}
      onPointerUp={() => finish(true)}
      onPointerCancel={() => finish(false)}
      strokeLinecap="round"
      strokeLinejoin="round"
      preserveAspectRatio="none"
    >
      {photo && (
        <image
          href={photo}
          opacity=".66"
          width="1000"
          height={height}
          preserveAspectRatio="none"
          pointerEvents="none"
        />
      )}
      {pendulum && angle !== undefined ? (
        <g fill="none" stroke={blue} pointerEvents="none">
          <path
            d={`M${p.x} ${p.y} v${radius}`}
            opacity=".48"
            strokeDasharray="5 6"
          />
          <path
            d={`M${p.x} ${p.y} L${center(b).x} ${center(b).y}`}
            strokeWidth="2.1"
          />
          <path
            opacity=".38"
            strokeDasharray="3 6"
            d={`M${p.x - radius * 0.8} ${p.y + radius * 0.6} a${radius} ${radius} 0 0 0 ${radius * 1.6} 0`}
          />
        </g>
      ) : (
        graph.edges.map(({ from, to }, i) => {
          const start = layout.get(from),
            end = layout.get(to);
          if (!start || !end) return null;
          const a = graph.nodes.find((n) => n.id === from)!,
            b = graph.nodes.find((n) => n.id === to)!;
          const bypass =
            b.kind === "db" &&
            !!snapshot &&
            graph.nodes.some(
              (n) =>
                n.kind === "cache" &&
                n.bypassOnFailure !== false &&
                snapshot.nodes[n.id]?.offline &&
                (n.id === from ||
                  graph.edges.some((e) => e.from === from && e.to === n.id)),
            );
          const rate = snapshot?.edgeRps[i];
          return (
            <FlowArrow
              key={i}
              start={start}
              end={end}
              input={snapshot?.inputRps}
              bypass={bypass}
              unit={unit}
              rate={rate}
              countLimit={Math.max(
                1,
                Math.min(4, Math.floor(100 / graph.edges.length)),
              )}
              label={`${a.label} → ${b.label}${rate !== undefined ? " · " + Number(rate.toFixed(1)) + unit : ""}`}
              activateEdge={onEdge && (() => onEdge(i))}
            />
          );
        })
      )}
      {connectStart && pointer && (
        <line
          x1={center(connectStart).x}
          y1={center(connectStart).y}
          x2={pointer.x}
          y2={pointer.y}
          stroke={blue}
          strokeDasharray="4 5"
          strokeWidth="2"
          pointerEvents="none"
        />
      )}
      {graph.nodes.map((node, i) => {
        const rect = layout.get(node.id)!;
        const position = center(rect);
        const stats = snapshot?.nodes[node.id];
        const focused =
          selected === node.id ||
          connecting === node.id ||
          preview?.id === node.id;
        return (
          <g
            key={node.id}
            className="pl-node"
            role="button"
            tabIndex={0}
            aria-label={node.label}
            aria-pressed={focused}
            data-node={node.id}
            transform={`translate(${position.x} ${position.y})`}
            onPointerDown={(e) => begin(e, node)}
            onLostPointerCapture={() => finish(false)}
            onClick={(e) => {
              e.stopPropagation();
              if (!suppressClick.current) onNode(node.id);
            }}
            onKeyDown={(e) => key(e, node)}
          >
            <title>
              {node.label +
                (stats
                  ? stats.offline
                    ? " · Offline"
                    : ` · ${Number(stats.incomingRps.toFixed(1))}${unit} incoming${stats.capacity ? " · capacity " + stats.capacity + unit : ""}`
                  : "")}
            </title>
            {pendulum && (node.kind === "pivot" || node.kind === "bob") ? (
              <PendulumInk
                rect={rect}
                pivot={node.kind === "pivot"}
                label={node.label}
              />
            ) : (
              <NodeInk
                node={node}
                seed={i}
                rect={rect}
                stats={stats}
                focused={focused}
                unit={unit}
                photo={!!photo}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}
