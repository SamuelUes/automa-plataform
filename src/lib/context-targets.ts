import { createClient } from "@/lib/supabase/client";
import { statusLabels } from "@/components/cases/status-badge";
import { ACTION_LABELS, humanize } from "@/lib/action-labels";
import type { CaseStatus } from "@/types/database";
import { orgPath } from "@/lib/org-path";

export type ContextTargetKind = "case" | "follow_up" | "approval" | "conversation" | "document" | "event" | "contact" | "user" | "department" | "email";

export type ContextTarget = {
  kind: ContextTargetKind;
  id: string;
  title: string;
  detail?: string;
  caseId?: string | null;
  href: string;
};

export type ContextTargetGroups = Record<ContextTargetKind, ContextTarget[]>;

export const CONTEXT_TARGET_LABELS: Record<ContextTargetKind, string> = {
  case: "Caso",
  follow_up: "Seguimiento",
  approval: "Aprobación",
  conversation: "Chat",
  document: "Documento",
  event: "Evento",
  contact: "Contacto",
  user: "Usuario",
  department: "Departamento",
  email: "Correo",
};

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

export function contextTargetKey(target: Pick<ContextTarget, "kind" | "id">) {
  return `${target.kind}:${target.id}`;
}

function emailSender(sender: unknown): string | null {
  if (typeof sender === "string") return sender;
  if (sender && typeof sender === "object") {
    const value = sender as { name?: string; email?: string };
    return value.name || value.email || null;
  }
  return null;
}

export async function loadContextTargets(currentConversationId: string | null, organizationId: string, organizationSlug: string): Promise<ContextTargetGroups> {
  const path = (section: string) => orgPath(organizationSlug, section);
  const client = createClient() as any;
  const [casesResult, followUpsResult, approvalsResult, conversationsResult, eventsResult, contactsResult, usersResult, departmentsResult, emailsResult, documentsResult] = await Promise.all([
    client.from("cases")
      .select("id,case_number,title,status,priority,updated_at,contacts(name,company)")
      .eq("organization_id", organizationId)
      .order("updated_at", { ascending: false })
      .limit(8),
    client.from("follow_ups")
      .select("id,case_id,reason,scheduled_for,status,cases(case_number,title,contacts(company))")
      .eq("organization_id", organizationId)
      .eq("status", "pending")
      .order("scheduled_for", { ascending: true })
      .limit(8),
    client.from("approvals")
      .select("id,case_id,comment,requested_at,decision,cases(case_number,title,contacts(company))")
      .eq("organization_id", organizationId)
      .eq("status", "pending")
      .order("requested_at", { ascending: true })
      .limit(8),
    client.from("conversations")
      .select("id,title,conversation_type,case_id,updated_at")
      .eq("organization_id", organizationId)
      .eq("is_show", true)
      .in("conversation_type", ["case", "assistant"])
      .order("updated_at", { ascending: false })
      .limit(10),
    client.from("calendar_events")
      .select("id,title,start_at,end_at,all_day,status,case_id,calendars(name,calendar_type)")
      .eq("organization_id", organizationId)
      .neq("status", "cancelled")
      .gte("end_at", new Date().toISOString())
      .order("start_at", { ascending: true })
      .limit(8),
    client.from("contacts")
      .select("id,name,email,phone,company")
      .eq("organization_id", organizationId)
      .order("updated_at", { ascending: false })
      .limit(8),
    client.from("organization_members")
      .select("role,department:departments(name),user:users(id,full_name,email)")
      .eq("organization_id", organizationId)
      .eq("is_active", true)
      .limit(100),
    client.from("departments")
      .select("id,name,description")
      .eq("organization_id", organizationId)
      .eq("is_active", true)
      .order("name", { ascending: true })
      .limit(8),
    client.from("emails")
      .select("id,subject,sender,received_at,case_id")
      .eq("organization_id", organizationId)
      .order("received_at", { ascending: false })
      .limit(8),
    client.from("document_analyses")
      .select("id,original_name,processing_status,case_id")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .limit(8),
  ]);

  const cases: ContextTarget[] = (casesResult.data || []).map((row: any) => {
    const contact = first(row.contacts);
    return {
      kind: "case",
      id: row.id,
      title: row.case_number ? `Caso #${row.case_number} · ${row.title || "Sin título"}` : row.title || "Caso sin título",
      detail: [contact?.company || contact?.name, row.status ? statusLabels[row.status as CaseStatus] || humanize(row.status) : null].filter(Boolean).join(" · ") || undefined,
      caseId: row.id,
      href: path(`/cases/${row.id}`),
    };
  });

  const followUps: ContextTarget[] = (followUpsResult.data || []).map((row: any) => {
    const relatedCase = first(row.cases);
    const contact = first(relatedCase?.contacts);
    const when = shortDate(row.scheduled_for);
    return {
      kind: "follow_up",
      id: row.id,
      title: row.reason || "Seguimiento pendiente",
      detail: [relatedCase?.case_number ? `Caso #${relatedCase.case_number}` : relatedCase?.title, contact?.company || contact?.name, when ? `vence ${when}` : null].filter(Boolean).join(" · ") || undefined,
      caseId: row.case_id || null,
      href: path("/operations?tab=follow-ups"),
    };
  });

  const approvals: ContextTarget[] = (approvalsResult.data || []).map((row: any) => {
    const relatedCase = first(row.cases);
    const contact = first(relatedCase?.contacts);
    const decision = row.decision && typeof row.decision === "object" ? row.decision : {};
    const actionType = typeof decision.action_type === "string" ? ACTION_LABELS[decision.action_type] || humanize(decision.action_type) : null;
    return {
      kind: "approval",
      id: row.id,
      title: decision.title || relatedCase?.title || "Aprobación pendiente",
      detail: [actionType, relatedCase?.case_number ? `Caso #${relatedCase.case_number}` : null, contact?.company || contact?.name].filter(Boolean).join(" · ") || row.comment || undefined,
      caseId: row.case_id || null,
      href: path("/operations?tab=approvals"),
    };
  });

  const conversations: ContextTarget[] = (conversationsResult.data || [])
    .filter((row: any) => row.id !== currentConversationId)
    .slice(0, 8)
    .map((row: any) => ({
      kind: "conversation",
      id: row.id,
      title: row.title || "Conversación sin título",
      detail: [row.conversation_type === "case" ? "Chat de caso" : "Chat del asistente", shortDate(row.updated_at)].filter(Boolean).join(" · ") || undefined,
      caseId: row.case_id || null,
      href: row.conversation_type === "case" && row.case_id ? path(`/cases/${row.case_id}`) : path(`/assistant/${row.id}`),
    }));

  const events: ContextTarget[] = (eventsResult.data || []).map((row: any) => {
    const calendar = first(row.calendars);
    const when = shortDateTime(row.start_at, row.all_day === true);
    return {
      kind: "event",
      id: row.id,
      title: row.title || "Evento sin título",
      detail: [when, calendar?.name, row.status === "tentative" ? "provisional" : null].filter(Boolean).join(" · ") || undefined,
      caseId: row.case_id || null,
      href: path(`/calendar?eventId=${encodeURIComponent(row.id)}`),
    };
  });

  const contacts: ContextTarget[] = (contactsResult.data || []).map((row: any) => ({
    kind: "contact",
    id: row.id,
    title: row.name || row.company || row.email || "Contacto sin nombre",
    detail: [row.company && row.name ? row.company : null, row.email, row.phone].filter(Boolean).join(" · ") || undefined,
    caseId: null,
    href: path("/contacts"),
  }));

  const users: ContextTarget[] = (usersResult.data || []).map((row: any) => {
    const user = first(row.user);
    const dept = first(row.department);
    return {
      kind: "user",
      id: user?.id || row.user_id,
      title: user?.full_name || user?.email || "Usuario sin nombre",
      detail: [row.role, dept?.name, user?.email].filter(Boolean).join(" · ") || undefined,
      caseId: null,
      href: path("/settings"),
    };
  });

  const departments: ContextTarget[] = (departmentsResult.data || []).map((row: any) => ({
    kind: "department",
    id: row.id,
    title: row.name || "Departamento",
    detail: row.description || undefined,
    caseId: null,
    href: path("/settings"),
  }));

  const emails: ContextTarget[] = (emailsResult.data || []).map((row: any) => ({
    kind: "email",
    id: row.id,
    title: row.subject || "Sin asunto",
    detail: [emailSender(row.sender), shortDate(row.received_at)].filter(Boolean).join(" · ") || undefined,
    caseId: row.case_id || null,
    href: row.case_id ? path(`/cases/${row.case_id}`) : path("/emails"),
  }));

  const documents: ContextTarget[] = (documentsResult.data || []).map((row: any) => ({
    kind: "document",
    id: row.id,
    title: row.original_name || "Documento",
    detail: row.processing_status ? `estado ${row.processing_status}` : undefined,
    caseId: row.case_id || null,
    href: row.case_id ? path(`/cases/${row.case_id}`) : path("/documents"),
  }));

  return { case: cases, follow_up: followUps, approval: approvals, conversation: conversations, document: documents, event: events, contact: contacts, user: users, department: departments, email: emails };
}
