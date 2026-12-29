import type { Graph, Result, Rotation } from "../shared/types";
import { normalizeRotation, rotateGraph } from "./notebook";

export type RenderedPhoto = {
  photo: string;
  thumbnail: string;
  blob: Blob;
  aspect: number;
};

export type SyncCallbacks = {
  onStateChange?: (state: {
    rotating: boolean;
    rereading: boolean;
    hasManualEdits: boolean;
  }) => void;
  onRotationCommitted: (commit: {
    rotation: Rotation;
    stepDelta: Rotation;
    rendered: RenderedPhoto;
  }) => void;
  onRereadCommitted: (commit: {
    rotation: Rotation;
    rendered: RenderedPhoto;
    graph: Graph;
    warnings: string[];
    source: string;
  }) => void;
  onRereadCancelled?: () => void;
  onError: (message: string) => void;
};

export type WorkspaceSyncOptions = {
  basePhoto?: string;
  initialRotation: Rotation;
  renderPhoto: (basePhoto: string, deg: Rotation) => Promise<RenderedPhoto>;
  extractSketch: (
    blob: Blob,
    signal: AbortSignal,
  ) => Promise<Result<Graph>>;
  callbacks: SyncCallbacks;
};

/**
 * Serializes asynchronous photo rotations and guards Re-read recognition against
 * stale overwrites, concurrent manual edits, rapid multi-clicks, and unmount races.
 */
export function createWorkspaceSync(options: WorkspaceSyncOptions) {
  let appliedRotation: Rotation = normalizeRotation(options.initialRotation);
  let targetRotation: Rotation = appliedRotation;
  let rotating = false;
  let rereading = false;
  let hasManualEdits = false;
  let graphRevision = 0;
  let disposed = false;
  let rotLoop: Promise<void> | null = null;
  let rereadController: AbortController | null = null;

  const notify = () =>
    options.callbacks.onStateChange?.({
      rotating,
      rereading,
      hasManualEdits,
    });

  function isStaleReread(
    signal: AbortSignal,
    startRev: number,
    startRot: Rotation,
  ) {
    return (
      disposed ||
      signal.aborted ||
      graphRevision !== startRev ||
      appliedRotation !== startRot ||
      targetRotation !== startRot
    );
  }

  return {
    getState() {
      return {
        appliedRotation,
        targetRotation,
        rotating,
        rereading,
        hasManualEdits,
        graphRevision,
      };
    },

    /** Record a manual graph edit. Returns false if editing is blocked while Re-read is pending. */
    recordManualEdit(): boolean {
      if (disposed || rereading) return false;
      graphRevision++;
      hasManualEdits = true;
      notify();
      return true;
    },

    /**
     * Queue a clockwise rotation delta (90 or 270). Rapid calls coalesce safely
     * into targetRotation and commit photo + bounding boxes atomically.
     */
    rotate(delta: 90 | 270): Promise<void> {
      if (!options.basePhoto || disposed || rereading) {
        return Promise.resolve();
      }
      targetRotation = normalizeRotation(targetRotation + delta);
      if (rotLoop) return rotLoop;

      const base = options.basePhoto;
      rotating = true;
      notify();

      rotLoop = (async () => {
        try {
          while (!disposed && !rereading && appliedRotation !== targetRotation) {
            const desired = targetRotation;
            const rendered = await options.renderPhoto(base, desired);
            if (disposed || rereading) return;
            if (desired !== targetRotation) {
              // Newer rotation click arrived while rendering: discard stale render and coalesce.
              continue;
            }
            const stepDelta = normalizeRotation(desired - appliedRotation);
            appliedRotation = desired;
            options.callbacks.onRotationCommitted({
              rotation: desired,
              stepDelta,
              rendered,
            });
          }
        } catch {
          if (!disposed) {
            targetRotation = appliedRotation;
            options.callbacks.onError("Could not rotate this photo.");
          }
        } finally {
          rotating = false;
          rotLoop = null;
          if (!disposed) notify();
        }
      })();

      return rotLoop;
    },

    /**
     * Re-run Gemma extraction on the current upright orientation.
     * Waits for any in-flight rotation to settle, locks out conflicting mutations,
     * and rejects stale results if cancelled or superseded.
     */
    async reread(): Promise<boolean> {
      if (!options.basePhoto || disposed || rereading) return false;
      if (rotLoop) {
        await rotLoop;
        if (disposed || rereading) return false;
      }

      const base = options.basePhoto;
      const startRev = graphRevision;
      const startRot = appliedRotation;
      rereadController?.abort();
      const control = new AbortController();
      rereadController = control;
      rereading = true;
      notify();

      try {
        const rendered = await options.renderPhoto(base, startRot);
        if (isStaleReread(control.signal, startRev, startRot)) return false;

        const result = await options.extractSketch(rendered.blob, control.signal);
        if (isStaleReread(control.signal, startRev, startRot)) return false;

        const extraRot = normalizeRotation(result.rotation ?? 0);
        let finalRot = startRot;
        let finalRendered = rendered;
        let nextGraph = result.data;
        if (extraRot !== 0) {
          finalRot = normalizeRotation(startRot + extraRot);
          const turned = await options.renderPhoto(base, finalRot);
          if (isStaleReread(control.signal, startRev, startRot)) return false;
          finalRendered = turned;
          nextGraph = rotateGraph(result.data, extraRot);
        }

        appliedRotation = finalRot;
        targetRotation = finalRot;
        hasManualEdits = false;
        graphRevision++;
        options.callbacks.onRereadCommitted({
          rotation: finalRot,
          rendered: finalRendered,
          graph: nextGraph,
          warnings: result.warnings,
          source:
            result.model + " · " + (result.elapsedMs / 1000).toFixed(1) + "s",
        });
        return true;
      } catch (err) {
        if (control.signal.aborted || disposed) {
          if (!disposed) options.callbacks.onRereadCancelled?.();
          return false;
        }
        options.callbacks.onError(
          err instanceof Error ? err.message : "Could not re-read the sketch.",
        );
        return false;
      } finally {
        if (rereadController === control) rereadController = null;
        rereading = false;
        if (!disposed) notify();
      }
    },

    cancelReread() {
      rereadController?.abort();
    },

    activate() {
      disposed = false;
    },

    dispose() {
      disposed = true;
      rereadController?.abort();
      rereadController = null;
    },
  };
}
