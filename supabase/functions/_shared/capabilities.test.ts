import { getCapability, getCapabilityByWorkflow } from "./capabilities.ts";

Deno.test("capability registry resolves document analysis", () => {
  const capability = getCapability("document_analysis");
  if (!capability || capability.workflow_code !== "DOC_ANALYSIS01" || !capability.supports_attachments) throw new Error("document analysis capability is incomplete");
});

Deno.test("capability registry resolves PE03 adapter", () => {
  const capability = getCapabilityByWorkflow("PE03");
  if (!capability || capability.capability !== "email_draft" || !capability.requires_authority) throw new Error("PE03 capability is incomplete");
});

Deno.test("unknown capabilities are unavailable", () => {
  if (getCapability("invented_workflow") !== null || getCapabilityByWorkflow("INVENTED") !== null) throw new Error("unknown capabilities must be unavailable");
});
