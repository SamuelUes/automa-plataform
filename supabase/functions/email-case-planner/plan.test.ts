declare const Deno: { test(name: string, fn: () => void | Promise<void>): void };

import { buildCandidates, classifyTopicMatch, decideCaseAction, normalizeEmail } from "./plan.ts";

const ORG = "00000000-0000-4000-8000-000000000001";

function message(
  id: string,
  occurred_at: string,
  direction: "inbound" | "outbound",
  sender_email: string,
  recipient_emails: string[],
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    organization_id: ORG,
    occurred_at,
    direction,
    sender_email,
    recipient_emails,
    evaluation: "normal" as const,
    thread_id: `thread-${id}`,
    subject: "Consulta",
    topic: "consulta de servicio",
    summary: "El cliente solicita una actualización del servicio.",
    ...overrides,
  };
}

const ORG_MAILBOXES = ["support@company.test"];

function candidates(emails: ReturnType<typeof message>[], now = "2026-11-14T12:00:00.000Z") {
  return buildCandidates(emails, { now, organizationEmails: ORG_MAILBOXES });
}

Deno.test("groups inbound and outbound messages by normalized external email", () => {
  const result = candidates([
    message("1", "2026-11-14T08:00:00.000Z", "inbound", " Cliente@Example.com ", ["support@company.test"]),
    message("2", "2026-11-14T09:00:00.000Z", "outbound", "support@company.test", ["cliente@example.com"]),
    message("3", "2026-11-14T10:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"]),
    message("4", "2026-11-14T11:00:00.000Z", "outbound", "support@company.test", ["CLIENTE@example.com"]),
  ]);

  if (result.length !== 1) throw new Error("expected one candidate");
  if (result[0].contactEmail !== "cliente@example.com") throw new Error("email was not normalized");
  if (result[0].emailIds.join(",") !== "1,2,3,4") throw new Error("messages were not grouped");
});

Deno.test("three analyzed emails do not qualify", () => {
  const result = candidates([
    message("1", "2026-11-14T08:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"]),
    message("2", "2026-11-14T09:00:00.000Z", "outbound", "support@company.test", ["cliente@example.com"]),
    message("3", "2026-11-14T10:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"]),
  ]);

  if (result.length !== 0) throw new Error("three emails must not qualify");
});

Deno.test("a single urgent or critical analyzed email qualifies", () => {
  for (const evaluation of ["urgent", "critical"] as const) {
    const result = candidates([
      message("1", "2026-11-14T08:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"], { evaluation }),
    ]);
    if (result.length !== 1) throw new Error(`one ${evaluation} email must qualify`);
    if (result[0].priority !== evaluation) throw new Error("priority was not propagated");
  }
});

Deno.test("the rolling window includes exactly 120 hours and excludes older and future messages", () => {
  const result = candidates([
    message("edge", "2026-11-09T12:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"]),
    message("old", "2026-11-09T11:59:59.999Z", "inbound", "cliente@example.com", ["support@company.test"]),
    message("future", "2026-11-14T12:00:00.001Z", "inbound", "cliente@example.com", ["support@company.test"]),
    message("2", "2026-11-14T09:00:00.000Z", "outbound", "support@company.test", ["cliente@example.com"]),
    message("3", "2026-11-14T10:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"]),
    message("4", "2026-11-14T11:00:00.000Z", "outbound", "support@company.test", ["cliente@example.com"]),
  ]);

  if (result.length !== 1) throw new Error("expected one candidate");
  if (!result[0].emailIds.includes("edge")) throw new Error("the message exactly 120 hours old must be included");
  if (result[0].emailIds.includes("old")) throw new Error("the message older than 120 hours must be excluded");
  if (result[0].emailIds.includes("future")) throw new Error("future messages must be excluded");
  if (result[0].emailIds.length !== 4) throw new Error("unexpected qualifying email set");
});

Deno.test("duplicate persisted email ids count once", () => {
  const result = candidates([
    message("1", "2026-11-14T08:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"]),
    message("1", "2026-11-14T08:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"]),
    message("1", "2026-11-14T08:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"]),
    message("1", "2026-11-14T08:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"]),
  ]);

  if (result.length !== 0) throw new Error("duplicated email ids must not inflate the count");
});

Deno.test("emails without persisted analysis are ignored", () => {
  const result = candidates([
    message("1", "2026-11-14T08:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"], { evaluation: null }),
    message("2", "2026-11-14T09:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"], { evaluation: null }),
    message("3", "2026-11-14T10:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"], { evaluation: null }),
    message("4", "2026-11-14T11:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"], { evaluation: null }),
    message("5", "2026-11-14T11:30:00.000Z", "inbound", "cliente@example.com", ["support@company.test"], { evaluation: "urgent" }),
  ]);

  if (result.length !== 1) throw new Error("only analyzed emails must feed the group");
  if (result[0].emailIds.join(",") !== "5") throw new Error("unanalyzed emails leaked into the candidate");
});

Deno.test("internal-only conversations do not produce a customer candidate", () => {
  const result = candidates([
    message("1", "2026-11-14T08:00:00.000Z", "inbound", "support@company.test", ["support@company.test"]),
    message("2", "2026-11-14T09:00:00.000Z", "outbound", "support@company.test", ["support@company.test"]),
    message("3", "2026-11-14T10:00:00.000Z", "inbound", "support@company.test", ["support@company.test"]),
    message("4", "2026-11-14T11:00:00.000Z", "outbound", "support@company.test", ["support@company.test"]),
  ]);

  if (result.length !== 0) throw new Error("organization mailboxes must not become customer candidates");
});

Deno.test("organizations are isolated and distinct externals form distinct candidates", () => {
  const other = "00000000-0000-4000-8000-000000000099";
  const result = buildCandidates([
    message("1", "2026-11-14T08:00:00.000Z", "inbound", "a@example.com", ["support@company.test"]),
    message("2", "2026-11-14T08:05:00.000Z", "inbound", "b@example.com", ["support@company.test"]),
    message("3", "2026-11-14T08:10:00.000Z", "inbound", "a@example.com", ["support@company.test"]),
    message("4", "2026-11-14T08:15:00.000Z", "inbound", "a@example.com", ["support@company.test"]),
    message("5", "2026-11-14T08:20:00.000Z", "inbound", "a@example.com", ["support@company.test"]),
    message("6", "2026-11-14T08:25:00.000Z", "inbound", "b@example.com", ["support@company.test"], { organization_id: other, evaluation: "urgent" }),
  ], { now: "2026-11-14T12:00:00.000Z", organizationEmails: ORG_MAILBOXES });

  if (result.length !== 2) throw new Error(`expected two candidates, got ${result.length}`);
  const byOrg = new Map(result.map((candidate) => [candidate.organizationId, candidate]));
  if (byOrg.get(ORG)?.contactEmail !== "a@example.com" || byOrg.get(ORG)?.emailIds.length !== 4) {
    throw new Error("the four-email group was not detected");
  }
  if (byOrg.get(other)?.contactEmail !== "b@example.com" || byOrg.get(other)?.emailIds.join(",") !== "6") {
    throw new Error("the cross-organization urgent email was not isolated");
  }
});

Deno.test("idempotency keys are stable for the same qualifying set regardless of input order", () => {
  const first = candidates([
    message("1", "2026-11-14T08:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"]),
    message("2", "2026-11-14T09:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"]),
    message("3", "2026-11-14T10:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"]),
    message("4", "2026-11-14T11:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"]),
  ]);
  const second = candidates([
    message("4", "2026-11-14T11:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"]),
    message("2", "2026-11-14T09:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"]),
    message("3", "2026-11-14T10:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"]),
    message("1", "2026-11-14T08:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"]),
  ]);
  const different = candidates([
    message("1", "2026-11-14T08:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"]),
    message("2", "2026-11-14T09:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"]),
    message("3", "2026-11-14T10:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"]),
    message("5", "2026-11-14T11:30:00.000Z", "inbound", "cliente@example.com", ["support@company.test"]),
  ]);

  if (first[0].idempotencyKey !== second[0].idempotencyKey) throw new Error("idempotency key must be stable across ordering");
  if (first[0].idempotencyKey === different[0].idempotencyKey) throw new Error("a different email set must produce a different key");
});

Deno.test("contact name comes from the external sender and unique thread ids are preserved", () => {
  const result = candidates([
    message("1", "2026-11-14T08:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"], { sender_name: "Cliente Uno", thread_id: "t-a" }),
    message("2", "2026-11-14T09:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"], { sender_name: "Cliente Uno", thread_id: "t-a" }),
    message("3", "2026-11-14T10:00:00.000Z", "inbound", "cliente@example.com", ["support@company.test"], { sender_name: "Cliente Uno", thread_id: "t-b" }),
    message("4", "2026-11-14T11:00:00.000Z", "outbound", "support@company.test", ["cliente@example.com"], { thread_id: "t-b" }),
  ]);

  if (result[0].contactName !== "Cliente Uno") throw new Error("contact name was not derived from the external sender");
  if (result[0].threadIds.join(",") !== "t-a,t-b") throw new Error("thread ids were not deduplicated and sorted");
});

Deno.test("normalizeEmail extracts and normalizes addresses", () => {
  if (normalizeEmail("  Cliente@Example.COM ") !== "cliente@example.com") throw new Error("trim/lowercase failed");
  if (normalizeEmail("Cliente <Cliente@Example.com>") !== "cliente@example.com") throw new Error("display-name format failed");
  if (normalizeEmail("not-an-email") !== null) throw new Error("invalid input must return null");
  if (normalizeEmail("") !== null) throw new Error("empty input must return null");
});

Deno.test("classifyTopicMatch separates same, ambiguous and different topics", () => {
  if (classifyTopicMatch("reclamo de facturación", "Reclamo de facturación del cliente", "El cliente reclama la factura emitida") !== "same") {
    throw new Error("an explicit topic match must return same");
  }
  if (classifyTopicMatch("consulta de servicio", "Incidencia de facturación", "Problema con el cobro") === "same") {
    throw new Error("a clearly different topic must not return same");
  }
  if (classifyTopicMatch(null, "Cualquier caso", "Descripción") !== "different") {
    throw new Error("a missing topic cannot be judged as matching");
  }
});

Deno.test("decideCaseAction prefers same matches, then ambiguous, then different", () => {
  const same = decideCaseAction("reclamo de facturación", [
    { id: "case-1", title: "Consulta general", description: "Dudas varias" },
    { id: "case-2", title: "Reclamo de facturación", description: "El cliente reclama la factura" },
  ]);
  if (same.decision !== "same" || same.caseId !== "case-2") throw new Error("the matching case must be selected");

  const empty = decideCaseAction("reclamo de facturación", []);
  if (empty.decision !== "different" || empty.caseId !== null) throw new Error("no active cases must produce different");

  const ambiguous = decideCaseAction("consulta de estado", [
    { id: "case-1", title: "Consulta del cliente", description: "Seguimiento general del servicio" },
  ]);
  if (ambiguous.decision === "same") throw new Error("weak overlap must not be judged as same");
});
