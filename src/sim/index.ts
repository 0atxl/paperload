import type {
  Command,
  Comparison,
  Graph,
  Limits,
  Patch,
  Sim,
  Snapshot,
  Stats,
  WindowStats,
} from "../../shared/types";
import {
  MAX_BUFFER,
  MAX_CAPACITY,
  interpret,
  isWaitingStage,
  planFor,
} from "./topology";

export { MAX_BUFFER, MAX_CAPACITY, interpret, isWaitingStage };

const dt = 0.1; // seconds for systems, minutes for everyday queues
const tolerance = 1e-6;
const MIN_WARMUP = 20;
const MAX_WARMUP = 500;
const MEASURE_TICKS = 100;

export type ProbeConfig = { step: number; max: number };
export type RecoveryStatus =
  | "recovered"
  | "draining"
  | "partial"
  | "accumulating"
  | "unimproved"
  | "healthy";
export type ComparisonAssessment = {
  status: RecoveryStatus;
  sustainable: boolean;
  recovered: boolean;
  draining: boolean;
  accumulating: boolean;
  baselineOverloaded: boolean;
};

function empty(capacity: number): Stats {
  return {
    incomingRps: 0,
    processedRps: 0,
    droppedRps: 0,
    queued: 0,
    offline: false,
    capacity,
  };
}

export function createSimulation(source: Graph): Sim {
  const { graph, routes, blockers } = interpret(source);
  if (blockers.length) throw new Error(blockers[0]);
  const nodes = Object.fromEntries(
    graph.nodes.map((n) => [n.id, empty(n.capacity!)]),
  );
  return {
    graph,
    routes,
    snapshot: {
      nodes,
      tick: 0,
      inputRps: 0,
      completedRps: 0,
      droppedRps: 0,
      edgeRps: graph.edges.map(() => 0),
    },
  };
}

export function allowedPatches(sim: Sim): Patch[] {
  const choices: Patch[] = [];
  for (const n of sim.graph.nodes) {
    if (n.kind === "client") continue;
    if (sim.snapshot.nodes[n.id]!.offline) {
      choices.push({ action: "revive_node", target: n.id });
    } else if (n.capacity! > 0) {
      for (const factor of [2, 3] as const) {
        if (n.capacity! * factor <= MAX_CAPACITY)
          choices.push({ action: "scale_node", factor, target: n.id });
      }
    }
  }
  return choices;
}

function apply(sim: Sim, command: Command): Sim {
  const { graph, snapshot } = sim;
  const { target, action } = command;
  const node = graph.nodes.find((n) => n.id === target);
  if (!node || node.kind === "client")
    throw new Error("Select a service to change.");
  const prev = snapshot.nodes[target]!;
  if (action === "kill_node") {
    if (prev.offline || Object.keys(command).length !== 2)
      throw new Error("Invalid failure command.");
  } else if (
    !allowedPatches(sim).some((p) => {
      if (p.target !== target || p.action !== action) return false;
      if (p.action === "scale_node") {
        return (
          action === "scale_node" &&
          Object.keys(command).length === 3 &&
          p.factor === command.factor
        );
      }
      return Object.keys(command).length === 2;
    })
  ) {
    throw new Error("This repair is unavailable. Choose another option.");
  }

  const scaled = action === "scale_node";
  const capacity = scaled ? prev.capacity * command.factor : prev.capacity;
  const status = { ...prev, offline: action === "kill_node", capacity };
  return {
    graph: scaled
      ? {
          ...graph,
          nodes: graph.nodes.map((n) => (n === node ? { ...n, capacity } : n)),
        }
      : graph,
    routes: sim.routes,
    snapshot: { ...snapshot, nodes: { ...snapshot.nodes, [target]: status } },
  };
}

function backlog(snapshot: Snapshot) {
  return Object.values(snapshot.nodes).reduce((sum, n) => sum + n.queued, 0);
}

export function step(
  initial: Sim,
  inputRps: number,
  commands: Command[] = [],
): Sim {
  if (!Number.isFinite(inputRps) || inputRps < 0)
    throw new Error("Enter a nonnegative flow rate.");
  const { graph, snapshot: prev, routes } = commands.reduce(apply, initial);
  const { edges } = graph;
  const plan = planFor(graph);
  const nodes: Record<string, Stats> = Object.create(null);
  const { byId } = plan;
  for (const n of graph.nodes) {
    const status = empty(n.capacity!);
    status.offline = prev.nodes[n.id]!.offline;
    if (n.kind === "client") status.incomingRps = inputRps / plan.clientCount;
    nodes[n.id] = status;
  }

  // For everyday queue waiting stages, compute downstream intake headroom in reverse topological order
  // so waiting rooms buffer upstream of service bottlenecks while preserving exact flow conservation.
  const releaseCap = new Map<string, number>();
  if (plan.waiting.size > 0) {
    const avail = new Map<string, number>();
    for (let i = plan.order.length - 1; i >= 0; i--) {
      const id = plan.order[i]!;
      const n = byId.get(id)!;
      const out = plan.outgoing.get(id)!;
      if (nodes[id]!.offline) {
        avail.set(id, 0);
        continue;
      }
      if (plan.waiting.has(id)) {
        const nextId = edges[out[0]!]!.to;
        const waitingSiblings = (plan.incoming.get(nextId) ?? []).filter(
          (pid) => plan.waiting.has(pid) && !nodes[pid]!.offline,
        ).length;
        const downstream =
          (avail.get(nextId) ?? 0) / Math.max(1, waitingSiblings);
        releaseCap.set(id, downstream);
        const freeBufRate = Math.max(
          0,
          (n.buffer! - prev.nodes[id]!.queued) / dt,
        );
        avail.set(id, downstream + freeBufRate);
      } else if (n.kind === "lb") {
        const liveTargets = out
          .map((ei) => edges[ei]!.to)
          .filter((tid) => !nodes[tid]!.offline);
        if (!liveTargets.length) {
          avail.set(id, 0);
        } else {
          const minChild = Math.min(
            ...liveTargets.map((tid) => avail.get(tid) ?? 0),
          );
          avail.set(id, Math.min(n.capacity!, liveTargets.length * minChild));
        }
      } else if (n.kind === "client") {
        avail.set(id, Infinity);
      } else {
        const headroom = Math.max(
          0,
          n.capacity! - prev.nodes[id]!.queued / dt,
        );
        avail.set(id, headroom);
      }
    }
  }

  const edgeRps = edges.map(() => 0);
  let completedRps = 0;
  function send(index: number, rate: number) {
    edgeRps[index] = rate;
    nodes[edges[index]!.to]!.incomingRps += rate;
  }

  for (const id of plan.order) {
    const n = byId.get(id)!;
    const stats = nodes[id]!;
    const out = plan.outgoing.get(id)!;
    const incoming = stats.incomingRps;
    // Keep rates on edges. Backlogs carry actual work between ticks.
    const previous = prev.nodes[id]!.queued;
    if (stats.offline) {
      stats.droppedRps = previous / dt;
      if (n.kind === "cache" && n.bypassOnFailure && out.length)
        send(out[0]!, incoming);
      else stats.droppedRps += incoming;
      continue;
    }
    const work = incoming + previous / dt;
    const limit = plan.waiting.has(id)
      ? (releaseCap.get(id) ?? 0)
      : stats.capacity;
    const processed =
      n.kind === "client" ? work : Math.min(work, limit);
    stats.processedRps = processed;
    const remaining = (work - processed) * dt;
    stats.queued = Math.min(remaining, n.buffer!);
    stats.droppedRps = (remaining - stats.queued) / dt;

    const lookup = plan.aside.get(id);
    if (lookup) {
      const cache = edges[lookup.cache]!.to;
      const bypass = nodes[cache]!.offline && byId.get(cache)!.bypassOnFailure;
      send(bypass ? lookup.db : lookup.cache, processed);
    } else if (n.kind === "cache") {
      const hits = processed * n.hitRate!;
      completedRps += hits;
      const misses = processed - hits;
      const group = plan.shares.get(id);
      if (group) {
        // Charge each API for only its own share of misses. Saturation drops stay at the cache.
        for (const path of group)
          send(
            path.db,
            incoming ? (misses * edgeRps[path.cache]!) / incoming : 0,
          );
      } else {
        send(out[0]!, misses);
      }
    } else if (n.kind === "lb") {
      const live = out.filter((i) => !nodes[edges[i]!.to]!.offline);
      const targets = live.length
        ? live
        : out.filter((i) => {
            const target = byId.get(edges[i]!.to)!;
            return (
              target.kind === "cache" &&
              !!target.bypassOnFailure &&
              plan.outgoing.get(target.id)!.length > 0
            );
          });
      if (!targets.length) stats.droppedRps += processed;
      for (const i of targets) send(i, processed / targets.length);
    } else if (out.length) {
      send(out[0]!, processed);
    } else {
      completedRps += processed;
    }
  }
  const droppedRps = Object.values(nodes).reduce(
    (total, n) => total + n.droppedRps,
    0,
  );
  const snapshot = {
    tick: prev.tick + 1,
    inputRps,
    completedRps,
    droppedRps,
    nodes,
    edgeRps,
  };
  const imbalance =
    backlog(prev) +
    inputRps * dt -
    (backlog(snapshot) + (completedRps + droppedRps) * dt);
  if (Math.abs(imbalance) > tolerance)
    throw new Error("Flow imbalance. Review the diagram connections.");
  return { graph, routes, snapshot };
}

function settled(prev: Snapshot, next: Snapshot) {
  if (
    Math.abs(next.completedRps - prev.completedRps) > tolerance ||
    Math.abs(next.droppedRps - prev.droppedRps) > tolerance
  )
    return false;
  for (const id in next.nodes) {
    if (Math.abs(next.nodes[id]!.queued - prev.nodes[id]!.queued) > tolerance)
      return false;
  }
  return true;
}

function measureWindow(start: Sim, rate: number) {
  let sim = start;
  const prior = backlog(sim.snapshot);
  let completed = 0;
  let dropped = 0;
  for (let i = 0; i < MEASURE_TICKS; i++) {
    sim = step(sim, rate);
    completed += sim.snapshot.completedRps;
    dropped += sim.snapshot.droppedRps;
  }
  const stats: WindowStats = {
    completedRps: completed / MEASURE_TICKS,
    droppedRps: dropped / MEASURE_TICKS,
    errorPct: completed + dropped ? (100 * dropped) / (completed + dropped) : 0,
    backlogDelta: backlog(sim.snapshot) - prior,
  };
  return { sim, stats };
}

function measure(start: Sim, rate: number, command?: Command) {
  let sim = start;
  for (let i = 0; i < MIN_WARMUP; i++)
    sim = step(sim, rate, i === 0 && command ? [command] : []);
  return measureWindow(sim, rate);
}

export function compare(sim: Sim, patch: Patch): Comparison {
  const rate = sim.snapshot.inputRps;
  let base = structuredClone(sim);
  let cand = structuredClone(sim);
  for (let i = 0; i < MAX_WARMUP; i++) {
    const nextBase = step(base, rate);
    const nextCand = step(cand, rate, i === 0 ? [patch] : []);
    const done =
      i + 1 >= MIN_WARMUP &&
      settled(base.snapshot, nextBase.snapshot) &&
      settled(cand.snapshot, nextCand.snapshot);
    base = nextBase;
    cand = nextCand;
    if (done) break;
  }
  return {
    baseline: measureWindow(base, rate).stats,
    candidate: measureWindow(cand, rate).stats,
  };
}

export function assessComparison({
  baseline,
  candidate,
}: Comparison): ComparisonAssessment {
  const baselineOverloaded =
    baseline.droppedRps > tolerance || baseline.backlogDelta > tolerance;
  const accumulating = candidate.backlogDelta > tolerance;
  const dropping = candidate.droppedRps > tolerance;
  const draining = !dropping && candidate.backlogDelta < -tolerance;
  const sustainable = !dropping && !accumulating;
  const recovered = baselineOverloaded && sustainable && !draining;
  const improved =
    baselineOverloaded &&
    (candidate.droppedRps < baseline.droppedRps - tolerance ||
      (baseline.droppedRps <= tolerance &&
        candidate.backlogDelta < baseline.backlogDelta - tolerance));

  let status: RecoveryStatus;
  if (!baselineOverloaded) {
    status = sustainable
      ? "healthy"
      : accumulating
        ? "accumulating"
        : "unimproved";
  } else if (recovered) {
    status = "recovered";
  } else if (draining) {
    status = "draining";
  } else if (accumulating && !dropping) {
    status = "accumulating";
  } else if (improved) {
    status = "partial";
  } else {
    status = "unimproved";
  }
  return {
    status,
    sustainable,
    recovered,
    draining,
    accumulating,
    baselineOverloaded,
  };
}

export function probeConfig(source: Graph): ProbeConfig {
  if (source.domain !== "queues") return { step: 50, max: 3000 };
  const { graph, blockers } = interpret(source);
  if (blockers.length) return { step: 1, max: 60 };
  const outCount = new Map(graph.nodes.map((n) => [n.id, 0]));
  for (const e of graph.edges) outCount.set(e.from, (outCount.get(e.from) ?? 0) + 1);
  let terminalCap = 0;
  for (const n of graph.nodes) {
    if (n.kind === "client" || n.capacity === 0) continue;
    if (outCount.get(n.id) === 0) terminalCap += n.capacity!;
    else if (n.kind === "cache") terminalCap += n.capacity! * n.hitRate!;
  }
  if (terminalCap <= 120)
    return { step: 1, max: Math.max(60, Math.ceil(terminalCap) + 10) };
  if (terminalCap <= 600)
    return { step: 5, max: Math.ceil(terminalCap / 5) * 5 + 25 };
  if (terminalCap <= 3000)
    return { step: 25, max: Math.min(3000, Math.ceil(terminalCap / 25) * 25 + 50) };
  return { step: 50, max: 3000 };
}

export function findLimit(graph: Graph, cacheId = ""): Limits {
  const initial = createSimulation(graph);
  const { step: increment, max } = probeConfig(initial.graph);
  const limits: Limits = {
    maxPassingRps: null,
    firstFailingRps: null,
    demoRps: null,
  };
  const passing: number[] = [];
  for (let rate = increment; rate <= max; rate += increment) {
    const { stats } = measure(initial, rate);
    if (stats.droppedRps > tolerance || stats.backlogDelta > tolerance) {
      limits.firstFailingRps = rate;
      break;
    }
    limits.maxPassingRps = rate;
    passing.push(rate);
  }
  if (!limits.maxPassingRps) return limits;

  const target = Math.max(
    increment,
    Math.floor((limits.maxPassingRps * 0.875) / increment) * increment,
  );
  passing.sort((a, b) => Math.abs(a - target) - Math.abs(b - target) || a - b);

  if (initial.graph.domain === "queues") {
    const explicit = cacheId
      ? initial.graph.nodes.find((n) => n.id === cacheId && n.kind !== "client")
      : undefined;
    if (explicit?.kind === "cache" && !explicit.bypassOnFailure) return limits;
    const byId = new Map(initial.graph.nodes.map((n) => [n.id, n]));
    const behindLb = new Set(
      initial.graph.edges
        .filter((e) => byId.get(e.from)?.kind === "lb")
        .map((e) => e.to),
    );
    const candidates = explicit
      ? [explicit]
      : initial.graph.nodes
          .filter(
            (n) =>
              n.kind !== "client" &&
              n.kind !== "lb" &&
              !isWaitingStage(n, initial.graph),
          )
          .sort(
            (a, b) =>
              Number(behindLb.has(b.id)) - Number(behindLb.has(a.id)) ||
              b.capacity! - a.capacity!,
          );
    const killTarget =
      candidates[0] ?? initial.graph.nodes.find((n) => n.kind !== "client");
    if (!killTarget) return limits;
    for (const rate of passing) {
      const { sim, stats: outage } = measure(initial, rate, {
        action: "kill_node",
        target: killTarget.id,
      });
      if (outage.droppedRps <= tolerance && outage.backlogDelta <= tolerance)
        continue;
      const { stats: recovered } = measure(sim, rate, {
        action: "revive_node",
        target: killTarget.id,
      });
      if (
        recovered.droppedRps <= tolerance &&
        recovered.backlogDelta <= tolerance
      ) {
        limits.demoRps = rate;
        break;
      }
    }
    return limits;
  }

  const cache = initial.graph.nodes.find(
    (n) => n.id === cacheId && n.kind === "cache",
  );
  if (!cache?.bypassOnFailure) return limits;
  for (const rate of passing) {
    const { sim } = measure(initial, rate, {
      action: "kill_node",
      target: cacheId,
    });
    if (
      !graph.nodes.some(
        (n) =>
          n.kind === "db" && sim.snapshot.nodes[n.id]!.droppedRps > tolerance,
      )
    )
      continue;
    const { stats } = measure(sim, rate, {
      action: "revive_node",
      target: cacheId,
    });
    if (stats.droppedRps <= tolerance && stats.backlogDelta <= tolerance) {
      limits.demoRps = rate;
      break;
    }
  }
  return limits;
}
