import type { Component, Graph, Kind, Role } from "./types";

const LINE_RE =
  /\b(standing\s+line|waiting\s+line|queue\s+line|checkout\s+line|queues?|lines?)\b/i;
const WAITING_RE =
  /\b(wait(?:ing)?(?:\s+(?:area|room|zone|hall|space|lounge|bench))?|bench(?:es)?|seat(?:s|ed|ing)?|lounges?|lobb(?:y|ies)|chairs?|holding\s+(?:area|room))\b/i;
const CHECKOUT_RE =
  /\b(tills?|checkouts?|registers?|cashiers?|baristas?|pos)\b/i;
const DESK_RE =
  /\b(desks?|reception|counters?|windows?|tellers?|kiosks?|booths?|offices?|stations?)\b/i;

/**
 * Infer a visual & semantic role from domain, simulation kind, and label
 * when no explicit valid role was supplied.
 */
export function inferRole(
  dom: Graph["domain"],
  nodeKind: Kind,
  nodeLabel: string,
): Role | undefined {
  const text = nodeLabel.trim();
  if (dom === "queues") {
    if (nodeKind === "client") return "crowd";
    if (nodeKind === "lb") return "balancer";
    if (LINE_RE.test(text)) return "line";
    if (WAITING_RE.test(text)) return "waiting";
    if (CHECKOUT_RE.test(text)) return "checkout";
    if (DESK_RE.test(text)) return "desk";
    return "desk";
  }
  if (dom === "systems") {
    if (nodeKind === "client") return "users";
    if (nodeKind === "lb")
      return /\b(api|gateway|router|edge|proxy)\b/i.test(text)
        ? "gateway"
        : "balancer";
    if (nodeKind === "api") return "service";
    if (nodeKind === "cache") return "cache";
    if (nodeKind === "db") return "database";
    if (nodeKind === "queue") return "queue";
    if (nodeKind === "external") return "external";
  }
  return undefined;
}

/**
 * Resolve a component's effective role, giving an explicit role precedence.
 */
export function resolveRole(node: Component, dom: Graph["domain"]): Role {
  if (node.role) return node.role;
  return inferRole(dom, node.kind, node.label) ?? (dom === "queues" ? "desk" : "service");
}
