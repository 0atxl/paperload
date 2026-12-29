import type { CSSProperties } from "react";
import type { Role, Stats } from "../../shared/types";
import { hatch, noise, outline } from "./ink";
import { Hand } from "../presentation/hand";
import { Face, Person, blue, green, paper, red, type Stress } from "./marks";

/** Deterministic wobbly cloud path for external services, fitting inside [-w/2, w/2] x [-h/2, h/2]. */
function cloudPath(w: number, h: number, seed: number, inset = 0) {
  const rx = Math.max(12, w / 2 - inset);
  const ry = Math.max(10, h / 2 - inset);
  const bumps = 8;
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < bumps; i++) {
    const a = (i / bumps) * Math.PI * 2;
    const j = 1 + noise(seed * 13 + i) * 0.08;
    pts.push({ x: Math.cos(a) * rx * j, y: Math.sin(a) * ry * j });
  }
  let d = `M${pts[0]!.x.toFixed(1)} ${pts[0]!.y.toFixed(1)}`;
  for (let i = 0; i < bumps; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % bumps]!;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const len = Math.hypot(mx, my) || 1;
    const puff = Math.min(rx, ry) * (0.26 + noise(seed * 7 + i) * 0.06);
    const cx = mx + (mx / len) * puff;
    const cy = my + (my / len) * puff;
    d += ` Q${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
  }
  return d + " Z";
}

/** Chamfered octagonal box path for caches. */
function cachePath(w: number, h: number, offset: number) {
  const x = w / 2;
  const y = h / 2;
  const c = Math.min(13, w * 0.16, h * 0.22);
  const k = offset * Math.min(w / 60, h / 44, 1);
  return `M${-x + c} ${-y + k} L${x - c} ${-y} L${x + k} ${-y + c} L${x} ${y - c} L${x - c} ${y + k} L${-x + c} ${y} L${-x - k} ${y - c} L${-x} ${-y + c} Z`;
}

/** Database cylinder outer silhouette path (used for fill + clip). */
function dbBodyPath(w: number, h: number, offset: number) {
  const x = w / 2;
  const y = h / 2;
  const ry = Math.min(12, h * 0.18);
  const k = offset * 0.8;
  return `M${-x} ${-y + ry}
    Q 0 ${-y - ry * 0.9 + k} ${x} ${-y + ry}
    L${x + k * 0.6} ${y - ry}
    Q 0 ${y + ry * 0.9 + k} ${-x} ${y - ry} Z`;
}

/** Systems silhouette container (database cylinder, cache container, cloud, gateway, browser, queue pipe, service box). */
export function SystemsSilhouette({
  role,
  label,
  w,
  h,
  seed,
  photo,
  clipId,
  overloaded,
  off,
  large,
}: {
  role: Role;
  label: string;
  w: number;
  h: number;
  seed: number;
  photo: boolean;
  clipId: string;
  overloaded: boolean;
  off: boolean;
  large: boolean;
}) {
  const x = w / 2;
  const y = h / 2;
  const fillOpacity = photo ? 0.78 : 0.92;
  const ry = Math.min(12, h * 0.18);
  const isBrowser =
    role === "users" &&
    /\b(front|web|browser|app|mobile|ui|client)\b/i.test(label);

  let mainPath = outline(w, h, 1);
  let echoPath = outline(w, h, -1.18);
  if (role === "database") {
    mainPath = dbBodyPath(w, h, 0.8);
    echoPath = dbBodyPath(w, h, -1.0);
  } else if (role === "cache") {
    mainPath = cachePath(w, h, 0.9);
    echoPath = cachePath(w, h, -1.0);
  } else if (role === "external") {
    mainPath = cloudPath(w, h, seed, 1);
    echoPath = cloudPath(w, h, seed + 5, 2.5);
  }

  return (
    <>
      <defs>
        <clipPath id={clipId}>
          <path d={mainPath} />
        </clipPath>
      </defs>
      <path
        className="pl-trace pl-body"
        d={mainPath}
        pathLength="1"
        stroke="currentColor"
        strokeWidth="2.1"
        fill={paper}
        fillOpacity={fillOpacity}
      />
      <path
        className="pl-trace"
        d={echoPath}
        pathLength="1"
        stroke="currentColor"
        opacity=".58"
        fill="none"
        strokeWidth="1"
      />
      {role === "database" && (
        <g className="pl-deco" stroke="currentColor" fill="none" opacity=".72">
          <path
            d={`M${-x + 1} ${-y + ry} Q 0 ${-y + ry * 2.5} ${x - 1} ${-y + ry}`}
            strokeWidth="1.6"
          />
          {h > 54 && (
            <path
              d={`M${-x + 2} ${-y + ry * 2.4} Q 0 ${-y + ry * 3.5} ${x - 2} ${-y + ry * 2.4}`}
              strokeWidth="0.9"
              opacity=".42"
            />
          )}
        </g>
      )}
      {role === "queue" && w > 56 && h > 32 && (
        <g className="pl-deco" stroke="currentColor" fill="none" strokeWidth="1.2" opacity=".45">
          {[-0.3, -0.14, 0.02].map((k, i) => (
            <path
              key={i}
              d={`M${x * k - x * 0.52} ${-y + 6} L${x * k - x * 0.52} ${y - 6}`}
            />
          ))}
        </g>
      )}
      {role === "users" && isBrowser && h > 28 && (
        <g className="pl-deco" stroke="currentColor" fill="none" opacity=".58">
          <path d={`M${-x + 3} ${-y + 10} L${x - 3} ${-y + 10}`} strokeWidth="1" />
          <circle cx={-x + 9} cy={-y + 5.5} r="1.4" fill="currentColor" stroke="none" />
          <circle cx={-x + 15} cy={-y + 5.5} r="1.4" fill="currentColor" stroke="none" />
          <circle cx={-x + 21} cy={-y + 5.5} r="1.4" fill="currentColor" stroke="none" />
        </g>
      )}
      {(overloaded || off) && (
        <path
          className="pl-hatch"
          clipPath={`url(#${clipId})`}
          d={hatch(w, h, seed, large ? 9 : 6)}
          stroke={red}
          strokeWidth={large ? 1.3 : 0.9}
          opacity={off ? 0.16 : 0.24}
          fill="none"
        />
      )}
    </>
  );
}

/** Seated ballpoint stick figure for waiting area benches. */
function SeatedPerson({
  size = 1,
  color = blue,
  stressed = false,
}: {
  size?: number;
  color?: string;
  stressed?: boolean;
}) {
  return (
    <g transform={`scale(${size})`} stroke={color} strokeWidth="1.45" fill="none">
      <circle cx="0" cy="-12" r="3.1" fill={paper} />
      <path d="M0 -8.8 L-0.4 -1.2 L4.2 -0.6 L4.6 6.4" />
      <path d="M-0.2 -6 L3.6 -3.5" />
      {stressed && (
        <path d="M5.5 -15 L6.5 -10.5" stroke={red} strokeWidth="1.3" />
      )}
    </g>
  );
}

/** Hand-drawn dangling CLOSED placard for offline desks and tills. */
function ClosedSign({ w, h }: { w: number; h: number }) {
  const sw = Math.min(56, w * 0.68);
  const sh = Math.min(20, Math.max(14, h * 0.24));
  return (
    <g transform={`translate(0 ${Math.min(h * 0.14, 14)}) rotate(-4)`}>
      <path
        d={`M${-sw * 0.28} ${-sh / 2} L0 ${-sh / 2 - 7} L${sw * 0.28} ${-sh / 2}`}
        stroke={red}
        strokeWidth="1.1"
        fill="none"
      />
      <rect
        x={-sw / 2}
        y={-sh / 2}
        width={sw}
        height={sh}
        rx="3"
        fill="#fff3f0"
        stroke={red}
        strokeWidth="1.7"
      />
      <text
        y={sh * 0.22}
        textAnchor="middle"
        fontSize={Math.max(8, Math.min(11, sw * 0.2))}
        fontWeight="700"
        fill={red}
        className="pl-label"
      >
        CLOSED
      </text>
    </g>
  );
}

/**
 * Domain-aware procedural ballpoint SVG illustration for everyday queues:
 * - crowd: group of arriving stick figures inside a soft dashed gathering zone
 * - line: standing stick figures along a queue rail, count tied to real simulation backlog
 * - waiting: wooden/ink waiting bench with seated figures tied to real waiting count
 * - desk: service/reception counter with expressive attendant (CLOSED sign when offline)
 * - checkout: till/register counter with expressive attendant (CLOSED sign when offline)
 * - balancer: host podium directing guests
 */
export function QueueDoodle({
  role,
  w,
  h,
  seed,
  photo,
  stress,
  stats,
  waiting,
  buffer,
  large,
  asleep,
  ts,
  recovered,
}: {
  role: Role;
  w: number;
  h: number;
  seed: number;
  photo: boolean;
  stress: Stress;
  stats?: Stats;
  waiting: number;
  buffer: number;
  large: boolean;
  asleep: boolean;
  ts: number;
  recovered: boolean;
}) {
  const x = w / 2;
  const y = h / 2;
  const off = stress === "offline";
  const overloaded = stress === "overloaded";
  const color = off ? "#4c535f" : overloaded ? red : blue;
  const fillOpacity = photo ? 0.72 : 0.9;
  const unitScale = Math.max(0.72, Math.min(large ? 1.45 : 1.05, Math.min(w / 105, h / 76)));
  const full = buffer > 0 && waiting >= buffer - 0.5;
  const flowing = !asleep && (stats?.incomingRps ?? 0) > 0.01;

  // 1. Arriving crowd (People outside / Guests)
  if (role === "crowd") {
    const spots = [
      { dx: -0.26, dy: -0.05, s: 0.95 },
      { dx: -0.04, dy: -0.14, s: 1.02 },
      { dx: 0.18, dy: -0.03, s: 0.92 },
      { dx: 0.06, dy: 0.08, s: 0.98 },
    ];
    return (
      <g color={color}>
        <path
          className="pl-trace pl-body"
          d={outline(w, h, 0.8)}
          pathLength="1"
          fill={paper}
          fillOpacity={photo ? 0.62 : 0.82}
          stroke={color}
          strokeWidth="1.5"
          strokeDasharray="6 5"
          opacity=".85"
        />
        <g transform={`translate(0 ${-h * 0.06})`}>
          {spots.map((pt, i) => (
            <g
              key={i}
              transform={`translate(${pt.dx * w} ${pt.dy * h})`}
            >
              <Person
                size={unitScale * pt.s * 1.1}
                color={color}
                walking={flowing && i >= 2}
              />
            </g>
          ))}
        </g>
        {asleep && (
          <g
            className="pl-z"
            transform={`translate(${x * 0.58} ${-y * 0.62})`}
            style={{ animationDelay: `-${(seed * 1.3) % 4}s` } as CSSProperties}
          >
            <Hand text="z" size={9} ink="graphite" seed={seed} />
          </g>
        )}
      </g>
    );
  }

  // 2. Standing waiting line (Queue)
  if (role === "line") {
    const gap = Math.max(12, 14 * unitScale);
    const maxSlots = Math.max(2, Math.min(8, Math.floor((w - 18) / gap)));
    const shown = asleep
      ? Math.min(3, maxSlots)
      : waiting > 0
        ? Math.min(waiting, maxSlots)
        : 0;
    const figureColor = full || overloaded ? red : blue;
    const lineY = -h * 0.02;
    return (
      <g color={color}>
        <path
          className="pl-trace pl-body"
          d={outline(w, h, 0.7)}
          pathLength="1"
          fill={paper}
          fillOpacity={fillOpacity}
          stroke={color}
          strokeWidth="1.6"
          strokeDasharray={photo ? "5 4" : undefined}
        />
        {/* Stanchion posts & velvet rope / floor guide rail */}
        <g stroke={color} strokeWidth="1.5" fill="none" opacity=".72">
          <path d={`M${-x + 10} ${lineY + 11 * unitScale} Q 0 ${lineY + 13 * unitScale} ${x - 10} ${lineY + 11 * unitScale}`} />
          <path d={`M${-x + 12} ${lineY + 11 * unitScale} L${-x + 12} ${lineY - 2 * unitScale}`} />
          <path d={`M${x - 12} ${lineY + 11 * unitScale} L${x - 12} ${lineY - 2 * unitScale}`} />
          <path
            d={`M${-x + 12} ${lineY} Q 0 ${lineY + 5 * unitScale} ${x - 12} ${lineY}`}
            strokeDasharray="3 3"
            opacity=".55"
          />
        </g>
        {/* Standing figures tied to actual waiting count */}
        {shown > 0 ? (
          Array.from({ length: shown }, (_, i) => {
            const startX = -((shown - 1) * gap) / 2;
            return (
              <g
                key={i}
                transform={`translate(${startX + i * gap} ${lineY + 2 * unitScale})`}
              >
                <Person
                  size={unitScale * 1.05}
                  color={figureColor}
                  walking={false}
                />
                {(full || overloaded) && i === shown - 1 && (
                  <path
                    className="pl-sweat"
                    d="M6 -16 Q3 -10 6 -10 Q9 -10 6 -16Z"
                    fill="#d6eaff"
                    stroke={red}
                    strokeWidth="1.1"
                  />
                )}
              </g>
            );
          })
        ) : (
          /* Empty clear line indicator when awake with zero backlog */
          <g stroke={green} strokeWidth="1.2" opacity=".55" fill="none">
            <path d={`M-14 ${lineY + 4} L14 ${lineY + 4}`} strokeDasharray="3 4" />
          </g>
        )}
        {!asleep && stats && (
          <Hand
            text={
              waiting > 0
                ? `${waiting > shown ? `+${waiting - shown} · ` : ""}${waiting}/${buffer} in line`
                : recovered
                  ? "line clear ✓"
                  : "line clear"
            }
            size={(large ? 14 : 9.5) * ts}
            y={y + (large ? 22 : 14)}
            anchor="middle"
            ink={full || overloaded ? "red" : waiting === 0 && recovered ? "green" : "graphite"}
            halo
            seed={seed + 6}
          />
        )}
      </g>
    );
  }

  // 3. Waiting area with bench and seated people
  if (role === "waiting") {
    const bw = Math.min(w - 18, Math.max(46, w * 0.78));
    const seatGap = Math.max(15, 18 * unitScale);
    const seats = Math.max(2, Math.min(5, Math.floor((bw - 10) / seatGap)));
    const seated = asleep
      ? Math.min(2, seats)
      : waiting > 0
        ? Math.min(waiting, seats)
        : 0;
    const standingOverflow = !asleep && waiting > seats ? Math.min(waiting - seats, 2) : 0;
    const benchY = h * 0.04;
    const personColor = full || overloaded ? red : blue;
    return (
      <g color={color}>
        <path
          className="pl-trace pl-body"
          d={outline(w, h, 0.7)}
          pathLength="1"
          fill={paper}
          fillOpacity={fillOpacity}
          stroke={color}
          strokeWidth="1.5"
          strokeDasharray={photo ? "5 4" : undefined}
        />
        {/* Hand-drawn waiting bench */}
        <g stroke={color} strokeWidth="1.7" fill="none">
          {/* Backrest */}
          <path
            d={`M${-bw / 2 + 3} ${benchY - 11 * unitScale} Q 0 ${benchY - 12.5 * unitScale} ${bw / 2 - 3} ${benchY - 11 * unitScale}`}
          />
          <path
            d={`M${-bw / 2 + 5} ${benchY - 11 * unitScale} L${-bw / 2 + 5} ${benchY} M${bw / 2 - 5} ${benchY - 11 * unitScale} L${bw / 2 - 5} ${benchY}`}
            strokeWidth="1.3"
          />
          {/* Seat plank */}
          <path
            d={`M${-bw / 2} ${benchY} Q 0 ${benchY + 1.8} ${bw / 2} ${benchY} L${bw / 2 - 1} ${benchY + 4.5 * unitScale} Q 0 ${benchY + 5.8 * unitScale} ${-bw / 2 + 1} ${benchY + 4.5 * unitScale} Z`}
            fill="#f7eed7"
          />
          {/* Legs */}
          <path
            d={`M${-bw / 2 + 6} ${benchY + 4.5 * unitScale} L${-bw / 2 + 4} ${benchY + 14 * unitScale} M${bw / 2 - 6} ${benchY + 4.5 * unitScale} L${bw / 2 - 4} ${benchY + 14 * unitScale}`}
            strokeWidth="1.8"
          />
        </g>
        {/* Seated people tied to actual waiting count */}
        {Array.from({ length: seated }, (_, i) => {
          const sx = -((seats - 1) * seatGap) / 2 + i * seatGap;
          return (
            <g key={i} transform={`translate(${sx} ${benchY + 1})`}>
              <SeatedPerson
                size={unitScale * 0.96}
                color={personColor}
                stressed={full || overloaded}
              />
            </g>
          );
        })}
        {standingOverflow > 0 &&
          Array.from({ length: standingOverflow }, (_, i) => (
            <g
              key={i}
              transform={`translate(${bw / 2 + 5 + i * 9} ${benchY + 2})`}
            >
              <Person size={unitScale * 0.85} color={personColor} walking={false} />
            </g>
          ))}
        {!asleep && stats && (
          <Hand
            text={
              waiting > 0
                ? `${waiting}/${buffer} waiting`
                : recovered
                  ? "seats free ✓"
                  : "bench open"
            }
            size={(large ? 14 : 9.5) * ts}
            y={y + (large ? 22 : 14)}
            anchor="middle"
            ink={full || overloaded ? "red" : waiting === 0 && recovered ? "green" : "graphite"}
            halo
            seed={seed + 8}
          />
        )}
      </g>
    );
  }

  // 4. Service Desk / Checkout Counter / Host Podium (with attendant & CLOSED sign)
  const isCheckout = role === "checkout";
  const isHost = role === "balancer";
  const counterTop = -h * 0.04;
  const counterW = Math.min(w - 10, w * 0.88);
  const counterH = Math.max(20, h * 0.44);
  const faceScale = Math.min(h / 78, w / 108, large ? 1.55 : 0.95);

  return (
    <g color={color}>
      {photo && (
        <path
          className="pl-trace pl-body"
          d={outline(w, h, 0.8)}
          pathLength="1"
          fill={paper}
          fillOpacity={0.72}
          stroke="none"
        />
      )}
      {/* Attendant behind the desk/register */}
      <g
        transform={`translate(${isCheckout ? -w * 0.12 : 0} ${counterTop - 16 * unitScale})`}
      >
        {/* Shoulders behind counter */}
        <path
          d={`M${-16 * unitScale} ${16 * unitScale} Q 0 ${4 * unitScale} ${16 * unitScale} ${16 * unitScale}`}
          fill={paper}
          stroke={color}
          strokeWidth="1.8"
        />
        {/* Head */}
        <circle
          cx="0"
          cy={-2 * unitScale}
          r={13 * unitScale}
          fill={paper}
          stroke={color}
          strokeWidth="1.9"
        />
        {/* Expressive eyes on the attendant */}
        <g
          transform={`translate(0 ${-2 * unitScale}) scale(${faceScale * 0.72})`}
          className="pl-face-wrap"
        >
          <Face stress={off ? "asleep" : stress} seed={seed} />
        </g>
      </g>
      {/* Cash register on checkout counter */}
      {isCheckout && !off && (
        <g
          transform={`translate(${w * 0.22} ${counterTop - 2})`}
          stroke={color}
          strokeWidth="1.5"
          fill="#eef2fb"
        >
          <path d="M-11 0 L-9 -12 L9 -12 L11 0 Z" />
          <rect x="-6" y="-18" width="12" height="6" rx="1.2" fill={paper} />
          <path d="M-7 -4 L7 -4" strokeWidth="1.1" />
        </g>
      )}
      {/* Small desk nameplate / monitor on reception desk */}
      {role === "desk" && w > 64 && !off && (
        <g
          transform={`translate(${w * 0.24} ${counterTop - 1})`}
          stroke={color}
          strokeWidth="1.35"
          fill={paper}
        >
          <rect x="-8" y="-12" width="16" height="10" rx="1.5" />
          <path d="M0 -2 L0 0 M-4 0 L4 0" />
        </g>
      )}
      {/* Hand-drawn desk / counter / host podium front */}
      <g stroke={color} strokeWidth="2" fill={paper}>
        <path
          className="pl-trace"
          pathLength="1"
          d={`M${-counterW / 2 - 3} ${counterTop} Q 0 ${counterTop - 2} ${counterW / 2 + 3} ${counterTop} L${counterW / 2 + 1} ${counterTop + 6} Q 0 ${counterTop + 7.5} ${-counterW / 2 - 1} ${counterTop + 6} Z`}
          fill="#f4ecd8"
        />
        <path
          className="pl-trace"
          pathLength="1"
          d={`M${-(isHost ? counterW * 0.34 : counterW / 2)} ${counterTop + 6} L${-(isHost ? counterW * 0.3 : counterW / 2 - 2)} ${Math.min(y - 2, counterTop + counterH)} Q 0 ${Math.min(y, counterTop + counterH + 1.5)} ${isHost ? counterW * 0.3 : counterW / 2 - 2} ${Math.min(y - 2, counterTop + counterH)} L${isHost ? counterW * 0.34 : counterW / 2} ${counterTop + 6} Z`}
          fill={paper}
          fillOpacity={fillOpacity}
        />
      </g>
      {off && (
        <g transform={`translate(${isHost ? 0 : w * 0.21} ${counterTop - 9 * unitScale - Math.min(h * 0.14, 14) * 0.7}) scale(0.7)`}>
          <ClosedSign w={counterW} h={counterH} />
        </g>
      )}
      {asleep && (
        <g
          className="pl-z"
          transform={`translate(${x * 0.6} ${-y * 0.65})`}
          style={{ animationDelay: `-${(seed * 1.37) % 4}s` } as CSSProperties}
        >
          <Hand text="z" size={9} ink="graphite" seed={seed} />
        </g>
      )}
    </g>
  );
}
