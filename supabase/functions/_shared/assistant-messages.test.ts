import { acknowledgementToReplace, assistantDraftFromRow, buildAssistantContentJson, findAssistantDraftRef, hydrateAssistantDraft, normalizeAssistantCreationRefs, resolveAssistantRequestStatus, shouldInsertAiMessage, turnPhaseOf } from "./assistant-messages.ts";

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
  if (shouldInsertAiMessage([{ sender_type: "ai", metadata: { turn_phase: "final" } }], "ack")) throw new Error("late ack must not replace a final message");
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

Deno.test("findAssistantDraftRef finds draftIdentity inside nested task results", () => {
  const ref = findAssistantDraftRef([
    { task_id: "t1", status: "completed", result: { outcome: "APPLIED", output_refs: { draftIdentity: "123e4567-e89b-42d3-a456-426614174000@2" } } },
  ]);
  if (!ref || ref.draft_id !== "123e4567-e89b-42d3-a456-426614174000") throw new Error("draftIdentity not resolved");
});

Deno.test("findAssistantDraftRef prefers the last task and returns nested draft objects", () => {
  const ref = findAssistantDraftRef([
    { task_id: "t1", status: "completed", result: { draft_id: "123e4567-e89b-42d3-a456-426614174000" } },
    { task_id: "t2", status: "completed", result: { email_draft: { subject: "Asunto", body: "Cuerpo" } } },
  ]);
  if (!ref || ref.subject !== "Asunto") throw new Error("expected last task draft object");
  if (findAssistantDraftRef([]) !== null || findAssistantDraftRef({ result: { unrelated: true } }) !== null) throw new Error("expected null without draft refs");
});

Deno.test("assistantDraftFromRow normalizes email_drafts rows and agent objects", () => {
  const draft = assistantDraftFromRow({ id: "d1", to_address: "ana@x.com", cc_addresses: ["bo@x.com"], subject: "S", body: "B", case_id: "c1", status: "pending_review" });
  if (draft.draft_id !== "d1" || draft.subject !== "S" || draft.status !== "pending_review") throw new Error("fields");
  if (!draft.recipients || draft.recipients.join(",") !== "ana@x.com,bo@x.com") throw new Error("recipients");
  const agent = assistantDraftFromRow({ draft_id: "d2", recipients: ["a@x.com"], body: "B" });
  if (agent.draft_id !== "d2" || agent.recipients?.[0] !== "a@x.com") throw new Error("agent shape");
});

Deno.test("hydrateAssistantDraft passes full objects through and hydrates id refs", async () => {
  const row = { id: "d1", to_address: "ana@x.com", subject: "S", body: "B", status: "draft", case_id: null };
  const admin = {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: table === "email_drafts" ? row : null, error: null }) }),
        }),
      }),
    }),
  };
  const hydrated = await hydrateAssistantDraft(admin, "org", { task_results: [{ task_id: "t1", status: "completed", result: { output_refs: { draftIdentity: "123e4567-e89b-42d3-a456-426614174000@1" } } }] });
  if (!hydrated || hydrated.subject !== "S" || hydrated.recipients?.[0] !== "ana@x.com" || hydrated.draft_id !== "d1") throw new Error("hydration failed");
  const direct = await hydrateAssistantDraft(admin, "org", { draft: { subject: "Directo", recipients: ["x@y.z"], body: "B", status: "pending_review" } });
  if (!direct || direct.subject !== "Directo") throw new Error("direct passthrough failed");
  if (await hydrateAssistantDraft(admin, "org", { task_results: [] }) !== null) throw new Error("expected null without refs");
});
