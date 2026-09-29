import type { QueryAdapter, QuerySpec } from "../_shared/query-adapter.ts";

export class BrokerError extends Error {
  constructor(public code: string, public source: string, public retryable = false, message = code) {
    super(message);
    this.name = "BrokerError";
  }
}

export type SourceResult = {
  data: unknown;
  refs: unknown[];
  source?: string;
  source_version?: string;
  retrieved_at?: string;
  freshness?: string;
  coverage: {
    status: "COMPLETE" | "PARTIAL";
    missing_sources: string[];
    truncated: boolean;
    truncated_sources?: string[];
    loaded_sources?: string[];
    sources: string[];
  };
};

export function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, "\\$&");
}

/** PostgREST `or()` values must not contain reserved characters coming from free text. */
export function orSafe(value: string) {
  return escapeLike(value).replace(/[,()]/g, " ").trim();
}

export function rows(data: unknown): Record<string, unknown>[] {
  return Array.isArray(data) ? data as Record<string, unknown>[] : data ? [data as Record<string, unknown>] : [];
}

export async function query(adapter: QueryAdapter, source: string, spec: QuerySpec) {
  const outcome = await adapter.query(source, spec);
  if (outcome.error) {
    const detail = outcome.error instanceof Error
      ? outcome.error.message
      : typeof outcome.error === "object" && outcome.error !== null && "message" in outcome.error
        ? String((outcome.error as { message?: unknown }).message || "query failed")
        : "query failed";
    throw new BrokerError("SOURCE_QUERY_FAILED", source, true, detail.slice(0, 240));
  }
  return rows(outcome.data);
}

export function result(data: unknown, count: number, cap: number, source: string, refs: unknown[] = []): SourceResult {
  return {
    data,
    refs,
    source,
    source_version: "v1",
    retrieved_at: new Date().toISOString(),
    freshness: "fresh",
    coverage: {
      status: count >= cap ? "PARTIAL" : "COMPLETE",
      missing_sources: [],
      truncated: count >= cap,
      truncated_sources: count >= cap ? [source] : [],
      loaded_sources: [source],
      sources: [source],
    },
  };
}

export function emptyResult(source: string) {
  return result([], 0, 1, source);
}

/** Aggregates several independently loaded sources, reporting partial coverage instead of failing. */
export async function composite(loaders: Array<[string, Promise<unknown>]>) {
  const settled = await Promise.allSettled(loaders.map(([, promise]) => promise));
  const data: Record<string, unknown> = {};
  const loaded: string[] = [];
  const missing: string[] = [];
  const truncated: string[] = [];
  settled.forEach((item, index) => {
    const source = loaders[index][0];
    if (item.status === "rejected") {
      missing.push(source);
      data[source] = null;
      return;
    }
    const value = item.value as { data?: unknown; coverage?: { truncated?: boolean } } | unknown[];
    if (value && typeof value === "object" && !Array.isArray(value) && "data" in value) {
      data[source] = value.data;
      if (value.coverage?.truncated) truncated.push(source);
    } else {
      data[source] = value;
    }
    loaded.push(source);
  });
  return {
    data,
    refs: [] as unknown[],
    coverage: {
      status: (missing.length || truncated.length ? "PARTIAL" : "COMPLETE") as "COMPLETE" | "PARTIAL",
      sources: loaders.map(([source]) => source),
      loaded_sources: loaded,
      missing_sources: missing,
      truncated: truncated.length > 0,
      truncated_sources: truncated,
    },
  };
}

export function trimText(value: unknown, max: number) {
  if (typeof value !== "string") return value;
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

export function trimJson(value: unknown, max: number) {
  if (value === null || value === undefined) return value;
  const serialized = JSON.stringify(value);
  return serialized.length > max ? { truncated: true, preview: serialized.slice(0, max) } : value;
}

export function trimRows(data: Record<string, unknown>[], fields: Record<string, number>) {
  return data.map((row) => {
    const copy = { ...row };
    for (const [field, max] of Object.entries(fields)) if (field in copy) copy[field] = trimText(copy[field], max);
    return copy;
  });
}
