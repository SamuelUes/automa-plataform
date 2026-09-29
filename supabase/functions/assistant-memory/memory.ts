import { z } from "../_shared/validation.ts";
import { memoryKinds, memoryScopes } from "../_shared/memory-store.ts";

const uuid = z.string().uuid();
const base = { organization_id: uuid, user_id: uuid };

export const memoryRequestSchema = z.discriminatedUnion("operation", [
  z.object({ ...base, operation: z.literal("recall"), query: z.string().trim().min(1).max(2000), limit: z.number().int().min(1).max(20).optional() }).strict(),
  z.object({
    ...base,
    operation: z.literal("save"),
    conversation_id: uuid.optional(),
    source_message_id: uuid.optional(),
    kind: z.enum(memoryKinds),
    scope: z.enum(memoryScopes).default("user"),
    content: z.string().trim().min(3).max(2000),
    subject_refs: z.array(z.object({ type: z.string().max(40), id: z.string().max(80), label: z.string().max(200).optional() }).strict()).max(10).default([]),
    confidence: z.number().min(0).max(1).optional(),
    expires_at: z.string().max(40).optional(),
  }).strict(),
  z.object({
    ...base,
    operation: z.literal("update_summary"),
    conversation_id: uuid,
    summary: z.string().trim().min(1).max(4000),
    covers_until_message_id: uuid.optional(),
    message_count: z.number().int().min(0).optional(),
  }).strict(),
  z.object({ ...base, operation: z.literal("forget"), memory_id: uuid }).strict(),
]);

export type MemoryRequest = z.infer<typeof memoryRequestSchema>;

export function summaryPatch(current: Record<string, unknown> | null | undefined, input: { summary: string; covers_until_message_id?: string; message_count?: number }) {
  const content = current && typeof current === "object" ? current : {};
  return {
    ...content,
    summary: {
      text: input.summary,
      covers_until_message_id: input.covers_until_message_id || null,
      message_count: input.message_count ?? null,
      updated_at: new Date().toISOString(),
    },
  };
}

export function canForget(memory: { user_id?: string | null; scope?: string; department_id?: string | null }, caller: { userId: string; role: string; departmentId: string | null }) {
  if (memory.user_id === caller.userId) return true;
  return memory.scope === "department"
    && memory.department_id !== null
    && memory.department_id === caller.departmentId
    && ["manager", "admin", "owner"].includes(caller.role);
}
