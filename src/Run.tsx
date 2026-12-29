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
  Comparison,
  Patch,
  DiagnosisInput,
  Diagnosis,
  Result,
} from "../shared/types";
import {
  allowedPatches,
  assessComparison,
  compare,
  createSimulation,
  probeConfig,
  step,
  type ComparisonAssessment,
  type RecoveryStatus,
} from "./sim";
import { diagnose } from "./ai";
import { Scene, type SceneNote } from "./scene";
import {
  DEFAULT_PENDULUM_AMPLITUDE,
  DEFAULT_PENDULUM_LENGTH,
  beginGemmaThinking,
  clearGemmaReaction,
  emptySnapshot,
  label,
  num,
  triggerGemmaOutcome,
  type InitialRunState,
} from "./notebook";

const systemOutcomes: Record<RecoveryStatus, string> = {
  recovered: "Full recovery · no drops or queue growth",
  draining: "Recovering · clearing the queue depth",
  accumulating: "Unsustainable · queue depth is growing",
  partial: "Partial improvement · still dropping requests",
  unimproved: "No improvement at this load",
  healthy: "Already handling this load",
};

const queueOutcomes: Record<RecoveryStatus, string> = {
  recovered: "Full recovery · everyone served, no queue growth",
  draining: "Recovering · clearing waiting people",
  accumulating: "Unsustainable · waiting line is growing",
  partial: "Partial improvement · still turning people away",
  unimproved: "No improvement at this arrival rate",
  healthy: "Already keeping up with arrivals",
};

const STAMP_MS = 5000;

type PreviewedRepair = {
  patch: Patch;
  stats: Comparison;
  assessment: ComparisonAssessment;
  fromGemma: boolean;
  simSnapshot: Sim["snapshot"];
};

type RecoveryStampData = {
  tone: "recovered" | "partial" | "neutral";
  creatureState: "recovered" | "partial" | null;
  title: string;
  dropLine: string;
  throughputLine: string;
  metaLine: string;
};

function buildRecoveryStamp(
  stats: Comparison,
  assessment: ComparisonAssessment,
  everyday: boolean,
  fromGemma: boolean,
): RecoveryStampData {
  const dropWord = everyday ? "turned away" : "dropped";
  const rateUnit = everyday ? "people/min" : "requests/s";
  const itemWord = everyday ? "people" : "requests";
  const provenance = fromGemma ? "Gemma 4 fix" : "Manual change";
  const metaLine = `${provenance} · same load · simulated comparison`;
  const dropLine = `${num(stats.baseline.errorPct)}% → ${num(stats.candidate.errorPct)}% ${dropWord}`;

  if (assessment.status === "recovered") {
    return {
      tone: "recovered",
      creatureState: "recovered",
      title: "Verified recovery",
      dropLine,
      throughputLine: `${num(stats.baseline.completedRps)} → ${num(stats.candidate.completedRps)} ${rateUnit}${everyday ? " served" : ""}`,
      metaLine,
    };
  }
  if (assessment.status === "partial") {
    return {
      tone: "partial",
      creatureState: "partial",
      title: "Partial improvement",
      dropLine,
      throughputLine: everyday
        ? `Still turning away ${num(stats.candidate.droppedRps)} people/min`
        : `Still losing ${num(stats.candidate.droppedRps)} requests/s`,
      metaLine,
    };
  }
  if (assessment.status === "draining") {
    return {
      tone: "partial",
      creatureState: "partial",
      title: "Recovering · clearing backlog",
      dropLine,
      throughputLine: `Clearing ${num(Math.abs(stats.candidate.backlogDelta))} ${everyday ? "waiting people" : "queued requests"}`,
      metaLine,
    };
  }
  if (assessment.status === "accumulating") {
    const reducedDrops =
      stats.candidate.droppedRps < stats.baseline.droppedRps - 1e-6;
    return {
      tone: reducedDrops ? "partial" : "neutral",
      creatureState: reducedDrops ? "partial" : null,
      title: "Unsustainable · queue growing",
      dropLine,
      throughputLine: `+${num(stats.candidate.backlogDelta)} ${itemWord} queued · ${num(stats.candidate.completedRps)} ${rateUnit}`,
      metaLine,
    };
  }
  if (assessment.status === "healthy") {
    return {
      tone: "neutral",
      creatureState: null,
      title: "Change applied · already healthy",
      dropLine: `0% ${dropWord} before and after`,
      throughputLine: `${num(stats.candidate.completedRps)} ${rateUnit}${everyday ? " served" : ""}`,
      metaLine,
    };
  }
  return {
    tone: "neutral",
    creatureState: null,
    title: "No improvement at this load",
    dropLine,
    throughputLine: everyday
      ? `Still turning away ${num(stats.candidate.droppedRps)} people/min`
      : `Still losing ${num(stats.candidate.droppedRps)} requests/s`,
    metaLine,
  };
}

function compatibleSim(candidate: Sim | undefined, graph: Graph): Sim | undefined {
  if (!candidate || candidate.graph.domain !== graph.domain) return undefined;
  if (candidate.graph.nodes.length !== graph.nodes.length) return undefined;
  for (const n of graph.nodes) {
    if (!candidate.snapshot.nodes[n.id]) return undefined;
  }
  return candidate;
}

function matches(a: Patch, b?: Patch | null) {
  return (
    a.target === b?.target &&
    a.action === b.action &&
    (a.action === "revive_node" ||
      (b.action === "scale_node" && a.factor === b.factor))
  );
}

type RunProps = {
  exportLive: (graph: Graph) => void;
  graph: Graph;
  aspect: number;
  photo?: string;
  isPhotoSketch?: boolean;
  initialRun?: InitialRunState;
  thumbnail?: string;
  stage: (child: ReactNode) => ReactNode;
  suggested: number;
  ceiling?: number | null;
};

function Explain({
  ceiling,
  original,
  annotate,
  thumbnail,
  input,
  sim,
  apply,
  close,
  ask,
}: {
  ceiling?: number | null;
  original: Graph;
  annotate: (note?: SceneNote) => void;
  input: DiagnosisInput;
  thumbnail?: string;
  sim?: Sim;
  apply: (p: Patch, previewed?: PreviewedRepair) => void;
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
    const doneThinking = beginGemmaThinking();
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
      })
      .finally(() => {
        doneThinking();
      });
    return () => {
      control.abort();
      doneThinking();
    };
  }, [input, ask, retry, question, thumbnail]);
  const patch = result?.data.patch;
  const best = input.allowed.findIndex((p) => matches(p, patch));
  const index = choice >= 0 ? choice : best;
  const selected = input.allowed[index];
  const stats = useMemo(
    () => (sim && selected ? compare(sim, selected) : null),
    [sim, selected],
  );
  const assessment = useMemo(
    () => (stats ? assessComparison(stats) : null),
    [stats],
  );
  const { step: increment, max } = useMemo(
    () => probeConfig(original),
    [original],
  );
  const queues = original.domain === "queues";
  const isFlow = queues || original.domain === "systems";
  const outcomes = queues ? queueOutcomes : systemOutcomes;
  const timeUnit = queues ? "min" : "s";
  const fromGemma = best >= 0 && index === best;
  const hasMeasuredFailure =
    isFlow &&
    (input.current.droppedRps > 1e-3 ||
      Object.values(input.current.nodes).some(
        (n) =>
          n.offline ||
          n.queued > 0.5 ||
          (n.capacity > 0 && n.incomingRps > n.capacity + 1e-3),
      ));
  const isFailureDiagnosis = ask && hasMeasuredFailure && !question;
  useEffect(() => {
    if (!selected) return;
    annotate({
      target: selected.target,
      circle: true,
      pointer: false,
      text: "",
      ink: fromGemma ? "red" : "blue",
    });
    return () => annotate(undefined);
  }, [selected, fromGemma, annotate]);
  const loading = (ask || retry > 0 || !!question) && !result && !error;
  return (
    <aside
      className={
        "panel diagnosis " +
        (isFailureDiagnosis ? "is-failure" : "is-explanation")
      }
      aria-label="Experiment preview"
    >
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
          Original design passed {ceiling} {queues ? "people/min" : "requests/s"}
          {ceiling === max ? " (test ceiling)" : ""} · tested in steps of{" "}
          {increment} · 10 {timeUnit} measured after 2 {timeUnit} warm-up
        </small>
      )}
      {!!input.allowed.length && (
        <>
          <label>
            {fromGemma ? "Gemma 4 suggestion" : "Local experiment"}
            <select value={index} onChange={(e) => choose(+e.target.value)}>
              <option value={-1} disabled>
                Choose a change
              </option>
              {input.allowed.map((p, i) => (
                <option key={i} value={i}>
                  {label(p, input.graph)}
                  {i === best ? " (Gemma 4)" : ""}
                </option>
              ))}
            </select>
          </label>
          {stats && assessment && (
            <>
              <strong
                className={
                  "outcome " +
                  (assessment.recovered
                    ? "good"
                    : assessment.sustainable
                      ? ""
                      : "error")
                }
                role="status"
              >
                {assessment.accumulating
                  ? outcomes.accumulating
                  : assessment.draining
                    ? outcomes.draining
                    : outcomes[assessment.status]}
              </strong>
              <div className="delta">
                {queues ? "Turned away" : "Dropped"}{" "}
                <strong>
                  {num(stats.baseline.errorPct)}% <ArrowRight />{" "}
                  <span className={assessment.sustainable ? "good" : "error"}>
                    {num(stats.candidate.errorPct)}%
                  </span>
                </strong>
              </div>
              <div className="delta">
                {queues ? "Served" : "Throughput"}{" "}
                <strong>
                  {num(stats.baseline.completedRps)} →{" "}
                  {num(stats.candidate.completedRps)}
                  {queues ? " people/min" : " requests/s"}
                </strong>
              </div>
              <small>
                Same load · adaptive warm-up · 10 {timeUnit} measured
              </small>
              {(assessment.accumulating || assessment.draining) && (
                <div className="delta">
                  {queues ? "Waiting change" : "Queue depth change"}
                  <strong>
                    {assessment.accumulating ? "+" : "−"}
                    {num(Math.abs(stats.candidate.backlogDelta))}{" "}
                    {queues ? "people" : "requests"}
                  </strong>
                </div>
              )}
              <button
                className="primary"
                onClick={() =>
                  apply(
                    selected,
                    sim
                      ? {
                          patch: selected,
                          stats,
                          assessment,
                          fromGemma,
                          simSnapshot: sim.snapshot,
                        }
                      : undefined,
                  )
                }
              >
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
            choose(-1);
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
  isPhotoSketch = false,
  initialRun,
  stage,
  suggested,
  ceiling,
}: RunProps) {
  const everyday = graph.domain === "queues",
    flow = everyday || graph.domain === "systems",
    physics = graph.domain === "pendulum";
  const fresh = () =>
    flow ? step(createSimulation(graph), suggested) : undefined;
  const initialFlowState = useMemo(() => {
    if (!flow) {
      return {
        sim: undefined as Sim | undefined,
        load: suggested,
        before: undefined as Sim["snapshot"] | undefined,
        recent: [] as Command[],
      };
    }
    const carriedLoad =
      initialRun?.load !== undefined &&
      Number.isFinite(initialRun.load) &&
      initialRun.load >= 0
        ? initialRun.load
        : suggested;
    const carriedSim = compatibleSim(initialRun?.sim, graph);
    if (carriedSim) {
      const synced =
        carriedSim.snapshot.inputRps === carriedLoad
          ? carriedSim
          : step(carriedSim, carriedLoad);
      const hasPreexistingFailure =
        synced.snapshot.droppedRps > 1e-3 ||
        Object.values(synced.snapshot.nodes).some((n) => n.offline);
      const healthyBaseline = hasPreexistingFailure
        ? step(createSimulation(graph), carriedLoad).snapshot
        : synced.snapshot;
      return {
        sim: synced,
        load: carriedLoad,
        before: healthyBaseline,
        recent: initialRun?.recent ?? [],
      };
    }
    const initial = step(createSimulation(graph), carriedLoad);
    return {
      sim: initial,
      load: carriedLoad,
      before: initial.snapshot,
      recent: [] as Command[],
    };
  }, []);
  const [sim, set] = useState<Sim | undefined>(() => initialFlowState.sim),
    [load, rate] = useState(() => initialFlowState.load);
  const [undo, save] = useState<Sim>(),
    [recent, record] = useState<Command[]>(() => initialFlowState.recent);
  const [paused, pause] = useState(
      () => physics && matchMedia("(prefers-reduced-motion: reduce)").matches,
    ),
    [focus, inspect] = useState("");
  const [panel, show] = useState<{ input: DiagnosisInput; ask: boolean }>();
  const [note, annotate] = useState<SceneNote>();
  const [stamp, setStamp] = useState<RecoveryStampData | null>(null);
  const stampTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearOutcomeRef = useRef<(() => void) | null>(null);

  function dismissStamp() {
    if (stampTimerRef.current) {
      clearTimeout(stampTimerRef.current);
      stampTimerRef.current = null;
    }
    clearOutcomeRef.current?.();
    clearOutcomeRef.current = null;
    clearGemmaReaction();
    setStamp(null);
  }

  useEffect(
    () => () => {
      if (stampTimerRef.current) clearTimeout(stampTimerRef.current);
      clearOutcomeRef.current?.();
      clearGemmaReaction();
    },
    [],
  );

  const defaultPendulum = useMemo(() => {
    if (!physics || !isPhotoSketch) {
      return { amp: DEFAULT_PENDULUM_AMPLITUDE, len: DEFAULT_PENDULUM_LENGTH };
    }
    const pv = graph.nodes.find((n) => n.kind === "pivot");
    const bb = graph.nodes.find((n) => n.kind === "bob");
    if (!pv || !bb) {
      return { amp: DEFAULT_PENDULUM_AMPLITUDE, len: DEFAULT_PENDULUM_LENGTH };
    }
    const px = pv.box.x + pv.box.w / 2;
    const py = (pv.box.y + pv.box.h / 2) / aspect;
    const bx = bb.box.x + bb.box.w / 2;
    const by = (bb.box.y + bb.box.h / 2) / aspect;
    const rawAngle = Math.atan2(bx - px, Math.max(1, by - py));
    const amp =
      Math.abs(rawAngle) > 0.05
        ? Math.max(-0.6, Math.min(0.6, rawAngle))
        : 0.28;
    const height = 1000 / aspect;
    const bobR = Math.min(bb.box.w, bb.box.h / aspect) * 0.48;
    const maxR = Math.max(60, height - py - bobR - 18);
    const drawn = Math.hypot(bx - px, by - py);
    const len = Number(
      Math.max(0.4, Math.min(2.6, (drawn / maxR) * 3)).toFixed(1),
    );
    return { amp, len };
  }, [physics, isPhotoSketch, graph, aspect]);
  const [amplitude, setAmplitude] = useState(
    () => initialRun?.pendulumAmplitude ?? defaultPendulum.amp,
  );
  const [dragging, setDragging] = useState(false);
  const [length, setLength] = useState(
    () => initialRun?.pendulumLength ?? defaultPendulum.len,
  ),
    [gravity, setGravity] = useState(
      () => initialRun?.pendulumGravity ?? 9.81,
    ),
    [time, clock] = useState(0);
  const held = paused || !!panel;
  const before = useRef(initialFlowState.before);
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
    if (held || dragging || !physics) return;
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
  }, [held, dragging, physics]);
  const snap = sim?.snapshot ?? emptySnapshot;
  const live = sim?.graph ?? graph;
  useEffect(() => exportLive(live), [live, exportLive]);
  const cache = live.nodes.find((n) => n.kind === "cache");
  const hasCheckout =
    everyday &&
    live.nodes.some(
      (n) => n.role === "checkout" || /\b(till|checkout|register)\b/i.test(n.label),
    );
  const total = snap.completedRps + snap.droppedRps;
  const queued = Object.values(snap.nodes).reduce((a, n) => a + n.queued, 0);
  const period = 2 * Math.PI * Math.sqrt(length / gravity);
  function reset() {
    dismissStamp();
    const initial = fresh();
    set(initial);
    before.current = initial?.snapshot;
    save(undefined);
    rate(suggested);
    record([]);
    pause(physics && matchMedia("(prefers-reduced-motion: reduce)").matches);
    setAmplitude(defaultPendulum.amp);
    setDragging(false);
    show(undefined);
    clock(0);
    setLength(defaultPendulum.len);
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
  function applyRepair(patch: Patch, previewed?: PreviewedRepair) {
    if (
      !sim ||
      panel?.input.current !== sim.snapshot ||
      !allowedPatches(sim).some((p) => matches(p, patch))
    )
      return;
    const reused =
      previewed &&
      previewed.simSnapshot === sim.snapshot &&
      matches(previewed.patch, patch);
    const stats = reused ? previewed.stats : compare(sim, patch);
    const assessment = reused
      ? previewed.assessment
      : assessComparison(stats);
    const fromGemma = reused ? previewed.fromGemma : false;
    const nextStamp = buildRecoveryStamp(stats, assessment, everyday, fromGemma);
    dismissStamp();
    command(patch);
    setStamp(nextStamp);
    if (nextStamp.creatureState) {
      clearOutcomeRef.current = triggerGemmaOutcome(
        nextStamp.creatureState,
        STAMP_MS,
      );
    }
    stampTimerRef.current = setTimeout(() => {
      stampTimerRef.current = null;
      setStamp(null);
    }, STAMP_MS);
  }
  function click(id: string) {
    if (panel) return;
    if (!sim || live.nodes.find((n) => n.id === id)?.kind === "client") {
      inspect(id === focus ? "" : id);
      return;
    }
    dismissStamp();
    command({
      action: snap.nodes[id].offline ? "revive_node" : "kill_node",
      target: id,
    });
  }
  function preview(ask: boolean) {
    dismissStamp();
    const gravityName =
      Math.abs(gravity - 9.81) < 0.01
        ? "Earth"
        : Math.abs(gravity - 1.62) < 0.01
          ? "Moon"
          : Math.abs(gravity - 3.71) < 0.01
            ? "Mars"
            : "custom";
    const releaseDeg = Math.round((Math.abs(amplitude) * 180) / Math.PI);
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
          ? `Simple pendulum under the small-angle approximation: current length ${length.toFixed(1)} m, ${gravityName} gravity (${gravity} m/s²), release angle ${releaseDeg}°, measured period ${period.toFixed(2)} s. Explain how the current length and gravity produce this measured period without assuming the student changed any control yet, and suggest one concrete experiment they can try next.`
          : everyday
            ? "Everyday queue simulation. Rates are in people/min; use served, waiting, and turned away. One tick = 0.1 min."
            : flow
              ? "Systems simulation. Rates are in requests/s; use dropped and queue depth. Assume reads."
              : "Explain the sketch. No quantitative simulation.",
      },
    });
  }
  const selected = live.nodes.find((n) => n.id === focus);
  return (
    <>
      <div className="panel metrics">
        {flow ? (
          everyday ? (
            <>
              <span>
                <i className={snap.droppedRps > 0.001 ? "red" : ""} />
                {num(snap.completedRps)} people/min served
              </span>
              <span className={snap.droppedRps > 0.001 ? "error" : ""}>
                {total ? num((100 * snap.droppedRps) / total) : 0}% turned away
              </span>
              <span>{num(queued)} waiting</span>
            </>
          ) : (
            <>
              <span>
                <i className={snap.droppedRps > 0.001 ? "red" : ""} />
                {num(snap.completedRps)} requests/s
              </span>
              <span className={snap.droppedRps > 0.001 ? "error" : ""}>
                {total ? num((100 * snap.droppedRps) / total) : 0}% dropped
              </span>
              <span>Queue depth {num(queued)}</span>
            </>
          )
        ) : physics ? (
          <span>Period {period.toFixed(2)} s</span>
        ) : (
          <span>Exploration · {graph.nodes.length} objects</span>
        )}
      </div>
      {stamp && !panel && (
        <div
          style={{
            position: "absolute",
            top: "102px",
            right: "clamp(24px, 3vw, 44px)",
            zIndex: 5,
            pointerEvents: "none",
          }}
        >
          <div
            className={
              "recovery-stamp" +
              (stamp.tone === "recovered"
                ? " is-recovered"
                : stamp.tone === "partial"
                  ? " is-partial"
                  : "")
            }
            role="status"
            aria-live="polite"
          >
            <span
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "2px",
                textAlign: "left",
                lineHeight: 1.25,
              }}
            >
              <span>{stamp.title}</span>
              <span
                style={{
                  fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
                  fontSize: "0.84rem",
                  fontWeight: 600,
                }}
              >
                {stamp.dropLine}
              </span>
              <span
                style={{
                  fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
                  fontSize: "0.84rem",
                  fontWeight: 500,
                }}
              >
                {stamp.throughputLine}
              </span>
              <span
                style={{
                  fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
                  fontSize: "0.74rem",
                  fontWeight: 500,
                }}
              >
                {stamp.metaLine}
              </span>
            </span>
          </div>
        </div>
      )}
      {stage(
        <Scene
          aspect={aspect}
          graph={live}
          photo={photo}
          paused={held}
          snapshot={sim?.snapshot}
          onNode={click}
          selected={focus}
          notes={panel && note ? [note] : undefined}
          pendulumLength={physics ? length : undefined}
          onSwing={
            physics && !panel
              ? (a, l, phase) => {
                  setLength(l);
                  setAmplitude(a);
                  setDragging(phase === "drag");
                  clock(0);
                }
              : undefined
          }
          angle={
            physics
              ? amplitude * Math.cos((2 * Math.PI * time) / period)
              : undefined
          }
        />,
      )}
      {panel && (
        <Explain
          original={graph}
          annotate={annotate}
          ceiling={ceiling}
          thumbnail={thumbnail}
          input={panel.input}
          ask={panel.ask}
          sim={sim}
          apply={applyRepair}
          close={() => show(undefined)}
        />
      )}
      <footer className="liveBottom">
        <small className="tip">
          {panel
            ? "Paused for review · close the preview to return to the sketch"
            : selected
              ? selected.label
              : flow
                ? Object.values(snap.nodes).some((n) => n.offline)
                  ? everyday
                    ? "Tap a closed station to reopen it."
                    : "Tap an offline node to restore it."
                  : everyday
                    ? hasCheckout
                      ? "Tap a till to close it · 1 second = 1 simulated minute"
                      : "Tap a service station to close it · 1 second = 1 simulated minute"
                    : cache
                      ? "Tap " + cache.label + " to take it offline."
                      : "Tap a service to take it offline."
                : physics
                  ? `Assumed ${length.toFixed(1)} m, ${gravity} m/s² (small-angle model) · drag the bob to change length or release angle`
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
                    dismissStamp();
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
                  aria-label={everyday ? "Arrivals (people/min)" : "Traffic"}
                  type="range"
                  min="0"
                  max={Math.max(
                    everyday ? 40 : 1200,
                    load,
                    Math.ceil((ceiling ?? 0) * 1.5),
                  )}
                  step={everyday ? 1 : 10}
                  value={load}
                  onChange={(e) => {
                    dismissStamp();
                    before.current = snap;
                    rate(+e.target.value);
                    set(step(sim, +e.target.value));
                  }}
                />
                <b>
                  {load} {everyday ? "people/min" : "requests/s"}
                </b>
              </label>
              {cache && (
                <button
                  role="switch"
                  aria-checked={!!cache.bypassOnFailure}
                  title="Send traffic to the database when the cache is offline"
                  onClick={() => {
                    dismissStamp();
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
          <button
            className="ai"
            onClick={() => preview(true)}
            title={
              flow
                ? "Diagnose this simulation with Gemma 4"
                : "Ask Gemma 4 about this sketch"
            }
          >
            <Sparkles aria-hidden="true" />
            {flow ? "Diagnose with Gemma 4" : "Ask Gemma 4"}
          </button>
        </fieldset>
      </footer>
    </>
  );
}
