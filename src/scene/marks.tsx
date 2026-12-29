import type { CSSProperties } from "react";
import type { Box, Component, Graph, Stats } from "../../shared/types";
import { brackets, hatch, outline, wobbleCircle } from "./ink";
import { Hand } from "../presentation/hand";
import { visualRole } from "../notebook";
import { QueueDoodle, SystemsSilhouette } from "./doodles";

const graphite = "#4c535f";
export const blue = "#1f468d";
export const red = "#bd3134";
export const green = "#3f7d3a";
export const paper = "#fffcf3";

export function Letter({
  size = 1,
  color = blue,
}: {
  size?: number;
  color?: string;
}) {
  return (
    <g
      transform={`scale(${size})`}
      stroke={color}
      strokeWidth="1.3"
      fill={paper}
    >
      <path d="M-8 -5.5 L8 -5.8 L8.2 5.5 L-8 5.7 Z" />
      <path d="M-7.8 -5.4 L0 1 L8 -5.5" fill="none" />
    </g>
  );
}

// A walking ballpoint stick figure, used for people in everyday queues.
export function Person({
  size = 1,
  color = blue,
  walking = true,
}: {
  size?: number;
  color?: string;
  walking?: boolean;
}) {
  return (
    <g
      transform={`scale(${size})`}
      stroke={color}
      strokeWidth="1.35"
      fill="none"
      className={walking ? "pl-walk" : undefined}
    >
      <circle cx="0" cy="-8.6" r="2.4" fill={paper} />
      <path d="M0 -6.2 L0.2 -0.4" />
      <path d="M-3.2 -2.6 L0 -4.6 L3.4 -2.8" />
      <path className="pl-leg a" d="M0.2 -0.4 L-2.6 4.6" />
      <path className="pl-leg b" d="M0.2 -0.4 L2.8 4.6" />
    </g>
  );
}

export type Stress = "calm" | "strained" | "overloaded" | "offline" | "asleep";

export function stressOf(stats: Stats | undefined, asleep: boolean): Stress {
  if (asleep) return "asleep";
  if (!stats) return "calm";
  if (stats.offline) return "offline";
  const util = stats.capacity > 0 ? stats.incomingRps / stats.capacity : 0;
  if (stats.droppedRps > 1e-5 || (stats.queued > 0.5 && (util > 1 || stats.capacity === 0)))
    return "overloaded";
  if (util >= 0.9 || stats.queued > 0.5) return "strained";
  return "calm";
}

export function Face({ stress, seed }: { stress: Stress; seed: number }) {
  if (stress === "asleep")
    return (
      <g fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M-13 -1 q3 2.6 6 0 M7 -1 q3 2.6 6 0" />
        <path d="M-3 6.4 q3 1.4 6 0" strokeWidth="1.5" />
      </g>
    );
  if (stress === "offline")
    return (
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        d="M-14 -5 l7 7 m-7 0 l7 -7 M7 -5 l7 7 m-7 0 l7 -7 M-4 8 Q0 4 4 8"
      />
    );
  const worried = stress === "strained" || stress === "overloaded";
  return (
    <g fill="none" stroke="currentColor" strokeWidth="1.9" className="pl-face">
      <g className="pl-blink" style={{ animationDelay: `-${seed * 0.73}s` }}>
        {[-10, 10].map((x) => (
          <g key={x} transform={`translate(${x} -2)`}>
            {worried && (
              <ellipse rx="4.8" ry="6" strokeWidth="1.35" fill={paper} />
            )}
            <circle
              r="2.1"
              cy={worried ? 1 : 0}
              fill="currentColor"
              stroke="none"
            />
          </g>
        ))}
      </g>
      {stress === "overloaded" && (
        <path d="M-15 -11 l7 2.4 M15 -11 l-7 2.4" strokeWidth="1.5" />
      )}
      {worried ? (
        <ellipse rx="2.4" ry="2.7" cy="6.4" strokeWidth="1.4" />
      ) : (
        <path d="M-4 4 Q0 10 4 4" />
      )}
    </g>
  );
}

const fmt = (v: number) => {
  const r = Math.round(v * 10) / 10;
  return String(r >= 100 ? Math.round(r) : r);
};

/** Wrap multi-word component labels onto at most two balanced lines when narrow. */
function wrapLabel(text: string, w: number, h: number): string[] {
  const words = text.trim().split(/\s+/);
  if (words.length < 2 || h < 42) return [text];
  const singleSize = (w - 12) / (0.56 * text.length);
  if (singleSize >= 12.5) return [text];
  let bestIdx = 1;
  let bestScore = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(" ");
    const b = words.slice(i).join(" ");
    const score = Math.max(a.length, b.length);
    if (score < bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return [words.slice(0, bestIdx).join(" "), words.slice(bestIdx).join(" ")];
}

export type NodeEvent = { kind: "fail" | "recover" | "scale"; key: number };

export function NodeInk({
  node,
  rect,
  stats,
  focused,
  seed,
  unit,
  photo,
  asleep = false,
  domain = "systems",
  event,
  ts = 1,
}: {
  node: Component;
  rect: Box;
  stats?: Stats;
  focused: boolean;
  seed: number;
  unit: string;
  photo: boolean;
  asleep?: boolean;
  domain?: Graph["domain"];
  event?: NodeEvent;
  ts?: number;
}) {
  const { w, h } = rect;
  const x = w / 2,
    y = h / 2;
  const stress = stressOf(stats, asleep);
  const off = stress === "offline";
  const overloaded = stress === "overloaded";
  const everyday = domain === "queues";
  const role = visualRole(node, domain);
  const isWaitingVisual = everyday && (role === "line" || role === "waiting");
  const isQueueDoodle = everyday && node.kind !== "object";
  const faceless = domain === "sketch" || node.kind === "object";
  const color = isQueueDoodle && off ? graphite : off || overloaded ? red : blue;
  const large = w >= 220 && h >= 120;
  const size = Math.min(h / 68, w / 96, large ? 1.9 : 1.14);
  const capacity = node.buffer ?? (node.kind === "queue" ? (everyday ? 20 : 500) : 60);
  const queued = stats?.queued ?? 0;
  const waiting = Math.round(queued);
  const label = node.label.trim() || node.kind;
  const small = h < 32 || w < 44;
  const lines = small || isQueueDoodle ? [label] : wrapLabel(label, w, h);
  const longest = Math.max(...lines.map((l) => l.length), 1);
  const fontSize = Math.min(
    large ? 34 : 19,
    Math.max(
      small ? 11.5 : 10,
      Math.min(
        (lines.length > 1 ? h * 0.2 : h * 0.32),
        (w - 10) / (0.55 * longest),
      ),
    ),
  );
  const labelWidth = small ? 120 : w - 10;
  const labelAbove = small && rect.y > 22;
  const queueOnLeft = rect.x + w > 984;
  const nearRight = rect.x + w > 954 && !queueOnLeft;
  const sink = rect.x + w / 2 > 760;
  const hits = (node.hitRate ?? 0.8) * (stats?.processedRps ?? 0);
  const note = (large ? 20 : 12.5) * ts;
  const util =
    stats && stats.capacity > 0 ? stats.incomingRps / stats.capacity : 0;
  const queueNote =
    everyday && !isWaitingVisual && waiting > 0 && stats
      ? stats.droppedRps > 0.00001
        ? `${fmt(stats.droppedRps)}${unit} turned away`
        : util > 1
          ? `needs ${fmt(stats.incomingRps)} · takes ${fmt(stats.capacity)}${unit}`
          : ""
      : "";
  const showCapacity =
    !(everyday && !isWaitingVisual && waiting > 0) &&
    !!stats &&
    !off &&
    node.kind !== "client" &&
    node.kind !== "lb" &&
    !isWaitingVisual &&
    stats.capacity > 0 &&
    (util >= 0.75 || overloaded);
  const clip = `pl-clip-${node.id.replace(/[^\w-]/g, "")}-${seed}`;
  const react =
    event?.kind === "fail"
      ? "pl-fail"
      : event?.kind === "recover"
        ? "pl-bounce"
        : event?.kind === "scale"
          ? "pl-grow"
          : "";

  // Label vertical placement: inside counter/box normally, above short boxes to avoid arrow overlap.
  const baseLabelY = isQueueDoodle
    ? role === "desk" || role === "checkout" || role === "balancer"
      ? y - Math.max(8, h * 0.14)
      : y - Math.max(6, h * 0.08)
    : faceless
      ? fontSize * 0.34
      : small
        ? labelAbove
          ? -y - 7
          : y + 15
        : lines.length > 1
          ? 0.12 * h
          : (role === "database" ? 0.24 : 0.16) * h + fontSize * 0.34;

  return (
    <g color={color} className={"pl-stress-" + stress}>
      <rect
        x={-x - 8}
        y={-y - 8}
        width={w + 16}
        height={h + 16}
        rx="11"
        fill="transparent"
        stroke="none"
        className="pl-focus"
      />
      <path
        className="pl-hover-brackets"
        d={brackets(w, h)}
        fill="none"
        stroke="#4b74d6"
        strokeWidth="2"
      />
      {focused && (
        <path
          className="pl-select"
          d={brackets(w, h, 10)}
          fill="none"
          stroke="#2f5fd0"
          strokeWidth="2.6"
          pathLength="1"
        />
      )}
      <g className={"pl-react " + react} key={event?.key ?? 0}>
        {isQueueDoodle ? (
          <QueueDoodle
            role={role}
            w={w}
            h={h}
            seed={seed}
            photo={photo}
            stress={stress}
            stats={stats}
            waiting={waiting}
            buffer={capacity}
            large={large}
            asleep={asleep}
            ts={ts}
            recovered={event?.kind === "recover"}
          />
        ) : domain === "systems" ? (
          <SystemsSilhouette
            role={role}
            label={label}
            w={w}
            h={h}
            seed={seed}
            photo={photo}
            clipId={clip}
            overloaded={overloaded}
            off={off}
            large={large}
          />
        ) : (
          <>
            <defs>
              <clipPath id={clip}>
                <path d={outline(w, h, 1)} />
              </clipPath>
            </defs>
            <path
              className="pl-trace pl-body"
              d={outline(w, h, 1)}
              pathLength="1"
              stroke="currentColor"
              strokeWidth="2.1"
              fill={paper}
              fillOpacity={photo ? 0.8 : 0.9}
            />
            <path
              className="pl-trace"
              d={outline(w, h, -1.18)}
              pathLength="1"
              stroke="currentColor"
              opacity=".62"
              fill="none"
              strokeWidth="1"
            />
            {(overloaded || off) && (
              <path
                className="pl-hatch"
                clipPath={`url(#${clip})`}
                d={hatch(w, h, seed, large ? 9 : 6)}
                stroke={red}
                strokeWidth={large ? 1.3 : 0.9}
                opacity={off ? 0.16 : 0.24}
                fill="none"
              />
            )}
          </>
        )}
        {!faceless && !isQueueDoodle && (
          <g
            transform={`translate(0 ${small ? 0 : (role === "database" ? -0.02 : -0.195) * h}) scale(${size})`}
            className="pl-face-wrap"
          >
            <Face stress={stress} seed={seed} />
          </g>
        )}
        {stress === "asleep" && !faceless && !small && !isQueueDoodle && (
          <g
            className="pl-z"
            transform={`translate(${x * 0.62} ${-y * 0.62}) scale(${size})`}
            style={{ animationDelay: `-${(seed * 1.37) % 4}s` } as CSSProperties}
          >
            <Hand text="z" size={9} ink="graphite" seed={seed} />
          </g>
        )}
        {(
          <text
            className={"pl-label" + (small || isQueueDoodle ? " pl-halo" : "")}
            y={baseLabelY}
            fontSize={fontSize}
            textAnchor="middle"
            fill="#192643"
          >
            {lines.map((lineText, idx) => {
              const fit = lineText.length * fontSize * 0.56 > labelWidth;
              return (
                <tspan
                  key={idx}
                  x="0"
                  dy={idx === 0 ? 0 : fontSize * 1.12}
                  textLength={fit ? labelWidth : undefined}
                  lengthAdjust="spacingAndGlyphs"
                >
                  {lineText}
                </tspan>
              );
            })}
          </text>
        )}
        {!off && stats && node.kind === "cache" && rect.y > 22 && (
          <Hand
            text={fmt(hits) + " hits" + unit}
            size={note}
            anchor="middle"
            y={-y - (large ? 14 : 9)}
            ink="blue"
            halo
            seed={seed + 3}
          />
        )}
        {stress === "strained" && !isWaitingVisual && (
          <g transform={`translate(${x * 0.8} ${-y}) scale(${size})`}>
            <path
              className="pl-sweat"
              d="M0 -11 Q-10 5 0 5 Q9 5 0 -11Z"
              fill="#d6eaff"
              stroke={blue}
              strokeWidth="1.5"
            />
          </g>
        )}
        {overloaded && !isWaitingVisual && (
          <g transform={`translate(${x * 0.8} ${-y}) scale(${size})`}>
            {[0, 1].map((i) => (
              <path
                key={i}
                className="pl-sweat falling"
                style={{ animationDelay: `${i * 0.7}s` }}
                d="M0 -11 Q-10 5 0 5 Q9 5 0 -11Z"
                fill="#d6eaff"
                stroke={red}
                strokeWidth="1.4"
              />
            ))}
          </g>
        )}
        {off && (
          <>
            {!(isQueueDoodle && (role === "desk" || role === "checkout")) && (
              <g transform={`scale(${x} ${y})`}>
                <path
                  className="pl-cross a"
                  d="M-.96 -1.02 Q-.1 -.05 1 1.03"
                  vectorEffect="non-scaling-stroke"
                  stroke={red}
                  fill="none"
                  opacity=".86"
                  strokeWidth={large ? 4 : 2.8}
                  pathLength="1"
                />
                <path
                  className="pl-cross b"
                  d="M.97 -1.06 Q.05 -.02 -1 1.02"
                  vectorEffect="non-scaling-stroke"
                  stroke={red}
                  fill="none"
                  opacity=".86"
                  strokeWidth={large ? 4 : 2.8}
                  pathLength="1"
                />
              </g>
            )}
            {!isQueueDoodle && <g transform={`translate(0 ${-y - 12 * size}) scale(${size})`}>
              <g className="pl-orbit">
                {[0, 1, 2].map((i) => (
                  <path
                    key={i}
                    transform={`rotate(${i * 120}) translate(15 0) rotate(${-i * 120 + 15})`}
                    stroke={red}
                    strokeWidth="1.2"
                    fill="#fff2d4"
                    d="M0 -5 L1.6 -1.6 5 -1.6 2.5 0.8 3.4 4.2 0 2.4 -3.4 4.2 -2.5 0.8 -5 -1.6 -1.6 -1.6Z"
                  />
                ))}
              </g>
            </g>}
          </>
        )}
        {showCapacity && stats && (
          <Hand
            className="pl-capacity"
            text={
              overloaded || util > 1
                ? `needs ${fmt(stats.incomingRps)} · takes ${fmt(stats.capacity)}${unit}`
                : `${fmt(stats.incomingRps)} of ${fmt(stats.capacity)}${unit}`
            }
            size={(large ? 17 : 10.5) * ts}
            anchor={sink ? "end" : "middle"}
            x={sink ? x - 2 : 0}
            y={
              y +
              (large ? 30 : 21) +
              (everyday && !isWaitingVisual && waiting > 0 ? (large ? 66 : 40) : 0)
            }
            ink={overloaded || util > 1 ? "red" : "graphite"}
            halo
            seed={seed + 11}
          />
        )}
        {!everyday && queued > 0.00001 && capacity > 0 && (
          <g transform={`translate(${(queueOnLeft ? -1 : 1) * (x + 12)} 0)`}>
            <rect
              x="-4.5"
              y={-y}
              width="9"
              height={h}
              rx="2"
              stroke="#213a68"
              fill={paper}
              strokeWidth="1.3"
            />
            <rect
              className="pl-fill"
              x="-3.2"
              y={y - ((h - 2) * Math.min(queued, capacity)) / capacity - 1}
              width="6.4"
              height={((h - 2) * Math.min(queued, capacity)) / capacity}
              fill={queued >= capacity ? red : "#d58a26"}
            />
            <Hand
              text={`${Math.round(queued)}/${capacity}`}
              size={note}
              x={nearRight ? 5 : 0}
              anchor={nearRight ? "end" : "middle"}
              y={-y - (nearRight ? 14 : 8)}
              ink="red"
              halo
              seed={seed + 5}
            />
          </g>
        )}
        {everyday && !isWaitingVisual && waiting > 0 && (
          <WaitingLine
            count={waiting}
            max={capacity}
            w={w}
            y={y}
            large={large}
            ts={ts}
            full={queued >= capacity - 0.5}
            note={queueNote}
          />
        )}
        {stats && !off && stats.droppedRps > 0.00001 && !everyday && (
          <g transform={`translate(${(queueOnLeft ? -1 : 1) * (x + 12)} ${y - 2})`}>
            <g className="pl-drop">
              <Letter size={large ? 1.2 : 0.8} color={red} />
            </g>
            <g className="pl-drop late">
              <Letter size={large ? 1.2 : 0.8} color={red} />
            </g>
          </g>
        )}
        {stats && !off && stats.droppedRps > 0.00001 && !queueNote &&
          !(showCapacity && (overloaded || util > 1)) && (
          <g transform={`translate(${x * 0.45} ${y + 18})`}>
            <Hand
              text={
                "−" +
                fmt(stats.droppedRps) +
                unit +
                (everyday ? " turned away" : " dropped")
              }
              size={note}
              y={
                everyday
                  ? isWaitingVisual
                    ? (large ? 36 : 22)
                    : large
                      ? 92
                      : 58
                  : large
                    ? 34
                    : 24
              }
              anchor={sink ? "end" : "middle"}
              x={sink ? x * 0.55 - 2 : 0}
              ink="red"
              halo
              seed={seed + 7}
            />
          </g>
        )}
      </g>
    </g>
  );
}

function WaitingLine({
  count,
  max,
  w,
  y,
  large,
  full,
  ts,
  note,
}: {
  ts: number;
  note?: string;
  count: number;
  max: number;
  w: number;
  y: number;
  large: boolean;
  full: boolean;
}) {
  const s = large ? 1.7 : 1;
  const gap = 10.5 * s;
  const fit = Math.max(1, Math.floor((w + 10) / gap));
  const shown = Math.min(count, fit);
  return (
    <g transform={`translate(${-w / 2 + 6 * s} ${y + 22 * s})`} className="pl-line">
      <path
        d={`M-4 ${6 * s} q${(w + 8) / 2} ${2 * s} ${w + 8} 0`}
        stroke="#9aa3b5"
        strokeWidth="1"
        strokeDasharray="2 4"
        fill="none"
      />
      {Array.from({ length: shown }, (_, i) => (
        <g key={i} transform={`translate(${i * gap} 0)`}>
          <Person size={s * 0.9} color={full ? red : blue} walking={false} />
        </g>
      ))}
      <Hand
        text={`${count} waiting · room for ${max}`}
        size={(large ? 16 : 10) * ts}
        y={large ? 34 : 20}
        x={w / 2 - 6 * s}
        anchor="middle"
        ink={full ? "red" : "graphite"}
        halo
      />
      {note && (
        <Hand
          text={note}
          size={(large ? 16 : 10) * ts}
          y={(large ? 34 : 20) + (large ? 22 : 14) * ts}
          x={w / 2 - 6 * s}
          anchor="middle"
          ink="red"
          halo
        />
      )}
    </g>
  );
}

export function PendulumInk({
  rect,
  pivot,
  label,
  seed,
  focused,
}: {
  rect: Box;
  pivot: boolean;
  label: string;
  seed: number;
  focused: boolean;
}) {
  const r = Math.min(rect.w, rect.h) * 0.48;
  return (
    <>
      <rect
        className="pl-focus"
        x={-rect.w / 2}
        y={-rect.h / 2}
        width={rect.w}
        height={rect.h}
        rx={6}
        stroke="transparent"
        fill="transparent"
      />
      {focused && (
        <path
          className="pl-select"
          d={wobbleCircle(pivot ? 40 : r + 12, seed + 4, 0.12)}
          fill="none"
          stroke="#2f5fd0"
          strokeWidth="2.4"
          pathLength="1"
        />
      )}
      {pivot ? (
        <g stroke={blue} strokeWidth="2" fill="none" className="pl-trace-group">
          <path className="pl-trace" pathLength="1" d="M-52 -1 Q-6 1.6 52 -1.4" />
          <path className="pl-trace" pathLength="1" d="M-50 1 Q0 2.4 50 0.4" strokeWidth="0.9" opacity=".6" />
          {Array.from({ length: 13 }, (_, i) => (
            <path
              key={i}
              d={`M${-50 + i * 8} -2 l${6 + (i % 3) * 0.6} -7`}
              strokeWidth="1.2"
            />
          ))}
          <circle r="4.6" fill="#fff9eb" />
        </g>
      ) : (
        <g stroke={blue} strokeWidth="2" fill="none">
          <path className="pl-trace" pathLength="1" d={wobbleCircle(r, seed)} fill="#eef1fb" />
          <path d={wobbleCircle(r - 2.4, seed + 9, 0.05)} strokeWidth="0.9" opacity=".55" />
          <path
            d={[0.38, 0.52, 0.66, 0.8]
              .map((k) => {
                const d = k * r,
                  half = Math.sqrt(r * r - d * d) * 0.82,
                  cx = d * 0.707,
                  cy = d * 0.707;
                return `M${cx + half * 0.707} ${cy - half * 0.707} L${cx - half * 0.707} ${cy + half * 0.707}`;
              })
              .join(" ")}
            strokeWidth="0.9"
            opacity=".3"
          />
          <g transform={`scale(${r / 29})`} fill={blue}>
            <circle cx="-9" cy="-3" r="1.3" stroke="none" />
            <circle cx="9" cy="-3" r="1.3" stroke="none" />
            <path d="M-4 4 Q0 9 4 4" fill="none" strokeWidth="1.6" />
          </g>
        </g>
      )}
      <Hand
        text={label}
        size={15}
        x={pivot ? 60 : r + 12}
        y={5}
        ink="blue"
        halo
        seed={seed + 2}
      />
    </>
  );
}
