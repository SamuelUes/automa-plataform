import { assistantTurnResultSchema, parseAssistantFormSubmission } from "./assistant-contracts.ts";

Deno.test("assistantTurnResultSchema applies defaults and rejects empty responses", () => {
  const parsed = assistantTurnResultSchema.safeParse({ contract_version: "assistant.turn.v1", response: "Hola" });
  if (!parsed.success) throw new Error("minimal result must be valid");
  if (parsed.data.turn_phase !== "final" || parsed.data.request_status !== "completed" || parsed.data.uis.length !== 0) throw new Error("defaults not applied");
  if (assistantTurnResultSchema.safeParse({ contract_version: "assistant.turn.v1", response: "  " }).success) throw new Error("empty response must fail");
});

Deno.test("parseAssistantFormSubmission accepts the dashboard payload and ignores prose", () => {
  const content = JSON.stringify({
    type: "assistant_form_submission",
    action: "send_email",
    input_data: { plan_id: "plan:1", task_id: "t1", confirmation_challenge: "c" },
    selected_labels: [],
    decision: "confirm",
    confirmed: true,
    rejected: false,
    validated: false,
    consult: false,
    explicit_order: false,
  });
  const parsed = parseAssistantFormSubmission(content);
  if (!parsed || parsed.decision !== "confirm" || parsed.input_data.task_id !== "t1") throw new Error("dashboard form payload must parse");
  if (parseAssistantFormSubmission("Hola, ¿qué tengo hoy?") !== null) throw new Error("prose must not parse");
  if (parseAssistantFormSubmission("{\"decision\":\"confirm\"}") !== null) throw new Error("untyped JSON must not parse");
});
