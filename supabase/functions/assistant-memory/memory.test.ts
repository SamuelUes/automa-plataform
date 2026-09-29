import { detectSensitive, memoryIdempotencyKey, normalizeMemoryContent, shouldSupersede } from "../_shared/memory-store.ts";
import { canForget, memoryRequestSchema, summaryPatch } from "./memory.ts";

const ORG = "00000000-0000-4000-8000-000000000001";
const USER = "00000000-0000-4000-8000-000000000002";

Deno.test("detectSensitive blocks secrets, cards and passwords but allows preferences", () => {
  for (const secret of ["mi token: abc", "sk-abcdefghijklmnopqrstuv", "tarjeta 4111 1111 1111 1111", "contraseña: hunter2", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk"]) {
    if (!detectSensitive(secret)) throw new Error(`should reject: ${secret}`);
  }
  if (detectSensitive("Prefiere recibir los reportes en Excel los lunes")) throw new Error("preference must be allowed");
});

Deno.test("memory idempotency is stable across whitespace and casing", async () => {
  const a = await memoryIdempotencyKey(USER, "Prefiere  Excel");
  const b = await memoryIdempotencyKey(USER, " prefiere excel ");
  if (a !== b || !a.startsWith(`memory:${USER}:`)) throw new Error("unstable key");
  if (normalizeMemoryContent("  a   b ") !== "a b") throw new Error("normalize");
});

Deno.test("supersede threshold", () => {
  if (!shouldSupersede(0.93) || shouldSupersede(0.85) || shouldSupersede(null)) throw new Error("threshold");
});

Deno.test("memoryRequestSchema validates operations strictly", () => {
  const ok = memoryRequestSchema.safeParse({ operation: "save", organization_id: ORG, user_id: USER, kind: "preference", content: "Reportes en Excel" });
  if (!ok.success || ok.data.operation !== "save" || ok.data.scope !== "user") throw new Error("save must default to user scope");
  if (memoryRequestSchema.safeParse({ operation: "save", organization_id: ORG, user_id: USER, kind: "secret", content: "x" }).success) throw new Error("unknown kind");
  if (memoryRequestSchema.safeParse({ operation: "recall", organization_id: ORG, user_id: USER, query: "x", sql: "drop" }).success) throw new Error("extra keys");
});

Deno.test("summaryPatch preserves existing context fields", () => {
  const patched = summaryPatch({ source_refs: [1] }, { summary: "Resumen", message_count: 20 }) as Record<string, unknown>;
  if (!Array.isArray(patched.source_refs) || (patched.summary as { text: string }).text !== "Resumen") throw new Error("patch");
});

Deno.test("canForget allows owners and department managers only", () => {
  const caller = { userId: USER, role: "agent", departmentId: "d" };
  if (!canForget({ user_id: USER }, caller)) throw new Error("owner can forget");
  if (canForget({ user_id: "x", scope: "department", department_id: "d" }, caller)) throw new Error("agent cannot forget department memory");
  if (!canForget({ user_id: "x", scope: "department", department_id: "d" }, { ...caller, role: "manager" })) throw new Error("manager can forget department memory");
});
