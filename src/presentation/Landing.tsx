import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Paperclip, HelpCircle, BookOpen, Pencil } from "lucide-react";
import type { Command, Graph, Sim } from "../../shared/types";
import { Scene, type SceneNote } from "../scene";
import { createSimulation, findLimit, probeConfig, step } from "../sim";
import {
  DEFAULT_PENDULUM_AMPLITUDE,
  DEFAULT_PENDULUM_LENGTH,
  example,
  examples,
  type Page,
} from "../notebook";
import { HandText } from "./hand";

export const pages = [
  { key: "systems", graph: examples[0]!, title: "systems" },
  { key: "queues", graph: examples[1]!, title: "queues" },
  { key: "physics", graph: examples[2]!, title: "pendulum" },
] as const;

const fmt = (v: number) => {
  const r = Math.round(v * 10) / 10;
  return String(r >= 100 ? Math.round(r) : r);
};
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Stage({
  aspect,
  children,
}: {
  aspect: number;
  children: ReactNode;
}) {
  return (
    <div className="nb-stage">
      <div
        className="nb-frame"
        style={{ aspectRatio: aspect, width: `min(100%, ${aspect * 100}cqh)` }}
      >
        {children}
      </div>
    </div>
  );
}

function Telemetry({ children, alarm }: { children: ReactNode; alarm?: boolean }) {
  return (
    <div className={"nb-telemetry" + (alarm ? " alarm" : "")} role="status" aria-live="polite">
      <i aria-hidden="true" />
      {children}
    </div>
  );
}

// Systems and queues: the real engine, ticking locally, with tap-to-fail.
function FlowPage({
  page,
  open,
  hasMoved,
}: {
  page: Page;
  open: (p: Page) => void;
  hasMoved: () => void;
}) {
  const graph = page.graph;
  const everyday = graph.domain === "queues";
  const unit = everyday ? " people/min" : " requests/s";
  const cache = graph.nodes.find((n) => n.kind === "cache");
  const limit = useMemo(() => {
    try {
      return findLimit(graph, cache?.id ?? "");
    } catch {
      return null;
    }
  }, [graph, cache?.id]);
  const probe = useMemo(() => probeConfig(graph), [graph]);
  const start =
    limit?.demoRps ??
    Math.min(limit?.maxPassingRps ?? probe.max, everyday ? 10 : 350);
  const [load, setLoad] = useState(start);
  const [sim, setSim] = useState<Sim>(() => step(createSimulation(graph), start));
  const [recent, setRecent] = useState<Command[]>([]);
  const [touched, touch] = useState(false);
  const [story, setStory] = useState<{ kind: "recovered"; at: number } | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  const hadTrouble = useRef(false);

  useEffect(() => {
    let last = performance.now(),
      carry = 0;
    const timer = setInterval(() => {
      const now = performance.now();
      carry += document.hidden ? 0 : Math.min(now - last, 400);
      last = now;
      const ticks = Math.floor(carry / 100);
      carry %= 100;
      if (ticks)
        setSim((old) => {
          let next = old;
          for (let i = 0; i < ticks; i++) next = step(next, loadRef.current);
          return next;
        });
    }, 50);
    return () => clearInterval(timer);
  }, []);

  const snap = sim.snapshot;
  const live = sim.graph;
  const offline = live.nodes.filter((n) => snap.nodes[n.id]?.offline);
  const queued = Object.values(snap.nodes).reduce((a, n) => a + n.queued, 0);
  const total = snap.completedRps + snap.droppedRps;
  const dropPct = total ? (100 * snap.droppedRps) / total : 0;
  const trouble = offline.length > 0 || snap.droppedRps > 1e-3 || queued > 0.5;

  useEffect(() => {
    if (trouble) {
      hadTrouble.current = true;
      setStory(null);
    } else if (hadTrouble.current) {
      hadTrouble.current = false;
      setStory({ kind: "recovered", at: Date.now() });
    }
  }, [trouble]);
  useEffect(() => {
    if (!story) return;
    const t = setTimeout(() => setStory(null), 3200);
    return () => clearTimeout(t);
  }, [story]);

  function tap(id: string) {
    const node = live.nodes.find((n) => n.id === id);
    if (!node || node.kind === "client") return;
    touch(true);
    hasMoved();
    const cmd: Command = {
      action: sim.snapshot.nodes[id]?.offline ? "revive_node" : "kill_node",
      target: id,
    };
    setRecent((r) => [...r, cmd].slice(-10));
    setSim((s) =>
      step(s, loadRef.current, [
        {
          action: s.snapshot.nodes[id]!.offline ? "revive_node" : "kill_node",
          target: id,
        },
      ]),
    );
  }

  function openCurrent() {
    const synced = sim.snapshot.inputRps === load ? sim : step(sim, load);
    open({
      ...page,
      initialRun: {
        sim: structuredClone(synced),
        load,
        recent: [...recent],
      },
    });
  }

  const notes: SceneNote[] = [];
  const db = live.nodes.find((n) => n.kind === "db");
  const downCache = offline.find((n) => n.kind === "cache");
  if (!touched) {
    const target = everyday
      ? live.nodes.find((n) => n.kind === "queue")
      : (cache ?? live.nodes.find((n) => n.kind !== "client"));
    if (target)
      notes.push({
        target: target.id,
        text: everyday
          ? `tap ${target.label.toLowerCase()} to close it`
          : `tap ${target.label.toLowerCase()} to unplug it`,
        place: page.aspect < 1 ? "right" : "below",
      });
  } else if (downCache && db) {
    const dbStats = snap.nodes[db.id];
    notes.push({
      target: db.id,
      ink: "red",
      circle: !!dbStats && dbStats.incomingRps > dbStats.capacity,
      place: "above",
      lift: downCache.bypassOnFailure ? 56 : 0,
      text: downCache.bypassOnFailure
        ? `${downCache.label.toLowerCase()} is down · every read hits ${db.label.toLowerCase()}`
        : `${downCache.label.toLowerCase()} is down · misses are lost`,
    });
  } else if (offline.length) {
    const down = offline[0]!;
    const peer = live.nodes.find(
      (n) =>
        n.kind === down.kind && n.id !== down.id && !snap.nodes[n.id]?.offline,
    );
    const s = peer && snap.nodes[peer.id];
    if (peer && s && everyday) {
      const growing = s.incomingRps > s.capacity;
      notes.push({
        target: peer.id,
        ink: growing ? "red" : "green",
        place: "left",
        text: growing ? "one till left · the line grows" : "one till copes",
      });
    } else {
      notes.push({
        target: down.id,
        ink: "red",
        place: "above",
        text: `${down.label.toLowerCase()} is offline`,
      });
    }
  } else if (queued > 0.5) {
    const busy = live.nodes.find((n) => (snap.nodes[n.id]?.queued ?? 0) > 0.5);
    if (busy)
      notes.push({ target: busy.id, ink: "graphite", place: "above", text: "draining…" });
  } else if (story) {
    const anchor = db ?? live.nodes.find((n) => n.kind === "queue");
    if (anchor)
      notes.push({
        target: anchor.id,
        ink: "green",
        place: "above",
        text: everyday ? "line cleared ✓" : "recovered ✓",
      });
  }

  return (
    <>
      <Telemetry alarm={snap.droppedRps > 1e-3}>
        {everyday ? (
          <>
            <span>
              <b>{fmt(snap.completedRps)}</b> people/min served
            </span>
            <span className={snap.droppedRps > 1e-3 ? "bad" : ""}>
              <b>{fmt(dropPct)}%</b> turned away
            </span>
            <span>
              <b>{fmt(queued)}</b> waiting
            </span>
          </>
        ) : (
          <>
            <span>
              <b>{fmt(snap.inputRps)}</b>/s in
            </span>
            <span>
              <b>{fmt(snap.completedRps)}</b> requests/s ok
            </span>
            <span className={snap.droppedRps > 1e-3 ? "bad" : ""}>
              <b>{fmt(dropPct)}%</b> dropped
            </span>
          </>
        )}
      </Telemetry>
      <Stage aspect={page.aspect}>
        <Scene
          graph={live}
          snapshot={snap}
          aspect={page.aspect}
          paused={false}
          onNode={tap}
          notes={notes}
        />
      </Stage>
      <div className="nb-dial">
        <label>
          <HandText text={everyday ? "guests" : "load"} size={15} ink="graphite" label={false} />
          <input
            type="range"
            aria-label={everyday ? "Guests per minute" : "Requests per second"}
            min={probe.step}
            max={Math.max(probe.max, start)}
            step={probe.step}
            value={load}
            onChange={(e) => {
              touch(true);
              const next = +e.target.value;
              loadRef.current = next;
              setLoad(next);
              setSim((s) => step(s, next));
            }}
          />
          <output>
            {load}
            {unit}
          </output>
        </label>
        {limit?.maxPassingRps != null && (
          <small>
            holds up to {limit.maxPassingRps}
            {unit}
          </small>
        )}
        <button
          className="nb-link"
          aria-label="Open this experiment"
          onClick={openCurrent}
        >
          <BookOpen aria-hidden="true" />
          Open<span className="nb-wide"> this experiment</span>
        </button>
      </div>
    </>
  );
}

// The pendulum: grab the bob, pull it back, let go. Small-angle model.
function PendulumPage({
  page,
  open,
  hasMoved,
}: {
  page: Page;
  open: (p: Page) => void;
  hasMoved: () => void;
}) {
  const g = 9.81;
  const [length, setLength] = useState(DEFAULT_PENDULUM_LENGTH);
  const [amp, setAmp] = useState(DEFAULT_PENDULUM_AMPLITUDE);
  const [held, hold] = useState<number | null>(null);
  const [t, setT] = useState(0);
  const [touched, touch] = useState(false);
  const period = 2 * Math.PI * Math.sqrt(length / g);
  useEffect(() => {
    if (held !== null || reduced()) return;
    let prev = performance.now(),
      id = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      setT((v) => v + dt);
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [held]);
  const angle = held ?? amp * Math.cos((2 * Math.PI * t) / period);
  const notes: SceneNote[] = [
    {
      x: 610,
      y: 90,
      text: `period ${period.toFixed(2)} s`,
      ink: "graphite",
      pointer: false,
    },
  ];
  if (!touched)
    notes.push({ target: "b", text: "pull me back, then let go", place: "right" });
  return (
    <>
      <Telemetry>
        <span>
          <b>{length.toFixed(1)}</b> m string
        </span>
        <span>
          <b>{period.toFixed(2)}</b> s period
        </span>
        <span>
          <b>{Math.round((Math.abs(held ?? amp) * 180) / Math.PI)}°</b> release
        </span>
      </Telemetry>
      <Stage aspect={page.aspect}>
        <Scene
          graph={page.graph}
          aspect={page.aspect}
          paused={false}
          angle={angle}
          pendulumLength={length}
          pendulumMaxLength={2}
          onNode={() => undefined}
          notes={notes}
          onSwing={(a, l, phase) => {
            touch(true);
            hasMoved();
            setLength(l);
            if (phase === "drag") hold(a);
            else {
              hold(null);
              setAmp(a);
              setT(0);
            }
          }}
        />
      </Stage>
      <div className="nb-dial">
        <small>small-angle model · earth gravity · drag the bob down to lengthen the string</small>
        <button
          className="nb-link"
          aria-label="Open this experiment"
          onClick={() =>
            open({
              ...page,
              initialRun: {
                pendulumLength: length,
                pendulumAmplitude: held ?? amp,
                pendulumGravity: g,
              },
            })
          }
        >
          <BookOpen aria-hidden="true" />
          Open<span className="nb-wide"> this experiment</span>
        </button>
      </div>
    </>
  );
}

export function NotebookPage({
  index,
  go,
  open,
  upload,
  sketch,
  help,
  more,
  dropping,
}: {
  index: number;
  go: (i: number) => void;
  open: (p: Page) => void;
  upload: () => void;
  sketch: () => void;
  help: () => void;
  more: () => void;
  dropping: boolean;
}) {
  const entry = pages[index]!;
  const page = useMemo(() => example(entry.graph as Graph), [entry.graph]);
  const [moved, setMoved] = useState(false);
  const Body = entry.key === "physics" ? PendulumPage : FlowPage;
  return (
    <article className={"nb-page" + (dropping ? " nb-dropping" : "")}>
      <header className="nb-head">
        <div className="nb-brand">
          <Paperclip aria-hidden="true" />
          <span>paperload</span>
        </div>
        <nav className="nb-tabs" aria-label="Experiments">
          {pages.map((p, i) => (
            <button
              key={p.key}
              aria-current={i === index ? "page" : undefined}
              onClick={() => go(i)}
            >
              <small>{i + 1}</small>
              <HandText
                text={p.title}
                size={17}
                ink={i === index ? "blue" : "graphite"}
                seed={i + 3}
                label
              />
            </button>
          ))}
          <button className="nb-more" onClick={more}>
            more
          </button>
        </nav>
        <button className="nb-quiet nb-sketch" onClick={sketch}>
          <Pencil aria-hidden="true" />
          Free sketch
        </button>
        <button className="nb-quiet" aria-label="How it works" onClick={help}>
          <HelpCircle aria-hidden="true" />
          <span>How it works</span>
        </button>
      </header>

      <div className={"nb-margin-note" + (moved ? " faded" : "")}>
        <h1>
          <HandText
            text="what if your drawings could run?"
            size={26}
            seed={7}
            write={0.5}
            pace={0.028}
          />
        </h1>
        <p>Gemma 4 reads your sketch. Break it, explore it, and test a fix.</p>
      </div>

      <div className="nb-body">
        <Body key={entry.key} page={page} open={open} hasMoved={() => setMoved(true)} />
      </div>

      <button className="nb-clip" onClick={upload}>
        <Paperclip aria-hidden="true" />
        <span>
          <b>Clip your sketch</b>
          <small>photo → live experiment</small>
        </span>
      </button>

      <button
        className="nb-corner"
        onClick={() => go((index + 1) % pages.length)}
        aria-label={`Turn to page ${((index + 1) % pages.length) + 1}: ${pages[(index + 1) % pages.length]!.title}`}
      >
        <span>{index + 1}</span>
      </button>
      {dropping && (
        <div className="nb-dropzone" aria-hidden="true">
          <HandText text="drop it here to clip it on the page" size={24} label={false} />
        </div>
      )}
    </article>
  );
}
