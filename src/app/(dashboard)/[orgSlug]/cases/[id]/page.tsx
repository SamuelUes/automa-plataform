"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useActiveOrganization } from "@/lib/use-active-organization";
import { createAction, getOperationError } from "@/lib/actions";
import { analyzeCaseDocuments } from "@/lib/case-documents";
import { demoCases, type DemoCase } from "@/lib/demo-data";
import { isDemoId } from "@/components/dashboard/action-feedback";
import { CaseEditForm, type CaseEditFormValues } from "@/components/dashboard/case-edit-form";
import { DelegationForm, type DelegationFormValues } from "@/components/dashboard/delegation-form";
import { FollowUpForm, type FollowUpFormValues } from "@/components/dashboard/follow-up-form";
import { CalendarApprovalDialog, type CalendarApprovalRequest } from "@/components/dashboard/calendar/calendar-event-dialog";
import { ActionCenter } from "@/components/dashboard/action-center";
import { MarkdownMessage } from "@/components/format-message";
import { SelectionForm, type AssistantSelectionForm } from "@/components/assistant/selection-form";
import { OperationDialog, OperationDialogContent, OperationDialogDescription, OperationDialogHeader, OperationDialogTitle } from "@/components/dashboard/operation-dialog";
import { toast } from "sonner";
import { formatDate, formatDateTime, formatRelativeTime } from "@/lib/utils";
import { findCaseConversation, getAssistantForms, getMessageText, loadConversationMessages, type ConversationMessage } from "@/lib/conversations";
import { useRealtimeTable } from "@/lib/supabase/realtime";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { CaseDocuments } from "@/components/cases/case-documents";
import { CaseStatusBadge, PriorityBadge } from "@/components/cases/status-badge";
import { ArrowLeft, Bot, CalendarClock, Check, ChevronDown, ChevronRight, ChevronUp, CircleCheck, FileText, LoaderCircle, Mail, MessageSquare, MoreHorizontal, Pencil, Send, ShieldCheck, Sparkles, UserRound, type LucideIcon } from "lucide-react";
import { ACTION_LABELS, humanize } from "@/lib/action-labels";
import type { CaseStatus, PriorityLevel } from "@/types/database";

type CaseDetail = {
  id: string;
  case_number: number;
  title: string;
  description: string | null;
  status: CaseStatus;
  priority: PriorityLevel;
  client: string;
  company: string;
  department: string;
  assignee: string;
  contact_id: string | null;
  department_id: string | null;
  assigned_to: string | null;
  source: string | null;
  metadata: Record<string, unknown>;
  requires_approval: boolean;
  requires_human: boolean;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  closed_at: string | null;
};

type Embedded<T> = T | T[] | null;

type EmailRow = {
  id: string;
  direction: string | null;
  subject: string | null;
  sender: unknown;
  received_at: string | null;
  sent_at: string | null;
  created_at: string;
};

type CaseRow = Omit<CaseDetail, "client" | "company" | "department" | "assignee" | "metadata"> & {
  metadata: Record<string, unknown> | null;
  contacts: Embedded<{ name: string | null; company: string | null; email: string | null }>;
  departments: Embedded<{ name: string | null }>;
  users: Embedded<{ full_name: string | null }>;
};

type TimelineKind = "email" | "agent" | "approval" | "follow_up" | "calendar" | "action" | "case";

type TimelineEvent = {
  id: string;
  kind: TimelineKind;
  title: string;
  description: string | null;
  at: string;
  failed?: boolean;
};

type ApprovalRow = { id: string; status: string; comment: string | null; requested_at: string; responded_at: string | null };
type FollowUpRow = { id: string; status: string; reason: string | null; scheduled_for: string; created_at: string };
type CalendarEventRow = { id: string; title: string | null; start_at: string; status: string; event_type: string; updated_at: string };
type DelegationRow = { id: string; reason: string | null; created_at: string };
type ActionRow = { id: string; action_type: string; status: string; workflow_name: string | null; created_at: string; completed_at: string | null };
type WorkflowEventRow = { id: string; event_type: string; event_data: unknown; created_at: string; workflow_execution_id: string | null };

type CaseEvaluation = {
  decision: string | null;
  confidence: number | null;
  priority: PriorityLevel | null;
  requires_human: boolean | null;
  requires_approval: boolean | null;
  reasoning: string | null;
  model: string | null;
  created_at: string;
};

const CASE_SELECT = "id,case_number,title,description,status,priority,updated_at,created_at,resolved_at,closed_at,requires_approval,requires_human,source,metadata,contact_id,department_id,assigned_to,contacts(name,company,email),departments(name),users!cases_assigned_to_fkey(full_name)";

const ACTION_STATUS_LABELS: Record<string, string> = {
  pending: "pendiente",
  queued: "en cola",
  running: "en proceso",
  completed: "completada",
  failed: "falló",
  cancelled: "cancelada",
  expired: "expirada",
};

const DECISION_LABELS: Record<string, string> = {
  requires_approval: "Requiere aprobación humana",
  requires_human: "Requiere atención humana",
  approved: "Aprobado",
  rejected: "Rechazado",
  auto: "Gestión automática",
  automatic: "Gestión automática",
  resolved: "Resuelto",
};

const TIMELINE_PREVIEW_COUNT = 4;
const DESCRIPTION_CLAMP_LENGTH = 160;

function TimelineDescription({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const clamp = !expanded && text.length > DESCRIPTION_CLAMP_LENGTH;
  return (
    <div className="mt-1">
      <p className={`text-xs text-muted-foreground ${clamp ? "line-clamp-2" : ""}`}>{text}</p>
      {text.length > DESCRIPTION_CLAMP_LENGTH ? (
        <button
          type="button"
          className="mt-1 inline-flex items-center gap-0.5 text-[11px] font-medium text-primary hover:underline"
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? <><ChevronUp className="h-3 w-3" />Ver menos</> : <><ChevronDown className="h-3 w-3" />Ver más</>}
        </button>
      ) : null}
    </div>
  );
}

const TIMELINE_STYLES: Record<TimelineKind, { icon: LucideIcon; className: string }> = {
  email: { icon: Mail, className: "bg-info/15 text-info" },
  agent: { icon: Bot, className: "bg-primary/10 text-primary" },
  approval: { icon: FileText, className: "bg-warning/15 text-warning" },
  follow_up: { icon: CalendarClock, className: "bg-primary/10 text-primary" },
  calendar: { icon: CalendarClock, className: "bg-info/15 text-info" },
  action: { icon: Sparkles, className: "bg-primary/10 text-primary" },
  case: { icon: CircleCheck, className: "bg-success/15 text-success" },
};

function firstRow<T>(value: Embedded<T>): T | null {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try { return JSON.parse(value) as Record<string, unknown>; } catch { return {}; }
  }
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function senderLabel(sender: unknown) {
  const record = asRecord(sender);
  const name = record.name || record.email || record.address;
  if (typeof name === "string" && name.trim()) return name;
  return typeof sender === "string" && sender.trim() ? sender : null;
}

function metadataField(metadata: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = metadata[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function demoToCaseDetail(demo: DemoCase): CaseDetail {
  return { ...demo, source: "demo", metadata: {}, resolved_at: null, closed_at: null, contact_id: null, department_id: null, assigned_to: null };
}

function mapCaseRow(row: CaseRow): CaseDetail {
  const contact = firstRow(row.contacts);
  const department = firstRow(row.departments);
  const assignee = firstRow(row.users);
  return {
    id: row.id,
    case_number: row.case_number,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    client: contact?.name || "Sin contacto",
    company: contact?.company || "—",
    department: department?.name || "—",
    assignee: assignee?.full_name || "Sin asignar",
    contact_id: row.contact_id ?? null,
    department_id: row.department_id ?? null,
    assigned_to: row.assigned_to ?? null,
    source: row.source,
    metadata: row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata) ? row.metadata : {},
    requires_approval: row.requires_approval,
    requires_human: row.requires_human,
    created_at: row.created_at,
    updated_at: row.updated_at,
    resolved_at: row.resolved_at,
    closed_at: row.closed_at,
  };
}

const WORKFLOW_TIMELINE_NAMES: Record<string, string> = {
  PE01: "Registro de entrada",
  PE02: "Análisis del caso",
  PE03: "Borrador de correo",
  PE04: "Delegación",
  PE05: "Revisión de respuesta",
  PE06: "Seguimiento",
  PE07: "Envío de correo",
  PE08: "Asistente",
  PE09: "Flujo PE09",
  PE10: "Flujo PE10",
  PE11: "Reconciliación",
  PE12: "Cierre del caso",
  PE13: "Conversación del caso",
  COMMAND01: "Comando",
  CREATOR01: "Generación de contenido",
  DOC_ANALYSIS01: "Análisis de documento",
  ORQ01: "Orquestador",
};

function workflowEventInfo(eventType: string, data: Record<string, unknown>): { title: string; description: string | null; failed?: boolean } {
  if (eventType === "authority.requires_approval") {
    return { title: "Aprobación requerida", description: typeof data.reason === "string" ? data.reason : "La política de autoridad exige validación humana." };
  }
  if (eventType === "pe01.intake.recorded") return { title: "Solicitud registrada", description: null };
  if (eventType === "pe02.analysis.completed") {
    const decision = asRecord(data.decision);
    const summary = typeof decision.summary === "string" ? decision.summary : typeof decision.reason === "string" ? decision.reason : null;
    return { title: "El agente completó el análisis del caso", description: summary };
  }
  if (eventType === "pe02.command.dispatch_failed") return { title: "No se pudo despachar el comando del análisis", description: null, failed: true };
  if (eventType === "pe03.draft.prepared") {
    return { title: "Borrador de respuesta preparado", description: typeof data.subject === "string" ? data.subject : null };
  }
  if (eventType === "pe05.reply.checked") return { title: "Respuesta revisada por el agente", description: null };
  if (eventType === "pe13.case_conversation.responded") return { title: "El agente respondió en la conversación", description: null };
  if (eventType === "orchestration.parent_resumed") return { title: "El asistente retomó el flujo principal", description: null };
  if (eventType === "orchestration.child_dispatch_failed") return { title: "No se pudo despachar una tarea del plan", description: null, failed: true };
  if (eventType === "orchestration.plan_completed") return { title: "El plan de tareas terminó", description: null };
  const n8n = /^n8n\.([A-Za-z0-9_]+)\.(\w+)$/i.exec(eventType);
  if (n8n) {
    const failed = n8n[2] !== "success";
    const name = WORKFLOW_TIMELINE_NAMES[n8n[1].toUpperCase()] || `Flujo ${n8n[1]}`;
    return { title: `${name} ${failed ? "falló" : "completado"}`, description: null, failed };
  }
  return { title: humanize(eventType), description: null, failed: /fail|error/i.test(eventType) };
}

type RunningAction = { id: string; action_type: string; workflow_name: string | null; created_at: string };
const RUNNING_ACTION_STATUSES = new Set(["queued", "running"]);
const ACTION_RUNNING_LABELS: Record<string, string> = {
  analyze_case: "Analizando el caso",
  create_email_draft: "Generando borrador de correo",
  send_email: "Enviando correo",
  link_emails_to_case: "Vinculando correos",
  schedule_follow_up: "Programando seguimiento",
};

async function loadCaseTimeline(detail: CaseDetail): Promise<{ events: TimelineEvent[]; running: RunningAction[] }> {
  const client = createClient();
  const [emailsRes, linksRes, approvalsRes, followUpsRes, calendarEventsRes, delegationsRes, actionsRes, workflowRes] = await Promise.all([
    client.from("emails").select("id,direction,subject,sender,received_at,sent_at,created_at").eq("case_id", detail.id).order("created_at", { ascending: false }).limit(15),
    client.from("email_case_links").select("email_id,source,created_at,emails(id,direction,subject,sender,received_at,sent_at,created_at)").eq("case_id", detail.id).order("created_at", { ascending: false }).limit(15),
    client.from("approvals").select("id,status,comment,requested_at,responded_at").eq("case_id", detail.id),
    client.from("follow_ups").select("id,status,reason,scheduled_for,created_at").eq("case_id", detail.id),
    client.from("calendar_events").select("id,title,start_at,status,event_type,updated_at").eq("case_id", detail.id).order("updated_at", { ascending: false }).limit(15),
    client.from("delegations").select("id,reason,created_at").eq("case_id", detail.id),
    client.from("actions").select("id,action_type,status,workflow_name,created_at,completed_at").eq("case_id", detail.id).order("created_at", { ascending: false }).limit(15),
    client.from("workflow_events").select("id,event_type,event_data,created_at,workflow_execution_id").eq("case_id", detail.id).order("created_at", { ascending: false }).limit(15),
  ]);
  const events: TimelineEvent[] = [];
  const seenEmails = new Set<string>();
  const linkedEmailIds = new Set<string>(
    ((linksRes.data ?? []) as Array<{ email_id: string | null }>).map((link) => link.email_id).filter((value): value is string => Boolean(value)),
  );
  const pushEmail = (email: EmailRow, linked = false) => {
    if (seenEmails.has(email.id)) return;
    seenEmails.add(email.id);
    const inbound = email.direction !== "outbound";
    const sender = inbound ? senderLabel(email.sender) : null;
    events.push({
      id: `email-${email.id}`,
      kind: "email",
      title: linked || linkedEmailIds.has(email.id) ? "Correo enlazado" : inbound ? "Correo recibido" : "Correo enviado",
      description: [sender, email.subject].filter(Boolean).join(" · ") || null,
      at: email.received_at || email.sent_at || email.created_at,
    });
  };
  for (const link of (linksRes.data ?? []) as Array<{ email_id: string | null; emails: Embedded<EmailRow> }>) {
    const email = firstRow(link.emails);
    if (email) pushEmail(email, true);
  }
  for (const email of (emailsRes.data ?? []) as EmailRow[]) pushEmail(email);
  for (const approval of (approvalsRes.data ?? []) as ApprovalRow[]) {
    events.push({ id: `approval-${approval.id}-requested`, kind: "approval", title: "Aprobación solicitada", description: approval.comment || "El agente requiere validación humana para continuar.", at: approval.requested_at });
    if (approval.responded_at && approval.status !== "pending") {
      events.push({ id: `approval-${approval.id}-resolved`, kind: "approval", title: approval.status === "approved" ? "Aprobación aprobada" : approval.status === "rejected" ? "Aprobación rechazada" : `Aprobación ${humanize(approval.status).toLowerCase()}`, description: approval.comment, at: approval.responded_at, failed: approval.status === "rejected" });
    }
  }
  for (const followUp of (followUpsRes.data ?? []) as FollowUpRow[]) {
    events.push({ id: `follow-up-${followUp.id}`, kind: "follow_up", title: followUp.status === "pending" ? "Seguimiento programado" : `Seguimiento ${humanize(followUp.status).toLowerCase()}`, description: followUp.reason || `Programado para ${formatDateTime(followUp.scheduled_for)}`, at: followUp.created_at });
  }
  for (const calendarEvent of (calendarEventsRes.data ?? []) as CalendarEventRow[]) {
    events.push({
      id: `calendar-event-${calendarEvent.id}`,
      kind: "calendar",
      title: calendarEvent.status === "cancelled" ? "Evento de calendario cancelado" : "Evento de calendario sincronizado",
      description: `${calendarEvent.title || "Sin título"} · ${formatDateTime(calendarEvent.start_at)}`,
      at: calendarEvent.updated_at,
      failed: calendarEvent.status === "cancelled",
    });
  }
  for (const delegation of (delegationsRes.data ?? []) as DelegationRow[]) {
    events.push({ id: `delegation-${delegation.id}`, kind: "action", title: "Caso delegado", description: delegation.reason, at: delegation.created_at });
  }
  for (const action of (actionsRes.data ?? []) as ActionRow[]) {
    events.push({
      id: `action-${action.id}`,
      kind: "action",
      title: ACTION_LABELS[action.action_type] || humanize(action.action_type),
      description: [action.workflow_name, ACTION_STATUS_LABELS[action.status]].filter(Boolean).join(" · ") || null,
      at: action.completed_at || action.created_at,
      failed: action.status === "failed",
    });
  }
  const workflowRows = (workflowRes.data ?? []) as WorkflowEventRow[];
  const domainExecutions = new Set(
    workflowRows.filter((row) => !/^n8n\./i.test(row.event_type)).map((row) => row.workflow_execution_id).filter((value): value is string => Boolean(value)),
  );
  for (const event of workflowRows) {
    if (/^n8n\./i.test(event.event_type) && event.workflow_execution_id && domainExecutions.has(event.workflow_execution_id)) continue;
    const info = workflowEventInfo(event.event_type, asRecord(event.event_data));
    events.push({ id: `workflow-${event.id}`, kind: "agent", title: info.title, description: info.description, at: event.created_at, failed: info.failed });
  }
  if (detail.closed_at) events.push({ id: "case-closed", kind: "case", title: "Caso cerrado", description: null, at: detail.closed_at });
  if (detail.resolved_at) events.push({ id: "case-resolved", kind: "case", title: "Caso resuelto", description: null, at: detail.resolved_at });
  events.push({ id: "case-created", kind: "case", title: "Caso creado", description: detail.source ? `Origen: ${detail.source}` : null, at: detail.created_at });
  const seen = new Set<string>();
  const sorted = events
    .sort((a, b) => +new Date(b.at) - +new Date(a.at))
    .filter((event) => {
      const key = `${event.kind}|${event.title}|${event.description}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 12);
  const running = ((actionsRes.data ?? []) as ActionRow[]).filter((action) => RUNNING_ACTION_STATUSES.has(action.status));
  return { events: sorted, running };
}

export default function CaseDetailPage() {
  const activeOrg = useActiveOrganization();
  const { id } = useParams<{ id: string }>();
  const [item, setItem] = useState<CaseDetail | null>(() => {
    if (!id || !isDemoId(id)) return null;
    return demoToCaseDetail(demoCases.find((c) => c.id === id) || demoCases[0]);
  });
  const [loadingCase, setLoadingCase] = useState(!item);
  const [caseError, setCaseError] = useState<"not_found" | "error" | null>(null);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);
  const [runningActions, setRunningActions] = useState<RunningAction[]>([]);
  const [evaluation, setEvaluation] = useState<CaseEvaluation | null>(null);
  const [pendingApproval, setPendingApproval] = useState(false);
  const [inlineApproval, setInlineApproval] = useState<CalendarApprovalRequest | null>(null);
  const [decidingApproval, setDecidingApproval] = useState<"approve" | "reject" | null>(null);
  const [nextFollowUp, setNextFollowUp] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [messageInput, setMessageInput] = useState("");
  const [sendingMessage, setSendingMessage] = useState(false);
  const [messageNotice, setMessageNotice] = useState<string | null>(null);
  const [submittedForms, setSubmittedForms] = useState<Set<string>>(() => new Set());
  const [conversationStatus, setConversationStatus] = useState<"active" | "paused" | "closed">("active");
  const [dialog, setDialog] = useState<"delegation" | "follow-up" | "edit" | null>(null);
  const [timelineExpanded, setTimelineExpanded] = useState(false);
  const [actionCenterOpen, setActionCenterOpen] = useState(false);
  const [processing, setProcessing] = useState(false);

  const reload = useCallback(async (showLoader = false) => {
    if (!id || isDemoId(id)) return;
    if (showLoader) setLoadingCase(true);
    const client = createClient();
    const { data, error } = await client.from("cases").select(CASE_SELECT).eq("id", id).maybeSingle();
    if (error) {
      setCaseError("error");
    } else if (!data) {
      setItem(null);
      setCaseError("not_found");
    } else {
      const detail = mapCaseRow(data as unknown as CaseRow);
      setItem(detail);
      setCaseError(null);
      const [evaluationRes, approvalRes, followUpRes, timelineData] = await Promise.all([
        client.from("evaluations").select("decision,confidence,priority,requires_human,requires_approval,reasoning,model,created_at").eq("case_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
        client.from("approvals").select("id").eq("case_id", id).eq("status", "pending").order("requested_at", { ascending: false }).limit(1).maybeSingle(),
        client.from("follow_ups").select("scheduled_for").eq("case_id", id).eq("status", "pending").order("scheduled_for", { ascending: true }).limit(1).maybeSingle(),
        loadCaseTimeline(detail),
      ]);
      setEvaluation((evaluationRes.data as CaseEvaluation | null) ?? null);
      setPendingApproval(Boolean(approvalRes.data));
      setNextFollowUp((followUpRes.data as { scheduled_for: string } | null)?.scheduled_for ?? null);
      setTimeline(timelineData.events);
      setRunningActions(timelineData.running);
    }
    setLoadingCase(false);
  }, [id]);

  useEffect(() => {
    if (!id) return;
    if (isDemoId(id)) {
      const detail = demoToCaseDetail(demoCases.find((c) => c.id === id) || demoCases[0]);
      setItem(detail);
      setLoadingCase(false);
      setCaseError(null);
      setEvaluation(null);
      setPendingApproval(false);
      setNextFollowUp(null);
      setRunningActions([]);
      setTimeline([
        { id: "demo-updated", kind: "case", title: "Caso actualizado", description: "El caso registró cambios recientes.", at: detail.updated_at },
        { id: "demo-created", kind: "case", title: "Caso creado", description: "El caso se registró en el sistema.", at: detail.created_at },
      ]);
      return;
    }
    void reload(true);
  }, [id, reload]);

  const caseFilter = useMemo(() => (id && !isDemoId(id) ? { column: "id", value: id } : undefined), [id]);
  const caseEventsFilter = useMemo(() => (id && !isDemoId(id) ? { column: "case_id", value: id } : undefined), [id]);
  const refreshCase = useCallback(() => { void reload(); }, [reload]);
  useRealtimeTable("cases", refreshCase, caseFilter);
  useRealtimeTable("approvals", refreshCase, caseEventsFilter);
  useRealtimeTable("workflow_events", refreshCase, caseEventsFilter);
  useRealtimeTable("actions", refreshCase, caseEventsFilter);
  useRealtimeTable("follow_ups", refreshCase, caseEventsFilter);
  useRealtimeTable("calendar_events", refreshCase, caseEventsFilter);

  const refreshConversation = useCallback(async () => {
    if (!conversationId) return;
    try {
      setMessages(await loadConversationMessages(conversationId));
      const { data: conversation } = await (createClient() as any).from("conversations").select("status").eq("id", conversationId).maybeSingle();
      if (conversation?.status === "active"
        || conversation?.status === "paused"
        || conversation?.status === "closed") setConversationStatus(conversation.status);
    } catch { setMessageNotice("No se pudo actualizar la conversación del caso."); }
  }, [conversationId]);
  const messagesFilter = useMemo(() => (conversationId ? { column: "conversation_id", value: conversationId } : undefined), [conversationId]);
  useRealtimeTable("messages", refreshConversation, messagesFilter);

  async function updateConversation(operation: "resume" | "close") {
    if (!conversationId) return;
    const { error } = await createClient().functions.invoke("conversation-control",
      { body: { operation, conversation_id: conversationId } });
    if (error) { setMessageNotice("No se pudo actualizar la conversación."); return; }
    setConversationStatus(operation === "close" ? "closed" : "active");
    setMessageNotice(operation === "close" ? "Caso finalizado." : "Conversación reanudada.");
    await refreshConversation();
    if (operation === "close") {
      const now = new Date().toISOString();
      setItem((current) => (current ? { ...current, status: "closed", updated_at: now, closed_at: now } : current));
    }
  }
  async function resolveCase() {
    if (!id || processing) return;
    setProcessing(true);
    try {
      if (isDemoId(id)) {
        setItem((current) => (current ? {
          ...current,
          status: "resolved",
          updated_at: new Date().toISOString()
        } : current));
        toast.success("Caso resuelto en la vista demo; no se guardó en Supabase.");
        return;
      }
      await createAction("resolve_case", { case_id: id });
      toast.success("Caso enviado a resolución.");
      void reload();
    } catch (error) { toast.error(getOperationError(error)); }
    finally { setProcessing(false); }
  }
  async function runCaseAction(actionType: "verify_case" | "close_case" | "analyze_case") {
    if (!id || processing) return;
    setProcessing(true);
    const feedback: Record<typeof actionType, string> = {
      verify_case: "Caso enviado a verificación.",
      close_case: "Caso enviado a cierre.",
      analyze_case: "Análisis del caso en proceso; el resultado quedará disponible en aprobaciones.",
    };
    try {
      if (isDemoId(id)) {
        toast.info("Esta acción requiere un caso conectado a Supabase.");
        return;
      }
      if (actionType === "analyze_case") {
        const documentRequest = (async () => {
          const { data, error } = await (createClient() as any).from("documents").select("id").eq("case_id", id);
          if (error) throw error;
          const documentIds = (data ?? []).map((document: { id: string }) => document.id);
          return documentIds.length ? analyzeCaseDocuments(id, documentIds) : null;
        })();
        const [caseResult, documentsResult] = await Promise.allSettled([
          createAction("analyze_case", { case_id: id, idempotency_key: `analyze_case:${id}:${Date.now()}` }),
          documentRequest,
        ]);
        setActionCenterOpen(false);
        if (caseResult.status === "rejected") {
          if (documentsResult.status === "fulfilled" && documentsResult.value?.submittedCount) {
            toast.error(`No se inició el análisis del caso; ${documentsResult.value.submittedCount} documento(s) sí fueron enviados a análisis.`);
          } else {
            toast.error(getOperationError(caseResult.reason));
          }
        } else if (documentsResult.status === "rejected") {
          toast.error(`El análisis del caso se inició, pero no se pudieron enviar los documentos: ${getOperationError(documentsResult.reason)}`);
        } else if (documentsResult.value?.failedCount) {
          toast.error(`El análisis del caso se inició; ${documentsResult.value.submittedCount} documento(s) enviados y ${documentsResult.value.failedCount} no enviados.`);
        } else {
          toast.success(documentsResult.value?.submittedCount
            ? `Análisis del caso y ${documentsResult.value.submittedCount} documento(s) en proceso.`
            : feedback[actionType]);
        }
        void reload();
        return;
      }
      await createAction(actionType, { case_id: id });
      toast.success(feedback[actionType]);
      setActionCenterOpen(false);
      void reload();
    } catch (error) {
      toast.error(getOperationError(error));
    } finally {
      setProcessing(false);
    }
  }

  async function saveCaseInfo(values: CaseEditFormValues) {
    if (!id || !item) return;
    setProcessing(true);
    try {
      if (isDemoId(id)) {
        toast.info("Esta acción requiere un caso conectado a Supabase.");
        return;
      }
      const amount = values.amount ? Number(values.amount) : null;
      const { error } = await (createClient() as any)
        .from("cases")
        .update({
          title: values.title,
          description: values.description || null,
          priority: values.priority,
          status: values.status,
          contact_id: values.contact_id || null,
          assigned_to: values.assigned_to || null,
          department_id: values.department_id || null,
          metadata: {
            ...item.metadata,
            ...(amount !== null && Number.isFinite(amount) ? { amount } : {}),
            requires_amount: values.requires_amount,
            ...(values.deadline ? { deadline: values.deadline } : {}),
          },
        })
        .eq("id", id);
      if (error) throw error;
      toast.success("Información del caso actualizada.");
      setDialog(null);
      void reload();
    } catch (error) {
      toast.error(getOperationError(error));
    } finally {
      setProcessing(false);
    }
  }

  async function delegateCase(values: DelegationFormValues) {
    if (!id) return;
    setProcessing(true);
    try { if (isDemoId(id)) toast.success("Delegación simulada; no se guardó en Supabase."); else { await
      createAction("delegate_case", {
        case_id: id,
        input_data: values
      });
      toast.success("Delegación enviada a procesamiento.");
      void reload();
    }
    setDialog(null); }
    catch (error) { toast.error(getOperationError(error)); }
    finally { setProcessing(false); }
  }
  async function createFollowUp(values: FollowUpFormValues) {
    if (!id) return;
    setProcessing(true);
    try {
      if (isDemoId(id)) {
        toast.success("Seguimiento simulado; no se guardó en Supabase.");
      } else {
        const input = { ...values, scheduled_for: new Date(values.scheduled_for).toISOString() };
        const result = await createAction("schedule_follow_up", {
          case_id: id,
          input_data: input,
          idempotency_key: `follow-up:${id}:${input.scheduled_for}:${crypto.randomUUID()}`,
        });
        if (result?.action?.status === "pending" && result?.approval_id && result?.action?.id) {
          setInlineApproval({
            actionId: result.action.id,
            approvalId: result.approval_id,
            actionType: "schedule_follow_up",
            caseId: id,
            input,
            title: item?.title || "Seguimiento del caso",
            startAt: input.scheduled_for,
            endAt: null,
          });
        } else {
          toast.success("Seguimiento enviado a procesamiento.");
          void reload();
        }
      }
      setDialog(null);
    } catch (error) {
      toast.error(getOperationError(error));
    } finally {
      setProcessing(false);
    }
  }

  async function decideInlineApproval(approval: CalendarApprovalRequest, approve: boolean) {
    if (decidingApproval) return;
    setDecidingApproval(approve ? "approve" : "reject");
    const client = createClient() as any;
    try {
      const { error } = await client.from("approvals")
        .update({ status: approve ? "approved" : "rejected", responded_at: new Date().toISOString() })
        .eq("id", approval.approvalId).eq("status", "pending");
      if (error) throw error;
      try {
        await createAction(approve ? approval.actionType : "reject_approval", {
          case_id: approval.caseId,
          approval_id: approval.approvalId,
          input_data: { ...(approve ? approval.input : {}), supersedes_action_id: approval.actionId },
          idempotency_key: `${approval.actionType}:${approval.approvalId}:${approve ? "approve" : "reject"}`,
        });
      } catch (dispatchError) {
        await client.from("approvals").update({ status: "pending", responded_at: null }).eq("id", approval.approvalId);
        throw dispatchError;
      }
      setInlineApproval(null);
      toast.success(approve ? "Seguimiento aprobado y calendarizado." : "Solicitud rechazada.");
      void reload();
    } catch (error) {
      toast.error(getOperationError(error));
    } finally {
      setDecidingApproval(null);
    }
  }

  useEffect(() => {
    if (!id || isDemoId(id)) return;
    (async () => {
      try {
        const conversation = await findCaseConversation(id);
        if (!conversation?.id) return;
        setConversationId(conversation.id);
        const { data: conversationState } = await (createClient() as any).from("conversations").select("status").eq("id", conversation.id).maybeSingle();
        setConversationStatus(conversationState?.status === "paused"
          || conversationState?.status === "closed" ? conversationState.status : "active");
        setMessages(await loadConversationMessages(conversation.id));
      } catch { setMessageNotice("No se pudo cargar la conversación del caso."); }
    })();
  }, [id]);

  async function waitForCaseResponse(targetConversationId: string, requestId: string) {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const stored = await loadConversationMessages(targetConversationId);
      setMessages(stored);
      if (stored.some((message) => message.request_id === requestId && message.sender_type === "ai" && message.content)) return true;
    }
    return false;
  }
  async function submitCaseForm(form: AssistantSelectionForm, formId: string, decision: "confirm" | "reject", values: Record<string, string> = {}) {
    if (!id || !conversationId || isDemoId(id) || submittedForms.has(formId)) return;
    setMessageNotice(null);
    const content = JSON.stringify({
      type: "assistant_form_submission",
      action: form.action.type,
      input_data: { ...(form.action.input_data || {}), source_message_id: formId.slice(0, formId.lastIndexOf(":")), ...values },
      decision,
      confirmed: decision === "confirm",
      rejected: decision === "reject",
    });
    try {
      const { data, error } = await createClient().functions.invoke("case-messages", { body: { case_id: id, conversation_id: conversationId, content } });
      if (error) throw error;
      setSubmittedForms((current) => new Set(current).add(formId));
      if (data?.request_id) {
        const received = await waitForCaseResponse(conversationId, data.request_id);
        setMessageNotice(received ? (decision === "confirm" ? "Confirmación recibida." : "Acción rechazada.") : "La decisión fue aceptada, pero el resultado está tardando más de lo esperado.");
      } else {
        await refreshConversation();
        setMessageNotice("La decisión fue registrada.");
      }
    } catch {
      setMessageNotice("No se pudo registrar la decisión. Inténtalo de nuevo.");
    }
  }
  async function sendCaseMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = messageInput.trim();
    if (!content || !id || isDemoId(id) || sendingMessage) return;
    setSendingMessage(true); setMessageNotice(null); setMessageInput("");
    try {
      const { data, error } = await createClient().functions.invoke("case-messages", { body: { case_id: id, conversation_id: conversationId, content } });
      if (error) throw error;
      if (data?.conversation_id) setConversationId(data.conversation_id);
      if (data?.conversation_id && data?.status === "queued" && typeof data.request_id === "string") {
        const received = await waitForCaseResponse(data.conversation_id, data.request_id);
        setMessageNotice(received ? "Respuesta recibida." : "El mensaje fue aceptado, pero la respuesta está tardando más de lo esperado.");
      } else if (data?.conversation_id) {
        setMessages(await loadConversationMessages(data.conversation_id));
      }
      if (data?.status === "failed") setMessageNotice("El mensaje se guardó, pero n8n no pudo procesarlo.");
    } catch { setMessageNotice("No se pudo enviar el mensaje. Inténtalo de nuevo."); }
    finally { setSendingMessage(false); }
  }

  if (!item) {
    return (
      <div className="space-y-6">
        <Link href={activeOrg.path("/cases")} className="inline-flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" />Volver a casos
        </Link>
        <Card>
          {loadingCase ? (
            <LoadingState label="Cargando caso..." />
          ) : caseError === "not_found" ? (
            <EmptyState title="Caso no encontrado" description="El caso no existe o no tienes acceso a él." />
          ) : (
            <ErrorState message="No pudimos cargar la información del caso." onRetry={() => void reload(true)} />
          )}
        </Card>
      </div>
    );
  }

  const decisionLabel = evaluation?.decision
    ? DECISION_LABELS[evaluation.decision] || DECISION_LABELS[evaluation.decision.toLowerCase()] || humanize(evaluation.decision)
    : item.requires_approval ? "Requiere aprobación humana" : item.requires_human ? "Requiere atención humana" : "Gestión automática";
  const confidenceLabel = evaluation?.confidence == null ? null : `${Math.round(evaluation.confidence <= 1 ? evaluation.confidence * 100 : evaluation.confidence)}%`;
  const amountValue = metadataField(item.metadata, ["amount", "monto", "deal_amount", "total", "value"]);
  const currencyValue = metadataField(item.metadata, ["currency"]);
  const currencyCode = typeof currencyValue === "string" && /^[A-Za-z]{3}$/.test(currencyValue) ? currencyValue.toUpperCase() : null;
  const amountLabel = typeof amountValue === "number"
    ? currencyCode && currencyCode !== "USD"
      ? new Intl.NumberFormat("es-ES", { style: "currency", currency: currencyCode }).format(amountValue)
      : `$${amountValue.toLocaleString("es-ES")}`
    : typeof amountValue === "string" ? amountValue : "—";
  const detected = asRecord(item.metadata.detected);
  const detectedClient = !item.contact_id
    ? [detected.client_name, detected.client_email, detected.client_company]
        .filter((v): v is string => typeof v === "string" && !!v.trim())
        .join(" · ") || null
    : null;
  const deadlineValue = metadataField(item.metadata, ["deadline", "due_date", "fecha_limite", "expires_at", "sla"]) ?? nextFollowUp;
  const deadlineLabel = (() => {
    if (deadlineValue == null) return "—";
    const date = new Date(String(deadlineValue));
    return Number.isNaN(date.getTime()) ? String(deadlineValue) : formatDate(date);
  })();

  return (
  <>
  <OperationDialog open={dialog === "delegation"}
    onOpenChange={(open) => setDialog(open ? "delegation" : null)}>
    <OperationDialogContent>
      <OperationDialogHeader>
        <OperationDialogTitle>Delegar caso</OperationDialogTitle>
        <OperationDialogDescription>Asigna la responsabilidad de este caso.</OperationDialogDescription>
      </OperationDialogHeader>
      <DelegationForm onSubmit={delegateCase} onCancel={() => setDialog(null)} submitting={processing} />
    </OperationDialogContent>
  </OperationDialog>

  <OperationDialog open={dialog === "edit"} onOpenChange={(open) => setDialog(open ? "edit" : null)}>
    <OperationDialogContent>
      <OperationDialogHeader>
        <OperationDialogTitle>Editar información del caso</OperationDialogTitle>
        <OperationDialogDescription>Actualiza manualmente los datos del caso; los cambios se guardan de inmediato.</OperationDialogDescription>
      </OperationDialogHeader>
      {item ? (
        <CaseEditForm
          submitting={processing}
          onCancel={() => setDialog(null)}
          onSubmit={saveCaseInfo}
          defaultValues={{
            title: item.title,
            description: item.description || "",
            priority: item.priority,
            status: item.status,
            contact_id: item.contact_id || "",
            assigned_to: item.assigned_to || "",
            department_id: item.department_id || "",
            amount: typeof item.metadata.amount === "number" || typeof item.metadata.amount === "string" ? String(item.metadata.amount) : "",
            requires_amount: item.metadata.requires_amount === true,
            deadline: typeof item.metadata.deadline === "string" ? item.metadata.deadline.slice(0, 10) : "",
          }}
          optionLabels={{
            contact: item.contact_id ? item.client : undefined,
            assignee: item.assigned_to ? item.assignee : undefined,
            department: item.department_id ? item.department : undefined,
          }}
        />
      ) : null}
    </OperationDialogContent>
  </OperationDialog>

  <OperationDialog open={dialog === "follow-up"} onOpenChange={(open) => setDialog(open ? "follow-up" : null)}>
    <OperationDialogContent>
      <OperationDialogHeader>
        <OperationDialogTitle>Crear seguimiento</OperationDialogTitle>
        <OperationDialogDescription>Programa la próxima acción para este caso.</OperationDialogDescription>
      </OperationDialogHeader>
      <FollowUpForm onSubmit={createFollowUp} onCancel={() => setDialog(null)} submitting={processing} />
    </OperationDialogContent>
  </OperationDialog>

  <CalendarApprovalDialog
    approval={inlineApproval}
    deciding={decidingApproval}
    onApprove={(approval) => void decideInlineApproval(approval, true)}
    onReject={(approval) => void decideInlineApproval(approval, false)}
    onDismiss={() => {
      if (decidingApproval) return;
      setInlineApproval(null);
      toast.info("La solicitud queda pendiente en Aprobaciones.");
    }}
  />

  <ActionCenter
    open={actionCenterOpen}
    onOpenChange={setActionCenterOpen}
    title="Acciones del caso" 
    description="Estas acciones se validan y procesan mediante el flujo correspondiente."
    actions={[
      { id: "analyze", label: "Analizar", description: "Ejecuta un análisis del caso y registra el resultado en aprobaciones.", workflow: "PE02", icon: <Sparkles className="h-4 w-4" />,
        onSelect: () => void runCaseAction("analyze_case") },
      { id: "verify", label: "Verificar", description: "Confirma que la gestión cumple las condiciones del caso.", workflow: "PE12", icon: <ShieldCheck className="h-4 w-4" />,
        onSelect: () => void runCaseAction("verify_case") },
      { id: "close", label: "Cerrar", description: "Registra el cierre definitivo después de la resolución.", workflow: "PE12", icon: <CircleCheck className="h-4 w-4" />, tone: "warning" as const,
        onSelect: () => void runCaseAction("close_case") },
      { id: "delegate", label: "Delegar", description: "Transfiere la responsabilidad a otra persona o departamento.", workflow: "PE04", icon: <UserRound className="h-4 w-4" />,
        onSelect: () => { setActionCenterOpen(false); setDialog("delegation"); } },
      { id: "follow-up", label: "Crear seguimiento", description: "Programa la próxima acción y evita que el caso se quede detenido.", workflow: "PE06", icon: <CalendarClock className="h-4 w-4" />,
        onSelect: () => { setActionCenterOpen(false); setDialog("follow-up"); } },
    ]}
  />

  <div className="space-y-6">
    <Link href={activeOrg.path("/cases")} className="inline-flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground">
      <ArrowLeft className="h-3.5 w-3.5" />Volver a casos
    </Link>

    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
      <div>
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <span className="font-mono text-xs text-muted-foreground">CASO #{item.case_number}</span>
          <PriorityBadge priority={item.priority} />
          <CaseStatusBadge status={item.status} />
        </div>
        <h1 className="text-3xl font-semibold tracking-[-.04em] max-w-3xl">{item.title}</h1>
        {item.description ? <p className="text-muted-foreground mt-2 max-w-2xl">{item.description}</p> : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setActionCenterOpen(true)} disabled={processing}>
          <MoreHorizontal />Más acciones
        </Button>
        <Button onClick={() => void resolveCase()} disabled={processing || item.status === "resolved"} >
          <Check />{processing ? "Procesando..." : "Resolver caso"}
        </Button>
      </div>
    </div>

    <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
      <div className="space-y-6">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="text-[13px] uppercase tracking-wide">Línea de tiempo</CardTitle>
            <span className="text-xs text-muted-foreground">{formatRelativeTime(item.updated_at)}</span>
          </CardHeader>
          <CardContent>
            {timeline.length === 0 ? (
              <p className="text-xs text-muted-foreground">Aún no hay actividad registrada para este caso.</p>
            ) : (
              <>
                <div className="relative pl-7 space-y-7 before:absolute before:left-2 before:top-2 before:bottom-2 before:w-px before:bg-border">
                  {runningActions.map((action) => (
                    <div key={`running-${action.id}`} className="relative">
                      <span className="absolute -left-6.5 top-0 h-4.25 w-4.25 rounded-full flex items-center justify-center bg-primary/10 text-primary">
                        <LoaderCircle className="h-3 w-3 animate-spin" />
                      </span>
                      <p className="text-sm font-medium">{ACTION_RUNNING_LABELS[action.action_type] || `${ACTION_LABELS[action.action_type] || humanize(action.action_type)} en curso`}</p>
                      <p className="text-xs text-muted-foreground mt-1 animate-pulse">{[action.workflow_name, "en curso…"].filter(Boolean).join(" · ")}</p>
                    </div>
                  ))}
                  {(timelineExpanded ? timeline : timeline.slice(0, TIMELINE_PREVIEW_COUNT)).map((event) => {
                    const style = TIMELINE_STYLES[event.kind];
                    const Icon = style.icon;
                    return (
                      <div key={event.id} className="relative">
                        <span className={`absolute -left-6.5 top-0 h-4.25 w-4.25 rounded-full flex items-center justify-center ${event.failed ? "bg-destructive/10 text-destructive" : style.className}`}>
                          <Icon className="h-3 w-3" />
                        </span>
                        <p className="text-sm font-medium">{event.title}</p>
                        {event.description ? <TimelineDescription text={event.description} /> : null}
                        <p className="font-mono text-[10px] text-muted-foreground mt-2">{formatDateTime(event.at)}</p>
                      </div>
                    );
                  })}
                </div>
                {timeline.length > TIMELINE_PREVIEW_COUNT ? (
                  <Button variant="ghost" size="sm" className="mt-5 w-full justify-center text-muted-foreground"
                    onClick={() => setTimelineExpanded((expanded) => !expanded)}>
                    {timelineExpanded ? (
                      <><ChevronUp />Ver menos eventos</>
                    ) : (
                      <><ChevronDown />Ver {timeline.length - TIMELINE_PREVIEW_COUNT} eventos más</>
                    )}
                  </Button>
                ) : null}
              </>
            )}
          </CardContent>
        </Card>
        {!isDemoId(id) && <CaseDocuments caseId={item.id} contactId={item.contact_id} />}
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle className="text-[13px] uppercase tracking-wide">Análisis del agente</CardTitle>
          <Badge variant="info">
            <Sparkles className="h-3 w-3 mr-1" />IA
          </Badge>
        </CardHeader>
        <CardContent>
          <div className="rounded-lg bg-muted/45 p-4">
            <div className="flex flex-wrap gap-3 mb-4">
              <div>
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Prioridad detectada</p>
                <div className="mt-1">
                  <PriorityBadge priority={evaluation?.priority || item.priority} />
                </div>
              </div>
              <div className="border-l pl-3">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Decisión</p>
                <p className="text-xs font-medium mt-1">{decisionLabel}</p>
              </div>
              {confidenceLabel ? (
                <div className="border-l pl-3">
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Confianza</p>
                  <p className="text-xs font-semibold mt-1">{confidenceLabel}</p>
                </div>
              ) : null}
            </div>
            <p className="text-sm leading-relaxed">{evaluation?.reasoning || item.description || "El agente aún no registró un análisis para este caso."}</p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 mt-5">
            <div>
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Cliente</p>
              <p className="text-xs font-medium mt-1">{item.company}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Monto</p>
              <p className="text-xs font-medium mt-1">{amountLabel}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Fecha límite</p>
              <p className="text-xs font-medium mt-1">{deadlineLabel}</p>
            </div>
            {detectedClient ? (
              <div>
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Cliente detectado</p>
                <p className="text-xs font-medium mt-1">{detectedClient}</p>
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-[13px] uppercase tracking-wide">Conversación</CardTitle>
        </CardHeader>

          <CardContent>
            <div className="space-y-4">
              {messages.length === 0 && <p className="text-xs text-muted-foreground">Aún no hay mensajes en esta conversación.</p>}
              {messages.map((message) => <div key={message.id} className={`flex gap-3 ${message.sender_type === "human" ? "justify-end" : ""}`}>
                <div className={`rounded-lg p-3 max-w-[80%] ${message.sender_type === "human" ? "bg-primary/10" : "bg-muted/50"}`}>
                  <div className="text-xs leading-relaxed">
                    <MarkdownMessage content={getMessageText(message)} />
                  </div>
                  {message.sender_type === "ai" ? getAssistantForms(message).map((form, index) => {
                    const formId = `${message.id}:${index}`;
                    const canReject = form.decision === "confirm" && form.action.requires_confirmation === true;
                    return <SelectionForm
                      key={formId}
                      form={form}
                      submitted={submittedForms.has(formId)}
                      onSubmit={(values) => submitCaseForm(form, formId, "confirm", values)}
                      onReject={canReject ? () => submitCaseForm(form, formId, "reject") : undefined}
                    />;
                  }) : null}
                  <p className="text-[10px] opacity-60 mt-2">
                    {message.sender_type === "ai" ? "Agente IA" : message.sender_type === "system" ? "Sistema" : "Usuario"} · {formatDateTime(message.created_at)}
                  </p>
                </div>
                {message.sender_type !== "human" && <div className="h-7 w-7 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                  <Bot className="h-3.5 w-3.5" /></div>}
              </div>)}
            </div>
            {conversationStatus === "closed" && <div className="mt-6 rounded-lg border border-border bg-muted/40 p-4">
              <p className="text-sm font-semibold">
                El chat se finalizó
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Envía un nuevo mensaje para reactivarlo.
              </p>
            </div>}
            {conversationStatus === "paused" && <div className="mt-6 rounded-lg border border-warning/40 bg-warning/10 p-4">
              <p className="text-sm font-semibold">
                Conversación pausada por inactividad
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                No hubo actividad durante el tiempo establecido. Puedes reanudarla o finalizar el caso.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" className="border-success/40 bg-success/10 text-gray-700 hover:bg-success/20 hover:text-gray-900" onClick={() => void updateConversation("resume")}>
                  <MessageSquare />Reanudar conversación
                </Button>
                <Button size="sm" variant="destructive" onClick={() => void updateConversation("close")}>
                  <CircleCheck />Finalizar caso
                </Button>
              </div>
            </div>}
            <form className="flex gap-2 mt-6" onSubmit={sendCaseMessage}>
              <input aria-label="Escribe un mensaje" value={messageInput} onChange={(event) => setMessageInput(event.target.value)} disabled={sendingMessage} className="h-9 flex-1 rounded-md border bg-background px-3 text-xs outline-none focus:ring-2 focus:ring-ring" placeholder="Añadir una nota al caso..." />
              <Button type="submit" size="icon" aria-label="Enviar nota" disabled={sendingMessage || !messageInput.trim()}><Send /></Button>
            </form>
            {messageNotice && <p role="status" className="text-xs text-muted-foreground mt-2">{messageNotice}</p>}
          </CardContent>
        </Card>
      </div>
       <aside className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-[13px] uppercase tracking-wide">Información del caso</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-start gap-3">
              <UserRound className="h-4 w-4 mt-0.5 text-muted-foreground" />
              <div>
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Cliente</p>
                <p className="text-xs font-medium mt-1">{item.client}</p>
                <p className="text-[11px] text-muted-foreground">{item.company}</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <ShieldCheck className="h-4 w-4 mt-0.5 text-muted-foreground" />
              <div>
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Responsable</p>
                <p className="text-xs font-medium mt-1">{item.assignee}</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <CircleCheck className="h-4 w-4 mt-0.5 text-muted-foreground" />
              <div>
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Departamento</p>
                <p className="text-xs font-medium mt-1">{item.department}</p>
              </div>
            </div>
            <div className="border-t pt-4 flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Creado</span>
              <span>{formatDateTime(item.created_at)}</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Actualizado</span>
              <span>{formatDateTime(item.updated_at)}</span>
            </div>
            {item.resolved_at ? (
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Resuelto</span>
                <span>{formatDateTime(item.resolved_at)}</span>
              </div>
            ) : null}
            {item.closed_at ? (
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Cerrado</span>
                <span>{formatDateTime(item.closed_at)}</span>
              </div>
            ) : null}
            <div className="border-t pt-4">
              <Button variant="outline" className="w-full justify-start"
                onClick={() => setDialog("edit")} disabled={processing}>
                <Pencil />Editar información <ChevronRight className="ml-auto" />
              </Button>
            </div>
          </CardContent>
        </Card>
        <Card>

          <CardHeader>
            <CardTitle className="text-[13px] uppercase tracking-wide">Acciones pendientes</CardTitle>
          </CardHeader>

          <CardContent className="space-y-2">
            <Button variant="outline" className="w-full justify-start border-transparent text-white shadow-sm hover:brightness-110 disabled:grayscale"
              onClick={() => void runCaseAction("analyze_case")} disabled={processing} style={{ background: "linear-gradient(145deg, #d9620e, #a84a08)", color: "#ffffff", border: "1px solid #8a3c07" }}>
              <Sparkles />Analizar caso <ChevronRight className="ml-auto" />
            </Button>
            {pendingApproval ? (
              <Link href={activeOrg.path("/operations?tab=approvals")} className="block">
                <Button variant="outline" className="w-full justify-start">
                  <FileText />Revisar aprobación <ChevronRight className="ml-auto" />
                </Button>
              </Link>
            ) : (
              <Button variant="outline" className="w-full justify-start"
                onClick={() => toast.info("Este caso no tiene aprobaciones pendientes.")}>
                <FileText />Revisar aprobación <ChevronRight className="ml-auto" />
              </Button>
            )}
            <Button variant="outline" className="w-full justify-start"
              onClick={() => setDialog("delegation")}>
              <UsersIcon />Delegar caso <ChevronRight className="ml-auto" />
            </Button>
            <Button variant="outline" className="w-full justify-start"
              onClick={() => setDialog("follow-up")}>
              <CalendarClock />Crear seguimiento <ChevronRight className="ml-auto" />
            </Button>
          </CardContent>
        </Card>
      </aside>
    </div>
  </div>
  </>
  );
}

function UsersIcon() { return <UserRound className="h-4 w-4" />; }
