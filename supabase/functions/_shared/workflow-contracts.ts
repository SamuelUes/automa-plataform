import { z } from "./validation.ts";

export const workflowTaskContractSchema = z.object({
  contract_version: z.literal("workflow.task.v1"),
  request_id: z.string().uuid(),
  plan_id: z.string().min(1),
  task_id: z.string().min(1),
  workflow_execution_id: z.string().uuid(),
  organization_id: z.string().uuid(),
  conversation_id: z.string().uuid(),
  input_data: z.record(z.unknown()),
  dependency_context: z.record(z.unknown()).default({}),
}).strict();

export const workflowResultContractSchema = z.object({
  contract_version: z.literal("workflow.result.v1"),
  request_id: z.string().uuid(),
  plan_id: z.string().min(1).nullable().optional(),
  task_id: z.string().min(1).nullable().optional(),
  workflow_execution_id: z.string().uuid().nullable().optional(),
  status: z.enum(["completed", "failed", "cancelled", "waiting"]),
  result: z.record(z.unknown()).default({}),
  refs: z.array(z.record(z.unknown())).default([]),
  error: z.record(z.unknown()).nullable().optional(),
}).strict();

export function buildWorkflowTaskContract(input: Record<string, unknown>) {
  return workflowTaskContractSchema.parse({
    contract_version: "workflow.task.v1",
    request_id: input.request_id,
    plan_id: input.plan_id,
    task_id: input.task_id,
    workflow_execution_id: input.workflow_execution_id,
    organization_id: input.organization_id,
    conversation_id: input.conversation_id,
    input_data: input.input_data || {},
    dependency_context: input.dependency_context || {},
  });
}
