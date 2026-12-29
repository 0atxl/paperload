import type { Component, Graph, Review, Route } from "../../shared/types";

const systemRates = {
  client: 0,
  lb: 2000,
  api: 400,
  queue: 300,
  cache: 1500,
  db: 250,
  external: 400,
};

function resolve(node: Component, everyday: boolean): Component {
  const n = { ...node, box: { ...node.box } };
  if (n.kind === "client") return { ...n, capacity: 0, buffer: 0 };
  if (n.kind === "pivot" || n.kind === "bob" || n.kind === "object") return n;
  if (everyday) {
    n.capacity ??= n.kind === "lb" ? 1000 : 6;
    n.buffer ??= n.kind === "lb" || n.kind === "cache" ? 0 : 20;
  } else {
    n.capacity ??= systemRates[n.kind];
    n.buffer ??= n.kind === "queue" ? 500 : n.kind === "db" ? 60 : 0;
  }
  if (n.kind === "cache") n.hitRate ??= 0.8;
  return n;
}

type Lookup = { cache: number; db: number };
type Plan = {
  byId: Map<string, Component>;
  order: string[];
  clientCount: number;
  outgoing: Map<string, number[]>;
  aside: Map<string, Lookup>;
  shares: Map<string, Lookup[]>;
};

// Graphs are immutable during a run. A cloned Sim can reconstruct the plan from its graph.
const plans = new WeakMap<Graph, Plan>();

export function interpret(source: Graph): Review {
  const everyday = source.domain === "queues";
  const graph = {
    ...source,
    nodes: source.nodes.map((n) => resolve(n, everyday)),
    edges: source.edges.map((e) => ({ ...e })),
  };
  const { nodes, edges } = graph;
  const blockers: string[] = [];
  const warnings: string[] = [];
  const routes: Route[] = [];
  const result = { graph, blockers, warnings, routes };
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const clientCount = nodes.filter((n) => n.kind === "client").length;
  if (!clientCount) blockers.push("Mark a starting node as a client.");
  if (byId.size !== nodes.length || byId.has("")) {
    blockers.push("Each node needs a unique ID.");
    return result;
  }

  const outgoing = new Map<string, number[]>();
  const incoming = new Map<string, string[]>();
  for (const n of nodes) {
    outgoing.set(n.id, []);
    incoming.set(n.id, []);
    if (!(n.kind in systemRates)) {
      blockers.push("Choose a service type for " + n.label + ".");
    } else if (
      n.kind !== "client" &&
      (!Number.isFinite(n.capacity) ||
        !(n.capacity! > 0) ||
        !Number.isFinite(n.buffer) ||
        n.buffer! < 0)
    ) {
      blockers.push("Check capacity and buffer for " + n.label + ".");
    }
    if (n.kind === "cache" && !(n.hitRate! >= 0 && n.hitRate! <= 1)) {
      blockers.push("Set a hit rate between 0 and 100% for " + n.label + ".");
    }
  }
  edges.forEach(({ from, to }, i) => {
    if (!byId.has(from) || !byId.has(to)) {
      blockers.push("Reconnect the arrow with the missing endpoint.");
    } else if (incoming.get(to)!.includes(from)) {
      blockers.push(
        "Remove the duplicate arrow to " + byId.get(to)!.label + ".",
      );
    } else {
      incoming.get(to)!.push(from);
      outgoing.get(from)!.push(i);
    }
  });
  if (blockers.length) return result;

  const aside = new Map<string, Lookup>();
  const shares = new Map<string, Lookup[]>();
  const target = (index: number) => byId.get(edges[index]!.to)!;
  for (const n of nodes) {
    const out = outgoing.get(n.id)!;
    const parents = incoming.get(n.id)!;
    if (n.kind === "client" && parents.length)
      blockers.push("Remove incoming arrows to " + n.label + ".");
    if (n.kind !== "client" && !parents.length)
      blockers.push("Connect an input to " + n.label + ".");
    if (n.kind === "db" && out.length)
      blockers.push("End the read path at " + n.label + ".");
    if (!out.length) {
      if (n.kind === "api")
        warnings.push(n.label + " completes incoming work here.");
      else if (
        n.kind === "client" ||
        n.kind === "lb" ||
        (n.kind === "queue" && !everyday)
      ) {
        blockers.push("Add an output to " + n.label + ".");
      }
    }
    if (n.kind === "api" && out.length === 2) {
      const cache = out.find(
        (i) =>
          target(i).kind === "cache" && !outgoing.get(target(i).id)!.length,
      );
      const db = out.find((i) => target(i).kind === "db");
      if (cache !== undefined && db !== undefined) {
        const lookup = { cache, db };
        const key = target(cache).id;
        aside.set(n.id, lookup);
        const group = shares.get(key) ?? [];
        group.push(lookup);
        shares.set(key, group);
        routes.push({
          mode: "aside",
          api: n.id,
          cache: key,
          db: target(db).id,
        });
        continue;
      }
    }
    if (out.length > 1 && n.kind !== "lb") {
      blockers.push(
        "Use a balancer for parallel outputs from " +
          n.label +
          " or keep one arrow.",
      );
    }
  }

  // Add cache → DB only to the ordering constraints. The actual sketch stays unchanged.
  const successors = new Map(
    nodes.map((n) => [n.id, outgoing.get(n.id)!.map((i) => edges[i]!.to)]),
  );
  for (const n of nodes.filter((n) => n.kind === "cache")) {
    const out = successors.get(n.id)!;
    const parents = incoming.get(n.id)!;
    const group = shares.get(n.id);
    if (group) {
      const db = target(group[0]!.db).id;
      if (
        group.length !== parents.length ||
        group.some((l) => target(l.db).id !== db)
      ) {
        blockers.push(
          "Route all lookups through " + n.label + " to the same database.",
        );
      }
      if (n.buffer !== 0)
        blockers.push(
          "Set the cache-aside buffer to zero for " + n.label + ".",
        );
      n.bypassOnFailure ??= true;
      out.push(db);
    } else {
      if (out.length === 0)
        blockers.push("Connect " + n.label + " to a database.");
      const backed = out.length === 1 && byId.get(out[0]!)!.kind === "db";
      n.bypassOnFailure ??= backed;
      if (backed) {
        for (const api of parents) {
          if (byId.get(api)!.kind === "api")
            routes.push({ mode: "series", api, cache: n.id, db: out[0]! });
        }
      }
    }
  }
  if (shares.size)
    warnings.push(
      "Cache-aside assumes reads. Only misses need database service.",
    );

  const degree = new Map(nodes.map((n) => [n.id, 0]));
  for (const out of successors.values()) {
    for (const to of out) degree.set(to, degree.get(to)! + 1);
  }
  const order = nodes.filter((n) => degree.get(n.id) === 0).map((n) => n.id);
  for (let cursor = 0; cursor < order.length; cursor++) {
    for (const to of successors.get(order[cursor]!)!) {
      const left = degree.get(to)! - 1;
      degree.set(to, left);
      if (!left) order.push(to);
    }
  }
  if (order.length !== nodes.length)
    blockers.push("Reverse or remove an arrow to break the loop.");
  if (!blockers.length)
    plans.set(graph, { byId, order, clientCount, outgoing, aside, shares });
  return result;
}

export function planFor(graph: Graph): Plan {
  const existing = plans.get(graph);
  if (existing) return existing;
  const review = interpret(graph);
  if (review.blockers.length) throw new Error(review.blockers[0]);
  const plan = plans.get(review.graph)!;
  plans.set(graph, plan);
  return plan;
}
