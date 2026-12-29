import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type KeyboardEvent,
} from "react";
import type { Graph, Box, Snapshot, Component } from "../../shared/types";
import {
  arrow,
  bound,
  center,
  detour,
  project,
  wobbleCircle,
  type Point,
} from "./ink";
import {
  NodeInk,
  PendulumInk,
  Letter,
  Person,
  blue,
  red,
  stressOf,
  type NodeEvent,
} from "./marks";
import { Hand, layout as measure, type Ink } from "../presentation/hand";
import { publishMood, type Mood } from "../presentation/creature";
import "./scene.css";

export type SceneNote = {
  /** Node to annotate. Without a target, x/y are page coordinates (0–1000 wide). */
  target?: string;
  x?: number;
  y?: number;
  text: string;
  ink?: Ink;
  /** Ring the target in pencil. */
  circle?: boolean;
  place?: "above" | "below" | "left" | "right";
  /** Draw a small arrow from the note to the target. */
  pointer?: boolean;
  /** Extra height above the target, in page units, to clear edge labels. */
  lift?: number;
};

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
  /** Optional presentation extras. All are backward compatible. */
  notes?: SceneNote[];
  /** Pendulum string length in metres; scales the drawn string honestly. */
  pendulumLength?: number;
  pendulumMaxLength?: number;
  /** Enables grabbing the bob. Angle in radians, length in metres. */
  onSwing?: (angle: number, length: number, phase: "drag" | "release") => void;
  /** Report this scene's state to the margin creature. Default true. */
  mood?: boolean;
  /** Play the drawing-in sequence on mount. Default true. */
  intro?: boolean;
};

const WAKE_MS = 1500;
type Seen = { title: string; asleep: boolean; at: number };
const mounted = new Set<Seen>();
let previous: Seen = { title: "", asleep: false, at: -Infinity };

function activate(event: KeyboardEvent, action: () => void) {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) action();
  }
}

type Geometry = ReturnType<typeof arrow>;

function FlowArrow({
  geom,
  state,
  count,
  dur,
  begin,
  text,
  glyph,
  large,
  trace,
  ariaLabel,
  activateEdge,
}: {
  geom: Geometry;
  state: "idle" | "flow" | "quiet" | "dead" | "detour";
  count: number;
  dur: number;
  begin: number;
  text?: string;
  glyph: "letter" | "person";
  large: boolean;
  trace: number;
  ariaLabel: string;
  activateEdge?: () => void;
}) {
  const { main, echo, mid, t, rotate, span } = geom;
  const detoured = state === "detour";
  const color = detoured ? red : state === "dead" ? "#8b93a5" : blue;
  const flowing = (state === "flow" || detoured) && count > 0;
  const dashed = detoured || state === "dead";
  return (
    <g
      className={"pl-route" + (detoured ? " pl-detour" : "")}
      role={activateEdge ? "button" : undefined}
      tabIndex={activateEdge ? 0 : undefined}
      aria-label={ariaLabel}
      style={{ "--d": `${trace}s` } as CSSProperties}
      onClick={
        activateEdge &&
        ((e) => {
          e.stopPropagation();
          activateEdge();
        })
      }
      onKeyDown={activateEdge && ((e) => activate(e, activateEdge))}
    >
      <title>{ariaLabel}</title>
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
        strokeWidth={detoured ? 2.4 : 2.1}
        fill="none"
        opacity={state === "quiet" ? 0.3 : state === "dead" ? 0.45 : 1}
      >
        <path
          className={dashed ? "pl-dash" : "pl-trace"}
          strokeDasharray={dashed ? (detoured ? "7 6" : "3 6") : undefined}
          d={main}
          pathLength={dashed ? undefined : 1}
        />
        {!dashed && (
          <path
            className="pl-trace"
            d={echo}
            pathLength="1"
            strokeWidth="1"
            opacity=".6"
          />
        )}
        <path
          className="pl-head"
          d="M-10 -5 Q-6 -2 0 0 Q-5 2 -10 5"
          transform={`translate(${t.x} ${t.y}) rotate(${rotate})`}
        />
      </g>
      {flowing && (
        <g pointerEvents="none" className="pl-flow">
          {Array.from({ length: count }, (_, i) => (
            <g className="pl-mail" key={i} visibility="hidden">
              <set
                attributeName="visibility"
                to="visible"
                begin={`${(begin + (dur * i) / count).toFixed(3)}s`}
                fill="freeze"
              />
              {glyph === "person" ? (
                <Person size={large ? 1.5 : 0.95} color={color} />
              ) : (
                <Letter
                  color={color}
                  size={Math.min(large ? 1.6 : 1, span / 35)}
                />
              )}
              <animateMotion
                path={main}
                dur={`${dur}s`}
                repeatCount="indefinite"
                begin={`${(begin + (dur * i) / count).toFixed(3)}s`}
                fill="freeze"
              />
            </g>
          ))}
        </g>
      )}
      {text && span > 34 && (
        <Hand
          text={text}
          size={large ? 20 : 12.5}
          x={
            mid.x +
            (large
              ? 58
              : span < 95 && Math.abs(geom.t.y - geom.s.y) > Math.abs(geom.t.x - geom.s.x)
                ? 28
                : 0)
          }
          y={mid.y - (large ? 8 : 12)}
          anchor="middle"
          ink={detoured ? "red" : "blue"}
          halo
          seed={Math.round(mid.x + mid.y)}
          className="pl-rate"
        />
      )}
    </g>
  );
}

type Drag = {
  id: string;
  x: number;
  y: number;
  box: Box;
  last: Box;
  moved: boolean;
};
function shift(box: Box, dx: number, dy: number): Box {
  return {
    ...box,
    x: bound(box.x + dx, 1000 - box.w),
    y: bound(box.y + dy, 1000 - box.h),
  };
}

type Memory = { offline: boolean; capacity: number; event?: NodeEvent };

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
  notes,
  pendulumLength,
  pendulumMaxLength = 3,
  onSwing,
  mood = true,
  intro = true,
}: SceneProps) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const swing = useRef<{ id: number } | null>(null);
  const [preview, setPreview] = useState<{ id: string; box: Box }>();
  const [pointer, setPointer] = useState<Point>();
  const [width, setWidth] = useState(1000);
  const suppressClick = useRef(false);
  const unit = graph.domain === "queues" ? "/min" : "/s";
  const asleep = !snapshot && angle === undefined && !!onMove;
  // Switching views remounts the scene; only a real wake-up or a fresh page redraws it.
  const [drawIn] = useState(() => {
    if (!intro) return false;
    const same =
      [...mounted].find((s) => s.title === graph.title) ??
      (previous.title === graph.title && performance.now() - previous.at < 900
        ? previous
        : undefined);
    return !same || (same.asleep && !asleep);
  });
  const [waking, setWaking] = useState(drawIn);
  const seen = useRef<Seen>({ title: graph.title, asleep, at: 0 });
  seen.current.title = graph.title;
  seen.current.asleep = asleep;
  useEffect(() => {
    const me = seen.current;
    mounted.add(me);
    return () => {
      mounted.delete(me);
      previous = { ...me, at: performance.now() };
    };
  }, []);
  const wasAsleep = useRef(asleep);
  const lastPhoto = useRef(photo);
  if (photo) lastPhoto.current = photo;
  const memory = useRef(new Map<string, Memory>());
  const watch = useRef({ hot: false, calmAt: 0, failAt: 0, celebrateUntil: 0 });
  const amp = useRef(0);
  const trail = useRef<Point[]>([]);
  const height = 1000 / aspect;
  const layout = new Map(
    graph.nodes.map((node) => [
      node.id,
      project(preview?.id === node.id ? preview.box : node.box, aspect),
    ]),
  );

  // Replay the drawing only on mount or when the page wakes from review.
  useEffect(() => {
    if (wasAsleep.current && !asleep) setWaking(true);
    wasAsleep.current = asleep;
  }, [asleep]);
  useEffect(() => {
    if (!waking) return;
    const t = setTimeout(() => setWaking(false), WAKE_MS);
    return () => clearTimeout(t);
  }, [waking]);

  useLayoutEffect(() => {
    const el = svg.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry!.contentRect.width || 1000),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // Keep notes legible on narrow screens without changing the drawing.
  const ts = Math.max(1.15, Math.min(1.6, 720 / width));

  // Native SVG handles envelope interpolation. No simulation ticks are driven here.
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => {
      if ((paused && !asleep) || motion.matches) svg.current?.pauseAnimations();
      else svg.current?.unpauseAnimations();
    };
    apply();
    motion.addEventListener("change", apply);
    return () => motion.removeEventListener("change", apply);
  }, [paused, asleep]);

  // Per-node reactions: failure, recovery and repair. Only the changed node animates.
  const events = new Map<string, NodeEvent>();
  if (snapshot) {
    for (const n of graph.nodes) {
      const stats = snapshot.nodes[n.id];
      if (!stats) continue;
      const prev = memory.current.get(n.id);
      let event = prev?.event;
      if (prev && prev.offline !== stats.offline) {
        event = {
          kind: stats.offline ? "fail" : "recover",
          key: (event?.key ?? 0) + 1,
        };
        if (stats.offline) watch.current.failAt = performance.now();
      } else if (
        prev &&
        !stats.offline &&
        stats.capacity > prev.capacity * 1.01
      ) {
        event = { kind: "scale", key: (event?.key ?? 0) + 1 };
      }
      memory.current.set(n.id, {
        offline: stats.offline,
        capacity: stats.capacity,
        event,
      });
      if (event) events.set(n.id, event);
    }
  }

  // Tell the margin creature what is happening, from real readings only.
  useEffect(() => {
    if (!mood) return;
    const now = performance.now();
    const w = watch.current;
    let next: Mood = "curious";
    if (asleep) next = "sleep";
    else if (snapshot) {
      const stats = Object.values(snapshot.nodes);
      const hot = stats.some((s) => stressOf(s, false) === "overloaded");
      const offline = stats.some((s) => s.offline);
      if (w.hot && !hot && !offline) w.celebrateUntil = now + 2400;
      if (!w.hot && hot) w.celebrateUntil = 0;
      w.hot = hot;
      if (offline && now - w.failAt < 1700) next = "surprised";
      else if (hot) next = "worried";
      else if (now < w.celebrateUntil) next = "celebrate";
      else if (snapshot.inputRps > 0) next = "watch";
    } else if (angle !== undefined) next = "watch";
    publishMood(next);
  });

  const pivot = graph.nodes.find((n) => n.kind === "pivot");
  const bobs = graph.nodes.filter((n) => n.kind === "bob");
  const bob = bobs[0];
  const pendulum = graph.domain === "pendulum" && !!pivot && bobs.length > 0;
  let p: Point | undefined, bobBox: Box | undefined, radius = 0, maxR = 0;
  if (pendulum && pivot && bob) {
    p = center(layout.get(pivot.id)!);
    const b = layout.get(bob.id)!;
    const drawn = Math.hypot(center(b).x - p.x, center(b).y - p.y);
    const bobR = Math.min(b.w, b.h) * 0.48;
    maxR = Math.max(60, height - p.y - bobR - 18);
    radius =
      pendulumLength !== undefined && bobs.length === 1
        ? Math.max(40, (maxR * pendulumLength) / pendulumMaxLength)
        : drawn;
    const theta =
      bobs.length === 1
        ? (angle ?? Math.atan2(center(b).x - p.x, center(b).y - p.y))
        : Math.atan2(center(b).x - p.x, center(b).y - p.y);
    bobBox = {
      ...b,
      x: p.x + radius * Math.sin(theta) - b.w / 2,
      y: p.y + radius * Math.cos(theta) - b.h / 2,
    };
    if (bobs.length === 1) layout.set(bob.id, bobBox);
    if (angle !== undefined && bobs.length === 1) {
      amp.current = Math.max(Math.abs(angle), amp.current * 0.997);
      const c = center(bobBox);
      const last = trail.current[trail.current.length - 1];
      if (!last || Math.hypot(last.x - c.x, last.y - c.y) > 6) {
        trail.current = [...trail.current.slice(-11), c];
      }
    }
  }
  const connectStart = connecting && layout.get(connecting);

  function local(e: { clientX: number; clientY: number }) {
    const bounds = svg.current!.getBoundingClientRect();
    return {
      x: ((e.clientX - bounds.left) * 1000) / bounds.width,
      y: ((e.clientY - bounds.top) * height) / bounds.height,
    };
  }

  function swingTo(e: PointerEvent, phase: "drag" | "release") {
    if (!onSwing || !p) return;
    const q = local(e);
    const a = Math.max(-0.6, Math.min(0.6, Math.atan2(q.x - p.x, q.y - p.y)));
    const dist = Math.hypot(q.x - p.x, q.y - p.y);
    const length = Math.max(
      0.2,
      Math.min(pendulumMaxLength, (dist / maxR) * pendulumMaxLength),
    );
    amp.current = Math.abs(a);
    onSwing(a, Number(length.toFixed(1)), phase);
  }

  function begin(e: PointerEvent<SVGGElement>, node: Component) {
    suppressClick.current = false;
    if (onSwing && node.kind === "bob" && e.isPrimary) {
      e.currentTarget.setPointerCapture(e.pointerId);
      swing.current = { id: e.pointerId };
      suppressClick.current = true;
      trail.current = [];
      swingTo(e, "drag");
      return;
    }
    if (!onMove || connecting || !e.isPrimary || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      id: node.id,
      x: e.clientX,
      y: e.clientY,
      box: node.box,
      last: node.box,
      moved: false,
    };
  }

  function move(e: PointerEvent<SVGSVGElement>) {
    if (swing.current) {
      swingTo(e, "drag");
      return;
    }
    if (connecting) setPointer(local(e));
    const origin = drag.current;
    if (!origin || !e.isPrimary) return;
    const bounds = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - origin.x,
      dy = e.clientY - origin.y;
    if (Math.hypot(dx, dy) <= 4 && !origin.moved) return;
    origin.moved = true;
    origin.last = shift(
      origin.box,
      (dx * 1000) / bounds.width,
      (dy * 1000) / bounds.height,
    );
    setPreview({ id: origin.id, box: origin.last });
  }

  // Commit from the drag record, not from render state, so fast drags never snap back.
  function finish(commit: boolean, e?: PointerEvent) {
    if (swing.current) {
      if (commit && e) swingTo(e, "release");
      else onSwing?.(angle ?? 0, pendulumLength ?? 1, "release");
      swing.current = null;
      return;
    }
    const origin = drag.current;
    if (!origin) return;
    drag.current = null;
    suppressClick.current = origin.moved;
    if (commit && origin.moved) onMove?.(origin.id, origin.last);
    setPreview(undefined);
  }

  function key(e: KeyboardEvent, node: Component) {
    activate(e, () => onNode(node.id));
    if (onSwing && node.kind === "bob" && e.key.startsWith("Arrow")) {
      e.preventDefault();
      const a = e.key === "ArrowLeft" ? -0.35 : e.key === "ArrowRight" ? 0.35 : 0;
      if (a) onSwing(a, pendulumLength ?? 1, "release");
      return;
    }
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

  // Wake order: left to right, like reading the page.
  const rank = new Map(
    [...graph.nodes]
      .sort((a, b) => a.box.x - b.box.x || a.box.y - b.box.y)
      .map((n, i) => [n.id, i]),
  );
  const stepDelay = Math.min(0.11, 0.7 / Math.max(1, graph.nodes.length));
  const nodeDelay = (id: string) => 0.06 + (rank.get(id) ?? 0) * stepDelay;

  // Traffic density: envelopes grow with the square root of each edge's share.
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const bypassing = new Set(
    graph.nodes
      .filter(
        (n) =>
          n.kind === "cache" &&
          n.bypassOnFailure &&
          snapshot?.nodes[n.id]?.offline &&
          graph.edges.some((e) => e.from === n.id),
      )
      .map((n) => n.id),
  );
  const rates = snapshot?.edgeRps ?? [];
  const peak = Math.max(snapshot?.inputRps ?? 0, ...rates, 1e-9);
  const glyph = graph.domain === "queues" ? "person" : "letter";
  const fmt = (v: number) => {
    const r = Math.round(v * 10) / 10;
    return String(r >= 100 ? Math.round(r) : r);
  };
  type Planned = {
    key: string;
    geom: Geometry;
    state: "idle" | "flow" | "quiet" | "dead" | "detour";
    rate?: number;
    from: string;
    to: string;
    index?: number;
    large: boolean;
  };
  const planned: Planned[] = [];
  if (!pendulum) {
    const pairSet = new Set(graph.edges.map((e) => `${e.from}:${e.to}`));
    graph.edges.forEach(({ from, to }, i) => {
      const start = layout.get(from),
        end = layout.get(to);
      if (!start || !end) return;
      const rate = snapshot ? rates[i] : undefined;
      const large = start.w >= 220 && end.w >= 220;
      let state: Planned["state"] =
        rate === undefined ? "idle" : rate > 1e-5 ? "flow" : "quiet";
      if (bypassing.has(to) || bypassing.has(from)) state = "dead";
      const opposing = pairSet.has(`${to}:${from}`);
      planned.push({
        key: "e" + i,
        geom: arrow(start, end, false, opposing),
        state,
        rate,
        from,
        to,
        index: i,
        large,
      });
      if (bypassing.has(to) && rate !== undefined) {
        const db = graph.edges.find((e) => e.from === to)?.to;
        const dbBox = db && layout.get(db);
        if (dbBox && db)
          planned.push({
            key: "d" + i,
            geom: detour(start, dbBox, end),
            state: rate > 1e-5 ? "detour" : "dead",
            rate,
            from,
            to: db,
            large,
          });
      }
    });
  }
  const counts = planned.map((pl) => {
    if (pl.state !== "flow" && pl.state !== "detour") return 0;
    const share = Math.sqrt(Math.min(1, (pl.rate ?? 0) / peak));
    const most = Math.max(2, Math.min(8, Math.floor(pl.geom.span / 52)));
    return Math.max(1, Math.round(1 + (most - 1) * share));
  });
  const total = counts.reduce((a, b) => a + b, 0);
  const budget = total > 56 ? 56 / total : 1;

  const tip = (id: string) => {
    const r = layout.get(id)!;
    return { r, c: center(r) };
  };

  return (
    <svg
      ref={svg}
      width="100%"
      height="100%"
      viewBox={`0 0 1000 ${height}`}
      className={
        "pl-ink" +
        (waking ? " pl-intro" : "") +
        (asleep ? " pl-asleep" : " pl-awake") +
        (paused && !asleep && !waking ? " pl-still" : "") +
        (photo ? " pl-onphoto" : "")
      }
      aria-label={graph.title}
      role="group"
      onPointerMove={move}
      onPointerLeave={() => setPointer(undefined)}
      onPointerUp={(e) => finish(true, e)}
      onPointerCancel={() => finish(false)}
      strokeLinecap="round"
      strokeLinejoin="round"
      preserveAspectRatio="none"
    >
      {lastPhoto.current && (
        <image
          className="pl-photo"
          href={lastPhoto.current}
          opacity={photo ? 0.66 : 0}
          width="1000"
          height={height}
          preserveAspectRatio="none"
          pointerEvents="none"
        />
      )}
      {pendulum && p && bobBox && (
        <g fill="none" stroke={blue} pointerEvents="none" className="pl-string">
          <path
            d={`M${p.x} ${p.y} v${radius}`}
            opacity=".35"
            strokeDasharray="2 7"
          />
          {angle !== undefined && amp.current > 0.01 && (
            <path
              opacity=".5"
              strokeDasharray="1.5 7"
              strokeWidth="1.6"
              d={`M${p.x - radius * Math.sin(amp.current)} ${p.y + radius * Math.cos(amp.current)} A${radius} ${radius} 0 0 0 ${p.x + radius * Math.sin(amp.current)} ${p.y + radius * Math.cos(amp.current)}`}
            />
          )}
          {angle !== undefined &&
            trail.current.map((pt, i, all) => (
              <circle
                key={i}
                cx={pt.x}
                cy={pt.y}
                r={1.6 + (i / all.length) * 1.6}
                fill={blue}
                stroke="none"
                opacity={(i / all.length) * 0.35}
              />
            ))}
          {bobs.map((cand, idx) => {
            const box = idx === 0 ? bobBox : layout.get(cand.id);
            if (!box || !p) return null;
            const c = center(box);
            const dx = c.x - p.x,
              dy = c.y - p.y,
              len = Math.hypot(dx, dy) || 1;
            const nx = -dy / len,
              ny = dx / len;
            const mx = (p.x + c.x) / 2 + nx * 2.6,
              my = (p.y + c.y) / 2 + ny * 2.6;
            return (
              <g key={cand.id} opacity={idx === 0 || bobs.length === 1 ? 1 : 0.65}>
                <path
                  className="pl-trace"
                  pathLength="1"
                  d={`M${p.x} ${p.y} Q${mx} ${my} ${c.x} ${c.y}`}
                  strokeWidth="2.2"
                  strokeDasharray={idx > 0 ? "5 5" : undefined}
                />
                {idx === 0 && (
                  <path
                    d={`M${p.x + 0.8} ${p.y} Q${mx + nx * 1.3} ${my + ny * 1.3} ${c.x + 0.6} ${c.y}`}
                    strokeWidth="0.9"
                    opacity=".5"
                  />
                )}
                {idx === 0 && pendulumLength !== undefined && bobs.length === 1 && (
                  <Hand
                    text={`${pendulumLength.toFixed(1)} m`}
                    size={14 * ts}
                    x={mx + (dx >= 0 ? -16 : 16)}
                    y={my}
                    anchor={dx >= 0 ? "end" : "start"}
                    ink="graphite"
                    halo
                  />
                )}
              </g>
            );
          })}
        </g>
      )}
      {planned.map((pl, i) => {
        const a = byId.get(pl.from)!,
          b = byId.get(pl.to)!;
        const label =
          pl.rate !== undefined && pl.state !== "dead"
            ? (pl.state === "detour" ? "bypass " : "") + fmt(pl.rate) + unit
            : undefined;
        const share = Math.sqrt(Math.min(1, (pl.rate ?? 0) / peak));
        const speed = 70 + 110 * share;
        const dur = Math.max(0.7, pl.geom.span / speed);
        const trace = nodeDelay(pl.from) + 0.2;
        return (
          <FlowArrow
            key={pl.key}
            geom={pl.geom}
            state={pl.state}
            count={Math.max(
              pl.state === "flow" || pl.state === "detour" ? 1 : 0,
              Math.round(counts[i]! * budget),
            )}
            dur={Number(dur.toFixed(2))}
            begin={drawIn ? trace + 0.42 : 0}
            text={label}
            glyph={glyph}
            large={pl.large}
            trace={trace}
            ariaLabel={`${a.label} → ${b.label}${pl.state === "detour" ? " (bypass)" : ""}${pl.rate !== undefined ? " · " + fmt(pl.rate) + unit : ""}`}
            activateEdge={
              onEdge && pl.index !== undefined
                ? () => onEdge(pl.index!)
                : undefined
            }
          />
        );
      })}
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
        const pend = pendulum && (node.kind === "pivot" || node.kind === "bob");
        return (
          <g
            key={node.id}
            className={
              "pl-node" +
              (preview?.id === node.id ? " pl-dragging" : "") +
              (onSwing && node.kind === "bob" ? " pl-grab" : "")
            }
            role="button"
            tabIndex={0}
            aria-label={
              node.label +
              (stats?.offline ? ", offline" : "") +
              (onSwing && node.kind === "bob"
                ? ". Drag to pull back and release; arrow keys give it a push."
                : "")
            }
            aria-pressed={focused}
            data-node={node.id}
            transform={`translate(${position.x} ${position.y})`}
            style={{ "--d": `${nodeDelay(node.id)}s` } as CSSProperties}
            onPointerDown={(e) => begin(e, node)}
            onLostPointerCapture={(e) => finish(true, e)}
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
            <g className="pl-lift">
              {pend ? (
                <PendulumInk
                  rect={rect}
                  pivot={node.kind === "pivot"}
                  label={node.label}
                  seed={i}
                  focused={focused}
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
                  asleep={asleep}
                  domain={graph.domain}
                  event={events.get(node.id)}
                  ts={ts}
                />
              )}
            </g>
          </g>
        );
      })}
      {notes?.map((note, i) => {
        const target = note.target ? layout.get(note.target) : undefined;
        if (note.target && !target) return null;
        const ink = note.ink ?? "blue";
        const size = 17 * ts;
        let x = note.x ?? 500,
          y = note.y ?? 40,
          anchor: "start" | "middle" | "end" = "start";
        let from: Point | undefined, to: Point | undefined;
        const tw = (measure(note.text, i + 21).width * size) / 9;
        if (target) {
          const { c } = tip(note.target!);
          const place = note.place ?? "above";
          if (place === "above") {
            y = target.y - (50 + (note.lift ?? 0)) * ts;
            if (c.x > 560) {
              anchor = "end";
              x = Math.max(10 + tw, Math.min(990, target.x + target.w));
              from = { x: x - Math.min(tw * 0.3, 60), y: y + 7 };
              to = { x: c.x + target.w * 0.05, y: target.y - 6 };
            } else {
              x = Math.min(990 - tw, c.x - target.w * 0.1);
              from = { x: x + Math.min(tw * 0.3, 60), y: y + 7 };
              to = { x: c.x + target.w * 0.05, y: target.y - 6 };
            }
          } else if (place === "below") {
            x = Math.max(10 + tw / 2, Math.min(990 - tw / 2, c.x));
            y = target.y + target.h + 44 * ts;
            anchor = "middle";
            from = { x, y: y - size - 4 };
            to = { x, y: target.y + target.h + 8 };
          } else if (place === "left") {
            x = Math.max(10 + tw, target.x - 26);
            y = c.y + target.h * 0.3;
            anchor = "end";
            from = { x: x + 2, y: y - size * 0.4 };
            to = { x: target.x - 6, y: c.y + target.h * 0.15 };
          } else {
            x = Math.min(990 - tw, target.x + target.w + 22);
            y = c.y - target.h / 2 - 6;
            from = { x: x + 4, y: y + 6 };
            to = { x: target.x + target.w + 6, y: c.y - target.h * 0.2 };
          }
        }
        return (
          <g key={note.target + ink + note.text + i} className="pl-note" pointerEvents="none">
            {target && note.circle && (
              <path
                className="pl-ring"
                pathLength="1"
                transform={`translate(${center(target).x} ${center(target).y}) scale(${(target.w / 2 + 12) / 50} ${(target.h / 2 + 6) / 50})`}
                d={wobbleCircle(50, i + 3, 0.16)}
                fill="none"
                stroke={ink === "red" ? red : ink === "green" ? "#3f7d3a" : blue}
                strokeWidth="2.2"
                vectorEffect="non-scaling-stroke"
              />
            )}
            {note.pointer !== false &&
              from &&
              to &&
              (() => {
                const cx = (from.x + to.x) / 2 + 12,
                  cy = (from.y + to.y) / 2 - 4;
                const rot = (Math.atan2(to.y - cy, to.x - cx) * 180) / Math.PI;
                const stroke =
                  ink === "red" ? red : ink === "green" ? "#3f7d3a" : blue;
                return (
                  <g fill="none" stroke={stroke} strokeWidth="1.6" opacity=".8">
                    <path
                      className="pl-ring"
                      pathLength="1"
                      d={`M${from.x} ${from.y} Q${cx} ${cy} ${to.x} ${to.y}`}
                    />
                    <path
                      className="pl-ring"
                      pathLength="1"
                      d="M-8 -4 L0 0 L-7 4.5"
                      transform={`translate(${to.x} ${to.y}) rotate(${rot})`}
                    />
                  </g>
                );
              })()}
            <Hand
              text={note.text}
              size={size}
              x={x}
              y={y}
              anchor={anchor}
              ink={ink}
              write={0.1}
              pace={0.03}
              halo
              seed={i + 21}
            />
          </g>
        );
      })}
    </svg>
  );
}
