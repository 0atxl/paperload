import { useState, useEffect, useMemo, useRef, type ReactNode } from "react";
import {
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  X,
  Undo2,
  Gauge,
  Check,
  ArrowRight,
  LoaderCircle,
} from "lucide-react";
import type {
  Graph,
  Sim,
  Command,
  Patch,
  DiagnosisInput,
  Diagnosis,
  Result,
} from "../shared/types";
import { allowedPatches, compare, createSimulation, step } from "./sim";
import { diagnose } from "./ai";
import { Scene } from "./scene";
import { num, label, emptySnapshot } from "./notebook";

type RunProps = {
  exportLive: (graph: Graph) => void;
  graph: Graph;
  aspect: number;
  photo?: string;
  thumbnail?: string;
  stage: (child: ReactNode) => ReactNode;
  suggested: number;
  ceiling?: number | null;
};

function Explain({
  ceiling,
  thumbnail,
  input,
  sim,
  apply,
  close,
  ask,
}: {
  ceiling?: number | null;
  input: DiagnosisInput;
  thumbnail?: string;
  sim?: Sim;
  apply: (p: Patch) => void;
  close: () => void;
  ask: boolean;
}) {
  const [draft, write] = useState("");
  const [question, send] = useState("");
  const [result, receive] = useState<Result<Diagnosis>>();
  const [error, fail] = useState("");
  const [retry, retryNow] = useState(0);
  const [choice, choose] = useState(-1);
  useEffect(() => {
    if (!ask && !retry && !question) return;
    const control = new AbortController();
    fail("");
    diagnose(
      input,
      control.signal,
      question ? { question, photo: thumbnail } : undefined,
    )
      .then((r) => {
        if (!control.signal.aborted) receive(r);
      })
      .catch((e) => {
        if (!control.signal.aborted) fail(e.message);
      });
    return () => control.abort();
  }, [input, ask, retry, question, thumbnail]);
  const patch = result?.data.patch;
  const best = input.allowed.findIndex(
    (p) =>
      patch &&
      p.target === patch.target &&
      p.action === patch.action &&
      (p.action === "revive_node" ||
        (patch.action === "scale_node" && p.factor === patch.factor)),
  );
  const index = choice >= 0 ? choice : best;
  const selected = input.allowed[index];
  const stats = useMemo(
    () => (sim && selected ? compare(sim, selected) : null),
    [sim, selected],
  );
  const loading = (ask || retry > 0 || !!question) && !result && !error;
  return (
    <aside className="panel diagnosis" aria-label="Experiment preview">
      <button className="close" aria-label="Close preview" onClick={close}>
        <X />
      </button>
      {question && <strong className="question">{question}</strong>}
      {loading ? (
        <p role="status">
          <LoaderCircle className="spin" /> Asking Gemma 4…
        </p>
      ) : result ? (
        <>
          <small>
            {result.model} · {result.elapsedMs} ms
          </small>
          <h2>{result.data.failureMode}</h2>
          <p>{result.data.explanation}</p>
        </>
      ) : (
        <>
          <h3>{error ? "Gemma unavailable" : "Compare a change"}</h3>
          {error && (
            <p className="error">
              {error}{" "}
              <button onClick={() => retryNow((n) => n + 1)}>Retry</button>
            </p>
          )}
        </>
      )}
      {ceiling != null && !ask && (
        <small>
          Original design passed {ceiling} RPS
          {ceiling === 3000 ? " (test ceiling)" : ""} · 50 RPS steps · 10 s
          measured after 2 s warm-up
        </small>
      )}
      {!!input.allowed.length && (
        <>
          <label>
            {best >= 0 && index === best
              ? "Gemma suggestion"
              : "Local experiment"}
            <select value={index} onChange={(e) => choose(+e.target.value)}>
              <option value={-1} disabled>
                Choose a change
              </option>
              {input.allowed.map((p, i) => (
                <option key={i} value={i}>
                  {label(p, input.graph)}
                  {i === best ? " (Gemma)" : ""}
                </option>
              ))}
            </select>
          </label>
          {stats && (
            <>
              <div className="delta">
                Dropped{" "}
                <strong>
                  {num(stats.baseline.errorPct)}% <ArrowRight />{" "}
                  <span
                    className={stats.candidate.errorPct > 0 ? "error" : "good"}
                  >
                    {num(stats.candidate.errorPct)}%
                  </span>
                </strong>
              </div>
              <div className="delta">
                Throughput{" "}
                <strong>
                  {num(stats.baseline.completedRps)} →{" "}
                  {num(stats.candidate.completedRps)}
                  {input.graph.domain === "queues" ? "/min" : "/s"}
                </strong>
              </div>
              <small>
                Same load · 2 {input.graph.domain === "queues" ? "min" : "s"}{" "}
                warm-up · 10 {input.graph.domain === "queues" ? "min" : "s"}{" "}
                measured
              </small>
              {stats.candidate.backlogDelta > 1e-6 && (
                <p className="error">The queue is still growing.</p>
              )}
              <button className="primary" onClick={() => apply(selected)}>
                <Check /> Apply change
              </button>
            </>
          )}
        </>
      )}
      {!loading && (
        <form
          className="ask"
          onSubmit={(event) => {
            event.preventDefault();
            if (!draft.trim()) return;
            send(draft.trim());
            write("");
            receive(undefined);
            fail("");
            retryNow((n) => n + 1);
          }}
        >
          <label htmlFor="ask">Ask Gemma 4</label>
          <div>
            <input
              id="ask"
              value={draft}
              onChange={(e) => write(e.target.value)}
              placeholder="What if…?"
              maxLength={320}
            />
            <button
              className="primary"
              disabled={!draft.trim()}
              aria-label="Send question"
            >
              <ArrowRight />
            </button>
          </div>
          <small>
            {thumbnail
              ? "Sends the resized sketch and current readings to Google."
              : "Uses the current diagram and readings."}
          </small>
        </form>
      )}
    </aside>
  );
}

export function Run({
  thumbnail,
  exportLive,
  graph,
  aspect,
  photo,
  stage,
  suggested,
  ceiling,
}: RunProps) {
  const everyday = graph.domain === "queues",
    flow = everyday || graph.domain === "systems",
    physics = graph.domain === "pendulum";
  const fresh = () =>
    flow ? step(createSimulation(graph), suggested) : undefined;
  const [sim, set] = useState<Sim | undefined>(fresh),
    [load, rate] = useState(suggested);
  const [undo, save] = useState<Sim>(),
    [recent, record] = useState<Command[]>([]);
  const [paused, pause] = useState(
      () => physics && matchMedia("(prefers-reduced-motion: reduce)").matches,
    ),
    [focus, inspect] = useState("");
  const [panel, show] = useState<{ input: DiagnosisInput; ask: boolean }>();
  const [length, setLength] = useState(1),
    [gravity, setGravity] = useState(9.81),
    [time, clock] = useState(0);
  const held = paused || !!panel;
  const before = useRef(sim?.snapshot);
  useEffect(() => {
    if (held || !flow) return;
    let last = performance.now(),
      carry = 0;
    const timer = setInterval(() => {
      const now = performance.now();
      carry += document.hidden ? 0 : Math.min(now - last, 400);
      last = now;
      const ticks = Math.floor(carry / 100);
      carry %= 100;
      if (ticks)
        set((old) => {
          let next = old;
          for (let i = 0; i < ticks && next; i++) next = step(next, load);
          return next;
        });
    }, 50);
    return () => clearInterval(timer);
  }, [held, flow, load]);
  useEffect(() => {
    if (held || !physics) return;
    let t = performance.now(),
      id = 0;
    function tick(now: number) {
      const dt = Math.min(0.05, (now - t) / 1000);
      t = now;
      clock((v) => v + dt);
      id = requestAnimationFrame(tick);
    }
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [held, physics]);
  const snap = sim?.snapshot ?? emptySnapshot;
  const live = sim?.graph ?? graph;
  useEffect(() => exportLive(live), [live, exportLive]);
  const cache = live.nodes.find((n) => n.kind === "cache");
  const unit = everyday ? "/min" : "/s";
  const total = snap.completedRps + snap.droppedRps;
  const queued = Object.values(snap.nodes).reduce((a, n) => a + n.queued, 0);
  const period = 2 * Math.PI * Math.sqrt(length / gravity);
  function reset() {
    const initial = fresh();
    set(initial);
    before.current = initial?.snapshot;
    save(undefined);
    rate(suggested);
    record([]);
    pause(false);
    show(undefined);
    clock(0);
    setLength(1);
    setGravity(9.81);
    inspect("");
  }
  function command(cmd: Command) {
    if (!sim) return;
    before.current = snap;
    save(sim);
    record((r) => [...r, cmd].slice(-10));
    set(step(sim, load, [cmd]));
    show(undefined);
  }
  function click(id: string) {
    if (panel) return;
    if (!sim || live.nodes.find((n) => n.id === id)?.kind === "client") {
      inspect(id === focus ? "" : id);
      return;
    }
    command({
      action: snap.nodes[id].offline ? "revive_node" : "kill_node",
      target: id,
    });
  }
  function preview(ask: boolean) {
    show({
      ask,
      input: {
        graph: live,
        routes: sim?.routes ?? [],
        current: snap,
        before: before.current ?? snap,
        recent,
        allowed: sim ? allowedPatches(sim) : [],
        context: physics
          ? "Simple pendulum, small-angle approximation, length " +
            length +
            " m, gravity " +
            gravity +
            " m/s², period " +
            period +
            " s. Explain the effect of changing length."
          : everyday
            ? "Rates in people per minute. One tick = 0.1 min."
            : flow
              ? "Rates in requests per second. Assume reads."
              : "Explain the sketch. No quantitative simulation.",
      },
    });
  }
  const selected = live.nodes.find((n) => n.id === focus);
  return (
    <>
      <div className="panel metrics">
        {flow ? (
          <>
            <span>
              <i className={snap.droppedRps > 0.001 ? "red" : ""} />
              {num(snap.completedRps)}
              {unit} OK
            </span>
            <span className={snap.droppedRps > 0.001 ? "error" : ""}>
              {total ? num((100 * snap.droppedRps) / total) : 0}% dropped
            </span>
            <span>Queue {num(queued)}</span>
          </>
        ) : physics ? (
          <span>Period {period.toFixed(2)} s</span>
        ) : (
          <span>Exploration · {graph.nodes.length} objects</span>
        )}
      </div>
      {stage(
        <Scene
          aspect={aspect}
          graph={live}
          photo={photo}
          paused={held}
          snapshot={sim?.snapshot}
          onNode={click}
          selected={focus}
          angle={
            physics ? 0.24 * Math.cos((2 * Math.PI * time) / period) : undefined
          }
        />,
      )}
      {panel && (
        <Explain
          ceiling={ceiling}
          thumbnail={thumbnail}
          input={panel.input}
          ask={panel.ask}
          sim={sim}
          apply={command}
          close={() => show(undefined)}
        />
      )}
      <footer className="liveBottom">
        <small className="tip">
          {selected
            ? selected.label
            : flow
              ? Object.values(snap.nodes).some((n) => n.offline)
                ? "Tap an offline node to restore it."
                : everyday
                  ? "Tap a till to close it · 1 second = 1 simulated minute"
                  : cache
                    ? "Tap " + cache.label + " to take it offline."
                    : "Tap a service to take it offline."
              : physics
                ? "Small-angle model · 14° release · fixed drawing scale"
                : "Explore the drawing with Gemma. No physical model is applied."}
        </small>
        <fieldset className="panel controls" disabled={!!panel}>
          {(physics || flow) && (
            <>
              <button
                aria-label={paused ? "Play" : "Pause"}
                onClick={() => pause(!paused)}
              >
                {paused ? <Play /> : <Pause />}
              </button>
              <button aria-label="Reset" onClick={reset}>
                <RotateCcw />
              </button>
            </>
          )}
          {flow && sim && (
            <>
              {undo && (
                <button
                  aria-label="Undo"
                  onClick={() => {
                    set(undo);
                    rate(undo.snapshot.inputRps);
                    save(undefined);
                    record([]);
                    before.current = undo.snapshot;
                  }}
                >
                  <Undo2 />
                </button>
              )}
              <label className="slide">
                <input
                  aria-label="Traffic"
                  type="range"
                  min="0"
                  max={everyday ? 40 : Math.max(1200, load, ceiling ?? 0)}
                  step={everyday ? 1 : 10}
                  value={load}
                  onChange={(e) => {
                    before.current = snap;
                    rate(+e.target.value);
                    set(step(sim, +e.target.value));
                  }}
                />
                <b>
                  {load} {everyday ? "/min" : "RPS"}
                </b>
              </label>
              {cache && (
                <button
                  role="switch"
                  aria-checked={!!cache.bypassOnFailure}
                  title="Send traffic to the database when the cache is offline"
                  onClick={() => {
                    save(sim);
                    before.current = snap;
                    record([]);
                    set(
                      step(
                        {
                          ...sim,
                          graph: {
                            ...live,
                            nodes: live.nodes.map((n) =>
                              n === cache
                                ? { ...n, bypassOnFailure: !n.bypassOnFailure }
                                : n,
                            ),
                          },
                        },
                        load,
                      ),
                    );
                  }}
                >
                  Fail-open{" "}
                  <strong>{cache.bypassOnFailure ? "On" : "Off"}</strong>
                </button>
              )}
              <button
                aria-label="Compare changes"
                title="Compare changes locally"
                onClick={() => preview(false)}
              >
                <Gauge />
              </button>
            </>
          )}
          {physics && (
            <>
              <label className="slide">
                Length
                <input
                  aria-label="Length"
                  type="range"
                  min=".2"
                  max="3"
                  step=".1"
                  value={length}
                  onChange={(e) => {
                    setLength(+e.target.value);
                    clock(0);
                  }}
                />
                {length.toFixed(1)} m
              </label>
              <select
                aria-label="Gravity"
                value={gravity}
                onChange={(e) => {
                  setGravity(+e.target.value);
                  clock(0);
                }}
              >
                <option value="9.81">Earth</option>
                <option value="1.62">Moon</option>
                <option value="3.71">Mars</option>
              </select>
            </>
          )}
          <button className="ai" onClick={() => preview(true)}>
            <Sparkles />
            {flow ? "Diagnose" : "Explain"}
          </button>
        </fieldset>
      </footer>
    </>
  );
}
