declare const Deno: { env: { get(name: string): string | undefined } };

export const EMBEDDING_MODEL = "text-embedding-3-small";
export const EMBEDDING_DIMENSIONS = 1536;

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Returns null when the provider is not configured or fails: callers must degrade to lexical search. */
export async function embedText(text: string, options: { apiKey?: string | null; fetchImpl?: FetchLike; timeoutMs?: number } = {}): Promise<number[] | null> {
  const apiKey = options.apiKey === undefined ? Deno.env.get("OPENAI_API_KEY") : options.apiKey;
  const input = text.replace(/\s+/g, " ").trim().slice(0, 8000);
  if (!apiKey || !input) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 5000);
  try {
    const response = await (options.fetchImpl || fetch)("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model: EMBEDDING_MODEL, input }),
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const payload = await response.json() as { data?: Array<{ embedding?: number[] }> };
    const embedding = payload.data?.[0]?.embedding;
    return Array.isArray(embedding) && embedding.length === EMBEDDING_DIMENSIONS ? embedding : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function toPgVector(embedding: number[] | null) {
  return embedding ? `[${embedding.join(",")}]` : null;
}
