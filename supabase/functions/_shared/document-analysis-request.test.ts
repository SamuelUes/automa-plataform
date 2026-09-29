declare const Deno: { test(name: string, fn: () => void): void };

import { assistantRequestIdForDocumentAnalysis } from "./document-analysis-request.ts";

Deno.test("document callback omits request ids without a matching assistant request", () => {
  const requestId = "6aaf9e48-7b7d-4f0e-b457-8a72972b9622";
  if (assistantRequestIdForDocumentAnalysis(requestId, null) !== null) {
    throw new Error("orphaned request id must not be persisted as an assistant request reference");
  }
  if (assistantRequestIdForDocumentAnalysis(requestId, { request_id: "another-request" }) !== null) {
    throw new Error("mismatched request id must not be persisted");
  }
  if (assistantRequestIdForDocumentAnalysis(requestId, { request_id: requestId }) !== requestId) {
    throw new Error("matching assistant request id must be preserved");
  }
});
