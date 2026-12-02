import { statusLabels } from "@/components/cases/status-badge";
import { ACTION_LABELS, humanize } from "@/lib/action-labels";
import type { ContextTarget, ContextTargetKind } from "@/lib/context-targets";
import type { CaseStatus } from "@/types/database";

/** Aliases que el usuario puede escribir tras `@` para acotar a un tipo. */
export const SCOPE_ALIASES: Record<string, ContextTargetKind> = {
  contact: "contact", contacto: "contact", contactos: "contact",
  user: "user", usuario: "user", usuarios: "user",
  dept: "department", departamento: "department", departamentos: "department",
  email: "email", correo: "email", correos: "email",
  caso: "case", casos: "case", case: "case",
  evento: "event", eventos: "event", event: "event",
  seguimiento: "follow_up", seguimientos: "follow_up",
  aprobacion: "approval", aprobaciones: "approval",
  chat: "conversation", chats: "conversation",
  documento: "document", documentos: "document", doc: "document",
};

/** Orden de grupos en el menú de menciones: personas primero. */
export const MENTION_KIND_ORDER: ContextTargetKind[] = [
  "contact", "user", "department", "case", "email", "event", "follow_up", "approval", "conversation", "document",
];

export type ComposerTrigger =
  | { mode: "mention"; scope: ContextTargetKind | null; rawScope: string | null; query: string; start: number }
  | { mode: "command"; query: string; start: number };

export function normalizeText(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/**
 * Detecta el token activo bajo el caret.
 * `@` dispara solo al inicio o tras espacio (un email `a@b.com` no abre el menú).
 * `/` dispara solo en posición 0 del input.
 */
export function parseComposerTrigger(text: string, caret: number): ComposerTrigger | null {
  const before = text.slice(0, caret);
  if (before.startsWith("/")) {
    const token = before.slice(1);
    if (!/\s/.test(token)) return { mode: "command", query: token, start: 0 };
  }
  const match = before.match(/(?:^|\s)@([^\s@]*)$/);
  if (!match) return null;
  const token = match[1];
  const start = caret - token.length - 1;
  const colon = token.indexOf(":");
  if (colon >= 0) {
    const rawScope = token.slice(0, colon);
    return { mode: "mention", scope: SCOPE_ALIASES[normalizeText(rawScope)] || null, rawScope, query: token.slice(colon + 1), start };
  }
  return { mode: "mention", scope: null, rawScope: null, query: token, start };
}

export function targetMatchesQuery(target: ContextTarget, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  return normalizeText(`${target.title} ${target.detail || ""}`).includes(normalizedQuery);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export type MentionHighlightSegment = { text: string; highlight: boolean };

/**
 * Divide el texto del composer en segmentos, marcando las menciones `@Título`
 * que corresponden a chips de contexto activos (coincidencia exacta, título más largo primero).
 */
export function splitMentionHighlights(text: string, mentionTitles: string[]): MentionHighlightSegment[] {
  const titles = [...new Set(mentionTitles)].filter(Boolean).sort((a, b) => b.length - a.length);
  if (!text || titles.length === 0) return [{ text, highlight: false }];
  const pattern = new RegExp(`@(?:${titles.map(escapeRegExp).join("|")})(?!\\S)`, "g");
  const segments: MentionHighlightSegment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index;
    if (index > cursor) segments.push({ text: text.slice(cursor, index), highlight: false });
    segments.push({ text: match[0], highlight: true });
    cursor = index + match[0].length;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), highlight: false });
  return segments.length ? segments : [{ text, highlight: false }];
}

function first<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function shortDate(value: string | null | undefined) {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : new Date(parsed).toLocaleDateString("es-ES", { day: "numeric", month: "short" });
}

function shortDateTime(value: string | null | undefined, allDay: boolean) {
  if (!value) return null;
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return null;
  const date = new Date(parsed);
  return allDay
    ? date.toLocaleDateString("es-ES", { day: "numeric", month: "short" })
    : date.toLocaleDateString("es-ES", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

type SearchData = {
  cases?: any[]; emails?: any[]; contacts?: any[]; users?: any[]; departments?: any[];
  calendar_events?: any[]; conversations?: any[]; follow_ups?: any[]; approvals?: any[]; document_analyses?: any[];
};

/** Mapea la respuesta extendida de la edge function `search` a ContextTarget por tipo. */
export function mapSearchResults(data: SearchData, currentConversationId: string | null): ContextTarget[] {
  const targets: ContextTarget[] = [];

  for (const row of data.contacts || []) {
    targets.push({ kind: "contact", id: row.id, title: row.name || row.company || row.email || "Contacto sin nombre", detail: [row.company && row.name ? row.company : null, row.email, row.phone].filter(Boolean).join(" · ") || undefined, caseId: null, href: "/contacts" });
  }
  for (const row of data.users || []) {
    const dept = first(row.departments);
    targets.push({ kind: "user", id: row.id, title: row.full_name || row.email || "Usuario sin nombre", detail: [row.role, dept?.name, row.email].filter(Boolean).join(" · ") || undefined, caseId: null, href: "/settings" });
  }
  for (const row of data.departments || []) {
    targets.push({ kind: "department", id: row.id, title: row.name || "Departamento", detail: row.description || undefined, caseId: null, href: "/settings" });
  }
  for (const row of data.cases || []) {
    const contact = first(row.contacts);
    targets.push({ kind: "case", id: row.id, title: row.case_number ? `Caso #${row.case_number} · ${row.title || "Sin título"}` : row.title || "Caso sin título", detail: [contact?.company || contact?.name, row.status ? statusLabels[row.status as CaseStatus] || humanize(row.status) : null].filter(Boolean).join(" · ") || undefined, caseId: row.id, href: `/cases/${row.id}` });
  }
  for (const row of data.emails || []) {
    const sender = typeof row.sender === "object" && row.sender ? (row.sender.name || row.sender.email) : row.sender;
    targets.push({ kind: "email", id: row.id, title: row.subject || "Sin asunto", detail: [sender, shortDate(row.received_at)].filter(Boolean).join(" · ") || undefined, caseId: row.case_id || null, href: row.case_id ? `/cases/${row.case_id}` : "/emails" });
  }
  for (const row of data.calendar_events || []) {
    const calendar = first(row.calendars);
    targets.push({ kind: "event", id: row.id, title: row.title || "Evento sin título", detail: [shortDateTime(row.start_at, row.all_day === true), calendar?.name].filter(Boolean).join(" · ") || undefined, caseId: row.case_id || null, href: `/calendar?eventId=${encodeURIComponent(row.id)}` });
  }
  for (const row of data.follow_ups || []) {
    const relatedCase = first(row.cases);
    const when = shortDate(row.scheduled_for);
    targets.push({ kind: "follow_up", id: row.id, title: row.reason || "Seguimiento pendiente", detail: [relatedCase?.case_number ? `Caso #${relatedCase.case_number}` : null, when && `vence ${when}`].filter(Boolean).join(" · ") || undefined, caseId: row.case_id || null, href: "/follow-ups" });
  }
  for (const row of data.approvals || []) {
    const decision = row.decision && typeof row.decision === "object" ? row.decision : {};
    const relatedCase = first(row.cases);
    const actionType = typeof decision.action_type === "string" ? ACTION_LABELS[decision.action_type] || humanize(decision.action_type) : null;
    targets.push({ kind: "approval", id: row.id, title: decision.title || row.comment || "Aprobación pendiente", detail: [actionType, relatedCase?.case_number ? `Caso #${relatedCase.case_number}` : null].filter(Boolean).join(" · ") || undefined, caseId: row.case_id || null, href: "/approvals" });
  }
  for (const row of data.conversations || []) {
    if (row.id === currentConversationId) continue;
    targets.push({ kind: "conversation", id: row.id, title: row.title || "Conversación sin título", detail: [row.conversation_type === "case" ? "Chat de caso" : "Chat del asistente", shortDate(row.updated_at)].filter(Boolean).join(" · ") || undefined, caseId: row.case_id || null, href: row.conversation_type === "case" && row.case_id ? `/cases/${row.case_id}` : `/assistant/${row.id}` });
  }
  for (const row of data.document_analyses || []) {
    targets.push({ kind: "document", id: row.id, title: row.original_name || "Documento", detail: row.processing_status ? `estado ${row.processing_status}` : undefined, caseId: row.case_id || null, href: row.case_id ? `/cases/${row.case_id}` : "/documents" });
  }
  return targets;
}
