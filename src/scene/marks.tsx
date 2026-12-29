import type { Box, Component, Stats } from "../../shared/types";
import { outline } from "./ink";

export const blue = "#1f468d";
export const red = "#bd3134";
const paper = "#fffcf3";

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

function Face({
  offline,
  busy,
  seed,
}: {
  offline: boolean;
  busy: boolean;
  seed: number;
}) {
  return (
    <g fill="none" stroke="currentColor" strokeWidth="1.9">
      {offline ? (
        <path d="M-14 -5 l7 7 m-7 0 l7 -7 M7 -5 l7 7 m-7 0 l7 -7 M-4 7 Q0 3 4 7" />
      ) : (
        <>
          <g
            className="pl-blink"
            style={{ animationDelay: `-${seed * 0.73}s` }}
          >
            {[-10, 10].map((x) => (
              <g key={x} transform={`translate(${x} -2)`}>
                {busy && (
                  <ellipse rx="4.8" ry="6" strokeWidth="1.35" fill={paper} />
                )}
                <circle
                  r="2.1"
                  cy={busy ? 1 : 0}
                  fill="currentColor"
                  stroke="none"
                />
              </g>
            ))}
          </g>
          {busy ? (
            <ellipse rx="2.4" ry="2.7" cy="6" strokeWidth="1.4" />
          ) : (
            <path d="M-4 4 Q0 10 4 4" />
          )}
        </>
      )}
    </g>
  );
}

export function NodeInk({
  node,
  rect,
  stats,
  focused,
  seed,
  unit,
  photo,
}: {
  node: Component;
  rect: Box;
  stats?: Stats;
  focused: boolean;
  seed: number;
  unit: string;
  photo: boolean;
}) {
  const { w, h } = rect;
  const x = w / 2,
    y = h / 2;
  const off = !!stats?.offline;
  const busy =
    !!stats &&
    !off &&
    stats.capacity > 0 &&
    stats.incomingRps > 0.8 * stats.capacity;
  const dropping = !!stats && !off && stats.droppedRps > 0.00001;
  const color = off || dropping ? red : blue;
  const large = w >= 220 && h >= 120;
  const size = Math.min(h / 68, w / 96, large ? 1.9 : 1.14);
  const capacity = node.buffer ?? (node.kind === "queue" ? 500 : 60);
  const queued = stats?.queued ?? 0;
  const label = node.label.trim() || node.kind;
  const small = h < 32 || w < 44;
  const fontSize = Math.min(
    large ? 34 : 19,
    Math.max(
      small ? 11 : 8,
      Math.min(h * 0.32, (w - 8) / (0.56 * label.length)),
    ),
  );
  const labelWidth = small ? 110 : w - 10;
  const fitText = label.length * fontSize * 0.58 > labelWidth;
  const queueOnLeft = rect.x + w > 984;
  const nearRight = rect.x + w > 954 && !queueOnLeft;
  const hits = (node.hitRate ?? 0.8) * (stats?.processedRps ?? 0);
  return (
    <g color={color}>
      <rect
        x={-x - 5}
        y={-y - 5}
        width={w + 10}
        height={h + 10}
        rx="11"
        stroke={focused ? "#4375ee" : "none"}
        fill={focused ? "#608bff17" : "transparent"}
        className="pl-focus"
        strokeWidth="1.25"
      />
      <g className="pl-react" key={off ? "offline" : "alive"}>
        <path
          className="pl-trace"
          d={outline(w, h, 1)}
          pathLength="1"
          stroke="currentColor"
          strokeWidth="2"
          fill={paper}
          fillOpacity={photo ? 0.78 : 0.87}
        />
        <path
          className="pl-trace"
          d={outline(w, h, -1.18)}
          pathLength="1"
          stroke="currentColor"
          opacity=".73"
          fill="none"
          strokeWidth="1"
        />
        <g transform={`translate(0 ${small ? 0 : -0.185 * h}) scale(${size})`}>
          <Face offline={off} busy={busy} seed={seed} />
        </g>
        <text
          y={small ? y + 15 : 0.155 * h + fontSize * 0.36}
          fontSize={fontSize}
          textAnchor="middle"
          textLength={fitText ? labelWidth : undefined}
          lengthAdjust="spacingAndGlyphs"
          className={small ? "pl-halo" : undefined}
          fill="#192643"
          fontWeight="520"
        >
          {label}
        </text>
        {!off && stats && node.kind === "cache" && rect.y > 22 && (
          <text
            y={-y - (large ? 18 : 12)}
            textAnchor="middle"
            className="pl-halo"
            fill={blue}
            fontSize={large ? 23 : 13}
          >
            {Number(hits.toFixed(1))} hits{unit}
          </text>
        )}
        {busy && (
          <g transform={`translate(${x * 0.79} ${-y}) scale(${size})`}>
            <path
              className="pl-sweat"
              d="M0 -11 Q-10 5 0 5 Q9 5 0 -11Z"
              fill="#cce8ff"
              stroke={blue}
              strokeWidth="1.5"
            />
          </g>
        )}
        {off && (
          <>
            <g transform={`scale(${x} ${y})`}>
              <path
                className="pl-cross"
                d="M-.98 -1.04 L1 1.03 M.96 .87 L-.9 -1.07 M.96 -1.1 Q0 -.07 -1 1.04 M-.87 1.03 L1 -1"
                vectorEffect="non-scaling-stroke"
                stroke={red}
                fill="none"
                opacity=".82"
                strokeWidth="2.7"
                pathLength="1"
              />
            </g>
            <g transform={`translate(0 ${-y - 12}) scale(${size})`}>
              {[-1, 1].map((i) => (
                <path
                  key={i}
                  transform={`translate(${i * 13} 0) rotate(${20 * i})`}
                  stroke={red}
                  strokeWidth="1.3"
                  fill="#fff2d4"
                  d="M0 -6 L2 -2 6 -2 3 1 4 5 0 3 -4 5 -3 1 -6 -2 -2 -2Z"
                />
              ))}
            </g>
          </>
        )}
        {queued > 0.00001 && capacity > 0 && (
          <g transform={`translate(${(queueOnLeft ? -1 : 1) * (x + 11)} 0)`}>
            <rect
              x="-4"
              y={-y}
              width="8"
              height={h}
              rx="2"
              stroke="#213a68"
              fill={paper}
              strokeWidth="1.3"
            />
            <rect
              x="-3"
              y={y - ((h - 2) * queued) / capacity - 1}
              width="6"
              height={((h - 2) * queued) / capacity}
              fill={queued >= capacity ? red : "#db922c"}
            />
            <text
              className="pl-halo"
              x={nearRight ? 5 : 0}
              textAnchor={nearRight ? "end" : "middle"}
              y={-y - (nearRight ? 15 : 8)}
              fill={red}
              fontSize={large ? 23 : 13}
            >
              {Number(queued.toFixed(1))}/{capacity}
            </text>
          </g>
        )}
        {dropping && stats && (
          <g transform={`translate(${x * 0.45} ${y + 18})`}>
            <g className="pl-drop">
              <Letter size={0.8} color={red} />
            </g>
            <text
              y="21"
              textAnchor="middle"
              className="pl-halo"
              fontSize={large ? 23 : 13}
              fill={red}
            >
              −{Number(stats.droppedRps.toFixed(1))}
              {unit}
            </text>
          </g>
        )}
      </g>
    </g>
  );
}
