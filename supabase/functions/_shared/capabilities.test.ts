import { actionRequiresConfirmation, actionWorkflowByType, getCapability, getCapabilityByWorkflow } from "./capabilities.ts";

Deno.test("capability registry resolves document analysis", () => {
  const capability = getCapability("document_analysis");
  if (!capability || capability.workflow_code !== "DOC_ANALYSIS01" || !capability.supports_attachments) throw new Error("document analysis capability is incomplete");
});

Deno.test("capability registry resolves PE03 adapter", () => {
  const capability = getCapabilityByWorkflow("PE03");
  if (!capability || capability.capability !== "email_draft" || !capability.requires_authority) throw new Error("PE03 capability is incomplete");
});

Deno.test("approval policy keeps assistant confirmations and honors direct user initiation", () => {
  if (actionWorkflowByType.sync_emails !== "PE14") throw new Error("email sync must route to PE14");
  if (actionWorkflowByType.link_document_to_case !== "PE02" || actionRequiresConfirmation("link_document_to_case")) throw new Error("case document linking must run as a non-confirming domain action");
  if (actionRequiresConfirmation("sync_emails")) throw new Error("email sync must not require assistant confirmation");
  if (!actionRequiresConfirmation("send_email")) throw new Error("assistant email sends must remain confirmation-gated");
  if (actionRequiresConfirmation("send_email", "user")) throw new Error("a direct user send must not need a second approval");
  if (actionRequiresConfirmation("connect_mailbox", "user")) throw new Error("direct connection management must not need a second approval");
  if (actionRequiresConfirmation("execute_workflow", "user", "PE01")) throw new Error("direct PE01 analysis must not need a second approval");
  if (actionRequiresConfirmation("execute_workflow", "user", "PE01_BATCH")) throw new Error("direct PE01 batch analysis must not need a second approval");
  if (!actionRequiresConfirmation("execute_workflow", "user", "PE02")) throw new Error("unlisted direct workflow runs must stay gated");
});

Deno.test("unknown capabilities are unavailable", () => {
  if (getCapability("invented_workflow") !== null || getCapabilityByWorkflow("INVENTED") !== null) throw new Error("unknown capabilities must be unavailable");
});
