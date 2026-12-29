import { useEffect, useState, useSyncExternalStore } from "react";

export type Mood =
  | "sleep"
  | "curious"
  | "watch"
  | "worried"
  | "surprised"
  | "celebrate"
  | "thinking"
  | "concerned"
  | "hold";

// One creature lives in the margin. Scenes publish what they observe; the page may override.
let observed: Mood = "curious";
let override: Mood | null = null;
let gemma: Mood | null = null;
let gemmaTimer = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function publishMood(mood: Mood) {
  if (mood === observed) return;
  observed = mood;
  emit();
}
export function holdMood(mood: Mood | null) {
  override = mood;
  emit();
}
// Gemma's activity briefly takes over the creature, then hands back to the simulation.
type GemmaState = "thinking" | "recovered" | "partial" | "idle";
const gemmaMoods: Record<GemmaState, [Mood | null, number]> = {
  thinking: ["thinking", 30000],
  recovered: ["celebrate", 2600],
  partial: ["concerned", 4000],
  idle: [null, 0],
};
if (typeof window !== "undefined") {
  window.addEventListener("paperload:gemma-state", (event) => {
    const state = (event as CustomEvent<{ state?: GemmaState }>).detail?.state;
    const entry = state && gemmaMoods[state];
    if (!entry) return;
    clearTimeout(gemmaTimer);
    gemma = entry[0];
    if (gemma)
      gemmaTimer = window.setTimeout(() => {
        gemma = null;
        emit();
      }, entry[1]);
    emit();
  });
}

function useMood() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => override ?? gemma ?? observed,
  );
}

const labels: Record<Mood, string> = {
  sleep: "The ink blot is asleep",
  curious: "The ink blot is curious",
  watch: "The ink blot is watching the traffic",
  worried: "The ink blot looks worried",
  surprised: "The ink blot is startled",
  celebrate: "The ink blot is celebrating",
  hold: "The ink blot is holding the page",
  thinking: "The ink blot is thinking with Gemma",
  concerned: "The ink blot looks unconvinced",
};

// Blot: a tiny original ballpoint droplet with feet.
export function Blot({ className }: { className?: string }) {
  const mood = useMood();
  const [shown, show] = useState(mood);
  // Small settle delay so rapid simulation flicker never makes it twitch.
  useEffect(() => {
    const t = setTimeout(() => show(mood), mood === "surprised" ? 0 : 180);
    return () => clearTimeout(t);
  }, [mood]);
  const m = shown;
  const eyes =
    m === "sleep" ? (
      <path d="M13.2 27.4 q2 1.6 4 0 M22.6 27.4 q2 1.6 4 0" strokeWidth="1.5" />
    ) : m === "surprised" ? (
      <>
        <circle cx="15.2" cy="26.6" r="2.6" fill="#fffcf3" strokeWidth="1.3" />
        <circle cx="24.6" cy="26.6" r="2.6" fill="#fffcf3" strokeWidth="1.3" />
        <circle cx="15.2" cy="26.8" r="0.9" fill="currentColor" stroke="none" />
        <circle cx="24.6" cy="26.8" r="0.9" fill="currentColor" stroke="none" />
      </>
    ) : m === "celebrate" ? (
      <path d="M13 28 q2.2 -2.6 4.4 0 M22.4 28 q2.2 -2.6 4.4 0" strokeWidth="1.5" />
    ) : (
      <g className="pl-blot-eyes">
        <ellipse cx={m === "thinking" ? 16.4 : 15.2} cy={m === "thinking" ? 25.6 : 26.8} rx="1.35" ry={m === "worried" ? 1.9 : 1.6} fill="currentColor" stroke="none" />
        <ellipse cx={m === "thinking" ? 25.8 : 24.6} cy={m === "thinking" ? 25.6 : 26.8} rx="1.35" ry={m === "worried" ? 1.9 : 1.6} fill="currentColor" stroke="none" />
        {m === "concerned" && (
          <path d="M12.8 23 l4 -0.4 M23 22.2 l4 1" strokeWidth="1.1" />
        )}
        {m === "worried" && (
          <path d="M12.6 22.6 l4 -1.2 M27.2 22.6 l-4 -1.2" strokeWidth="1.1" />
        )}
      </g>
    );
  const mouth =
    m === "surprised" ? (
      <ellipse cx="19.9" cy="32.6" rx="1.5" ry="1.9" strokeWidth="1.2" />
    ) : m === "worried" ? (
      <path d="M17.6 33.4 q2.3 -1.8 4.6 0" strokeWidth="1.2" />
    ) : m === "concerned" ? (
      <path d="M17.4 32.6 q1.4 -0.8 2.6 0 t2.6 0" strokeWidth="1.2" />
    ) : m === "thinking" ? (
      <path d="M18.6 32.4 h3" strokeWidth="1.2" />
    ) : m === "celebrate" ? (
      <path d="M16.6 31.4 q3.3 4 6.6 0 z" fill="#fffcf3" strokeWidth="1.2" />
    ) : m === "sleep" ? null : (
      <path d="M18 31.8 q1.9 1.6 3.8 0" strokeWidth="1.2" />
    );
  return (
    <div
      className={"pl-blot pl-blot-" + m + (className ? " " + className : "")}
      role="img"
      aria-label={labels[m]}
    >
      <svg viewBox="-6 -10 52 58" width="100%" height="100%" overflow="visible">
        <g
          className="pl-blot-body"
          fill="none"
          stroke="#1f468d"
          strokeLinecap="round"
          strokeLinejoin="round"
          color="#1f468d"
        >
          {/* feet */}
          <path className="pl-blot-foot l" d="M15.4 38.6 q-0.6 3.4 -3.6 3.6" strokeWidth="1.4" />
          <path className="pl-blot-foot r" d="M24.6 38.6 q0.8 3.4 3.8 3.4" strokeWidth="1.4" />
          {m === "hold" && (
            <path d="M8.4 26 q-6 -3 -6.8 -9 M31.6 26 q6 -3 6.8 -9" strokeWidth="1.4" />
          )}
          {/* body: teardrop, filled with a soft wash and a ballpoint outline */}
          <path
            d="M20 4.2 C22.6 10.4 32.6 17.6 32.4 27.4 C32.2 35.2 26.6 39.6 20 39.6 C13.2 39.6 7.6 35.4 7.6 27.6 C7.6 18 17.4 10.6 20 4.2 Z"
            fill="#dfe6f6"
            strokeWidth="1.6"
          />
          <path
            d="M20.6 5.4 C23.4 11.6 31.6 18.4 31.4 27.2 C31.2 34.4 26 38.6 20.2 38.8"
            strokeWidth="0.8"
            opacity=".55"
          />
          <path d="M12.4 22 q0.8 -3.4 3.4 -5.6" strokeWidth="1.1" stroke="#fffcf3" opacity=".9" />
          {eyes}
          {mouth}
          {m === "worried" && (
            <path className="pl-blot-sweat" d="M33.6 15 q-2.6 4 0 4.6 q2.6 -0.6 0 -4.6z" fill="#cfe3ff" strokeWidth="1" />
          )}
          {m === "surprised" && (
            <path className="pl-blot-pop" d="M20 -6.5 v5.4 M20 1.6 v0.4" strokeWidth="1.8" stroke="#bd3134" />
          )}
          {m === "sleep" && (
            <g className="pl-blot-z" stroke="#4c535f" strokeWidth="1.1">
              <path d="M31 6 h4 l-4 4 h4" />
              <path d="M37 -1 h3 l-3 3 h3" opacity=".7" />
            </g>
          )}
          {m === "celebrate" && (
            <g className="pl-blot-confetti" strokeWidth="1.3">
              <path d="M4 10 l-2 -3" stroke="#3f7d3a" />
              <path d="M36 9 l2.4 -2.6" stroke="#bd3134" />
              <path d="M20 -4 v-3" />
              <circle cx="0.5" cy="18" r="0.8" fill="#1f468d" />
              <circle cx="39.5" cy="18" r="0.8" fill="#3f7d3a" stroke="#3f7d3a" />
            </g>
          )}
          {m === "thinking" && (
            <g className="pl-blot-pencil" strokeWidth="1.3">
              <path d="M31.6 30 q4 -1 5.6 -5" />
              <path d="M35.4 27.6 l6.4 -10.4 l2.4 1.4 l-6.4 10.4 l-3 1.2 z" fill="#f3e6c4" stroke="#4c535f" />
              <path d="M41.8 17.2 l2.4 1.4" stroke="#bd3134" />
            </g>
          )}
          {m === "watch" && (
            <g className="pl-blot-look" stroke="#4c535f" strokeWidth="1" opacity=".75">
              <path d="M34.6 24 l3.4 -0.6 M35 28.4 l3.6 0.6" />
            </g>
          )}
        </g>
      </svg>
    </div>
  );
}
