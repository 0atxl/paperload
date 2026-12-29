import { useState, useRef, useEffect } from "react";
import {
  Paperclip,
  ArrowUpRight,
  ArrowRight,
  ImagePlus,
  X,
  ChevronDown,
} from "lucide-react";
import { extract } from "./ai";
import {
  beginGemmaThinking,
  clearGemmaReaction,
  example,
  examples,
  normalizeRotation,
  prepare,
  renderRotated,
  rotateGraph,
  type Page,
} from "./notebook";
import { Notebook } from "./Workspace";
import { FreeSketch, type Drawing } from "./FreeSketch";
import { NotebookPage, pages } from "./presentation/Landing";
import { PageTurn } from "./presentation/PageTurn";
import { Blot } from "./presentation/creature";
import { HandText } from "./presentation/hand";

export function Logo({ home }: { home?: () => void }) {
  return (
    <button className="logo" onClick={home} aria-label="Paperload home">
      <Paperclip size={23} strokeWidth={1.8} />
      paperload
    </button>
  );
}

function Reading({ preview, started }: { preview?: string; started: number }) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const t = setInterval(() => setNow(performance.now()), 100);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="reading" role="status" aria-live="polite">
      <div className="reading-sheet">
        {preview && <img src={preview} alt="Your sketch, waiting for recognition" />}
        <span className="reading-clip" aria-hidden="true">
          <Paperclip />
        </span>
        <span className="reading-scan" aria-hidden="true" />
      </div>
      <p>
        <HandText text="gemma 4 is reading your sketch" size={18} label={false} />
        <span className="pl-sr">Gemma 4 is reading your sketch.</span>
        <small>
          finding boxes, labels and arrows · {((now - started) / 1000).toFixed(1)} s
        </small>
      </p>
    </div>
  );
}

export default function App() {
  const [page, setPage] = useState<Page>();
  const [sketching, setSketching] = useState(false);
  const [drawing, setDrawing] = useState<Drawing>(() => ({
    portrait: matchMedia("(orientation: portrait)").matches,
    strokes: [],
  }));
  const [sessionId, setSessionId] = useState(0);
  const [sheet, turn] = useState(0);
  const [modal, setModal] = useState<"upload" | "help" | "examples">();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [preview, setPreview] = useState<string>();
  const [started, setStarted] = useState(0);
  const [dropping, setDropping] = useState(false);
  const [pendingDrop, setPendingDrop] = useState<File>();
  const request = useRef<AbortController | null>(null);
  const thinkingDone = useRef<(() => void) | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (modal) {
      if (!dialog.current?.open) dialog.current?.showModal();
    } else dialog.current?.close();
  }, [modal]);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  useEffect(
    () => () => {
      request.current?.abort();
      thinkingDone.current?.();
      thinkingDone.current = null;
      clearGemmaReaction();
    },
    [],
  );
  function close() {
    request.current?.abort();
    thinkingDone.current?.();
    thinkingDone.current = null;
    setModal(undefined);
    setPendingDrop(undefined);
    setError("");
    setBusy(false);
    setPreview(undefined);
  }
  function open(p: Page) {
    close();
    setSketching(false);
    clearGemmaReaction();
    setSessionId((n) => n + 1);
    setPage(p);
  }
  async function read(file?: File) {
    if (!file || busy) return;
    setPendingDrop(undefined);
    setModal("upload");
    setBusy(true);
    setError("");
    setStarted(performance.now());
    setPreview(file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined);
    const control = new AbortController();
    request.current = control;
    let doneThinking: (() => void) | null = null;
    try {
      const { photo, basePhoto, aspect, blob, thumbnail } = await prepare(file);
      if (control.signal.aborted) return;
      doneThinking = beginGemmaThinking();
      thinkingDone.current = doneThinking;
      const result = await extract(blob, control.signal);
      if (control.signal.aborted) return;
      const rotation = normalizeRotation(result.rotation ?? 0);
      let finalPhoto = photo;
      let finalThumbnail = thumbnail;
      let finalAspect = aspect;
      let finalGraph = result.data;
      if (rotation !== 0) {
        const turned = await renderRotated(basePhoto, rotation);
        if (control.signal.aborted) return;
        finalPhoto = turned.photo;
        finalThumbnail = turned.thumbnail;
        finalAspect = turned.aspect;
        finalGraph = rotateGraph(result.data, rotation);
      }
      open({
        graph: finalGraph,
        photo: finalPhoto,
        basePhoto,
        rotation,
        thumbnail: finalThumbnail,
        aspect: finalAspect,
        warnings: result.warnings,
        autoRotated: rotation !== 0,
        recognition: {
          model: result.model,
          elapsedMs: result.elapsedMs,
          nodes: finalGraph.nodes.length,
          edges: finalGraph.edges.length,
          domain: finalGraph.domain,
        },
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
    } finally {
      doneThinking?.();
      if (thinkingDone.current === doneThinking) thinkingDone.current = null;
    }
  }
  const view = page
    ? "notebook:" + sessionId + ":" + page.graph.title
    : sketching ? "sketch" : "page:" + sheet;
  return (
    <div
      className={"nb-desk" + (page || sketching ? " in-notebook" : "")}
      onDragOver={(e) => {
        if (page || sketching || ![...e.dataTransfer.types].includes("Files")) return;
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target || !e.relatedTarget) setDropping(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDropping(false);
        const file = e.dataTransfer.files[0];
        if (page || sketching || busy || !file) return;
        setError("");
        setPendingDrop(file);
        setModal("upload");
      }}
    >
      <PageTurn id={view} order={page ? 10 : sketching ? 9 : sheet} className="nb-sheet">
        {page ? (
          <Notebook
            key={sessionId}
            page={page}
            home={() => {
              clearGemmaReaction();
              setPage(undefined);
            }}
            help={() => setModal("help")}
          />
        ) : sketching ? (
          <FreeSketch drawing={drawing} update={setDrawing} home={() => setSketching(false)} read={read} />
        ) : (
          <NotebookPage
            index={sheet}
            go={turn}
            open={open}
            upload={() => setModal("upload")}
            sketch={() => setSketching(true)}
            help={() => setModal("help")}
            more={() => setModal("examples")}
            dropping={dropping}
          />
        )}
      </PageTurn>
      <Blot className="nb-blot" />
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
              <h2>{busy ? "Reading your sketch" : sketching ? "Try your sketch again" : "Clip a sketch to the page"}</h2>
              {busy ? (
                <Reading preview={preview} started={started} />
              ) : sketching ? (
                <p>Your drawing is still here. Return to the canvas to edit it or try again.</p>
              ) : (
                <>
                  <p>
                    Use a clear photo with labels and arrows. A resized copy
                    goes to Gemma 4 via Google for recognition. Leave out
                    private information.
                  </p>
                  <button
                    className="drop"
                    onClick={() => pendingDrop ? read(pendingDrop) : input.current?.click()}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      read(e.dataTransfer.files[0]);
                    }}
                  >
                    <ImagePlus />
                    {pendingDrop ? "Send sketch to Gemma 4" : "Choose or drop a photo"}
                    <small>{pendingDrop?.name ?? "JPG, PNG or WebP · up to 20 MB"}</small>
                  </button>
                </>
              )}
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
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              {error && preview && !sketching && (
                <button onClick={() => input.current?.click()}>
                  Try another photo <ArrowRight />
                </button>
              )}
              <button onClick={busy || sketching ? close : () => setModal("examples")}>
                {busy ? "Cancel" : sketching ? "Back to drawing" : "Try an example instead"} <ArrowRight />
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
      <span className="pl-sr" aria-live="polite">
        {page ? "" : sketching ? "Free sketch" : `Page ${sheet + 1} of ${pages.length}: ${pages[sheet]!.title}`}
      </span>
    </div>
  );
}
