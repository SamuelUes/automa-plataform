export type EmailEvaluation = "low" | "normal" | "high" | "urgent" | "critical";

export type AnalyzedEmail = {
  id: string;
  organization_id: string;
  occurred_at: string;
  direction: "inbound" | "outbound";
  sender_email?: string | null;
  sender_name?: string | null;
  recipient_emails?: (string | null | undefined)[] | null;
  evaluation: EmailEvaluation | null;
  thread_id?: string | null;
  subject?: string | null;
  topic?: string | null;
  summary?: string | null;
};

export type EmailCaseCandidate = {
  organizationId: string;
  contactEmail: string;
  contactName: string | null;
  emailIds: string[];
  threadIds: string[];
  topic: string | null;
  summary: string;
  priority: EmailEvaluation;
  idempotencyKey: string;
};

export type TopicMatch = "same" | "different" | "ambiguous";

export type CaseAction = { decision: TopicMatch; caseId: string | null };

const WINDOW_MS = 120 * 60 * 60 * 1000;
const QUALIFYING_COUNT = 4;
const URGENT_EVALUATIONS: ReadonlySet<EmailEvaluation> = new Set(["urgent", "critical"]);
const PRIORITY_RANK: Record<EmailEvaluation, number> = { low: 0, normal: 1, high: 2, urgent: 3, critical: 4 };

export function normalizeEmail(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const bracketed = trimmed.match(/<([^<>]+)>/);
  const candidate = (bracketed ? bracketed[1] : trimmed).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate)) return null;
  return candidate;
}

function fnv1a64(value: string): string {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  for (const byte of new TextEncoder().encode(value)) {
    hash ^= BigInt(byte);
    hash = (hash * prime) & 0xffffffffffffffffn;
  }
  return hash.toString(16).padStart(16, "0");
}

type GroupAccumulator = {
  organizationId: string;
  contactEmail: string;
  contactName: string | null;
  emailIds: Set<string>;
  threadIds: Set<string>;
  evaluations: EmailEvaluation[];
  latestTopic: { at: number; value: string } | null;
  latestSummary: { at: number; value: string } | null;
  latestSubject: { at: number; value: string } | null;
};

export function buildCandidates(
  emails: AnalyzedEmail[],
  options: { now: string; organizationEmails: string[] },
): EmailCaseCandidate[] {
  const nowMs = Date.parse(options.now);
  if (Number.isNaN(nowMs)) throw new Error("INVALID_NOW");
  const windowStart = nowMs - WINDOW_MS;
  const internal = new Set(
    options.organizationEmails.map((value) => normalizeEmail(value)).filter((value): value is string => Boolean(value)),
  );
  const groups = new Map<string, GroupAccumulator>();
  const seenMessageIds = new Set<string>();

  for (const email of emails) {
    if (!email || typeof email.id !== "string" || !email.id) continue;
    if (seenMessageIds.has(`${email.organization_id}:${email.id}`)) continue;
    seenMessageIds.add(`${email.organization_id}:${email.id}`);
    if (!email.evaluation) continue;
    const occurredAt = Date.parse(email.occurred_at);
    if (Number.isNaN(occurredAt) || occurredAt < windowStart || occurredAt > nowMs) continue;

    const participants = new Set<string>();
    const senderEmail = normalizeEmail(email.sender_email);
    if (senderEmail && !internal.has(senderEmail)) participants.add(senderEmail);
    for (const recipient of email.recipient_emails || []) {
      const normalized = normalizeEmail(recipient);
      if (normalized && !internal.has(normalized)) participants.add(normalized);
    }

    for (const contactEmail of participants) {
      const key = `${email.organization_id}:${contactEmail}`;
      let group = groups.get(key);
      if (!group) {
        group = {
          organizationId: email.organization_id,
          contactEmail,
          contactName: null,
          emailIds: new Set(),
          threadIds: new Set(),
          evaluations: [],
          latestTopic: null,
          latestSummary: null,
          latestSubject: null,
        };
        groups.set(key, group);
      }
      group.emailIds.add(email.id);
      if (typeof email.thread_id === "string" && email.thread_id.trim()) group.threadIds.add(email.thread_id.trim());
      group.evaluations.push(email.evaluation);
      const senderName = typeof email.sender_name === "string" ? email.sender_name.trim() : "";
      if (!group.contactName && senderName && senderEmail === contactEmail) group.contactName = senderName.slice(0, 200);
      if (typeof email.topic === "string" && email.topic.trim() && (!group.latestTopic || occurredAt >= group.latestTopic.at)) {
        group.latestTopic = { at: occurredAt, value: email.topic.trim().slice(0, 300) };
      }
      if (typeof email.summary === "string" && email.summary.trim() && (!group.latestSummary || occurredAt >= group.latestSummary.at)) {
        group.latestSummary = { at: occurredAt, value: email.summary.trim().slice(0, 1000) };
      }
      if (typeof email.subject === "string" && email.subject.trim() && (!group.latestSubject || occurredAt >= group.latestSubject.at)) {
        group.latestSubject = { at: occurredAt, value: email.subject.trim().slice(0, 300) };
      }
    }
  }

  const candidates: EmailCaseCandidate[] = [];
  for (const group of groups.values()) {
    const qualified = group.emailIds.size >= QUALIFYING_COUNT || group.evaluations.some((evaluation) => URGENT_EVALUATIONS.has(evaluation));
    if (!qualified) continue;
    const emailIds = [...group.emailIds].sort();
    const priority = group.evaluations.reduce((top, evaluation) => PRIORITY_RANK[evaluation] > PRIORITY_RANK[top] ? evaluation : top, "low" as EmailEvaluation);
    candidates.push({
      organizationId: group.organizationId,
      contactEmail: group.contactEmail,
      contactName: group.contactName,
      emailIds,
      threadIds: [...group.threadIds].sort(),
      topic: group.latestTopic?.value || null,
      summary: group.latestSummary?.value || group.latestSubject?.value || group.latestTopic?.value || "",
      priority,
      idempotencyKey: `email-case:${group.organizationId}:${group.contactEmail}:${fnv1a64(emailIds.join(","))}`,
    });
  }
  return candidates.sort((a, b) => a.idempotencyKey.localeCompare(b.idempotencyKey));
}

const TOPIC_STOPWORDS = new Set([
  "a", "al", "de", "del", "el", "en", "es", "la", "las", "los", "para", "por", "que", "se", "su", "un", "una", "y",
  "and", "for", "of", "on", "the", "to", "with",
]);

function topicTokens(value: string | null | undefined): Set<string> {
  if (!value) return new Set();
  const normalized = value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  return new Set(
    normalized.split(/[^a-z0-9]+/).filter((token) => token.length >= 3 && !TOPIC_STOPWORDS.has(token)),
  );
}

export function classifyTopicMatch(
  candidateTopic: string | null,
  caseTitle: string | null,
  caseDescription: string | null,
): TopicMatch {
  const topicSet = topicTokens(candidateTopic);
  if (topicSet.size === 0) return "different";
  const caseSet = topicTokens(`${caseTitle || ""} ${caseDescription || ""}`);
  if (caseSet.size === 0) return "different";
  let overlap = 0;
  for (const token of topicSet) if (caseSet.has(token)) overlap += 1;
  const score = overlap / Math.min(topicSet.size, caseSet.size);
  if (score >= 0.6) return "same";
  if (score >= 0.25) return "ambiguous";
  return "different";
}

export function decideCaseAction(
  candidateTopic: string | null,
  activeCases: Array<{ id: string; title: string | null; description: string | null }>,
): CaseAction {
  let ambiguousCaseId: string | null = null;
  for (const existing of activeCases) {
    const match = classifyTopicMatch(candidateTopic, existing.title, existing.description);
    if (match === "same") return { decision: "same", caseId: existing.id };
    if (match === "ambiguous" && !ambiguousCaseId) ambiguousCaseId = existing.id;
  }
  if (ambiguousCaseId) return { decision: "ambiguous", caseId: ambiguousCaseId };
  return { decision: "different", caseId: null };
}
