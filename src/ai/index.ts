import type {
  Diagnosis,
  DiagnosisInput,
  Graph,
  Result,
} from "../../shared/types";

export class GemmaError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function post<T>(
  endpoint: string,
  body: Blob | string,
  type: string,
  signal?: AbortSignal,
): Promise<Result<T>> {
  const response = await fetch("/api/" + endpoint, {
    method: "POST",
    body,
    signal,
    headers: { "Content-Type": type },
  });
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw new GemmaError(
      "offline",
      "Could not reach the Gemma Worker. Try a local example.",
    );
  if (!response.ok) {
    const error = (await response.json()) as { code: string; message?: string };
    throw new GemmaError(error.code, error.message ?? "Gemma request failed.");
  }
  return response.json() as Promise<Result<T>>;
}

export function extract(image: Blob, signal?: AbortSignal) {
  return post<Graph>("extract", image, "image/jpeg", signal);
}

export async function diagnose(
  input: DiagnosisInput,
  signal?: AbortSignal,
  followup?: { question: string; photo?: string },
) {
  const result = await post<Diagnosis>(
    "diagnose",
    JSON.stringify({ ...input, ...followup }),
    "application/json",
    signal,
  );
  const patch = result.data.patch;
  if (
    patch &&
    !input.allowed.some(
      (p) =>
        p.action === patch.action &&
        p.target === patch.target &&
        (p.action !== "scale_node" ||
          (patch.action === "scale_node" && p.factor === patch.factor)),
    )
  )
    throw new GemmaError(
      "bad_patch",
      "Unsupported suggestion. Nothing was applied.",
    );
  return result;
}
