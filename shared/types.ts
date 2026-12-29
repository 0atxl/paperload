export type Kind =
  | "client"
  | "lb"
  | "api"
  | "cache"
  | "queue"
  | "db"
  | "external"
  | "pivot"
  | "bob"
  | "object";
export type Role =
  | "crowd"
  | "line"
  | "waiting"
  | "desk"
  | "checkout"
  | "users"
  | "gateway"
  | "balancer"
  | "service"
  | "cache"
  | "database"
  | "queue"
  | "external";
export type Rotation = 0 | 90 | 180 | 270;
export type Box = { x: number; y: number; w: number; h: number };
export type Component = {
  id: string;
  label: string;
  kind: Kind;
  role?: Role;
  box: Box;
  capacity?: number;
  buffer?: number;
  hitRate?: number;
  bypassOnFailure?: boolean;
};
export type Edge = { from: string; to: string };
export type Graph = {
  domain: "systems" | "queues" | "pendulum" | "sketch";
  title: string;
  nodes: Component[];
  edges: Edge[];
};
export type Patch =
  | { action: "revive_node"; target: string }
  | { action: "scale_node"; target: string; factor: 2 | 3 };
export type Command = Patch | { action: "kill_node"; target: string };
export type Stats = {
  incomingRps: number;
  processedRps: number;
  droppedRps: number;
  queued: number;
  capacity: number;
  offline: boolean;
};
export type Snapshot = {
  tick: number;
  inputRps: number;
  completedRps: number;
  droppedRps: number;
  nodes: Record<string, Stats>;
  edgeRps: number[];
};
export type Route = {
  mode: "series" | "aside";
  api: string;
  cache: string;
  db: string;
};
export type Sim = { graph: Graph; routes: Route[]; snapshot: Snapshot };
export type Review = {
  graph: Graph;
  routes: Route[];
  warnings: string[];
  blockers: string[];
};
export type Limits = {
  maxPassingRps: number | null;
  firstFailingRps: number | null;
  demoRps: number | null;
};
export type WindowStats = {
  backlogDelta: number;
  completedRps: number;
  droppedRps: number;
  errorPct: number;
};
export type Comparison = { baseline: WindowStats; candidate: WindowStats };
export type DiagnosisInput = {
  context?: string;
  graph: Graph;
  routes: Route[];
  before: Snapshot;
  current: Snapshot;
  recent: Command[];
  allowed: Patch[];
};
export type Diagnosis = {
  failureMode: string;
  explanation: string;
  patch: Patch | null;
};
export type Result<T> = {
  data: T;
  warnings: string[];
  rotation?: Rotation;
  model: string;
  elapsedMs: number;
  promptTokens?: number;
  outputTokens?: number;
  thoughtTokens?: number;
};
