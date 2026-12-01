import { assertPlanTransition, assertRequestTransition, assertTaskTransition } from "./runtime-state.ts";

Deno.test("runtime state allows the canonical request lifecycle", () => {
  assertRequestTransition("received", "classifying");
  assertRequestTransition("classifying", "executing");
  assertRequestTransition("executing", "completed");
});

Deno.test("runtime state lets a confirmed request reach a terminal state", () => {
  assertRequestTransition("waiting_confirmation", "executing");
  assertRequestTransition("waiting_confirmation", "completed");
  assertRequestTransition("waiting_confirmation", "failed");
  assertRequestTransition("waiting_confirmation", "cancelled");
});

Deno.test("runtime state rejects reopening a completed request", () => {
  let rejected = false;
  try { assertRequestTransition("completed", "executing"); } catch { rejected = true; }
  if (!rejected) throw new Error("completed requests must be terminal");
});

Deno.test("runtime state allows retrying a failed task", () => {
  assertTaskTransition("failed", "retrying");
  assertTaskTransition("retrying", "dispatched");
});

Deno.test("runtime state allows a plan to wait for dependencies", () => {
  assertPlanTransition("running", "waiting_dependency");
  assertPlanTransition("waiting_dependency", "running");
});
