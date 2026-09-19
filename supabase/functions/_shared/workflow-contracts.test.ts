import { buildWorkflowTaskContract, workflowResultContractSchema, workflowTaskContractSchema } from "./workflow-contracts.ts";

const ids = {
  request_id: "00000000-0000-4000-8000-000000000001",
  workflow_execution_id: "00000000-0000-4000-8000-000000000002",
  organization_id: "00000000-0000-4000-8000-000000000003",
  conversation_id: "00000000-0000-4000-8000-000000000004",
};

Deno.test("workflow task contract preserves request, plan, task and execution identities", () => {
  const contract = buildWorkflowTaskContract({
    ...ids,
    plan_id: "plan-1",
    task_id: "task-1",
    input_data: { capability: "document_analysis" },
    dependency_context: { source_refs: [] },
  });
  if (contract.contract_version !== "workflow.task.v1") throw new Error("wrong task contract version");
  if (contract.request_id !== ids.request_id || contract.task_id !== "task-1") throw new Error("correlation was not preserved");
});

Deno.test("workflow result contract rejects arbitrary status", () => {
  const result = workflowResultContractSchema.safeParse({
    contract_version: "workflow.result.v1",
    request_id: ids.request_id,
    status: "unknown",
    result: {},
    refs: [],
  });
  if (result.success) throw new Error("unknown status must be rejected");
});

Deno.test("workflow task contract rejects missing execution identity", () => {
  const result = workflowTaskContractSchema.safeParse({
    contract_version: "workflow.task.v1",
    request_id: ids.request_id,
    plan_id: "plan-1",
    task_id: "task-1",
    organization_id: ids.organization_id,
    conversation_id: ids.conversation_id,
    input_data: {},
  });
  if (result.success) throw new Error("missing execution id must be rejected");
});
