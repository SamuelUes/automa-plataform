import type { AccessScope } from "./access-scope.ts";
import { embedText, toPgVector } from "./embeddings.ts";
import type { QueryAdapter } from "./query-adapter.ts";

export const memoryKinds = ["preference", "fact", "commitment", "relationship", "instruction"] as const;
export const memoryScopes = ["user", "department"] as const;
export const SUPERSEDE_SIMILARITY = 0.92;
export const MAX_ACTIVE_MEMORIES_PER_USER = 500;

export type RecalledMemory = {
  id: string;
  scope: string;
  kind: string;
  content: string;
  subject_refs: unknown;
  confidence: number;
  score: number;
  similarity: number | null;
};

const sensitivePatterns = [
  /\bsk-[A-Za-z0-9_-]{16,}/,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(?:\d[ -]?){13,19}\b/,
  /\b(contraseñ\w*|password|passwd|clave|pin|token|api[ _-]?key|secret\w*)\s*[:=]/i,
];

export function normalizeMemoryContent(content: string) {
  return content.replace(/\s+/g, " ").trim();
}

export function detectSensitive(content: string) {
  return sensitivePatterns.some((pattern) => pattern.test(content));
}

export function shouldSupersede(similarity: number | null | undefined) {
  return typeof similarity === "number" && similarity >= SUPERSEDE_SIMILARITY;
}

export async function memoryIdempotencyKey(userId: string, content: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalizeMemoryContent(content).toLowerCase()));
  const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `memory:${userId}:${hex}`;
}

export function clampMemoryLimit(value: unknown, fallback = 8) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.min(Math.max(Math.floor(numeric), 1), 20) : fallback;
}

export async function recallMemories(
  adapter: QueryAdapter,
  scope: AccessScope,
  query: string,
  limit = 8,
  embedding?: number[] | null,
): Promise<RecalledMemory[]> {
  if (!adapter.rpc) return [];
  const text = normalizeMemoryContent(query).slice(0, 2000);
  if (!text) return [];
  const vector = embedding === undefined ? await embedText(text) : embedding;
  const { data, error } = await adapter.rpc("match_assistant_memories", {
    p_organization_id: scope.organizationId,
    p_user_id: scope.userId,
    p_department_id: scope.departmentId,
    p_query_embedding: toPgVector(vector),
    p_query_text: text,
    p_limit: clampMemoryLimit(limit),
  });
  if (error) throw new Error("MEMORY_RECALL_FAILED");
  return (Array.isArray(data) ? data : []) as RecalledMemory[];
}
