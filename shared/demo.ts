import type { Component, Graph, Kind } from "./types";

function node(
  id: string,
  label: string,
  kind: Kind,
  x: number,
  y: number,
  w = 132,
  h = 184,
): Component {
  return { id, label, kind, box: { x: x - w / 2, y: y - h / 2, w, h } };
}
const arrows = (...pairs: string[]) =>
  pairs.map(([from, to]) => ({ from, to }));
const client = node("c", "Users", "client", 78, 500, 120);
const api = node("a", "API", "api", 355, 500);
const redis = node("r", "Redis", "cache", 623, 500);
const db = node("d", "Postgres", "db", 895, 500, 162);
export const exampleGraph: Graph = {
  domain: "systems",
  title: "Bookshop API",
  nodes: [
    client,
    node("l", "Balancer", "lb", 280, 500, 148),
    node("a", "API 1", "api", 492, 260),
    node("b", "API 2", "api", 492, 740),
    node("r", "Redis", "cache", 702, 500),
    node("d", "Postgres", "db", 905, 500, 154),
  ],
  edges: arrows("cl", "la", "lb", "ar", "br", "rd"),
};
export const singleSeriesGraph: Graph = {
  domain: "systems",
  title: "Reading list",
  nodes: [client, api, redis, db],
  edges: arrows("ca", "ar", "rd"),
};
export const singleAsideGraph: Graph = {
  domain: "systems",
  title: "Cache aside",
  nodes: [
    client,
    api,
    node("r", "Redis", "cache", 717, 250),
    node("d", "Postgres", "db", 717, 750, 164),
  ],
  edges: arrows("ca", "ad", "ar"),
};
export const cafe: Graph = {
  domain: "queues",
  title: "Corner café",
  nodes: [
    { ...node("c", "Guests", "client", 165, 500, 156), role: "crowd" },
    { ...node("l", "Host", "lb", 480, 500, 150), role: "balancer" },
    { ...node("a", "Till 1", "queue", 790, 260, 156), role: "checkout" },
    { ...node("b", "Till 2", "queue", 790, 740, 156), role: "checkout" },
  ],
  edges: arrows("cl", "la", "lb"),
};
export const pendulum: Graph = {
  domain: "pendulum",
  title: "Simple pendulum",
  nodes: [
    node("p", "Pivot", "pivot", 500, 125, 110, 110),
    node("b", "Bob", "bob", 500, 810, 100, 140),
  ],
  edges: arrows("pb"),
};
