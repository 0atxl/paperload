import type { Box } from "../../shared/types";

export type Point = { x: number; y: number };
export const center = (r: Box) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
export const bound = (x: number, max: number) => Math.max(0, Math.min(max, x));

// Fit in the page's physical coordinate system so ink, lettering and faces
// have the same proportions for upright photos and landscape sketches.
export function project(rect: Box, aspect: number): Box {
  return { ...rect, y: rect.y / aspect, h: rect.h / aspect };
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

// Intersect the tangent with the box before drawing the arrowhead.
function port(rect: Box, aim: Point, gap: number) {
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

export function arrow(from: Box, to: Box, detour: boolean) {
  const a = center(from),
    b = center(to);
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  const nx = dy / length,
    ny = -dx / length;
  const bend = detour
    ? Math.min(120, length * 0.37)
    : Math.min(22, length * 0.095);
  const control = {
    x: (a.x + b.x) / 2 + nx * bend,
    y: (a.y + b.y) / 2 + ny * bend,
  };
  const s = port(from, control, 5),
    t = port(to, control, 6);
  const mid = {
    x: (s.x + 2 * control.x + t.x) / 4,
    y: (s.y + 2 * control.y + t.y) / 4,
  };
  const rotate = (Math.atan2(t.y - control.y, t.x - control.x) * 180) / Math.PI;
  const path = (k: number) =>
    `M${s.x} ${s.y + k} Q${control.x + k * nx} ${control.y + k * ny} ${t.x} ${t.y}`;
  return {
    main: path(0),
    echo: path(1.4),
    mid,
    rotate,
    t,
    span: Math.hypot(s.x - t.x, s.y - t.y),
  };
}
