export type RequestStatus = "received" | 
      "classifying" | 
      "waiting_clarification" | 
      "waiting_confirmation" | 
      "executing" | 
      "completed" | 
      "failed" | 
      "cancelled";
export type PlanStatus = "draft" | 
      "awaiting_confirmation" | 
      "running" | 
      "waiting_dependency" | 
      "completed" | 
      "partial" | 
      "failed" | 
      "cancelled";
export type TaskStatus = "planned" | 
      "ready" | 
      "dispatched" | 
      "running" | 
      "waiting_approval" | 
      "waiting_dependency" | 
      "retrying" | 
      "completed" | 
      "failed" | 
      "blocked" | 
      "cancelled";

const requestTransitions: Record<RequestStatus, RequestStatus[]> = {
  received: [ 
    "classifying", 
    "failed", 
    "cancelled"],
  classifying: [ 
    "waiting_clarification", 
    "waiting_confirmation", 
    "executing", 
    "completed", 
    "failed", 
    "cancelled"],
  waiting_clarification: [ 
    "classifying", 
    "cancelled"],
  waiting_confirmation: [ 
    "executing", 
    "completed", 
    "failed", 
    "cancelled"],
  executing: [ 
    "completed", 
    "failed", 
    "cancelled"],
  completed: [], failed: [], cancelled: [],
};
const planTransitions: Record<PlanStatus, PlanStatus[]> = {
  draft: ["awaiting_confirmation", "running", "cancelled", "failed"],
  awaiting_confirmation: ["running", "cancelled"],
  running: ["waiting_dependency", "completed", "partial", "failed", "cancelled"],
  waiting_dependency: ["running", "partial", "failed", "cancelled"],
  completed: [], partial: ["running", "completed", "cancelled"], failed: ["running", "cancelled"], cancelled: [],
};
const taskTransitions: Record<TaskStatus, TaskStatus[]> = {
  planned: ["ready", "waiting_dependency", "cancelled", "blocked"],
  ready: ["dispatched", "running", "cancelled", "blocked"],
  dispatched: ["running", "failed", "cancelled"],
  running: ["completed", "failed", "retrying", "cancelled", "waiting_approval"],
  waiting_approval: ["running", "completed", "cancelled", "failed"],
  waiting_dependency: ["ready", "cancelled", "blocked"],
  retrying: ["dispatched", "running", "failed", "cancelled"],
  completed: [], failed: ["retrying", "cancelled"], blocked: ["ready", "cancelled"], cancelled: [],
};

export function canTransition<T extends string>(map: Record<T, T[]>, from: T, to: T) {
  return from === to || map[from]?.includes(to) === true;
}
export function assertRequestTransition(from: RequestStatus, to: RequestStatus) 
{ if (!canTransition(requestTransitions, from, to)) throw new Error(`INVALID_REQUEST_TRANSITION:${from}:${to}`); }
export function assertPlanTransition(from: PlanStatus, to: PlanStatus) 
{ if (!canTransition(planTransitions, from, to)) throw new Error(`INVALID_PLAN_TRANSITION:${from}:${to}`); }
export function assertTaskTransition(from: TaskStatus, to: TaskStatus) 
{ if (!canTransition(taskTransitions, from, to)) throw new Error(`INVALID_TASK_TRANSITION:${from}:${to}`); }
