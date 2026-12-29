import {
  useState,
  useMemo,
  useLayoutEffect,
  useRef,
  useEffect,
  type ReactNode,
} from "react";
import {
  MousePointer2,
  ArrowUpRight,
  ArrowRight,
  Download,
  HelpCircle,
  X,
  Plus,
  Trash2,
  Image as Photo,
  PenLine,
  RotateCcw,
  RotateCw,
  RefreshCw,
  Wand2,
} from "lucide-react";
import { Logo } from "./App";
import { Scene } from "./scene";
import { findLimit, interpret, isWaitingStage } from "./sim";
import { extract } from "./ai";
import { Run } from "./Run";
import {
  beginGemmaThinking,
  clearGemmaReaction,
  formatRecognitionSummary,
  subjects,
  exportGraph,
  kinds,
  queueRoles,
  renderRotated,
  rotateGraph,
  visualRole,
  type Page,
  type RecognitionMeta,
} from "./notebook";
import { createWorkspaceSync } from "./workspaceSync";
import type {
  Box,
  Graph,
  Component,
  Review,
  Role,
  Rotation,
} from "../shared/types";

type ProposedFix = {
  label: string;
  assumption: string;
  apply: (g: Graph) => Graph;
};

/**
 * Propose a single concise, user-confirmable correction for common sketch blockers.
 * Never mutates the graph automatically — the user reviews the assumption and clicks Apply.
 */
function suggestFix(g: Graph, check: Review | null): ProposedFix | null {
  if (g.domain === "pendulum") {
    const pivots = g.nodes.filter((n) => n.kind === "pivot");
    const bobs = g.nodes.filter((n) => n.kind === "bob");
    if (pivots.length === 1 && bobs.length > 1) {
      const pivot = pivots[0]!;
      const pcx = pivot.box.x + pivot.box.w / 2;
      const pcy = pivot.box.y + pivot.box.h / 2;
      // Pick the bob with the clearest non-vertical displacement from the pivot.
      const primary = [...bobs].sort((a, b) => {
        const ax = Math.abs(a.box.x + a.box.w / 2 - pcx);
        const bx = Math.abs(b.box.x + b.box.w / 2 - pcx);
        const ad = Math.hypot(ax, a.box.y + a.box.h / 2 - pcy);
        const bd = Math.hypot(bx, b.box.y + b.box.h / 2 - pcy);
        return bx - ax || bd - ad;
      })[0]!;
      return {
        label: `Keep "${primary.label}" as primary bob`,
        assumption: "Removes secondary illustrated swing positions while keeping your sketch photo intact.",
        apply: (old) => ({
          ...old,
          nodes: [pivot, primary],
          edges: [{ from: pivot.id, to: primary.id }],
        }),
      };
    }
    return null;
  }

  if (!check || !check.blockers.length) return null;
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const out = new Map<string, string[]>(g.nodes.map((n) => [n.id, []]));
  const inc = new Map<string, string[]>(g.nodes.map((n) => [n.id, []]));
  for (const e of g.edges) {
    out.get(e.from)?.push(e.to);
    inc.get(e.to)?.push(e.from);
  }

  // 1. Everyday queue waiting stage accidentally typed as client with incoming arrows
  if (g.domain === "queues") {
    const badClient = g.nodes.find(
      (n) => n.kind === "client" && (inc.get(n.id)?.length ?? 0) > 0,
    );
    if (badClient) {
      const role: Role = /\b(wait|bench|seat|lobby|lounge)\b/i.test(
        badClient.label,
      )
        ? "waiting"
        : "line";
      return {
        label: `Treat ${badClient.label} as waiting room`,
        assumption:
          "Only the entry crowd is a client source; stages with incoming arrows hold waiting people.",
        apply: (old) => ({
          ...old,
          nodes: old.nodes.map((n) =>
            n.id === badClient.id
              ? {
                  ...n,
                  kind: "queue",
                  role,
                  capacity: undefined,
                  buffer: undefined,
                }
              : n,
          ),
        }),
      };
    }
  }

  // 2. Mutual 2-node bidirectional loop (e.g. Email Service <-> External API)
  for (const e of g.edges) {
    const reverse = g.edges.find((r) => r.from === e.to && r.to === e.from);
    if (reverse) {
      const a = byId.get(e.from);
      const b = byId.get(e.to);
      if (a && b) {
        // Keep caller -> callee (prefer keeping edge into external/db/cache)
        const preferForward =
          b.kind === "external" ||
          b.kind === "db" ||
          b.kind === "cache" ||
          a.kind !== "external";
        const keep = preferForward ? e : reverse;
        const drop = preferForward ? reverse : e;
        const fromLabel = byId.get(keep.from)!.label;
        const toLabel = byId.get(keep.to)!.label;
        return {
          label: `Use one-way ${fromLabel} → ${toLabel}`,
          assumption:
            "Simulates request/response as a single forward request path so there is no cycle.",
          apply: (old) => ({
            ...old,
            edges: old.edges.filter(
              (x) => !(x.from === drop.from && x.to === drop.to),
            ),
          }),
        };
      }
    }
  }

  // 3. API Gateway / router with multiple outgoing arrows -> lb (with gateway visual)
  const fanout = g.nodes.find((n) => {
    const targets = out.get(n.id) ?? [];
    if (targets.length <= 1 || n.kind === "lb") return false;
    // Skip valid cache-aside pair (api -> cache + db)
    if (n.kind === "api" && targets.length === 2) {
      const kindsSet = new Set(targets.map((t) => byId.get(t)?.kind));
      if (kindsSet.has("cache") && kindsSet.has("db")) return false;
    }
    // Only suggest lb when node has >= 3 outputs or looks like gateway/router/api with service outputs
    const toServices = targets.every((t) => {
      const k = byId.get(t)?.kind;
      return k === "api" || k === "queue" || k === "lb";
    });
    return targets.length >= 3 || toServices;
  });
  if (fanout) {
    return {
      label: `Treat ${fanout.label} as gateway/balancer`,
      assumption: `${fanout.label} will split incoming traffic evenly across its ${out.get(fanout.id)!.length} downstream services.`,
      apply: (old) => ({
        ...old,
        nodes: old.nodes.map((n) =>
          n.id === fanout.id
            ? {
                ...n,
                kind: "lb",
                role:
                  n.role ??
                  (/\b(api|gateway|router|proxy)\b/i.test(n.label)
                    ? "gateway"
                    : "balancer"),
                capacity: undefined,
                buffer: undefined,
              }
            : n,
        ),
      }),
    };
  }

  // 4. Service branching to a cache-aside cache + non-DB (e.g. Email Service -> External API & Redis)
  for (const n of g.nodes) {
    const targets = out.get(n.id) ?? [];
    if (n.kind === "api" && targets.length === 2) {
      const cacheTarget = targets.find((t) => byId.get(t)?.kind === "cache");
      const otherTarget = targets.find((t) => t !== cacheTarget);
      if (cacheTarget && otherTarget && byId.get(otherTarget)?.kind !== "db") {
        const cLabel = byId.get(cacheTarget)!.label;
        const oLabel = byId.get(otherTarget)!.label;
        return {
          label: `Keep ${n.label} → ${oLabel} (unlink ${cLabel})`,
          assumption: `Simulates ${n.label} calling ${oLabel} directly so ${cLabel} remains a clean read-cache route.`,
          apply: (old) => ({
            ...old,
            edges: old.edges.filter(
              (x) => !(x.from === n.id && x.to === cacheTarget),
            ),
          }),
        };
      }
    }
  }

  // 5. Cache-aside shared cache parent missing DB connection
  for (const route of check.routes) {
    if (route.mode !== "aside") continue;
    const cacheParents = inc.get(route.cache) ?? [];
    const missingDbParent = cacheParents.find(
      (pid) => !(out.get(pid) ?? []).includes(route.db),
    );
    if (missingDbParent) {
      const pNode = byId.get(missingDbParent)!;
      const cNode = byId.get(route.cache)!;
      const dbNode = byId.get(route.db)!;
      if ((out.get(missingDbParent)?.length ?? 0) === 1) {
        return {
          label: `Connect ${pNode.label} → ${dbNode.label}`,
          assumption: `Models ${pNode.label} as a read-through cache-aside caller backed by ${dbNode.label}.`,
          apply: (old) => ({
            ...old,
            edges: [...old.edges, { from: missingDbParent, to: route.db }],
          }),
        };
      }
      return {
        label: `Unlink ${pNode.label} → ${cNode.label}`,
        assumption: `Keeps ${cNode.label} dedicated to services sharing ${dbNode.label}.`,
        apply: (old) => ({
          ...old,
          edges: old.edges.filter(
            (x) => !(x.from === missingDbParent && x.to === route.cache),
          ),
        }),
      };
    }
  }

  return null;
}

// Keep the settings slip beside the shape. Narrow pages use the space above or below it.
function useEditorPosition(box?: Box) {
  const frame = useRef<HTMLDivElement>(null);
  const editor = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const drawing = frame.current;
    const slip = editor.current;
    const desk = slip?.offsetParent;
    if (!box || !drawing || !slip || !desk) return;
    const stage = drawing.parentElement!;
    const position = () => {
      const bounds = desk.getBoundingClientRect();
      const page = drawing.getBoundingClientRect();
      const { offsetWidth: w, offsetHeight: h } = slip;
      const x = page.left - bounds.left + (box.x * page.width) / 1000;
      const y = page.top - bounds.top + (box.y * page.height) / 1000;
      const right = x + (box.w * page.width) / 1000;
      const bottom = y + (box.h * page.height) / 1000;
      const gap = 16;
      let left = (x + right - w) / 2;
      let top = (y + bottom - h) / 2;
      if (right + w + gap * 2 <= bounds.width) left = right + gap;
      else if (x >= w + gap * 2) left = x - gap - w;
      else top = y > bounds.height - bottom ? y - h - gap : bottom + gap;
      slip.style.left =
        Math.max(8, Math.min(left, bounds.width - w - 8)) + "px";
      slip.style.top = Math.max(8, Math.min(top, bounds.height - h - 8)) + "px";
    };
    position();
    const resize = new ResizeObserver(position);
    for (const el of [drawing, slip, desk]) resize.observe(el);
    stage.addEventListener("scroll", position);
    return () => {
      resize.disconnect();
      stage.removeEventListener("scroll", position);
    };
  }, [box]);
  return { frame, editor };
}

export function Notebook({
  page,
  home,
  help,
}: {
  page: Page;
  home: () => void;
  help: () => void;
}) {
  const [g, setGraph] = useState(page.graph),
    [live, exportLive] = useState<Graph>(),
    [run, setRun] = useState(!page.photo);
  const [photo, showPhoto] = useState(!!page.photo);
  const [photoSrc, setPhotoSrc] = useState(page.photo);
  const [thumbSrc, setThumbSrc] = useState(page.thumbnail);
  const [aspect, setAspect] = useState(page.aspect);
  const [rotation, setRotation] = useState<Rotation>(page.rotation ?? 0);
  const [sourceText, setSourceText] = useState(page.source);
  const [recognition, setRecognition] = useState<RecognitionMeta | undefined>(
    page.recognition,
  );
  const [initialRun, setInitialRun] = useState(page.initialRun);
  const [extractWarnings, setExtractWarnings] = useState<string[]>(
    page.warnings ?? [],
  );
  const [manuallyRotated, setManuallyRotated] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [rereading, setRereading] = useState(false);
  const [hasManualEdits, setHasManualEdits] = useState(false);
  const [confirmReread, setConfirmReread] = useState(false);
  const [rereadNotice, setRereadNotice] = useState("");
  const [rereadError, setRereadError] = useState("");
  const [connect, link] = useState(false),
    [selected, pick] = useState<string>(),
    [edge, choose] = useState<number>();

  const lastRereadMeta = useRef<{ model: string; elapsedMs: number } | null>(
    null,
  );
  const rereadThinkingDone = useRef<(() => void) | null>(null);
  const syncRef = useRef<ReturnType<typeof createWorkspaceSync> | null>(null);
  if (!syncRef.current) {
    syncRef.current = createWorkspaceSync({
      basePhoto: page.basePhoto,
      initialRotation: page.rotation ?? 0,
      renderPhoto: renderRotated,
      extractSketch: async (blob, signal) => {
        const done = beginGemmaThinking();
        rereadThinkingDone.current = done;
        try {
          const res = await extract(blob, signal);
          lastRereadMeta.current = {
            model: res.model,
            elapsedMs: res.elapsedMs,
          };
          return res;
        } finally {
          done();
          if (rereadThinkingDone.current === done) {
            rereadThinkingDone.current = null;
          }
        }
      },
      callbacks: {
        onStateChange(next) {
          setRotating(next.rotating);
          setRereading(next.rereading);
          setHasManualEdits(next.hasManualEdits);
        },
        onRotationCommitted({ rotation: nextRot, stepDelta, rendered }) {
          setRotation(nextRot);
          setPhotoSrc(rendered.photo);
          setThumbSrc(rendered.thumbnail);
          setAspect(rendered.aspect);
          setManuallyRotated(true);
          setRereadError("");
          setRereadNotice("");
          if (stepDelta !== 0) {
            setGraph((old) => rotateGraph(old, stepDelta));
          }
        },
        onRereadCommitted({
          rotation: finalRot,
          rendered,
          graph: nextGraph,
          warnings,
          source,
        }) {
          const meta = lastRereadMeta.current;
          lastRereadMeta.current = null;
          setRotation(finalRot);
          setPhotoSrc(rendered.photo);
          setThumbSrc(rendered.thumbnail);
          setAspect(rendered.aspect);
          setGraph(nextGraph);
          setExtractWarnings(warnings);
          setManuallyRotated(false);
          setConfirmReread(false);
          setRereadError("");
          setRereadNotice("");
          setSourceText(source);
          setRecognition(
            meta
              ? {
                  model: meta.model,
                  elapsedMs: meta.elapsedMs,
                  nodes: nextGraph.nodes.length,
                  edges: nextGraph.edges.length,
                  domain: nextGraph.domain,
                }
              : undefined,
          );
        },
        onRereadCancelled() {
          lastRereadMeta.current = null;
          setRereadNotice("Re-read cancelled. Your current sketch was kept.");
        },
        onError(message) {
          lastRereadMeta.current = null;
          setRereadError(message);
        },
      },
    });
  }

  useEffect(() => {
    syncRef.current?.activate();
    return () => {
      syncRef.current?.dispose();
      rereadThinkingDone.current?.();
      rereadThinkingDone.current = null;
      clearGemmaReaction();
    };
  }, []);

  // Any manual structural or label edit clears stale extraction warnings and marks graph dirty.
  function set(next: Graph | ((old: Graph) => Graph)) {
    if (!syncRef.current?.recordManualEdit()) return;
    setInitialRun(undefined);
    setExtractWarnings([]);
    setRereadError("");
    setRereadNotice("");
    setConfirmReread(false);
    setGraph(next);
  }

  const flow = g.domain === "systems" || g.domain === "queues";
  const check = useMemo(() => (flow ? interpret(g) : null), [g, flow]);
  // Moving or renaming a shape cannot affect the workload probe.
  const probeKey =
    check && !check.blockers.length
      ? JSON.stringify([
          g.domain,
          check.graph.nodes.map(({ label, box, ...service }) => service),
          g.edges,
        ])
      : null;
  const limit = useMemo(() => {
    if (!probeKey) return null;
    return findLimit(g, g.nodes.find((n) => n.kind === "cache")?.id);
  }, [probeKey]);
  const queues = g.domain === "queues";
  const suggested =
    limit?.demoRps ??
    Math.min(queues ? 10 : 350, limit?.maxPassingRps ?? (queues ? 5 : 100));
  const blocker = g.nodes.some((n) => !n.label.trim())
    ? "Give every object a label."
    : g.edges.length > 48
      ? "Use up to 48 arrows."
      : (check?.blockers[0] ??
        (g.domain === "pendulum" &&
        (g.nodes.length !== 2 ||
          !g.nodes.some((n) => n.kind === "pivot") ||
          !g.nodes.some((n) => n.kind === "bob"))
          ? g.nodes.filter((n) => n.kind === "bob").length > 1
            ? "Multiple bob positions found. Pick one primary bob before waking up."
            : "A pendulum needs one pivot and one bob."
          : undefined));
  const proposal = useMemo(() => suggestFix(g, check), [g, check]);
  const activeWarning =
    rereadError ||
    rereadNotice ||
    extractWarnings[0] ||
    check?.warnings[0] ||
    (page.autoRotated && !manuallyRotated && rotation !== 0
      ? `Auto-rotated ${rotation}° clockwise to upright. Use Rotate or Re-read if needed.`
      : undefined);

  const node = (check?.graph ?? g).nodes.find((n) => n.id === selected);
  const nodeIsWaiting = !!node && isWaitingStage(node, g);
  const { frame, editor } = useEditorPosition(
    !run && !connect ? node?.box : undefined,
  );
  const update = (id: string, fields: Partial<Component>) =>
    set((old) => ({
      ...old,
      nodes: old.nodes.map((n) => (n.id === id ? { ...n, ...fields } : n)),
    }));
  function clear() {
    choose(undefined);
    pick(undefined);
  }
  function select(id: string) {
    choose(undefined);
    if (connect && selected && selected !== id) {
      const same = (e: Graph["edges"][number]) =>
        e.from === selected && e.to === id;
      set({
        ...g,
        edges: g.edges.some(same)
          ? g.edges.filter((e) => !same(e))
          : [...g.edges, { from: selected, to: id }],
      });
      clear();
    } else pick(selected === id ? undefined : id);
  }
  function add() {
    const id = crypto.randomUUID();
    set({
      ...g,
      nodes: [
        ...g.nodes,
        {
          id,
          label: "New",
          kind: flow ? (queues ? "queue" : "api") : "object",
          ...(queues ? { role: "desk" as const } : {}),
          box: { x: 425, y: 40, w: 150, h: 160 },
        },
      ],
    });
    clear();
    link(false);
    pick(id);
  }

  function rotateBy(delta: 90 | 270) {
    if (!page.basePhoto || rereading) return;
    setConfirmReread(false);
    void syncRef.current?.rotate(delta);
  }

  function startReread(confirmed = false) {
    if (!page.basePhoto || rereading || rotating) return;
    if (hasManualEdits && !confirmed) {
      setConfirmReread(true);
      return;
    }
    setConfirmReread(false);
    setRereadError("");
    setRereadNotice("");
    clear();
    link(false);
    void syncRef.current?.reread();
  }

  function cancelReread() {
    syncRef.current?.cancelReread();
  }

  function leaveHome() {
    syncRef.current?.dispose();
    rereadThinkingDone.current?.();
    rereadThinkingDone.current = null;
    clearGemmaReaction();
    home();
  }

  const photoUrl = photo ? photoSrc : undefined;
  const stage = (content: ReactNode) => (
    <div className="stage">
      <div
        ref={frame}
        className={aspect < 2 ? "frame fit" : "frame"}
        style={{
          aspectRatio: aspect,
          width: "min(100%, " + aspect * 100 + "cqh)",
        }}
      >
        {content}
      </div>
    </div>
  );

  const selectedEdge = edge !== undefined ? g.edges[edge] : undefined;
  const edgeFromLabel = selectedEdge
    ? (g.nodes.find((n) => n.id === selectedEdge.from)?.label ??
      selectedEdge.from)
    : "";
  const edgeToLabel = selectedEdge
    ? (g.nodes.find((n) => n.id === selectedEdge.to)?.label ?? selectedEdge.to)
    : "";
  const showReread =
    !!page.basePhoto &&
    (rereading ||
      manuallyRotated ||
      (page.autoRotated && (g.domain === "sketch" || !!blocker)));

  return (
    <main className={"desk " + (photoUrl ? "photodesk" : "")}>
      <header className="deskTop">
        <div className="panel">
          <Logo home={leaveHome} />
          {photoSrc && (
            <>
              <button aria-pressed={photo} onClick={() => showPhoto(true)}>
                <Photo />
                Photo
              </button>
              <button aria-pressed={!photo} onClick={() => showPhoto(false)}>
                <PenLine />
                Doodle
              </button>
            </>
          )}
        </div>
        <div className="panel">
          <button
            onClick={() => {
              clear();
              link(false);
              setInitialRun(undefined);
              clearGemmaReaction();
              setRun(false);
            }}
            title={g.title}
          >
            {run ? "Edit sketch" : subjects[g.domain]}
          </button>
          <button
            aria-label="Export graph"
            onClick={() => exportGraph(run && live ? live : g)}
          >
            <Download />
          </button>
          <button aria-label="Help" onClick={help}>
            <HelpCircle />
          </button>
        </div>
      </header>
      {run ? (
        <Run
          thumbnail={thumbSrc}
          exportLive={exportLive}
          graph={g}
          stage={stage}
          aspect={aspect}
          photo={photoUrl}
          isPhotoSketch={!!page.basePhoto}
          initialRun={initialRun}
          suggested={suggested}
          ceiling={limit?.maxPassingRps}
        />
      ) : (
        <>
          <div className="panel tools">
            <button
              aria-pressed={!connect}
              disabled={rereading}
              onClick={() => {
                clear();
                link(false);
              }}
            >
              <MousePointer2 />
              Select
            </button>
            <button
              aria-pressed={connect}
              disabled={rereading}
              onClick={() => {
                clear();
                link(true);
              }}
            >
              <ArrowUpRight />
              Connect
            </button>
            <button
              onClick={add}
              disabled={g.nodes.length >= 24 || rereading}
              aria-label="Add node"
            >
              <Plus />
            </button>
            {page.basePhoto && (
              <>
                <button
                  onClick={() => rotateBy(270)}
                  disabled={rereading}
                  aria-label="Rotate left 90°"
                  title="Rotate photo left 90°"
                >
                  <RotateCcw />
                </button>
                <button
                  onClick={() => rotateBy(90)}
                  disabled={rereading}
                  aria-label="Rotate right 90°"
                  title="Rotate photo right 90°"
                >
                  <RotateCw />
                </button>
                {showReread && !rereading && (
                  <button
                    onClick={() => startReread(false)}
                    disabled={rotating}
                    title={
                      hasManualEdits
                        ? "Re-run Gemma 4 recognition (replaces manual edits)"
                        : "Re-run Gemma 4 recognition on this orientation"
                    }
                  >
                    <RefreshCw />
                    Re-read
                  </button>
                )}
                {rereading && (
                  <button
                    onClick={cancelReread}
                    className="error"
                    aria-label="Cancel re-read"
                    title="Cancel recognition and keep current sketch"
                  >
                    <RefreshCw className="spin" />
                    Cancel
                  </button>
                )}
              </>
            )}
            <button
              className="primary"
              disabled={!!blocker || rereading || rotating}
              onClick={() => {
                clear();
                setRun(true);
              }}
            >
              Wake up <ArrowRight />
            </button>
          </div>
          {stage(
            <Scene
              graph={g}
              aspect={aspect}
              photo={photoUrl}
              paused
              selected={rereading ? undefined : selected}
              onNode={rereading ? () => {} : select}
              connecting={connect && !rereading ? selected : undefined}
              onMove={
                connect || rereading || rotating
                  ? undefined
                  : (id, box) => update(id, { box })
              }
              onEdge={
                rereading
                  ? undefined
                  : (i) => {
                      clear();
                      choose(i);
                    }
              }
            />,
          )}
          {node && !connect && !rereading && (
            <aside ref={editor} className="panel editor anchored">
              <button
                className="close"
                aria-label="Close settings"
                onClick={clear}
              >
                <X />
              </button>
              <h3>Component</h3>
              <label>
                Label
                <input
                  maxLength={40}
                  value={node.label}
                  onChange={(e) => update(node.id, { label: e.target.value })}
                />
              </label>
              <label>
                Kind
                <select
                  value={node.kind}
                  onChange={(e) => {
                    const nextKind = e.target.value as Component["kind"];
                    update(node.id, {
                      kind: nextKind,
                      role: undefined,
                      capacity: undefined,
                      hitRate: undefined,
                      buffer: undefined,
                      bypassOnFailure: undefined,
                    });
                  }}
                >
                  {kinds.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              {queues && (node.kind === "queue" || node.kind === "client" || node.kind === "lb") && (
                <label>
                  Role
                  <select
                    value={visualRole(node, "queues")}
                    onChange={(e) => {
                      const role = e.target.value as Role;
                      const nextKind: Component["kind"] =
                        role === "crowd"
                          ? "client"
                          : role === "balancer"
                            ? "lb"
                            : "queue";
                      update(node.id, {
                        role,
                        kind: nextKind,
                        capacity: undefined,
                        buffer: undefined,
                      });
                    }}
                  >
                    {queueRoles.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {flow && node.kind !== "client" && !nodeIsWaiting && (
                <label>
                  {queues ? "People/min" : "Requests/s"}
                  <input
                    type="number"
                    min="1"
                    max="100000"
                    value={node.capacity ?? 0}
                    onChange={(e) =>
                      update(node.id, {
                        capacity: Math.min(100000, Number(e.target.value)),
                      })
                    }
                  />
                </label>
              )}
              {queues && nodeIsWaiting && (
                <label>
                  Waiting room
                  <input
                    type="number"
                    min="0"
                    max="100000"
                    value={node.buffer ?? 20}
                    onChange={(e) =>
                      update(node.id, {
                        buffer: Math.max(
                          0,
                          Math.min(100000, Number(e.target.value)),
                        ),
                      })
                    }
                  />
                </label>
              )}
              {node.kind === "cache" && (
                <>
                  <label>
                    Hit rate {Math.round((node.hitRate ?? 0.8) * 100)}%
                    <input
                      type="range"
                      value={(node.hitRate ?? 0.8) * 100}
                      onChange={(e) =>
                        update(node.id, { hitRate: +e.target.value / 100 })
                      }
                    />
                  </label>
                  <label>
                    Fail-open
                    <input
                      type="checkbox"
                      checked={!!node.bypassOnFailure}
                      onChange={(e) =>
                        update(node.id, { bypassOnFailure: e.target.checked })
                      }
                    />
                  </label>
                </>
              )}
              {g.domain === "pendulum" &&
                node.kind === "bob" &&
                g.nodes.filter((n) => n.kind === "bob").length > 1 && (
                  <button
                    className="primary"
                    onClick={() => {
                      const pivot = g.nodes.find((n) => n.kind === "pivot");
                      if (!pivot) return;
                      set({
                        ...g,
                        nodes: [pivot, node],
                        edges: [{ from: pivot.id, to: node.id }],
                      });
                      clear();
                    }}
                  >
                    Use as primary bob
                  </button>
                )}
              <button
                className="error"
                disabled={g.nodes.length < 2}
                onClick={() => {
                  set({
                    ...g,
                    nodes: g.nodes.filter((n) => n.id !== node.id),
                    edges: g.edges.filter(
                      (e) => e.from !== node.id && e.to !== node.id,
                    ),
                  });
                  clear();
                }}
              >
                <Trash2 />
                Remove
              </button>
            </aside>
          )}
          {selectedEdge && edge !== undefined && !rereading && (
            <aside className="panel editor">
              <button
                className="close"
                aria-label="Close arrow editor"
                onClick={clear}
              >
                <X />
              </button>
              <h3>
                {edgeFromLabel} → {edgeToLabel}
              </h3>
              <button
                onClick={() => {
                  set({
                    ...g,
                    edges: g.edges.map((e, i) =>
                      i === edge ? { from: e.to, to: e.from } : e,
                    ),
                  });
                  clear();
                }}
              >
                Reverse arrow ({edgeToLabel} → {edgeFromLabel})
              </button>
              <button
                className="error"
                onClick={() => {
                  set({ ...g, edges: g.edges.filter((_, i) => i !== edge) });
                  clear();
                }}
              >
                <Trash2 />
                Delete arrow
              </button>
            </aside>
          )}
          <footer className="reviewBottom">
            {recognition && !rereading && (
              <div
                className="recognition-summary"
                role="status"
                title={recognition.model}
              >
                {formatRecognitionSummary(recognition, g, hasManualEdits)}
              </div>
            )}
            <div className="panel">
              <select
                aria-label="Experiment"
                disabled={rereading}
                value={g.domain}
                onChange={(e) => {
                  clear();
                  set({ ...g, domain: e.target.value as Graph["domain"] });
                }}
              >
                {Object.entries(subjects).map(([key, val]) => (
                  <option key={key} value={key}>
                    {val}
                  </option>
                ))}
              </select>
              <span
                className={blocker && !rereading && !confirmReread ? "error" : ""}
                role={rereading ? "status" : undefined}
              >
                {rereading
                  ? "Gemma 4 is re-reading your sketch… editing paused"
                  : confirmReread
                    ? "Re-read will replace your manual edits."
                    : connect
                      ? selected
                        ? "Choose destination"
                        : "Choose source"
                      : (blocker ??
                        (flow
                          ? (check?.routes.some((r) => r.mode === "aside")
                              ? "Cache-aside · "
                              : "") +
                            "Start at " +
                            suggested +
                            (g.domain === "queues" ? " people/min" : " requests/s")
                          : g.domain === "pendulum"
                            ? page.basePhoto
                              ? "Ready to swing · length from sketch, Earth gravity (9.81 m/s²)"
                              : "Ready to swing · 1.2 m string, Earth gravity (9.81 m/s²)"
                            : "Select a shape to edit it"))}
              </span>
              {confirmReread && !rereading && (
                <>
                  <button
                    className="suggest"
                    onClick={() => startReread(true)}
                  >
                    Replace &amp; re-read
                  </button>
                  <button onClick={() => setConfirmReread(false)}>
                    Keep edits
                  </button>
                </>
              )}
              {proposal && !connect && !rereading && !confirmReread && (
                <button
                  className="suggest"
                  title={proposal.assumption}
                  onClick={() => {
                    clear();
                    set((old) => proposal.apply(old));
                  }}
                >
                  <Wand2 />
                  {proposal.label}
                </button>
              )}
            </div>
            {confirmReread && !rereading ? (
              <small>
                Confirm to re-run Gemma 4 on this orientation, or keep your current changes.
              </small>
            ) : proposal && !connect && !rereading ? (
              <small>{proposal.assumption}</small>
            ) : activeWarning ? (
              <small className={rereadError ? "error" : ""}>
                {activeWarning}
              </small>
            ) : null}
          </footer>
        </>
      )}
      <small className="source">
        {sourceText} · {subjects[g.domain]}
      </small>
    </main>
  );
}
