import type { Box } from "../../shared/types";

export type Point = { x: number; y: number };
export const center = (r: Box) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
export const bound = (x: number, max: number) => Math.max(0, Math.min(max, x));

// Fit in the page's physical coordinate system so ink, lettering and faces
// have the same proportions for upright photos and landscape sketches.
export function project(rect: Box, aspect: number): Box {
  return { ...rect, y: rect.y / aspect, h: rect.h / aspect };
}

// Deterministic noise. Strokes must look hand-made but never jitter between frames.
export function noise(seed: number) {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s) - 0.5;
}

export function outline(w: number, h: number, offset: number) {
  const radius = Math.min(w * 0.12, h * 0.17, 10);
  const x = w / 2,
    y = h / 2,
    r = radius,
    k = offset * Math.min(w / 60, h / 44, 1);
  return `M${-x + r} ${-y + k}
    Q 0 ${-y - 1.6 * k} ${x - r} ${-y}
    Q ${x + k} ${-y} ${x} ${-y + r}
    Q ${x - 1.4 * k} 0 ${x + k} ${y - r}
    Q ${x + k} ${y} ${x - r} ${y + k}
    Q ${-x * 0.25} ${y - 1.5 * k} ${-x + r} ${y}
    Q ${-x} ${y} ${-x} ${y - r}
    Q ${-x - 1.5 * k} 0 ${-x + k} ${-y + r}
    Q ${-x + k} ${-y + k} ${-x + r} ${-y + k} Z`;
}

// Pencil hatching inside a w×h box centred on the origin.
export function hatch(w: number, h: number, seed: number, gap = 7) {
  const parts: string[] = [];
  const span = w + h;
  for (let i = 0, d = -h; d < w; d += gap, i++) {
    const j = noise(seed * 31 + i) * 1.6;
    const x1 = -w / 2 + d + j,
      y1 = h / 2 - 2;
    const x2 = x1 + h * 0.72 + noise(seed + i * 7) * 3,
      y2 = -h / 2 + 2;
    if (span > 0) parts.push(`M${x1} ${y1} L${x2} ${y2}`);
  }
  return parts.join(" ");
}

// Slightly egg-shaped ballpoint circle with an overlapping finish stroke.
export function wobbleCircle(r: number, seed: number, overshoot = 0.18) {
  const steps = 18;
  const pts: Point[] = [];
  for (let i = 0; i <= steps * (1 + overshoot); i++) {
    const a = (i / steps) * Math.PI * 2 - Math.PI / 2 + noise(seed) * 0.4;
    const rr = r * (1 + noise(seed * 3 + i) * 0.035 + (i > steps ? 0.05 : 0));
    pts.push({ x: Math.cos(a) * rr, y: Math.sin(a) * rr * 0.97 });
  }
  return smooth(pts);
}

// Catmull-Rom through points, as cubic Bézier segments.
export function smooth(pts: Point[], closed = false) {
  if (pts.length < 2) return "";
  const p = (i: number) =>
    closed
      ? pts[(i + pts.length) % pts.length]!
      : pts[Math.max(0, Math.min(pts.length - 1, i))]!;
  let d = `M${p(0).x.toFixed(2)} ${p(0).y.toFixed(2)}`;
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const p0 = p(i - 1),
      p1 = p(i),
      p2 = p(i + 1),
      p3 = p(i + 2);
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    d += ` C${c1.x.toFixed(2)} ${c1.y.toFixed(2)} ${c2.x.toFixed(2)} ${c2.y.toFixed(2)} ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

// Hand-drawn selection corners around a w×h box centred on the origin.
export function brackets(w: number, h: number, pad = 9) {
  const x = w / 2 + pad,
    y = h / 2 + pad,
    a = Math.min(22, w * 0.22, h * 0.3);
  return [
    `M${-x + 0.6} ${-y + a} Q${-x - 0.8} ${-y + 1} ${-x + a} ${-y - 0.5}`,
    `M${x - a} ${-y + 0.4} Q${x + 1} ${-y - 0.6} ${x + 0.4} ${-y + a}`,
    `M${x - 0.4} ${y - a} Q${x + 0.9} ${y + 0.8} ${x - a} ${y + 0.3}`,
    `M${-x + a} ${y + 0.6} Q${-x - 1} ${y + 0.4} ${-x - 0.2} ${y - a}`,
  ].join(" ");
}

// Intersect the tangent with the box before drawing the arrowhead.
export function port(rect: Box, aim: Point, gap: number) {
  const p = center(rect);
  const dx = aim.x - p.x,
    dy = aim.y - p.y;
  const scale = Math.min(
    1,
    (rect.w / 2 + gap) / (Math.abs(dx) || 1e-6),
    (rect.h / 2 + gap) / (Math.abs(dy) || 1e-6),
  );
  return { x: p.x + dx * scale, y: p.y + dy * scale };
}

function curve(from: Box, to: Box, control: Point) {
  const s = port(from, control, 5),
    t = port(to, control, 6);
  const mid = {
    x: (s.x + 2 * control.x + t.x) / 4,
    y: (s.y + 2 * control.y + t.y) / 4,
  };
  const rotate = (Math.atan2(t.y - control.y, t.x - control.x) * 180) / Math.PI;
  const dx = t.x - s.x,
    dy = t.y - s.y;
  const length = Math.hypot(dx, dy) || 1;
  const nx = dy / length,
    ny = -dx / length;
  const path = (k: number) =>
    `M${s.x} ${s.y + k} Q${control.x + k * nx} ${control.y + k * ny} ${t.x} ${t.y}`;
  return {
    main: path(0),
    echo: path(1.4),
    mid,
    rotate,
    t,
    s,
    span: Math.hypot(s.x - t.x, s.y - t.y),
  };
}

export function arrow(from: Box, to: Box, detour: boolean, opposing = false) {
  const a = center(from),
    b = center(to);
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  const nx = dy / length,
    ny = -dx / length;
  const bend = detour
    ? Math.min(120, length * 0.37)
    : opposing
      ? Math.max(26, Math.min(54, length * 0.24))
      : Math.min(22, length * 0.095);
  return curve(from, to, {
    x: (a.x + b.x) / 2 + nx * bend,
    y: (a.y + b.y) / 2 + ny * bend,
  });
}

// A route from an upstream node to the database that swings clear of an offline cache.
export function detour(from: Box, to: Box, avoid: Box) {
  const a = center(from),
    b = center(to),
    c = center(avoid);
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  let nx = dy / length,
    ny = -dx / length;
  // Signed distance of the cache centre from the straight route.
  const side = (c.x - a.x) * nx + (c.y - a.y) * ny;
  const extent = Math.abs(nx) * (avoid.w / 2) + Math.abs(ny) * (avoid.h / 2);
  if (Math.abs(side) < 1e-3) {
    // Directly in the way: prefer to pass above.
    if (ny > 0) {
      nx = -nx;
      ny = -ny;
    }
  } else if (side > 0) {
    nx = -nx;
    ny = -ny;
  }
  const clearance = Math.abs(side) - extent;
  const deviation = Math.max(26, 30 - clearance);
  return curve(from, to, {
    x: (a.x + b.x) / 2 + nx * deviation * 2,
    y: (a.y + b.y) / 2 + ny * deviation * 2,
  });
}
