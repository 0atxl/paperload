import { useLayoutEffect, useRef, type ReactNode } from "react";
import { holdMood } from "./creature";

const TURN_MS = 520;

// Turns the notebook page whenever `id` changes. The outgoing page is a static DOM copy,
// so the new experiment mounts immediately underneath and keeps working during the turn.
export function PageTurn({
  id,
  order,
  children,
  className,
}: {
  id: string;
  order: number;
  children: ReactNode;
  className?: string;
}) {
  const live = useRef<HTMLDivElement>(null);
  const leaf = useRef<HTMLDivElement>(null);
  const last = useRef({ id, order });
  const captured = useRef<{ node: Node; forward: boolean } | null>(null);

  // Capture during render, while the DOM still shows the previous page.
  if (last.current.id !== id) {
    const old = live.current?.firstElementChild;
    if (old) {
      const copy = old.cloneNode(true) as HTMLElement;
      copy.setAttribute("aria-hidden", "true");
      copy.setAttribute("inert", "");
      captured.current = { node: copy, forward: order >= last.current.order };
    }
    last.current = { id, order };
  }

  useLayoutEffect(() => {
    const turn = captured.current;
    const host = leaf.current,
      page = live.current;
    if (!turn || !host || !page) return;
    host.replaceChildren(turn.node);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mode = reduced ? "fade" : turn.forward ? "forward" : "back";
    host.dataset.turn = mode;
    page.dataset.turn = mode;
    holdMood("hold");
    const t = setTimeout(
      () => {
        if (captured.current === turn) captured.current = null;
        host.replaceChildren();
        delete host.dataset.turn;
        delete page.dataset.turn;
        holdMood(null);
      },
      reduced ? 180 : TURN_MS,
    );
    return () => {
      clearTimeout(t);
      host.replaceChildren();
      delete host.dataset.turn;
      delete page.dataset.turn;
      holdMood(null);
    };
  }, [id]);

  return (
    <div className={"pt-stack " + (className ?? "")}>
      <div className="pt-live" ref={live}>
        {children}
      </div>
      <div className="pt-leaf" ref={leaf} aria-hidden="true" />
    </div>
  );
}
