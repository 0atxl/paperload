import type { CSSProperties } from "react";
import { noise, smooth, type Point } from "../scene/ink";

// An original single-stroke ballpoint alphabet. Units: baseline y=0, x-height -5,
// ascender -9, descender +4. Each glyph is [advance, ...strokes]; strokes are flat x,y lists.
type Glyph = [number, ...number[][]];
const bowl = [4, -4, 3, -5, 1.5, -5, 0.3, -3.6, 0.3, -1.2, 1.5, 0, 3, -0.6, 4, -2.5];
const lobe = [0.5, -3, 1.8, -5, 3.6, -4.6, 4.3, -2.5, 3.6, -0.4, 1.8, 0, 0.5, -1];
const dot = (x: number, y: number) => [x, y, x + 0.12, y + 0.2];
const G: Record<string, Glyph> = {
  a: [5.5, bowl, [4, -5, 4, -1, 4.6, 0]],
  b: [5.2, [0.5, -9, 0.5, 0], lobe],
  c: [4.8, [4, -4.3, 2.8, -5, 1.2, -4.6, 0.3, -2.5, 1.1, -0.4, 2.8, 0, 4, -0.8]],
  d: [5.5, bowl, [4, -9, 4, -1, 4.6, 0]],
  e: [4.8, [0.5, -2.5, 4, -2.6, 3.8, -4.2, 2.4, -5, 0.9, -4.4, 0.3, -2.4, 1, -0.5, 2.6, 0, 4, -0.8]],
  f: [3.8, [3.5, -8.6, 2.5, -9, 1.6, -8.4, 1.4, -6, 1.4, 0], [0, -5, 3.2, -5]],
  g: [5.3, [4, -4, 3, -5, 1.5, -5, 0.3, -3.6, 0.4, -1.4, 1.6, -0.3, 3, -0.8, 4, -2.6], [4, -5, 4, 2.5, 3, 4, 1.2, 3.8, 0.3, 2.8]],
  h: [5, [0.5, -9, 0.5, 0], [0.5, -3, 1.6, -4.8, 3, -5, 3.9, -4, 4, -2, 4, 0]],
  i: [2.4, [1, -5, 1, -0.6, 1.6, 0], dot(1, -7.3)],
  j: [3, [2, -5, 2, 2.6, 1.2, 4, -0.2, 3.6], dot(2, -7.3)],
  k: [4.4, [0.5, -9, 0.5, 0], [3.6, -5, 0.6, -2.2], [1.5, -3, 4, 0]],
  l: [2.6, [1, -9, 1, -0.8, 1.8, 0]],
  m: [6.2, [0.4, -5, 0.4, 0], [0.4, -3.2, 1.3, -4.9, 2.4, -4.6, 2.8, -3, 2.8, 0], [2.8, -3.2, 3.8, -4.9, 4.9, -4.6, 5.3, -3, 5.3, 0]],
  n: [4.8, [0.4, -5, 0.4, 0], [0.4, -3, 1.5, -4.8, 3, -5, 3.8, -4, 3.9, -2, 3.9, 0]],
  o: [4.8, [2.2, -5, 0.8, -4.4, 0.2, -2.5, 0.8, -0.5, 2.2, 0, 3.6, -0.5, 4.2, -2.5, 3.6, -4.4, 2.2, -5, 1.6, -4.8]],
  p: [5, [0.5, -5, 0.5, 4], lobe],
  q: [5.4, bowl, [4, -5, 4, 4, 4.8, 3.2]],
  r: [3.8, [0.5, -5, 0.5, 0], [0.5, -2.8, 1.5, -4.6, 2.8, -5, 3.6, -4.6]],
  s: [4.2, [3.6, -4.4, 2.4, -5, 1, -4.7, 0.7, -3.6, 1.8, -2.7, 3.2, -2, 3.6, -0.9, 2.4, 0, 0.9, -0.2, 0.3, -0.9]],
  t: [3.6, [1.6, -8, 1.6, -1, 2.3, 0, 3.2, -0.3], [0, -5, 3.2, -5.1]],
  u: [5, [0.4, -5, 0.4, -1.6, 1.3, -0.1, 2.6, 0, 3.8, -1.4], [3.9, -5, 3.9, -0.6, 4.5, 0]],
  v: [4.2, [0.2, -5, 2, 0, 3.9, -5]],
  w: [5.8, [0.2, -5, 1.4, 0, 2.8, -3.6, 4.2, 0, 5.4, -5]],
  x: [4.2, [0.4, -5, 3.8, 0], [3.8, -5, 0.4, 0]],
  y: [4.2, [0.3, -5, 2.1, -0.4], [3.9, -5, 2, 1, 1, 3.6, -0.2, 4]],
  z: [4.4, [0.4, -5, 3.8, -5, 0.4, 0, 4, 0]],
  "0": [4.8, [2.2, -7, 0.6, -6, 0.2, -3.5, 0.6, -1, 2.2, 0, 3.8, -1, 4.2, -3.5, 3.8, -6, 2.2, -7]],
  "1": [3.8, [0.8, -5.6, 2.2, -7, 2.2, 0]],
  "2": [4.8, [0.4, -5.6, 1.4, -6.9, 3, -6.9, 3.8, -5.6, 3.4, -4, 0.4, 0, 4.2, 0]],
  "3": [4.6, [0.5, -6.4, 1.8, -7, 3.4, -6.6, 3.6, -5, 2.2, -3.8, 3.8, -2.8, 3.8, -1, 2.2, 0, 0.4, -0.6]],
  "4": [4.8, [3, 0, 3, -7, 0.2, -2, 4.4, -2]],
  "5": [4.6, [3.9, -7, 0.9, -7, 0.6, -4, 2.2, -4.4, 3.7, -3.6, 3.9, -1.4, 2.4, 0, 0.4, -0.6]],
  "6": [4.6, [3.6, -6.6, 2.2, -7, 0.8, -5.8, 0.3, -3, 0.8, -0.7, 2.2, 0, 3.6, -0.8, 3.8, -2.6, 2.4, -4, 0.5, -3]],
  "7": [4.4, [0.3, -7, 4, -7, 1.6, 0]],
  "8": [4.6, [2.2, -3.8, 0.8, -4.8, 1, -6.5, 2.2, -7, 3.4, -6.5, 3.6, -4.8, 2.2, -3.8, 0.5, -2.6, 0.6, -0.6, 2.2, 0, 3.8, -0.6, 3.9, -2.6, 2.2, -3.8]],
  "9": [4.6, [3.8, -4.6, 2.2, -3.6, 0.6, -4.4, 0.6, -6.2, 2.2, -7, 3.6, -6.2, 3.8, -4.6, 3.6, -1.6, 2.4, 0, 0.6, -0.6]],
  "?": [4.2, [0.4, -6, 1.4, -7.2, 3, -7.1, 3.6, -5.8, 2.8, -4.4, 1.9, -3.3, 1.9, -2], dot(1.9, -0.3)],
  "!": [2.2, [1, -7.2, 1, -2.2], dot(1, -0.3)],
  ".": [2, dot(0.8, -0.3)],
  ",": [2, [1, -0.4, 1, 0.4, 0.3, 1.4]],
  "'": [2, [1, -7, 0.8, -5.5]],
  "-": [3.6, [0.4, -2.6, 3, -2.6]],
  "/": [3.6, [0.2, 0.8, 3.4, -7.5]],
  ":": [2.2, dot(1, -4.2), dot(1, -0.3)],
  "%": [5.2, [0.4, 0, 4.4, -7], [1, -7, 0.2, -6, 1, -5, 1.8, -6, 1, -7], [3.8, -2, 3, -1, 3.8, 0, 4.6, -1, 3.8, -2]],
  "→": [6, [0.2, -2.6, 5, -2.6], [3.4, -4, 5.2, -2.6, 3.4, -1.2]],
  "←": [6, [5.4, -2.6, 0.6, -2.6], [2.2, -4, 0.4, -2.6, 2.2, -1.2]],
  "↓": [4, [2, -7, 2, 0], [0.6, -1.8, 2, 0.1, 3.4, -1.8]],
  "×": [4, [0.6, -4, 3.2, -1], [3.2, -4, 0.6, -1]],
  "+": [4.2, [0.4, -2.6, 3.6, -2.6], [2, -4.2, 2, -1]],
  "=": [3.8, [0.4, -3.4, 3.4, -3.4], [0.4, -1.6, 3.4, -1.6]],
  "·": [2, dot(1, -2.6)],
  "(": [2.6, [2, -8, 0.6, -5, 0.6, -1, 2, 1.5]],
  ")": [2.6, [0.6, -8, 2, -5, 2, -1, 0.6, 1.5]],
  "✓": [5, [0.3, -3, 1.8, -0.2, 5, -7]],
  "~": [4.4, [0.3, -2.4, 1.2, -3.2, 2.2, -2.6, 3.2, -2.1, 4.1, -2.9]],
  " ": [2.6],
};
const sharp = new Set("vwxz147→←↓×+/-=k✓");

export type Ink = "blue" | "red" | "green" | "graphite";
export const inks: Record<Ink, string> = {
  blue: "#1f468d",
  red: "#bd3134",
  green: "#3f7d3a",
  graphite: "#4c535f",
};

type Laid = { d: string; delay: number }[];
const cache = new Map<string, { strokes: Laid; width: number }>();

// Lay out text once per (text, seed). Units: 1 = 1/9 of the ascender height.
export function layout(text: string, seed = 1) {
  const key = text + "\u0000" + seed;
  const hit = cache.get(key);
  if (hit) return hit;
  const strokes: Laid = [];
  let x = 0,
    order = 0;
  const chars = [
    ...text
      .toLowerCase()
      .replace(/[−–—]/g, "-")
      .replace(/…/g, "...")
      .replace(/[’‘]/g, "'")
      .replace(/°/g, " deg"),
  ];
  chars.forEach((ch, i) => {
    const glyph = G[ch] ?? G["?"]!;
    const [advance, ...parts] = glyph;
    const s = seed * 13.7 + i * 1.91;
    const rot = noise(s) * 0.07,
      lift = noise(s + 4) * 0.35 + Math.sin(i * 0.45 + seed) * 0.18,
      scale = 1 + noise(s + 9) * 0.05;
    const cos = Math.cos(rot),
      sin = Math.sin(rot);
    for (const flat of parts) {
      const pts: Point[] = [];
      for (let k = 0; k < flat.length; k += 2) {
        const px = flat[k]! * scale,
          py = flat[k + 1]! * scale;
        pts.push({
          x: x + px * cos - py * sin + noise(s + k) * 0.1,
          y: lift + px * sin + py * cos + noise(s + k + 1) * 0.1,
        });
      }
      const d = sharp.has(ch)
        ? "M" + pts.map((p) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" L")
        : smooth(pts);
      strokes.push({ d, delay: order++ });
    }
    x += advance + 0.55 + noise(s + 2) * 0.25;
  });
  const result = { strokes, width: Math.max(0, x - 0.55) };
  cache.set(key, result);
  return result;
}

type HandProps = {
  text: string;
  /** Ascender height in user units (roughly the cap height). */
  size: number;
  ink?: Ink;
  seed?: number;
  /** Animate the strokes being written. Seconds before the first stroke. */
  write?: number;
  /** Seconds per stroke while writing. */
  pace?: number;
  anchor?: "start" | "middle" | "end";
  x?: number;
  y?: number;
  rotate?: number;
  weight?: number;
  className?: string;
  halo?: boolean;
};

// Handwriting inside an SVG. (x, y) is the baseline at the anchor.
export function Hand({
  text,
  size,
  ink = "blue",
  seed = 1,
  write,
  pace = 0.045,
  anchor = "start",
  x = 0,
  y = 0,
  rotate = 0,
  weight = 1,
  className,
  halo,
}: HandProps) {
  const { strokes, width } = layout(text, seed);
  const u = size / 9;
  const dx = anchor === "middle" ? -width / 2 : anchor === "end" ? -width : 0;
  const color = inks[ink];
  const sw = Math.max(0.9, size * 0.085 * weight) / u;
  return (
    <g
      className={"pl-hand" + (write !== undefined ? " pl-writing" : "") + (className ? " " + className : "")}
      transform={`translate(${x} ${y}) rotate(${rotate}) scale(${u}) translate(${dx} 0)`}
      fill="none"
      stroke={color}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {halo && (
        <g stroke="#fffcf3" strokeWidth={sw * 4.2} opacity=".9">
          {strokes.map((s, i) => (
            <path key={i} d={s.d} />
          ))}
        </g>
      )}
      <g strokeWidth={sw}>
        {strokes.map((s, i) => (
          <path
            key={i}
            d={s.d}
            pathLength={write !== undefined ? 1 : undefined}
            style={
              write !== undefined
                ? ({ animationDelay: `${write + s.delay * pace}s` } as CSSProperties)
                : undefined
            }
          />
        ))}
      </g>
    </g>
  );
}

// Handwriting as an inline element for HTML layouts. Keeps a readable text alternative.
export function HandText({
  text,
  size = 22,
  ink = "blue",
  seed = 1,
  write,
  pace,
  className,
  label = true,
}: {
  text: string;
  size?: number;
  ink?: Ink;
  seed?: number;
  write?: number;
  pace?: number;
  className?: string;
  label?: boolean;
}) {
  const { width } = layout(text, seed);
  const u = size / 9;
  const pad = size * 0.25;
  const w = width * u + pad * 2,
    h = size * 1.75;
  return (
    <span className={"pl-handtext " + (className ?? "")}>
      <svg
        width={w}
        height={h}
        viewBox={`${-pad} ${-size - pad * 0.6} ${w} ${h}`}
        aria-hidden="true"
        overflow="visible"
      >
        <Hand text={text} size={size} ink={ink} seed={seed} write={write} pace={pace} />
      </svg>
      {label && <span className="pl-sr">{text}</span>}
    </span>
  );
}
