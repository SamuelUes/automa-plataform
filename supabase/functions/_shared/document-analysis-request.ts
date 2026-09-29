export function assistantRequestIdForDocumentAnalysis(
  candidate: unknown,
  assistantRequest: { request_id?: unknown } | null,
): string | null {
  if (typeof candidate !== "string" || assistantRequest?.request_id !== candidate) return null;
  return candidate;
}
