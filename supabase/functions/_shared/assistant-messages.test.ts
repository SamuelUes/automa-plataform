import { acknowledgementToReplace, buildAssistantContentJson, normalizeAssistantCreationRefs, resolveAssistantRequestStatus, shouldInsertAiMessage, turnPhaseOf } from "./assistant-messages.ts";

declare const Deno: { test(name: string, fn: () => void | Promise<void>): void };

Deno.test("content json exposes ui, uis, task results and turn phase", () => {
  const json = buildAssistantContentJson({
    response: "Listo",
    context_refs: [{ type: "case", id: "c1" }],
    coverage: { status: "COMPLETE" },
    ui: null,
    uis: [{ type: "selection_form", title: "Confirma" }],
    task_results: [{ task_id: "t1", status: "completed" }],
    plan_id: "assistant:req",
    route: "confirmation",
    turn_phase: "final",
  }, { contextId: "ctx-1", contextVersion: 4, creationRefs: [{ creation_id: "cr" }], requestId: "req", response: "Listo" });
  if (json.uis.length !== 1 || json.task_results.length !== 1 || json.turn_phase !== "final" || json.plan_id !== "assistant:req") throw new Error("content json incomplete");
  if (json.context_version !== 4) throw new Error("context version");
});

Deno.test("legacy payloads keep working through the same builder", () => {
  const json = buildAssistantContentJson({ response: "Hola" }, { contextId: null, contextVersion: null, creationRefs: [], requestId: "req", response: "Hola" });
  if (json.ui !== null || json.uis.length !== 0 || json.turn_phase !== "final") throw new Error("legacy defaults");
  if (turnPhaseOf({}) !== "final" || turnPhaseOf({ turn_phase: "ack" }) !== "ack") throw new Error("turn phase");
});

Deno.test("ack and final phases allow replacement while duplicate phases are dropped", () => {
  const existing = [
    { sender_type: "human" },
    { sender_type: "ai", metadata: { turn_phase: "ack" } },
  ];
  if (!shouldInsertAiMessage(existing, "final")) throw new Error("final phase must be persisted after an ack");
  if (shouldInsertAiMessage(existing, "ack")) throw new Error("duplicate ack must be dropped");
  if (!shouldInsertAiMessage([], "ack")) throw new Error("first message");
  if (shouldInsertAiMessage([{ sender_type: "ai" }], "final")) throw new Error("legacy ai message counts as final");
});

Deno.test("final narration reuses the existing acknowledgement row", () => {
  const ack = { id: "message-ack", sender_type: "ai", metadata: { turn_phase: "ack" } };
  if (acknowledgementToReplace([ack], "final")?.id !== "message-ack") throw new Error("final should replace the ack row");
  if (acknowledgementToReplace([ack], "ack") !== null) throw new Error("ack phase must not replace itself");
});

Deno.test("normalizes and deduplicates creation references from orchestration results", () => {
  const refs = normalizeAssistantCreationRefs([
    { creation_id: "123e4567-e89b-42d3-a456-426614174000", creation_type: "document" },
    { creation_id: "123e4567-e89b-42d3-a456-426614174000", creation_type: "document" },
    { creation_id: "not-a-uuid", creation_type: "document" },
  ], { creation_id: "223e4567-e89b-42d3-a456-426614174000", creation_type: "spreadsheet" });
  if (refs.length !== 2 || refs[1].creation_type !== "spreadsheet") throw new Error("creation references were not normalized");
});

Deno.test("request status follows the chat contract with safe fallbacks", () => {
  if (resolveAssistantRequestStatus("success", { request_status: "executing" }) !== "executing") throw new Error("executing");
  if (resolveAssistantRequestStatus("success", { request_status: "waiting_confirmation" }) !== "waiting_confirmation") throw new Error("waiting");
  if (resolveAssistantRequestStatus("success", { request_status: "bogus" }) !== "completed") throw new Error("fallback");
  if (resolveAssistantRequestStatus("failed", { request_status: "executing" }) !== "failed") throw new Error("failure wins");
  if (resolveAssistantRequestStatus("success", {}) !== "completed") throw new Error("legacy default");
});
