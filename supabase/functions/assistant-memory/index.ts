declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

import { cors } from "../_shared/cors.ts";
import { adminClient } from "../_shared/integration.ts";
import { AccessScopeError, resolveAccessScope, type AccessScope } from "../_shared/access-scope.ts";
import { embedText, toPgVector } from "../_shared/embeddings.ts";
import {
  detectSensitive,
  MAX_ACTIVE_MEMORIES_PER_USER,
  memoryIdempotencyKey,
  normalizeMemoryContent,
  recallMemories,
  shouldSupersede,
} from "../_shared/memory-store.ts";
import { supabaseQueryAdapter } from "../_shared/query-adapter.ts";
import { canForget, memoryRequestSchema, summaryPatch, type MemoryRequest } from "./memory.ts";

type Admin = ReturnType<typeof adminClient>;

function json(req: Request, body: unknown, status = 200) {
  return Response.json(body, { status, headers: { ...cors(req), "Cache-Control": "no-store" } });
}

class MemoryError extends Error {
  constructor(public code: string, public status = 422) {
    super(code);
  }
}

async function assertConversationOwner(admin: Admin, scope: AccessScope, conversationId: string) {
  const { data, error } = await admin.from("conversations").select("id,user_id").eq("id", conversationId).eq("organization_id", scope.organizationId).maybeSingle();
  if (error) throw error;
  if (!data || data.user_id !== scope.userId) throw new MemoryError("CONVERSATION_NOT_FOUND", 404);
}

async function recall(admin: Admin, scope: AccessScope, request: Extract<MemoryRequest, { operation: "recall" }>) {
  const memories = await recallMemories(supabaseQueryAdapter(admin), scope, request.query, request.limit || 8);
  if (memories.length) {
    await admin.rpc("touch_assistant_memories", { p_ids: memories.map((memory) => memory.id) }).then(() => null, () => null);
  }
  return { memories: memories.map(({ id, kind, scope: memoryScope, content, subject_refs, confidence }) => ({ id, kind, scope: memoryScope, content, subject_refs, confidence })) };
}

async function save(admin: Admin, scope: AccessScope, request: Extract<MemoryRequest, { operation: "save" }>) {
  const content = normalizeMemoryContent(request.content);
  if (detectSensitive(content)) throw new MemoryError("MEMORY_REJECTED_SENSITIVE");
  if (request.scope === "department" && !scope.departmentId) throw new MemoryError("DEPARTMENT_REQUIRED");
  if (request.conversation_id) await assertConversationOwner(admin, scope, request.conversation_id);
  const idempotencyKey = await memoryIdempotencyKey(scope.userId, `${request.scope}:${content}`);
  const { data: existing } = await admin.from("assistant_memories").select("id,status").eq("organization_id", scope.organizationId).eq("idempotency_key", idempotencyKey).maybeSingle();
  if (existing?.status === "active") return { memory_id: existing.id, duplicate: true };
  const { count } = await admin.from("assistant_memories").select("id", { count: "exact", head: true })
    .eq("organization_id", scope.organizationId).eq("user_id", scope.userId).eq("status", "active");
  if ((count || 0) >= MAX_ACTIVE_MEMORIES_PER_USER) throw new MemoryError("MEMORY_LIMIT_REACHED", 409);
  const embedding = await embedText(content);
  const similar = embedding ? await recallMemories(supabaseQueryAdapter(admin), scope, content, 5, embedding) : [];
  const row = {
    organization_id: scope.organizationId,
    scope: request.scope,
    user_id: scope.userId,
    department_id: request.scope === "department" ? scope.departmentId : null,
    kind: request.kind,
    content,
    subject_refs: request.subject_refs,
    source_conversation_id: request.conversation_id || null,
    source_message_id: request.source_message_id || null,
    confidence: request.confidence ?? 0.8,
    embedding: toPgVector(embedding),
    expires_at: request.expires_at && !Number.isNaN(Date.parse(request.expires_at)) ? request.expires_at : null,
    idempotency_key: idempotencyKey,
    created_by: scope.userId,
    status: "active",
  };
  const { data: saved, error } = existing
    ? await admin.from("assistant_memories").update(row).eq("id", existing.id).select("id").single()
    : await admin.from("assistant_memories").insert(row).select("id").single();
  if (error) throw error;
  const superseded = similar.filter((memory) => memory.id !== saved.id && memory.scope === request.scope && shouldSupersede(memory.similarity)).map((memory) => memory.id);
  if (superseded.length) {
    await admin.from("assistant_memories").update({ status: "superseded", superseded_by: saved.id })
      .eq("organization_id", scope.organizationId).in("id", superseded)
      .or(`user_id.eq.${scope.userId}${scope.departmentId ? `,department_id.eq.${scope.departmentId}` : ""}`);
  }
  return { memory_id: saved.id, duplicate: false, superseded, semantic: Boolean(embedding) };
}

async function updateSummary(admin: Admin, scope: AccessScope, request: Extract<MemoryRequest, { operation: "update_summary" }>) {
  await assertConversationOwner(admin, scope, request.conversation_id);
  const { data: current, error } = await admin.from("context").select("id,version,content_json").eq("conversation_id", request.conversation_id).eq("organization_id", scope.organizationId).maybeSingle();
  if (error) throw error;
  const content = summaryPatch(current?.content_json as Record<string, unknown> | null, request);
  const { data, error: saveError } = current
    ? await admin.from("context").update({ content_json: content, version: Number(current.version || 1) + 1, updated_at: new Date().toISOString() }).eq("id", current.id).select("id,version").single()
    : await admin.from("context").insert({ organization_id: scope.organizationId, conversation_id: request.conversation_id, context_type: "assistant", content_json: content, version: 1 }).select("id,version").single();
  if (saveError) throw saveError;
  return { context_id: data.id, version: data.version };
}

async function forget(admin: Admin, scope: AccessScope, request: Extract<MemoryRequest, { operation: "forget" }>) {
  const { data: memory, error } = await admin.from("assistant_memories").select("id,user_id,scope,department_id,status").eq("id", request.memory_id).eq("organization_id", scope.organizationId).maybeSingle();
  if (error) throw error;
  if (!memory || memory.status === "deleted" || !canForget(memory, scope)) throw new MemoryError("MEMORY_NOT_FOUND", 404);
  const { error: deleteError } = await admin.from("assistant_memories").update({ status: "deleted", embedding: null }).eq("id", memory.id);
  if (deleteError) throw deleteError;
  return { memory_id: memory.id, deleted: true };
}

export async function handleMemory(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  const secret = Deno.env.get("N8N_INGRESS_SECRET");
  if (!secret || req.headers.get("x-prologistica-secret") !== secret) return json(req, { error: { code: "UNAUTHORIZED" } }, 401);
  if (req.method !== "POST") return json(req, { error: { code: "METHOD_NOT_ALLOWED" } }, 405);
  try {
    const parsed = memoryRequestSchema.safeParse(await req.json());
    if (!parsed.success) return json(req, { error: { code: "INVALID_MEMORY_REQUEST", details: parsed.error.flatten() } }, 422);
    const request = parsed.data;
    const admin = adminClient();
    const scope = await resolveAccessScope(supabaseQueryAdapter(admin), request.organization_id, request.user_id);
    const data = request.operation === "recall" ? await recall(admin, scope, request)
      : request.operation === "save" ? await save(admin, scope, request)
      : request.operation === "update_summary" ? await updateSummary(admin, scope, request)
      : await forget(admin, scope, request);
    return json(req, { success: true, operation: request.operation, ...data });
  } catch (error) {
    if (error instanceof SyntaxError) return json(req, { error: { code: "INVALID_MEMORY_REQUEST" } }, 422);
    if (error instanceof MemoryError) return json(req, { error: { code: error.code } }, error.status);
    if (error instanceof AccessScopeError) return json(req, { error: { code: error.code } }, error.code === "SCOPE_QUERY_FAILED" ? 500 : 403);
    const message = error instanceof Error ? error.message : String((error as { message?: unknown })?.message || error);
    console.error("ASSISTANT_MEMORY_FAILURE", { message: message.slice(0, 240) });
    return json(req, { error: { code: "MEMORY_FAILURE", retryable: true } }, 500);
  }
}

if (import.meta.main) Deno.serve(handleMemory);
