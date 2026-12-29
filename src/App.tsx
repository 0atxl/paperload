import { useState, useRef, useEffect } from "react";
import {
  Paperclip,
  ArrowUpRight,
  ArrowRight,
  ImagePlus,
  X,
  HelpCircle,
  LoaderCircle,
  Network,
  Users,
  Orbit,
  ChevronDown,
} from "lucide-react";
import { Scene } from "./scene";
import { extract } from "./ai";
import { example, examples, prepare, subjects, type Page } from "./notebook";
import { createSimulation, step } from "./sim";
import { Notebook } from "./Workspace";

export function Logo({ home }: { home?: () => void }) {
  return (
    <button className="logo" onClick={home} aria-label="Paperload home">
      <Paperclip size={23} strokeWidth={1.8} />
      paperload
    </button>
  );
}
function Home({
  open,
  upload,
  help,
}: {
  open: (p: Page) => void;
  upload: () => void;
  help: () => void;
}) {
  const [active, pick] = useState(0);
  const graph = examples[active],
    isPend = active === 2;
  const [time, setTime] = useState(0);
  useEffect(() => {
    if (!isPend || matchMedia("(prefers-reduced-motion: reduce)").matches)
      return;
    const t = setInterval(() => setTime((t) => t + 0.033), 33);
    return () => clearInterval(t);
  }, [isPend]);
  const launch = () => open(example(graph));
  return (
    <main className="home">
      <header>
        <Logo />
        <button onClick={help} className="quiet">
          <HelpCircle />
          How it works
        </button>
      </header>
      <div className="intro">
        <h1>
          What if your drawings could <em>run?</em>
        </h1>
        <p>Turn a photo of your sketch into a live experiment with Gemma 4.</p>
      </div>
      <div className={"heroScene " + (isPend ? "swing" : "")}>
        <Scene
          key={active}
          aspect={isPend ? 1.55 : 2.38}
          graph={graph}
          snapshot={
            isPend
              ? undefined
              : step(createSimulation(graph), active === 0 ? 700 : 10).snapshot
          }
          angle={isPend ? 0.32 * Math.cos(time * 3) : undefined}
          onNode={launch}
          paused={false}
        />
      </div>
      <div className="actions">
        <button className="primary" onClick={upload}>
          <ImagePlus />
          Upload sketch
        </button>
        <button className="panel" onClick={launch}>
          Try example <ArrowRight />
        </button>
      </div>
      <nav className="tabs">
        {[Network, Users, Orbit].map((Icon, i) => (
          <button key={i} aria-pressed={i === active} onClick={() => pick(i)}>
            <Icon />
            {subjects[examples[i].domain]}
          </button>
        ))}
      </nav>
    </main>
  );
}

export default function App() {
  const [page, setPage] = useState<Page>();
  const [modal, setModal] = useState<"upload" | "help" | "examples">();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (modal) dialog.current?.showModal();
    else dialog.current?.close();
  }, [modal]);
  function close() {
    request.current?.abort();
    setModal(undefined);
    setError("");
    setBusy(false);
  }
  function open(p: Page) {
    close();
    setPage(p);
  }
  async function read(file?: File) {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    const control = new AbortController();
    request.current = control;
    try {
      const { photo, aspect, blob, thumbnail } = await prepare(file);
      const result = await extract(blob, control.signal);
      if (control.signal.aborted) return;
      open({
        graph: result.data,
        photo,
        thumbnail,
        aspect,
        warnings: result.warnings,
        source:
          result.model + " · " + (result.elapsedMs / 1000).toFixed(1) + "s",
      });
    } catch (e) {
      if (!control.signal.aborted) {
        setError(
          e instanceof Error ? e.message : "Could not recognize the sketch.",
        );
        setBusy(false);
      }
    }
  }
  return (
    <>
      {page ? (
        <Notebook
          key={page.graph.title + page.source}
          page={page}
          home={() => setPage(undefined)}
          help={() => setModal("help")}
        />
      ) : (
        <Home
          open={open}
          upload={() => setModal("upload")}
          help={() => setModal("help")}
        />
      )}
      <dialog
        ref={dialog}
        onCancel={close}
        onClick={(e) => {
          if (e.target === dialog.current) close();
        }}
      >
        <section className="dialogBody">
          <button aria-label="Close" className="close" onClick={close}>
            <X />
          </button>
          {modal === "upload" ? (
            <>
              <h2>{busy ? "Reading your sketch…" : "Upload a sketch"}</h2>
              <p>
                Use a clear photo with labels and arrows. A resized copy goes to
                Gemma 4 via Google for recognition. Leave out private
                information.
              </p>
              <input
                hidden
                type="file"
                ref={input}
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  read(e.target.files?.[0]);
                  e.currentTarget.value = "";
                }}
              />
              <button
                className="drop"
                disabled={busy}
                onClick={() => input.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  read(e.dataTransfer.files[0]);
                }}
              >
                {busy ? (
                  <>
                    <LoaderCircle className="spin" />
                    Finding objects and connections
                  </>
                ) : (
                  <>
                    <ImagePlus />
                    Choose or drop a photo
                    <small>JPG, PNG or WebP · up to 20 MB</small>
                  </>
                )}
              </button>
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <button onClick={busy ? close : () => setModal("examples")}>
                {busy ? "Cancel" : "Try an example instead"} <ArrowRight />
              </button>
            </>
          ) : modal === "examples" ? (
            <>
              <h2>Example sketches</h2>
              {examples.map((g) => (
                <button
                  className="line"
                  key={g.title}
                  onClick={() => open(example(g))}
                >
                  {g.title}
                  <ArrowUpRight />
                </button>
              ))}
            </>
          ) : (
            <>
              <h2>How it works</h2>
              <p>
                <b>1. Sketch.</b> Draw a system, a waiting line or a pendulum.
                Gemma 4 reads the image. Other drawings open as editable
                sketches.
              </p>
              <p>
                <b>2. Check.</b> Move a box, select its type or connect two
                objects. Review the assumed capacities before you run.
              </p>
              <p>
                <b>3. Experiment.</b> Tap a service to switch it off. Watch the
                queue, change the load and compare a repair. All metrics are
                simulated.
              </p>
              <p>
                <b>4. Ask Gemma.</b> Diagnosis sends the graph and readings to
                Google. You decide whether to apply a change.
              </p>
              {page ? (
                <button className="primary" onClick={close}>
                  Got it
                </button>
              ) : (
                <button
                  className="primary"
                  onClick={() => setModal("examples")}
                >
                  Explore examples <ChevronDown />
                </button>
              )}
            </>
          )}
        </section>
      </dialog>
    </>
  );
}
