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
import { interpret, planFor } from "./topology";

export { interpret };

const dt = 0.1; // seconds for systems, minutes for everyday queues
const tolerance = 1e-6;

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
    } else {
      for (const factor of [2, 3] as const) {
        if (n.capacity! * factor <= Number.MAX_SAFE_INTEGER)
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
    const processed =
      n.kind === "client" ? work : Math.min(work, stats.capacity);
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
      if (!live.length) stats.droppedRps += processed;
      for (const i of live) send(i, processed / live.length);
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

function measure(start: Sim, rate: number, command?: Command) {
  let sim = start;
  for (let i = 0; i < 20; i++)
    sim = step(sim, rate, i === 0 && command ? [command] : []);
  const prior = backlog(sim.snapshot);
  let completed = 0;
  let dropped = 0;
  for (let i = 0; i < 100; i++) {
    sim = step(sim, rate);
    completed += sim.snapshot.completedRps;
    dropped += sim.snapshot.droppedRps;
  }
  const stats: WindowStats = {
    completedRps: completed / 100,
    droppedRps: dropped / 100,
    errorPct: completed + dropped ? (100 * dropped) / (completed + dropped) : 0,
    backlogDelta: backlog(sim.snapshot) - prior,
  };
  return { sim, stats };
}

export function compare(sim: Sim, patch: Patch): Comparison {
  const rate = sim.snapshot.inputRps;
  return {
    baseline: measure(structuredClone(sim), rate).stats,
    candidate: measure(structuredClone(sim), rate, patch).stats,
  };
}

export function findLimit(graph: Graph, cacheId: string): Limits {
  const initial = createSimulation(graph);
  const limits: Limits = {
    maxPassingRps: null,
    firstFailingRps: null,
    demoRps: null,
  };
  const passing: number[] = [];
  for (let rate = 50; rate <= 3000; rate += 50) {
    const { stats } = measure(initial, rate);
    if (stats.droppedRps > tolerance || stats.backlogDelta > tolerance) {
      limits.firstFailingRps = rate;
      break;
    }
    limits.maxPassingRps = rate;
    passing.push(rate);
  }
  const cache = initial.graph.nodes.find(
    (n) => n.id === cacheId && n.kind === "cache",
  );
  if (!cache?.bypassOnFailure || !limits.maxPassingRps) return limits;
  const target = Math.floor((limits.maxPassingRps * 0.875) / 50) * 50;
  passing.sort((a, b) => Math.abs(a - target) - Math.abs(b - target) || a - b);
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
