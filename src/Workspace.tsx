import { useState, useMemo, type ReactNode } from "react";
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
} from "lucide-react";
import { Logo } from "./App";
import { Scene } from "./scene";
import { findLimit, interpret } from "./sim";
import { Run } from "./Run";
import { subjects, exportGraph, kinds, type Page } from "./notebook";
import type { Graph, Component } from "../shared/types";

export function Notebook({
  page,
  home,
  help,
}: {
  page: Page;
  home: () => void;
  help: () => void;
}) {
  const [g, set] = useState(page.graph),
    [live, exportLive] = useState<Graph>(),
    [run, setRun] = useState(!page.photo);
  const [photo, showPhoto] = useState(!!page.photo);
  const [connect, link] = useState(false),
    [selected, pick] = useState<string>(),
    [edge, choose] = useState<number>();
  const flow = g.domain === "systems" || g.domain === "queues";
  const check = useMemo(() => (flow ? interpret(g) : null), [g, flow]);
  const cache = check?.graph.nodes.find((n) => n.kind === "cache");
  const limit = useMemo(
    () =>
      g.domain === "systems" && !check?.blockers.length
        ? findLimit(g, cache?.id ?? "")
        : null,
    [g, check, cache?.id],
  );
  const suggested =
    g.domain === "queues"
      ? 10
      : (limit?.demoRps ?? Math.min(350, limit?.maxPassingRps ?? 100));
  const blocker = g.nodes.some((n) => !n.label.trim())
    ? "Give every object a label."
    : g.edges.length > 48
      ? "Use up to 48 arrows."
      : (check?.blockers[0] ??
        (g.domain === "pendulum" &&
        (g.nodes.length !== 2 ||
          !g.nodes.some((n) => n.kind === "pivot") ||
          !g.nodes.some((n) => n.kind === "bob"))
          ? "Use just one pivot and one bob."
          : undefined));
  const node = (check?.graph ?? g).nodes.find((n) => n.id === selected);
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
          kind: flow ? "api" : "object",
          box: { x: 425, y: 40, w: 150, h: 160 },
        },
      ],
    });
    clear();
    link(false);
    pick(id);
  }
  const aspect = page.aspect;
  const photoUrl = photo ? page.photo : undefined;
  const stage = (content: ReactNode) => (
    <div className="stage">
      <div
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
  return (
    <main className={"desk " + (photoUrl ? "photodesk" : "")}>
      <header className="deskTop">
        <div className="panel">
          <Logo home={home} />
          {page.photo && (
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
          thumbnail={page.thumbnail}
          exportLive={exportLive}
          graph={g}
          stage={stage}
          aspect={aspect}
          photo={photoUrl}
          suggested={suggested}
          ceiling={limit?.maxPassingRps}
        />
      ) : (
        <>
          <div className="panel tools">
            <button
              aria-pressed={!connect}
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
              disabled={g.nodes.length >= 24}
              aria-label="Add node"
            >
              <Plus />
            </button>
            <button
              className="primary"
              disabled={!!blocker}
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
              selected={selected}
              onNode={select}
              connecting={connect ? selected : undefined}
              onMove={connect ? undefined : (id, box) => update(id, { box })}
              onEdge={(i) => {
                clear();
                choose(i);
              }}
            />,
          )}
          {node && !connect && (
            <aside
              className={"panel editor " + (node.box.x > 570 ? "left" : "")}
            >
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
                  onChange={(e) =>
                    update(node.id, {
                      kind: e.target.value as Component["kind"],
                      capacity: undefined,
                      hitRate: undefined,
                      buffer: undefined,
                      bypassOnFailure: undefined,
                    })
                  }
                >
                  {kinds.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              {flow && node.kind !== "client" && (
                <label>
                  Capacity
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
          {edge !== undefined && (
            <aside className="panel editor">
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
                Reverse arrow
              </button>
              <button
                className="error"
                onClick={() => {
                  set({ ...g, edges: g.edges.filter((_, i) => i !== edge) });
                  clear();
                }}
              >
                Delete arrow
              </button>
            </aside>
          )}
          <footer className="reviewBottom">
            <div className="panel">
              <select
                aria-label="Experiment"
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
              <span className={blocker ? "error" : ""}>
                {connect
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
                        (g.domain === "queues" ? " / min" : " RPS")
                      : "Select a shape to edit it"))}
              </span>
            </div>
            {page.warnings?.length ? <small>{page.warnings[0]}</small> : null}
          </footer>
        </>
      )}
      <small className="source">
        {page.source} · {subjects[g.domain]}
      </small>
    </main>
  );
}
