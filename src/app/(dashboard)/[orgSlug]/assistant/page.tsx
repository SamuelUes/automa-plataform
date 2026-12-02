"use client";

import { ChangeEvent, FormEvent, Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useActiveOrganization } from "@/lib/use-active-organization";
import { createAction } from "@/lib/actions";
import { getAssistantDraft, getAssistantForm, getAssistantForms, getContextRefs, getCreationRefs, getMessageText, getTaskResults, loadCachedConversationMessages, loadConversationCreations, loadConversationMessages, saveCachedConversationMessages, type ConversationMessage, type CreationRecord } from "@/lib/conversations";
import { useRealtimeTable } from "@/lib/supabase/realtime";
import { type AssistantAttachment, type AssistantContextRef, type AssistantMessage } from "@/lib/assistant-demo-data";
import { MarkdownMessage } from "@/components/format-message";
import { CreationCard } from "@/components/assistant/creation-card";
import { ContextPickerPanel, ContextRefCard, ContextRefChip, CONTEXT_REF_ICONS } from "@/components/assistant/context-picker";
import { ComposerMenu, type ComposerMenuSection } from "@/components/assistant/composer-menu";
import { CONTEXT_TARGET_LABELS, contextTargetKey, type ContextTarget, type ContextTargetKind } from "@/lib/context-targets";
import { ASSISTANT_COMMANDS, type AssistantCommand } from "@/lib/assistant-commands";
import { MENTION_KIND_ORDER, SCOPE_ALIASES, mapSearchResults, normalizeText, parseComposerTrigger, splitMentionHighlights, targetMatchesQuery, type ComposerTrigger } from "@/lib/composer-mentions";
import { SelectionForm } from "@/components/assistant/selection-form";
import { ConfirmationCard, actionDescription, actionTypeLabel, type ConfirmationResolution } from "@/components/assistant/confirmation-card";
import { EmailDraftCard } from "@/components/assistant/email-draft-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AtSign, Bot, Briefcase, Check, CheckCircle2, ChevronDown, CircleAlert, CircleDashed, Clock3, Command, Expand, Loader2, MessageSquare, Minimize2, Moon, Paperclip, Plus, Send, ShieldCheck, Sparkles, Sun, Terminal, UserRound, X, XCircle } from "lucide-react";
import { useCurrentUser } from "@/components/providers/current-user-context";
import { useAssistantNav } from "@/components/providers/assistant-nav-context";
import { useMobileNavigation } from "@/components/layout/app-shell";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { MobileBriefing, type BriefingPulse } from "@/components/assistant/mobile-briefing";
import { motion, useReducedMotion } from "framer-motion";
import { useTheme } from "next-themes";
import { Camera, Mic, Square } from "lucide-react";

type SpeechRecognitionInstance = {
  lang: string;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type SpeechRecognitionWindow = Window & { SpeechRecognition?: new () => SpeechRecognitionInstance; webkitSpeechRecognition?: new () => SpeechRecognitionInstance };

function useIsDesktop() {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const update = () => setDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return desktop;
}

function buildWelcomeMessages(firstName: string | null): AssistantMessage[] {
  return [{ id: "welcome", role: "assistant", content: `¡Hola${firstName ? `, ${firstName}` : ""}! Soy Pulso, tu asistente ejecutivo 👋.`, createdAt: "ahora" }];
}

const quickCommands = [
  { label: "¿Qué requiere mi atención?", command: "¿Qué requiere mi atención?", icon: true },
  { label: "Seguimientos vencidos", command: "Muéstrame los seguimientos vencidos" },
  { label: "Casos urgentes", command: "Resume los casos urgentes" },
  { label: "Reporte semanal", command: "Prepara un reporte de la semana" },
  { label: "Correos sin leer", command: "¿Qué correos llegaron sin leer?" },
];

function timelineDayLabel(timestamp: number) {
  if (!timestamp) return "Hoy";
  const date = new Date(timestamp);
  const now = new Date();
  const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((dayStart(now) - dayStart(date)) / 86400000);
  if (diff <= 0) return "Hoy";
  if (diff === 1) return "Ayer";
  return date.toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" });
}

const ATTACHABLE_REF_TYPES = new Set(["case", "follow_up", "approval", "conversation", "chat", "document", "document_analysis", "event", "calendar_event", "contact", "user", "department", "email"]);

type ProgressState = { status: string; label: string } | null;
type PlanState = { id: string; created_at: string; status: string; intent_kind: string; current_step: string | null; tasks: Array<{ plan_id?: string; task_id: string; workflow_code: string; action_type?: string; status: string; confirmation_status?: string; error_data?: { message?: string } }> };
type ChatTimelineItem = { type: "message"; timestamp: number; message: AssistantMessage } | { type: "plan"; timestamp: number; plan: PlanState };

function planStatusMeta(status: string) {
  if (status === "completed") return { label: "Completado", tone: "text-emerald-700 dark:text-emerald-300", dot: "bg-emerald-500", Icon: CheckCircle2 };
  if (status === "failed") return { label: "Necesita atención", tone: "text-red-700 dark:text-red-300", dot: "bg-red-500", Icon: CircleAlert };
  if (status === "waiting_approval" || status === "awaiting_confirmation") return { label: "Esperando confirmación", tone: "text-amber-700 dark:text-amber-300", dot: "bg-amber-500", Icon: Clock3 };
  if (status === "partial") return { label: "Completado parcialmente", tone: "text-amber-700 dark:text-amber-300", dot: "bg-amber-500", Icon: CircleAlert };
  return { label: "En ejecución", tone: "text-sky-700 dark:text-sky-300", dot: "bg-sky-500", Icon: Loader2 };
}

function taskLabel(task: { task_id: string; workflow_code: string }) {
  const labels: Record<string, string> = {
    create_case: "Crear caso",
    search_emails: "Buscar correos",
    link_emails_to_case: "Enlazar correos al caso",
    create_email_draft: "Preparar borrador",
    create_document: "Crear documento",
    document_analysis: "Analizar documento",
    analyze_documents: "Analizar documento",
  };
  const key = task.task_id.toLowerCase().replace(/[-]/g, "_");
  return labels[key] || labels[task.workflow_code.toLowerCase()] || task.task_id.replace(/[-_]/g, " ");
}

function taskStatusMeta(status: string) {
  if (status === "completed" || status === "success") return { label: "Completado", tone: "text-emerald-700 dark:text-emerald-300", dot: "bg-emerald-500", Icon: CheckCircle2 };
  if (status === "failed") return { label: "Falló", tone: "text-red-700 dark:text-red-300", dot: "bg-red-500", Icon: CircleAlert };
  if (status === "running") return { label: "En ejecución", tone: "text-sky-700 dark:text-sky-300", dot: "bg-sky-500", Icon: Loader2 };
  if (status === "waiting_approval" || status === "blocked") return { label: "Bloqueado", tone: "text-amber-700 dark:text-amber-300", dot: "bg-amber-500", Icon: Clock3 };
  return { label: "Pendiente", tone: "text-muted-foreground", dot: "bg-muted-foreground/50", Icon: CircleDashed };
}

function ExecutionPlanCard({ plan }: { plan: PlanState }) {
  const calendarTask = plan.tasks.length === 1 && ["schedule_meeting", "update_meeting"].includes(plan.tasks[0].action_type || "") ? plan.tasks[0] : null;
  if (calendarTask) {
    const meta = taskStatusMeta(calendarTask.status);
    const Icon = meta.Icon;
    const label = calendarTask.status === "waiting_approval" ? "Esperando confirmación"
      : calendarTask.status === "completed" ? "Evento actualizado en el calendario"
      : calendarTask.status === "cancelled" ? "Acción cancelada" : meta.label;
    return <div className={`mx-auto mb-4 flex w-full max-w-[650px] items-start gap-3 rounded-xl border border-border/70 bg-card px-4 py-3 ${meta.tone}`} role="status">
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${calendarTask.status === "running" ? "animate-spin" : ""}`} />
      <div className="min-w-0 text-xs"><p className="font-semibold">{actionTypeLabel(calendarTask.action_type)} · {label}</p>
        {calendarTask.status === "failed" && calendarTask.error_data?.message && <p className="mt-1 text-muted-foreground">{calendarTask.error_data.message}</p>}
      </div>
    </div>;
  }
  const planMeta = planStatusMeta(plan.status);
  const completedTasks = plan.tasks.filter((task) => ["completed", "success"].includes(task.status)).length;
  const PlanIcon = planMeta.Icon;
  return (
    <details open={plan.status !== "completed"} className="group mx-auto mb-4 w-full max-w-[650px] overflow-hidden rounded-2xl border border-border/80 bg-card shadow-sm" aria-label="Plan de ejecución">
      <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
      <div className="border-b border-border/70 bg-muted/20 px-4 py-3 sm:px-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary"><Command className="h-3.5 w-3.5" /></span>
              <div>
                <p className="text-sm font-semibold tracking-[-.01em]">Plan de ejecución</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{completedTasks} de {plan.tasks.length} pasos completados</p>
              </div>
            </div>
          </div>
          <div className={`flex shrink-0 items-center gap-1.5 rounded-full border border-border/70 bg-background px-2.5 py-1 text-[11px] font-medium ${planMeta.tone}`}>
            <PlanIcon className={`h-3.5 w-3.5 ${plan.status === "running" ? "animate-spin" : ""}`} />
            {planMeta.label}
          </div>
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
        </div>
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-border/60"><div className={`h-full rounded-full transition-[width] duration-300 ${plan.status === "failed" ? "bg-red-500" : plan.status === "completed" ? "bg-emerald-500" : "bg-primary"}`} style={{ width: `${Math.round((completedTasks / plan.tasks.length) * 100)}%` }} /></div>
      </div>
      </summary>
      <div className="divide-y divide-border/60 px-4 sm:px-5">
        {plan.tasks.map((task, index) => {
          const taskMeta = taskStatusMeta(task.status);
          const TaskIcon = taskMeta.Icon;
          return <div key={task.task_id} className="flex items-center gap-3 py-3">
            <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border/70 bg-muted/20 ${taskMeta.tone}`}><TaskIcon className={`h-3.5 w-3.5 ${task.status === "running" ? "animate-spin" : ""}`} /></div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
              <span className="truncate text-xs font-medium text-foreground">{taskLabel({ task_id: task.action_type || task.task_id, workflow_code: task.workflow_code })}</span>
              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wide text-muted-foreground">{task.workflow_code}</span>
            </div>
            <p className={`mt-0.5 text-[11px] ${taskMeta.tone}`}>{taskMeta.label}</p></div>
            <span className="hidden text-[10px] tabular-nums text-muted-foreground sm:block">Paso {index + 1}</span>
          </div>;
        })}
      </div>
    </details>
  );
}

type AssistantTaskResult = NonNullable<AssistantMessage["taskResults"]>[number];

function taskAnalysisPreviewRecord(messageId: string, task: AssistantTaskResult, conversationId: string | null): CreationRecord {
  const now = new Date().toISOString();
  const title = task.label || "Análisis del documento";
  return {
    id: `analysis-preview-${messageId}-${task.taskId}`,
    organization_id: "",
    case_id: null,
    conversation_id: conversationId,
    source_message_id: messageId,
    creation_type: "document",
    status: "completed",
    title,
    prompt: null,
    output_json: { kind: "markdown", markdown: task.analysis || "", title, suggested_filename: "analisis-del-documento" },
    storage_path: null,
    mime_type: "text/markdown",
    byte_size: null,
    metadata: { temporary_preview: true, task_id: task.taskId },
    created_at: now,
    updated_at: now,
    completed_at: now,
  };
}

/** Compact status row for tasks that did not produce a creation card. */
function TaskResultRow({ task }: { task: AssistantTaskResult }) {
  const meta = taskStatusMeta(task.status);
  const Icon = meta.Icon;
  const done = task.status === "completed" || task.status === "success";
  const failed = task.status === "failed";
  const running = task.status === "running";
  const label = task.label || taskLabel({ task_id: task.actionType || task.taskId, workflow_code: task.actionType || "" });
  return (
    <div className={`flex w-full min-w-0 items-center gap-2.5 rounded-[15px] border px-[11px] py-2.5 text-left ${failed ? "border-destructive/30 bg-card" : "border-border/60 bg-card"}`}>
      <span className={`flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[11px] ${failed ? "bg-destructive/10 text-destructive" : done ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}>
        <Icon className={`h-[17px] w-[17px] ${running ? "animate-spin" : ""}`} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12.5px] font-bold">{label}</span>
        {task.error ? <span className="block text-[10.5px] text-destructive">{task.error}</span>
          : task.summary ? <span className="block text-[10.5px] text-muted-foreground">{task.summary}</span>
          : <span className="block text-[10.5px] text-muted-foreground">{meta.label}</span>}
      </span>
      {done ? <span className="shrink-0 rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-bold text-success">{meta.label}</span>
        : failed ? <span className="shrink-0 rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-bold text-destructive">{meta.label}</span>
        : running ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
        : <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">{meta.label}</span>}
    </div>
  );
}

function noticeIsError(message: string) {
  return /no se pudo|error|falló|fallido|rechaz|tardando|inválid/i.test(message);
}

function orderAssistantMessages(messages: ConversationMessage[]) {
  return [...messages].sort((left, right) => {
    const leftRequest = left.metadata?.request_id;
    const rightRequest = right.metadata?.request_id;
    if (typeof leftRequest === "string" && leftRequest === rightRequest && left.sender_type !== right.sender_type) {
      return left.sender_type === "human" ? -1 : 1;
    }
    return left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id);
  });
}

function toAssistantMessage(message: ConversationMessage): AssistantMessage {
  const isUserMessage = message.sender_type === "human" || message.role === "user";
  return {
    id: message.id,
    role: isUserMessage ? "user" : "assistant",
    content: getMessageText(message),
    createdAt: new Date(message.created_at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }),
    createdAtIso: message.created_at,
    requestId: message.request_id,
    form: getAssistantForm(message),
    forms: getAssistantForms(message),
    taskResults: getTaskResults(message),
    creationRefs: getCreationRefs(message),
    contextRefs: getContextRefs(message),
    draft: getAssistantDraft(message),
    attachments: Array.isArray(message.metadata?.document_attachments)
      ? message.metadata.document_attachments.filter((attachment): attachment is AssistantAttachment => Boolean(attachment && typeof attachment === "object" && typeof (attachment as { id?: unknown }).id === "string" && typeof (attachment as { name?: unknown }).name === "string"))
      : undefined,
  };
}

export default function AssistantPage() {
  const activeOrg = useActiveOrganization();
  const currentUser = useCurrentUser();
  const openMobileNavigation = useMobileNavigation();
  const firstName = currentUser?.fullName?.trim().split(/\s+/)[0] || null;
  const pathname = usePathname();
  const router = useRouter();
  const routeConversationId = pathname.match(/^\/assistant\/([^/]+)$/)?.[1] || null;
  const [messages, setMessages] = useState<AssistantMessage[]>(() => buildWelcomeMessages(firstName));
  const [creations, setCreations] = useState<CreationRecord[]>([]);
  const [linkedCreationId, setLinkedCreationId] = useState<string | null>(null);
  const [refPreview, setRefPreview] = useState<CreationRecord | null>(null);
  const {
    conversations: recentConversations,
    refreshConversations: loadRecentConversations,
    newConversationSignal,
    composerFocusSignal,
    contextTargets,
    addContextTarget,
    removeContextTarget,
    clearContextTargets,
    contextGroups,
    contextLoading,
    loadTargets,
    notice,
    setNotice,
  } = useAssistantNav();
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<File[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState<ProgressState>(null);
  const [plans, setPlans] = useState<PlanState[]>([]);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [resolvedActions, setResolvedActions] = useState<Map<string, "confirmed" | "rejected">>(new Map());
  const [formResolutions, setFormResolutions] = useState<Map<string, ConfirmationResolution | "submitted">>(() => new Map());
  const [conversationUpdating, setConversationUpdating] = useState<"resume" | "close" | null>(null);
  const [conversationStatus, setConversationStatus] = useState<"active" | "paused" | "closed">("active");
  const [chatExpanded, setChatExpanded] = useState(false);
  const [contextPickerOpen, setContextPickerOpen] = useState(false);
  const [attachmentMenuOpen, setAttachmentMenuOpen] = useState(false);
  const [composerMenu, setComposerMenu] = useState<ComposerTrigger | null>(null);
  const [menuIndex, setMenuIndex] = useState(0);
  const [searchHits, setSearchHits] = useState<ContextTarget[] | null>(null);
  const [searchPending, setSearchPending] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const speechRef = useRef<SpeechRecognitionInstance | null>(null);
  const reducedMotion = useReducedMotion();
  const isDesktop = useIsDesktop();
  const [briefingPending, setBriefingPending] = useState<number | null>(null);
  const [briefingPulse, setBriefingPulse] = useState<BriefingPulse | null>(null);
  const pendingMessagesRef = useRef(new Map<string, AssistantMessage>());
  const inFlightRequestsRef = useRef(0);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const highlightRef = useRef<HTMLDivElement>(null);
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    const browser = window as SpeechRecognitionWindow;
    setSpeechSupported(Boolean(browser.SpeechRecognition || browser.webkitSpeechRecognition));
    return () => { speechRef.current?.stop(); };
  }, []);
  function toggleDictation() {
    if (listening) { speechRef.current?.stop(); return; }
    const browser = window as SpeechRecognitionWindow;
    const Recognition = browser.SpeechRecognition || browser.webkitSpeechRecognition;
    if (!Recognition) return;
    const recognition = new Recognition();
    recognition.lang = "es";
    recognition.onresult = (event) => {
      const text = event.results[0]?.[0]?.transcript;
      if (text) setInput((current) => [current.trim(), text].filter(Boolean).join(" "));
    };
    recognition.onerror = () => setNotice("No se pudo usar el micrófono. Revisa los permisos del navegador.");
    recognition.onend = () => { setListening(false); speechRef.current = null; };
    speechRef.current = recognition;
    try { recognition.start(); setListening(true); }
    catch { speechRef.current = null; setNotice("No se pudo iniciar el dictado."); }
  }
  useEffect(() => { void loadTargets(conversationId); }, [loadTargets, conversationId]);
  useEffect(() => {
    if (!contextPickerOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setContextPickerOpen(false); };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [contextPickerOpen]);

  function refreshComposerMenu(value?: string, caret?: number) {
    const el = textareaRef.current;
    const text = value ?? el?.value ?? "";
    const position = caret ?? el?.selectionStart ?? text.length;
    const next = parseComposerTrigger(text, position);
    if ((next?.mode === "mention" && composerMenu?.mode === "mention" && (next.scope !== composerMenu.scope || next.rawScope !== composerMenu.rawScope)) || next?.mode !== composerMenu?.mode || next?.query !== composerMenu?.query) setMenuIndex(0);
    setComposerMenu(next);
  }

  useEffect(() => {
    if (composerMenu?.mode !== "mention" || composerMenu.query.trim().length < 2) {
      setSearchHits(null); setSearchFailed(false); setSearchPending(false);
      return;
    }
    setSearchPending(true); setSearchFailed(false);
    const timer = window.setTimeout(() => {
      void (async () => {
        const { data, error } = await createClient().functions.invoke("search", { body: { query: composerMenu.query } });
        setSearchPending(false);
        if (error) { setSearchFailed(true); setSearchHits(null); return; }
        setSearchHits(data?.data ? mapSearchResults(data.data, conversationId) : []);
      })();
    }, 200);
    return () => window.clearTimeout(timer);
  }, [composerMenu, conversationId]);

  const preloadedTargets = useMemo<ContextTarget[]>(() => {
    if (!contextGroups) return [];
    return MENTION_KIND_ORDER.flatMap((kind) => contextGroups[kind] || []);
  }, [contextGroups]);

  const mentionSections = useMemo<ComposerMenuSection[]>(() => {
    if (composerMenu?.mode !== "mention") return [];
    const normalized = normalizeText(composerMenu.query);
    const kinds = composerMenu.scope ? [composerMenu.scope] : MENTION_KIND_ORDER;
    const pool = composerMenu.query.trim().length >= 2 && searchHits !== null ? searchHits : preloadedTargets;
    return kinds.map((kind) => ({
      key: kind,
      label: `${CONTEXT_TARGET_LABELS[kind]}s`,
      rows: pool.filter((target) => target.kind === kind && targetMatchesQuery(target, normalized)).slice(0, 5).map((target) => {
        const already = contextTargets.some((item) => contextTargetKey(item) === contextTargetKey(target));
        return {
          key: contextTargetKey(target),
          icon: CONTEXT_REF_ICONS[target.kind] || Briefcase,
          iconClass: target.kind === "contact" ? "bg-sky-500/10 text-sky-600" : target.kind === "user" ? "bg-success/10 text-success" : target.kind === "department" ? "bg-violet-500/10 text-violet-600" : target.kind === "email" ? "bg-warning/10 text-warning" : undefined,
          title: target.title,
          subtitle: target.detail,
          trailing: already
            ? <Check className="h-3.5 w-3.5 shrink-0 text-success" />
            : <kbd className="shrink-0 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">@{Object.keys(SCOPE_ALIASES).find((alias) => SCOPE_ALIASES[alias] === target.kind) || target.kind}:</kbd>,
        };
      }),
    })).filter((section) => section.rows.length > 0);
  }, [composerMenu, preloadedTargets, searchHits, contextTargets]);

  const commandSections = useMemo<ComposerMenuSection[]>(() => {
    if (composerMenu?.mode !== "command") return [];
    const normalized = normalizeText(composerMenu.query);
    const matches = (command: AssistantCommand) => !normalized || normalizeText(`${command.name} ${command.label} ${command.description}`).includes(normalized);
    return (["consulta", "accion"] as const).map((group) => ({
      key: group,
      label: group === "consulta" ? "Consulta" : "Acciones · piden confirmación",
      rows: ASSISTANT_COMMANDS.filter((command) => command.group === group && matches(command)).map((command) => ({
        key: command.name,
        icon: Terminal,
        title: <span><code className="mr-1.5 rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-primary">/{command.name}</code>{command.label}</span>,
        subtitle: command.description,
        trailing: <span className={`shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase tracking-[.08em] ${group === "consulta" ? "bg-success/10 text-success" : "bg-warning/10 text-warning"}`}>{group === "consulta" ? "consulta" : "acción"}</span>,
      })),
    })).filter((section) => section.rows.length > 0);
  }, [composerMenu]);

  const flatMenuItems = useMemo(() => composerMenu?.mode === "mention"
    ? mentionSections.flatMap((section) => section.rows)
    : commandSections.flatMap((section) => section.rows), [composerMenu, mentionSections, commandSections]);

  const mentionHighlightSegments = useMemo(
    () => splitMentionHighlights(input, contextTargets.map((target) => target.title)),
    [input, contextTargets],
  );

  function selectMention(target: ContextTarget) {
    const el = textareaRef.current;
    if (!el || composerMenu?.mode !== "mention") return;
    const caret = el.selectionStart;
    const mention = `@${target.title} `;
    const next = input.slice(0, composerMenu.start) + mention + input.slice(caret);
    const caretPos = composerMenu.start + mention.length;
    addContextTarget(target);
    setComposerMenu(null);
    setInput(next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(caretPos, caretPos); });
  }

  function selectCommand(command: AssistantCommand) {
    const el = textareaRef.current;
    if (!el || composerMenu?.mode !== "command") return;
    const caret = el.selectionStart;
    const next = command.insert + input.slice(caret);
    setComposerMenu(null);
    setInput(next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(command.insert.length, command.insert.length); });
  }

  function selectMenuItem(index: number) {
    const row = flatMenuItems[Math.min(index, flatMenuItems.length - 1)];
    if (!row || !composerMenu) return;
    if (composerMenu.mode === "mention") {
      const pool = composerMenu.query.trim().length >= 2 && searchHits !== null ? searchHits : preloadedTargets;
      const target = pool.find((item) => contextTargetKey(item) === row.key);
      if (target) selectMention(target);
    } else {
      const command = ASSISTANT_COMMANDS.find((item) => item.name === row.key);
      if (command) selectCommand(command);
    }
  }

  function attachContextRef(ref: AssistantContextRef) {
    const kind = ref.type === "chat" ? "conversation" : ref.type === "document_analysis" ? "document" : ref.type === "calendar_event" ? "event" : ref.type;
    if (!ATTACHABLE_REF_TYPES.has(kind)) {
      setNotice("Esa referencia todavía no se puede adjuntar como contexto.");
      return;
    }
    addContextTarget({
      kind: kind as ContextTargetKind,
      id: ref.id,
      title: ref.label || ref.type,
      detail: ref.detail,
      caseId: ref.case_id || (ref.type === "case" ? ref.id : null),
      href: ref.href || "",
    });
    setContextPickerOpen(false);
    textareaRef.current?.focus();
  }
  async function openContextRef(ref: AssistantContextRef) {
    if (ref.type === "document" || ref.type === "document_analysis") {
      const existing = creations.find((item) => item.id === ref.id);
      if (existing) { setLinkedCreationId(existing.id); return; }
      const client = createClient() as any;
      const { data: creationRow } = await client.from("creations").select("*").eq("id", ref.id).maybeSingle();
      if (creationRow) { setRefPreview(creationRow as CreationRecord); return; }
      const { data: analysis } = await client.from("document_analyses")
        .select("id,original_name,mime_type,storage_path,processing_status,analysis_result,conversation_id,case_id,created_at,completed_at")
        .eq("id", ref.id).maybeSingle();
      if (analysis) {
        const now = new Date().toISOString();
        const title = analysis.original_name || ref.label || "Análisis del documento";
        const result = analysis.analysis_result as unknown;
        const record = result && typeof result === "object" ? result as Record<string, unknown> : null;
        const markdown = typeof result === "string" && result.trim() ? result
          : typeof record?.analysis === "string" ? record.analysis
          : typeof record?.response === "string" ? record.response
          : result ? "```json\n" + JSON.stringify(result, null, 2) + "\n```"
          : "El análisis todavía no tiene contenido disponible.";
        setRefPreview({
          id: `analysis-preview-${analysis.id}`,
          organization_id: "",
          case_id: analysis.case_id || null,
          conversation_id: analysis.conversation_id || conversationId,
          source_message_id: null,
          creation_type: "document",
          status: "completed",
          title,
          prompt: null,
          output_json: { kind: "markdown", markdown, title, suggested_filename: title },
          storage_path: analysis.storage_path || null,
          mime_type: analysis.mime_type || "text/markdown",
          byte_size: null,
          metadata: { temporary_preview: true },
          created_at: analysis.created_at || now,
          updated_at: analysis.completed_at || analysis.created_at || now,
          completed_at: analysis.completed_at || now,
        });
        return;
      }
    }
    if (ref.href) { router.push(ref.href); return; }
    setNotice("No puedo abrir esta referencia desde aquí.");
  }
  useEffect(() => {
    if (messages.length === 1 && messages[0].id === "welcome") return;
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages]);
  useEffect(() => {
    if (conversationId && messages.length) void saveCachedConversationMessages(conversationId, messages);
  }, [conversationId, messages]);
  useEffect(() => {
    if (!composerFocusSignal) return;
    textareaRef.current?.focus();
  }, [composerFocusSignal]);
  function beginAssistantRequest() {
    inFlightRequestsRef.current += 1;
    setSending(true);
  }
  function endAssistantRequest() {
    inFlightRequestsRef.current = Math.max(0, inFlightRequestsRef.current - 1);
    setSending(inFlightRequestsRef.current > 0);
  }
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 112)}px`;
  }, [input]);
  const refreshMessages = useCallback(async (targetConversationId = conversationId) => {
    if (!targetConversationId) return null;
    let refreshedPlanStatus: string | null = null;
    try {
      const cached = await loadCachedConversationMessages(targetConversationId);
      if (cached?.length) setMessages(cached);
      const [stored, storedCreations] = await Promise.all([loadConversationMessages(targetConversationId), loadConversationCreations(targetConversationId)]);
      setCreations(storedCreations);
      const { data: conversation } = await (createClient() as any).from("conversations").select("status").eq("id", targetConversationId).maybeSingle();
      const { data: latestProgress } = await (createClient() as any).from("assistant_request_progress").select("request_id,status,label").eq("conversation_id", targetConversationId).order("updated_at", { ascending: false }).limit(1).maybeSingle();
      if (latestProgress) setProgress({ status: latestProgress.status, label: latestProgress.label });
      const { data: planRows } = await (createClient() as any).from("assistant_orchestration_plans").select("id,created_at,status,intent_kind,current_step,plan_json").eq("conversation_id", targetConversationId).order("created_at", { ascending: true });
      const planIds = (planRows || []).map((plan: { id: string }) => plan.id);
      const { data: taskRows } = planIds.length
        ? await (createClient() as any).from("assistant_orchestration_tasks").select("plan_record_id,plan_id,task_id,workflow_code,action_type,status,confirmation_status,error_data,created_at").eq("conversation_id", targetConversationId).in("plan_record_id", planIds).order("created_at", { ascending: true })
        : { data: [] };
      const loadedPlans: PlanState[] = (planRows || []).map((plan: { id: string; created_at: string; status: string; intent_kind: string; current_step: string | null; plan_json: { tasks?: unknown } | null }) => {
        const persistedTasks = (taskRows || []).filter((task: { plan_record_id: string }) => task.plan_record_id === plan.id);
        const tasks = persistedTasks.length ? persistedTasks : plan.plan_json && Array.isArray(plan.plan_json.tasks) ? plan.plan_json.tasks : [];
        return {
          id: plan.id,
          created_at: plan.created_at,
          status: plan.status,
          intent_kind: plan.intent_kind,
          current_step: plan.current_step,
          tasks: tasks.filter((task: unknown): task is { plan_id?: string; task_id: string; workflow_code: string; action_type?: string; status: string; confirmation_status?: string; error_data?: { message?: string } } => Boolean(task && typeof task === "object" && typeof (task as { task_id?: unknown }).task_id === "string" && typeof (task as { workflow_code?: unknown }).workflow_code === "string")).map((task: { plan_id?: string; task_id: string; workflow_code: string; action_type?: string; status: string; confirmation_status?: string; error_data?: { message?: string } }) => ({
            plan_id: task.plan_id,
            task_id: task.task_id,
            workflow_code: task.workflow_code,
            action_type: task.action_type,
            status: task.status || "planned",
            confirmation_status: task.confirmation_status,
            error_data: task.error_data,
          })),
        };
      });
      setPlans(loadedPlans);
      refreshedPlanStatus = loadedPlans.at(-1)?.status || null;
      if (conversation?.status === "active" ||
        conversation?.status === "paused" ||
        conversation?.status === "closed") setConversationStatus(conversation.status);
      const storedMessages = orderAssistantMessages(stored).map(toAssistantMessage);
      const storedContent = new Set(storedMessages.filter((message) => message.role === "user").map((message) => message.content));
      pendingMessagesRef.current.forEach((message, id) => {
        if (storedContent.has(message.content)) pendingMessagesRef.current.delete(id);
      });
      const nextMessages = [...storedMessages, ...pendingMessagesRef.current.values()];
      setMessages(nextMessages);
      await saveCachedConversationMessages(targetConversationId, nextMessages);
      return refreshedPlanStatus;
    } catch {
      setNotice("No se pudo actualizar la conversación.");
      return null;
    }
  }, [conversationId, setNotice]);
  useRealtimeTable("messages", () => { void refreshMessages(); }, conversationId ? { column: "conversation_id", value: conversationId } : undefined);
  useRealtimeTable("assistant_request_progress", () => { void refreshMessages(); }, conversationId ? { column: "conversation_id", value: conversationId } : undefined);
  useRealtimeTable("creations", () => { void refreshMessages(); }, conversationId ? { column: "conversation_id", value: conversationId } : undefined);
  useRealtimeTable("assistant_orchestration_plans", () => { void refreshMessages(); }, conversationId ? { column: "conversation_id", value: conversationId } : undefined);
  useRealtimeTable("assistant_orchestration_tasks", () => { void refreshMessages(); }, conversationId ? { column: "conversation_id", value: conversationId } : undefined);
  useEffect(() => {
    if (conversationId) void refreshMessages(conversationId);
  }, [conversationId, refreshMessages]);
  const loadConversation = useCallback(async (id: string, requestedCreationId: string | null = null) => {
    const client = createClient() as any;
    const { data: { user } } = await client.auth.getUser();
    if (!user) throw new Error("Sesión no disponible.");
    const { data: conversation, error: conversationError } = await client.from("conversations")
      .select("status,is_show")
      .eq("id", id)
      .eq("user_id", user.id)
      .eq("conversation_type", "assistant")
      .eq("is_show", true)
      .maybeSingle();
    if (conversationError) throw conversationError;
    if (!conversation) throw new Error("Conversación no disponible.");
    const cached = await loadCachedConversationMessages(id);
    if (cached?.length) setMessages(cached);
    const [stored, storedCreations] = await Promise.all([loadConversationMessages(id), loadConversationCreations(id)]);
    setCreations(storedCreations);
    setLinkedCreationId(requestedCreationId && storedCreations.some((creation) => creation.id === requestedCreationId) ? requestedCreationId : null);
    setConversationId(id);
    setConversationStatus(conversation.status === "paused" || conversation.status === "closed" ? conversation.status : "active");
    pendingMessagesRef.current.clear();
    const storedMessages = orderAssistantMessages(stored).map(toAssistantMessage);
    setMessages(storedMessages);
    await saveCachedConversationMessages(id, storedMessages);
  }, []);
  useEffect(() => {
    (async () => {
      try {
        await loadRecentConversations();
        if (routeConversationId) {
          const requestedCreationId = new URLSearchParams(window.location.search).get("creation");
          await loadConversation(routeConversationId, requestedCreationId);
          return;
        }
        pendingMessagesRef.current.clear();
        setConversationId(null);
        setLinkedCreationId(null);
        setMessages(buildWelcomeMessages(firstName));
        setCreations([]);
        setProgress(null);
        setPlans([]);
        setConversationStatus("active");
      } catch { setNotice("No se pudieron cargar tus conversaciones."); }
    })();
  }, [loadConversation, loadRecentConversations, routeConversationId, firstName, setNotice]);
  async function waitForAssistantResponse(id: string, requestId: string) {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const stored = await loadConversationMessages(id);
      const storedMessages = orderAssistantMessages(stored).map(toAssistantMessage);
      const storedContent = new Set(storedMessages.filter((message) => message.role === "user").map((message) => message.content));
      pendingMessagesRef.current.forEach((message, id) => {
        if (storedContent.has(message.content)) pendingMessagesRef.current.delete(id);
      });
      setMessages([...storedMessages, ...pendingMessagesRef.current.values()]);
      if (stored.some((message) => message.sender_type === "ai" && message.request_id === requestId && message.content)) return true;
    }
    return false;
  }
  async function updateConversation(operation: "resume" | "close") {
    if (!conversationId || conversationUpdating) return;
    setConversationUpdating(operation);
    setNotice(null);
    try {
      const { data, error } = await createClient().functions.invoke("conversation-control",
        { body: { operation, conversation_id: conversationId } });
      if (error) { setNotice("No se pudo actualizar la conversación."); return; }
      setConversationStatus(operation === "close" ? "closed" : "active");
      setNotice(operation === "close" ? "Conversación finalizada." : "Conversación reanudada.");
      await refreshMessages();
      return data;
    } finally {
      setConversationUpdating(null);
    }
  }
  async function uploadAttachments(files: File[]) {
    const client = createClient();
    const { data: { user } } = await client.auth.getUser();
    if (!user) throw new Error("Sesión no disponible.");
    if (!activeOrg.organizationId) throw new Error("Organización no disponible.");
    const profile = { organization_id: activeOrg.organizationId };
    const analysisIds: string[] = [];
    for (const file of files) {
      if (file.size > 50 * 1024 * 1024) throw new Error(`${file.name} supera el límite de 50 MB.`);
      const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
      const checksum = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const { data: existing } = await (client as any).from("document_analyses").select("id").eq("checksum", checksum).eq("organization_id", profile.organization_id).in("processing_status", ["uploaded", "queued", "extracting", "analyzing", "completed"]).limit(1).maybeSingle();
      if (existing?.id) {
        analysisIds.push(existing.id);
        continue;
      }
      const id = crypto.randomUUID();
      const storagePath = `${profile.organization_id}/${conversationId || "pending"}/${id}/${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      const { error: uploadError } = await client.storage.from("document-analysis-inputs").upload(storagePath, file, { contentType: file.type || "application/octet-stream", upsert: false });
      if (uploadError) throw uploadError;
      const { error: insertError } = await (client as any).from("document_analyses").insert({
        id,
        organization_id: profile.organization_id,
        uploaded_by: user.id,
        conversation_id: conversationId,
        original_name: file.name,
        mime_type: file.type || "application/octet-stream",
        byte_size: file.size,
        checksum,
        storage_path: storagePath,
        processing_status: "uploaded",
      });
      if (insertError) {
        await client.storage.from("document-analysis-inputs").remove([storagePath]);
        throw insertError;
      }
      analysisIds.push(id);
    }
    return analysisIds;
  }

  function handleAttachments(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || []);
    if (files.length) setAttachments((current) => [...current, ...files].slice(0, 10));
    event.target.value = "";
  }

  async function submitAssistantForm(form: NonNullable<AssistantMessage["form"]>, formId: string, values: Record<string, string>, decisionOverride?: "confirm" | "reject") {
    const selectedLabels = form.fields.flatMap((field) => {
      const option = field.options.find((candidate) => candidate.value === values[field.id]);
      return option ? [`${field.label}: ${option.label}`] : [];
    });
    const inputData = form.action?.input_data && typeof form.action.input_data === "object" ? form.action.input_data : {};
    const decision = decisionOverride || form.decision || (form.action.requires_confirmation ? "confirm" : "select");
    const hasPlanTarget = typeof inputData.plan_id === "string" && typeof inputData.task_id === "string";
    if (!hasPlanTarget) {
      await sendAssistantContent(selectedLabels.join("\n") || form.title);
      setFormResolutions((current) => new Map(current).set(formId, "submitted"));
      return;
    }
    const content = JSON.stringify({
      type: "assistant_form_submission",
      action: form.action.type,
      input_data: { ...inputData, ...values },
      selected_labels: selectedLabels,
      decision,
      confirmed: decision === "confirm",
      rejected: decision === "reject",
      validated: decision === "validate",
      consult: decision === "consult",
      explicit_order: false,
      parent_request_id: typeof inputData.request_id === "string" ? inputData.request_id : undefined,
      parent_plan_id: typeof inputData.plan_id === "string" ? inputData.plan_id : undefined,
    });
    if (await sendAssistantContent(content)) setFormResolutions((current) => new Map(current).set(formId, decision === "reject" ? "rejected" : "confirmed"));
  }

  async function sendAssistantContent(content: string) {
    if (!content.trim()) return;
    setNotice(null);
    const optimisticMessage = { id: crypto.randomUUID(), role: "user" as const, content: getMessageText({ content, content_json: null }), createdAt: "ahora", createdAtIso: new Date().toISOString() };
    pendingMessagesRef.current.set(optimisticMessage.id, optimisticMessage);
    setMessages((current) => [...current, optimisticMessage]);
    beginAssistantRequest();
    try {
      const { data, error } = await createClient().functions.invoke("assistant", { body: { content, conversation_id: conversationId } });
      if (error) throw error;
      if (data?.conversation_id) {
        setConversationId(data.conversation_id);
        setProgress({ status: "classifying", label: "Procesando tu selección..." });
        await loadRecentConversations();
      }
      if (data?.conversation_id && data?.status === "queued") {
        const received = await waitForAssistantResponse(data.conversation_id, data.request_id);
        const planStatus = await refreshMessages(data.conversation_id);
        if (!received) setNotice(planStatus === "partial"
          ? "El plan terminó parcialmente; revisa la tarea marcada como fallida."
          : planStatus === "failed"
            ? "El plan falló; revisa las tareas para ver el error."
            : planStatus === "completed"
              ? "El plan terminó, pero no se recibió la respuesta final."
              : "La solicitud sigue en curso. El plan y sus tareas se actualizarán aquí.");
      }
      return true;
    } catch (error) {
      pendingMessagesRef.current.delete(optimisticMessage.id);
      setMessages((current) => current.filter((message) => message.id !== optimisticMessage.id));
      setNotice(error instanceof Error && error.message ? error.message : "Error en la solicitud. No se pudo procesar la selección.");
      return false;
    } finally { endAssistantRequest(); }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) { event.preventDefault();
    const content = input.trim();
    if (!content && !attachments.length && !contextTargets.length) return;
    setInput("");
    const filesToUpload = attachments;
    setAttachments([]);
    const attachedTargets = contextTargets;
    clearContextTargets();
    setContextPickerOpen(false);
    setComposerMenu(null);
    setNotice(null);
    const contextRefsPayload = attachedTargets.map((target) => ({ type: target.kind, id: target.id, label: target.title.slice(0, 240) }));
    const attachedCaseId = attachedTargets.filter((target) => target.kind !== "conversation").map((target) => target.caseId).find(Boolean) || null;
    const optimisticMessage = { id: crypto.randomUUID(),
      role: "user" as const,
      content: `${content || (attachedTargets.length ? "Hablemos de esto" : "Analiza estos archivos")}${filesToUpload.length ? "" : ""}`,
      // content: `${content || "Analiza estos archivos"}${filesToUpload.length ? `\n\nArchivos: ${filesToUpload.map((file) => file.name).join(", ")}` : ""}`,
      createdAt: "ahora",
      createdAtIso: new Date().toISOString(),
      contextRefs: attachedTargets.map((target) => ({ type: target.kind, id: target.id, label: target.title, detail: target.detail, href: target.href, case_id: target.caseId })),
      attachments: filesToUpload.map((file, index) => ({ id: `pending-${index}`, name: file.name, size: file.size, mimeType: file.type }))
    };
    pendingMessagesRef.current.set(optimisticMessage.id, optimisticMessage);
    setMessages((current) => [...current, optimisticMessage]);
    beginAssistantRequest();
    try {
      const analysisIds = filesToUpload.length ? await uploadAttachments(filesToUpload) : [];
      const analysisFiles = filesToUpload.flatMap((file, index) => analysisIds[index]
        ? [{ id: analysisIds[index], name: file.name, size: file.size, mime_type: file.type || undefined }]
        : []);
      const { data, error } = await createClient().functions.invoke("assistant", { body: { content: content || (attachedTargets.length ? "Hablemos de esto" : "Analiza estos archivos"), conversation_id: conversationId, case_id: attachedCaseId, context_refs: contextRefsPayload, analysis_ids: analysisIds, analysis_files: analysisFiles } });
      if (data?.conversation_id && analysisIds.length) await (createClient() as any).from("document_analyses").update({ conversation_id: data.conversation_id, request_id: data.request_id || null }).in("id", analysisIds);
      if (error) throw error;
      if (data?.conversation_id) {
        setConversationId(data.conversation_id);
        setProgress({ status: "classifying", label: "Entendiendo tu solicitud..." });
        await loadRecentConversations();
      }
      if (data?.conversation_id && data?.status === "queued") {
        const received = await waitForAssistantResponse(data.conversation_id, data.request_id);
        const planStatus = await refreshMessages(data.conversation_id);
        if (!received) setNotice(planStatus === "partial"
          ? "El plan terminó parcialmente; revisa la tarea marcada como fallida."
          : planStatus === "failed"
            ? "El plan falló; revisa las tareas para ver el error."
            : planStatus === "completed"
              ? "El plan terminó, pero no se recibió la respuesta final."
              : "La solicitud sigue en curso. El plan y sus tareas se actualizarán aquí.");
      }
      const proposedAction = data?.message?.action || data?.decision?.action ? {
        intent: data.message?.action?.intent || data.decision.action,
        label: data.message?.action?.label || data.decision.reason,
        requiresConfirmation: Boolean(data.message?.action?.requiresConfirmation || data.decision?.requires_approval),
        caseId: data.message?.action?.case_id || data.decision?.case_id || undefined,
      } : undefined;
      if (data?.message || data?.decision) setMessages((current) => [...current, {
        id: crypto.randomUUID(),
        role: "assistant",
        content: data.message?.content || data.decision?.reason || "La solicitud requiere una decisión adicional.",
        createdAt: "ahora",
        createdAtIso: new Date().toISOString(),
        action: proposedAction,
      }]);
    } catch {
      pendingMessagesRef.current.delete(optimisticMessage.id);
      setMessages((current) => [...current.filter((message) => message.id !== optimisticMessage.id), {
        id: crypto.randomUUID(),
        role: "assistant",
        content: "Error en el flujo o la solicitud. No pude conectar con el centro de control. Inténtalo de nuevo en unos segundos.",
        createdAt: "ahora",
        createdAtIso: new Date().toISOString()
      }]);
    } finally {
      endAssistantRequest();
    }
  }
  async function confirmAction(message: AssistantMessage) {
    if (!message.action) return;
    setConfirming(message.id);
    setNotice(null);
    try {
      const actionTypeMap: Record<string, string> = {
        APPROVE_EMAIL: "approve_email",
        REJECT_APPROVAL: "reject_approval",
        DELEGATE_CASE: "delegate_case",
        SEND_EMAIL: "send_email",
        CREATE_CASE: "create_case",
        LINK_EMAILS_TO_CASE: "link_emails_to_case",
        SCHEDULE_FOLLOW_UP: "schedule_follow_up",
        RESOLVE_CASE: "resolve_case",
        VERIFY_CASE: "verify_case",
        CLOSE_CASE: "close_case",
      };
      await createAction((actionTypeMap[message.action.intent] || message.action.intent) as any,
        { case_id: message.action.caseId, conversation_id: conversationId, input_data: { source: "assistant_confirmation" } });
      setResolvedActions((current) => new Map(current).set(message.id, "confirmed"));
      setNotice("Confirmación registrada. La acción quedó enviada al flujo de aprobación.");
    } catch {
      setNotice("No se pudo crear la acción. No se realizó ningún cambio.");
    } finally {
      setConfirming(null);
    }
  }
  async function retryCreation(creation: CreationRecord) {
    try {
      await createAction("create_artifact", {
        conversation_id: conversationId,
        case_id: creation.case_id,
        idempotency_key: `creation-retry:${creation.id}:${Date.now()}`,
        input_data: {
          creation_type: creation.creation_type,
          title: creation.title || "Documento",
          instructions: creation.prompt || "Regenera el documento con el mismo contenido y contexto.",
          context_snapshot: creation.output_json,
        },
      });
      setNotice("La solicitud se reintentó.");
      await refreshMessages();
    } catch { setNotice("No se pudo reintentar la creación."); }
  }

  async function cancelCreation(creation: CreationRecord) {
    try {
      await createAction("cancel_artifact", {
        conversation_id: conversationId,
        idempotency_key: `creation-cancel:${creation.id}`,
        input_data: { creation_id: creation.id },
      });
      setNotice("Solicitud cancelada. No se volverá a intentar.");
      await refreshMessages();
    } catch { setNotice("No se pudo cancelar la solicitud."); }
  }

  const resetConversationState = useCallback(() => {
    pendingMessagesRef.current.clear();
    setMessages(buildWelcomeMessages(firstName));
    setConversationId(null);
    setLinkedCreationId(null);
    setCreations([]);
    setPlans([]);
    setConversationStatus("active");
    setNotice(null);
  }, [firstName, setNotice]);

  const startNewConversation = useCallback(() => {
    router.push(activeOrg.path("/assistant"));
    resetConversationState();
  }, [router, resetConversationState]);

  useEffect(() => {
    if (newConversationSignal) resetConversationState();
  }, [newConversationSignal, resetConversationState]);
  const activeConversationTitle = recentConversations.find((conversation) => conversation.id === conversationId)?.title || null;

  function confirmationResolution(form: NonNullable<AssistantMessage["form"]>, formId: string): ConfirmationResolution | null {
    const input = form.action.input_data;
    const task = plans.flatMap((plan) => plan.tasks).find((item) => item.plan_id === input?.plan_id && item.task_id === input?.task_id);
    if (task?.confirmation_status === "consumed") return "confirmed";
    if (task?.confirmation_status === "rejected") return "rejected";
    const local = formResolutions.get(formId);
    return local === "rejected" ? "rejected" : local ? "confirmed" : null;
  }

  const handleBriefingPending = useCallback((count: number) => setBriefingPending(count), []);
  const handleBriefingPulse = useCallback((pulse: BriefingPulse | null) => setBriefingPulse(pulse), []);
  const timelineItems: ChatTimelineItem[] = [
    ...messages.map((message): ChatTimelineItem => ({ type: "message", timestamp: Date.parse(message.createdAtIso || "") || 0, message })),
    ...plans.filter((plan) => plan.tasks.length > 0).map((plan): ChatTimelineItem => ({ type: "plan", timestamp: Date.parse(plan.created_at) || 0, plan })),
  ].sort((left, right) => left.timestamp - right.timestamp
    || (left.type === "message" && left.message.role === "user" ? -1 : left.type === "plan" ? 0 : 1)
      - (right.type === "message" && right.message.role === "user" ? -1 : right.type === "plan" ? 0 : 1));
  const linkedCreation = creations.find((creation) => creation.id === linkedCreationId);
  const linkedCreationInTimeline = messages.some((message) =>
    message.creationRefs?.some((ref) => ref.creation_id === linkedCreationId)
    || message.taskResults?.some((task) => task.creationId === linkedCreationId));

  return (
  <div className="flex h-full min-h-0 flex-col overflow-hidden">
    <Card className={`relative grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] overflow-hidden rounded-none border-0 shadow-none ${chatExpanded ? "fixed inset-3 z-[60] h-[calc(100vh-1.5rem)] w-[calc(100vw-1.5rem)] shadow-2xl" : ""}`}>
      <div className="flex min-h-0 min-w-0 flex-col">
        <div className="flex h-16 shrink-0 items-center gap-2 border-b px-3 sm:px-5 lg:h-[72px] lg:gap-[11px] lg:bg-card lg:px-8">
          <button type="button" onClick={openMobileNavigation} className="flex min-w-0 flex-1 items-center gap-2 rounded-xl p-1 text-left hover:bg-muted lg:pointer-events-none lg:flex-none" aria-label="Abrir navegación de la plataforma">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground lg:h-[38px] lg:w-[38px]">
              <Bot className="h-4 w-4 shrink-0 text-white" />
            </span>
            <span className="min-w-0">
              <span className="flex items-center gap-1 text-sm font-bold">Pulso <ChevronDown className="h-3.5 w-3.5 lg:hidden" /></span>
              <span className="flex items-center gap-1.5 whitespace-nowrap text-[11px] text-success lg:text-muted-foreground">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-success" />Conectado
                {/* <span className="hidden lg:inline">· Asistente ejecutivo</span> */}
                {briefingPending ? <span className="rounded-full bg-warning/15 px-2 py-0.5 text-[10px] font-semibold text-warning">{briefingPending} pendiente{briefingPending === 1 ? "" : "s"}</span> : null}
              </span>
            </span>
          </button>
          <span className="mx-2 hidden h-7 w-px shrink-0 bg-border lg:block" aria-hidden="true" />
          <span className="hidden min-w-0 shrink lg:block">
            <span className="block truncate text-xs font-semibold">{activeConversationTitle || "Pulso está listo"}</span>
            <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">{conversationId ? "Conversación en curso" : "Inicia una conversación cuando quieras"}</span>
          </span>
          <span className="hidden min-w-4 flex-1 lg:block" aria-hidden="true" />
          <Button type="button" variant="ghost" size="icon" className="lg:hidden" aria-label="Nueva conversación" onClick={startNewConversation}><Plus /></Button>
          {/* <Button type="button" variant="ghost" size="icon" className="shrink-0 lg:hidden" aria-label="Abrir conversaciones" onClick={openMobileNavigation}>
            <MessagesSquare />
          </Button> */}
          <Badge variant="secondary" className="ml-auto hidden sm:flex lg:ml-0">
            <ShieldCheck className="h-3 w-3 mr-1" />
            Confirmación humana
          </Badge>
          <Button type="button" variant="ghost" size="icon" className="hidden lg:inline-flex" aria-label="Cambiar tema" title="Cambiar tema" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
            {mounted ? (theme === "dark" ? <Sun /> : <Moon />) : <Sun className="opacity-0" />}
          </Button>
          <Button type="button" variant="ghost" size="icon" className="hidden lg:inline-flex" aria-label={chatExpanded ? "Restaurar tamaño del chat" : "Expandir chat"} title={chatExpanded ? "Restaurar tamaño" : "Expandir chat"} onClick={() => setChatExpanded((expanded) => !expanded)}>
            {chatExpanded ? <Minimize2 /> : <Expand />}
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-background p-4 scrollbar-thin sm:p-6 lg:assistant-timeline lg:p-8">
          <div className="mx-auto w-full space-y-5 lg:max-w-[760px] lg:space-y-6">
          {!conversationId && <MobileBriefing firstName={firstName} onChoose={(command) => { setInput(command); textareaRef.current?.focus(); }} onPending={handleBriefingPending} onPulse={handleBriefingPulse} />}
          {timelineItems.map((item, index) => {
          const dayLabel = timelineDayLabel(item.timestamp);
          const divider = (index === 0 || timelineDayLabel(timelineItems[index - 1].timestamp) !== dayLabel) ? (
            <div className="flex items-center gap-3" aria-hidden="true">
              <span className="h-px flex-1 bg-border/70 lg:hidden" />
              <span className="text-[10px] font-medium uppercase tracking-[.15em] text-muted-foreground">{dayLabel}</span>
              <span className="h-px flex-1 bg-border/70" />
            </div>
          ) : null;
          if (item.type === "plan") return <Fragment key={item.plan.id}>{divider}<ExecutionPlanCard plan={item.plan} /></Fragment>;
          const message = item.message;
          const creationRefs = message.creationRefs || [];
          const renderedCreationIds = new Set<string>();
          const artifactCreations: CreationRecord[] = [];
          const statusTasks: AssistantTaskResult[] = [];
          for (const task of message.taskResults || []) {
            const linkedId = task.creationId || creationRefs.find((ref) => ref.task_id === task.taskId)?.creation_id;
            const creation = linkedId ? creations.find((entry) => entry.id === linkedId) : undefined;
            if (creation && !renderedCreationIds.has(creation.id)) { renderedCreationIds.add(creation.id); artifactCreations.push(creation); continue; }
            if (task.analysis) { artifactCreations.push(taskAnalysisPreviewRecord(message.id, task, conversationId)); continue; }
            statusTasks.push(task);
          }
          for (const ref of creationRefs) {
            if (renderedCreationIds.has(ref.creation_id)) continue;
            const creation = creations.find((entry) => entry.id === ref.creation_id);
            if (creation) { renderedCreationIds.add(creation.id); artifactCreations.push(creation); }
          }
          const visibleContextRefs = (message.contextRefs || []).flatMap((ref) => {
            if (renderedCreationIds.has(ref.id)) return [];
            const creation = ref.type === "document" || ref.type === "document_analysis"
              ? creations.find((entry) => entry.id === ref.id)
              : undefined;
            if (creation) renderedCreationIds.add(creation.id);
            return [{ ref, creation }];
          });
          const renderCreationCard = (creation: CreationRecord) => <CreationCard
            key={creation.id}
            creation={creation}
            onRetry={creation.metadata?.temporary_preview ? undefined : retryCreation}
            onCancel={creation.metadata?.temporary_preview ? undefined : cancelCreation}
            onUseAsContext={creation.metadata?.temporary_preview ? undefined : (entry) => addContextTarget({ kind: "document", id: entry.id, title: entry.title || "Documento", caseId: entry.case_id, href: "" })}
            openOnMount={linkedCreationId === creation.id}
            onClose={() => setLinkedCreationId((current) => current === creation.id ? null : current)}
          />;
          return <Fragment key={message.id}>{divider}<motion.div initial={reducedMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }} className={`flex gap-3 ${message.role === "user" ? "justify-end" : ""}`}>{message.role === "assistant" &&
            <div className="h-8 w-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shrink-0">
              <Bot className="h-4 w-4" />
            </div>}
            <div className={`min-w-0 max-w-[min(650px,85%)] lg:max-w-[670px] ${message.role === "user" ? "items-end" : ""}`}>
              <div className={`mb-1.5 hidden items-center gap-2 text-[10px] text-muted-foreground lg:flex ${message.role === "user" ? "justify-end" : ""}`}>
                <span className="text-[11px] font-semibold text-foreground">{message.role === "user" ? "Tú" : "Pulso"}</span>
                <span>{message.createdAt}</span>
              </div>
              <div className={`rounded-xl px-4 py-3 text-sm leading-relaxed lg:px-[18px] lg:py-4 ${message.role === "user" ? "bg-primary text-primary-foreground lg:rounded-[15px_15px_4px_15px]" : "bg-muted/90 lg:rounded-[4px_15px_15px_15px] lg:border lg:border-border/70 lg:bg-card lg:shadow-sm"}`}>
                {message.content ? <MarkdownMessage content={message.id === "welcome" && briefingPulse ? `${message.content}\n\n${briefingPulse.narrative}` : message.content} className={message.role === "user" ? "!text-primary-foreground [&_*]:!text-primary-foreground" : undefined} /> : null}
                {message.id === "welcome" && briefingPulse?.chips.length ? <div className="mt-3 flex flex-wrap gap-1.5">
                  {briefingPulse.chips.map((chip) => <button key={chip.label} type="button" onClick={() => { setInput(chip.command); textareaRef.current?.focus(); }} className="rounded-full border bg-background/60 px-3 py-1.5 text-[11px] font-medium transition-colors hover:border-primary/50 hover:bg-primary/5 hover:text-primary">{chip.label}</button>)}
                </div> : null}
                {message.form ? (message.form.decision === "confirm"
                  ? <ConfirmationCard form={message.form} resolution={confirmationResolution(message.form, message.id)} onConfirm={() => submitAssistantForm(message.form!, message.id, {}, "confirm")} onReject={() => submitAssistantForm(message.form!, message.id, {}, "reject")} />
                  : <SelectionForm form={message.form} submitted={formResolutions.has(message.id)} onSubmit={(values) => submitAssistantForm(message.form!, message.id, values)} />) : null}
                {message.forms?.map((form, index) => {
                  const formId = `${message.id}:${index}`;
                  return form.decision === "confirm"
                    ? <ConfirmationCard key={formId} form={form} resolution={confirmationResolution(form, formId)} onConfirm={() => submitAssistantForm(form, formId, {}, "confirm")} onReject={() => submitAssistantForm(form, formId, {}, "reject")} />
                    : <SelectionForm key={formId} form={form} submitted={formResolutions.has(formId)} onSubmit={(values) => submitAssistantForm(form, formId, values)} />;
                })}
                {statusTasks.length ?
                <div className="mt-3 grid gap-2" aria-label="Resultados de la solicitud">
                  {statusTasks.map((task) => <TaskResultRow key={task.taskId} task={task} />)}
                </div> : null}
                {message.draft ? <EmailDraftCard draft={message.draft} conversationId={conversationId} /> : null}
                {message.attachments?.length ? <div className="mt-3 grid gap-2 sm:grid-cols-2" aria-label="Archivos del mensaje">
                  {message.attachments.map((attachment) => <div key={attachment.id} className="flex min-w-0 items-center gap-2 rounded-lg border border-white/15 bg-background/20 px-3 py-2 text-xs shadow-sm">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-background/30"><Paperclip className="h-3.5 w-3.5" /></span>
                    <span className="min-w-0"><span className="block truncate font-medium">{attachment.name}</span><span className="text-[10px] opacity-70">{attachment.size ? `${Math.ceil(attachment.size / 1024)} KB` : "Archivo adjunto"}</span></span>
                  </div>)}
                </div> : null}
                {message.role === "assistant" && artifactCreations.map(renderCreationCard)}
                {message.contextRefs?.length ? (message.role === "assistant" ? (
                  visibleContextRefs.length ? <div className="mt-2.5 grid gap-1.5" aria-label="Mencionado en esta respuesta">
                    {visibleContextRefs.map(({ ref, creation }) => creation ? renderCreationCard(creation) : <ContextRefCard
                      key={`${ref.type}:${ref.id}`}
                      contextRef={ref}
                      onUseAsContext={ATTACHABLE_REF_TYPES.has(ref.type) ? attachContextRef : undefined}
                      onOpen={openContextRef}
                    />)}
                  </div> : null
                ) : (
                  <div className="mt-2 grid gap-1.5" aria-label="Contexto adjunto">
                    <p className="text-[9px] font-medium uppercase tracking-[.14em] text-primary-foreground/60">Contexto adjunto</p>
                    {message.contextRefs.map((ref) => <ContextRefCard
                      key={`${ref.type}:${ref.id}`}
                      contextRef={ref}
                      tone="onAccent"
                      onOpen={openContextRef}
                    />)}
                  </div>
                )) : null}
              </div>
              <p className={`mt-1.5 text-[10px] text-muted-foreground lg:hidden ${message.role === "user" ? "text-right" : ""}`}>
                {message.createdAt}
              </p>
              {message.action?.requiresConfirmation && (() => {
                const resolved = resolvedActions.get(message.id);
                return <section className={`mt-3 overflow-hidden rounded-2xl border ${resolved === "confirmed" ? "border-success/40 bg-success/[0.08]" : resolved === "rejected" ? "border-border/70 bg-muted/40" : "border-warning/40 bg-warning/[0.08]"}`} aria-label="Confirmación requerida">
                  <div className="flex items-start gap-3 px-4 pt-4">
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] ${resolved === "confirmed" ? "bg-success/15 text-success" : resolved === "rejected" ? "bg-muted text-muted-foreground" : "bg-warning/15 text-warning"}`}>
                      <ShieldCheck className="h-[18px] w-[18px]" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="text-[13px] font-bold leading-tight">Confirmación requerida</p>
                        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${resolved === "confirmed" ? "border-success/30 bg-success/10 text-success" : resolved === "rejected" ? "border-border/70 bg-muted text-muted-foreground" : "border-warning/40 bg-warning/10 text-foreground"}`}>
                          {actionTypeLabel(message.action.intent.toLowerCase())}
                        </span>
                      </div>
                      <p className="mt-1 text-[11.5px] leading-[1.45] text-muted-foreground">
                        {actionDescription(message.action.label, message.action.intent)}{message.action.caseId ? " · Vinculada a un caso" : ""}
                      </p>
                    </div>
                  </div>
                  <div className="px-4 pb-4 pt-3">
                    {resolved ? (
                      <p className={`flex items-center gap-2 border-t pt-3 text-[12.5px] font-bold ${resolved === "confirmed" ? "border-success/25 text-success" : "border-border/60 text-muted-foreground"}`}>
                        {resolved === "confirmed" ? <><CheckCircle2 className="h-4 w-4" />Confirmada y en ejecución</> : <><XCircle className="h-4 w-4" />Rechazada, no se aplicó</>}
                      </p>
                    ) : (
                      <div className="flex gap-2">
                        <Button
                          className="h-10 flex-1 rounded-[10px] border-border bg-card text-xs font-bold normal-case tracking-normal hover:bg-destructive/10 hover:text-destructive"
                          variant="outline" onClick={() => { setResolvedActions((current) => new Map(current).set(message.id, "rejected")); setNotice("Acción rechazada. No se realizó ningún cambio."); }} disabled={confirming === message.id}
                        >
                          Rechazar
                        </Button>
                        <Button
                          className="h-10 flex-[1.6] rounded-[10px] text-xs font-bold normal-case tracking-normal"
                          onClick={() => confirmAction(message)} disabled={confirming === message.id}
                        >
                          {confirming === message.id ? <Loader2 className="animate-spin" /> : <Check />}
                          {confirming === message.id ? "Creando acción..." : "Confirmar"}
                        </Button>
                      </div>
                    )}
                    {!resolved && <p className="mt-2 text-[10.5px] leading-[1.4] text-muted-foreground">No se aplicará ningún cambio hasta que confirmes.</p>}
                  </div>
                </section>;
              })()}
          </div>
          {message.role === "user" &&
          <div className="h-8 w-8 rounded-full bg-primary/20 text-primary flex items-center justify-center shrink-0 overflow-hidden">
            {currentUser?.avatarUrl
              ? <img src={currentUser.avatarUrl} alt={currentUser.fullName} className="h-full w-full object-cover" />
              : <UserRound className="h-4 w-4" />}
          </div>}
        </motion.div></Fragment>;
        })}
      {linkedCreation && !linkedCreationInTimeline && <CreationCard
        creation={linkedCreation}
        onRetry={retryCreation}
        onCancel={cancelCreation}
        openOnMount
        onClose={() => setLinkedCreationId(null)}
      />}
      {refPreview && <CreationCard
        key={refPreview.id}
        creation={refPreview}
        openOnMount
        onClose={() => setRefPreview(null)}
      />}
      {notice && <div role="status" className={`mx-auto mb-3 flex w-full max-w-[650px] items-center gap-2 rounded-lg border px-3 py-2 text-xs ${noticeIsError(notice) ? "border-destructive/30 bg-destructive/10 text-destructive" : "border-success/30 bg-success/10 text-success"}`}>
        {noticeIsError(notice) ? <CircleAlert className="h-3.5 w-3.5 shrink-0" /> : <Check className="h-3.5 w-3.5 shrink-0" />}
        <span>
          {notice}
        </span>
      </div>}
      {sending && <div className="flex gap-3">
        <div className="h-8 w-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center">
          <Bot className="h-4 w-4" />
        </div>
        <div className="bg-muted/50 rounded-xl px-4 py-3 flex items-center gap-2 text-xs text-muted-foreground" role="status" aria-live="polite">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          {progress?.label || "Entendiendo tu solicitud..."}
        </div>
      </div>}
      {conversationStatus === "closed" && <div className="rounded-xl border border-border bg-muted/40 p-4">
        <p className="text-sm font-semibold">
          El chat se finalizó
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Envía un nuevo mensaje para reactivarlo.
        </p>
      </div>}
      {conversationStatus === "paused" &&
      <div className="rounded-xl border border-warning/40 bg-warning/10 p-4">
        <p className="text-sm font-semibold">
          Conversación pausada por inactividad
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          No hubo actividad durante el tiempo establecido. Puedes reanudarla o finalizarla.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant="outline" className="border-success/40 bg-success/10 text-success hover:bg-success/20 hover:text-success" onClick={() => void updateConversation("resume")} disabled={conversationUpdating !== null}>
            {conversationUpdating === "resume" ? <Loader2 className="animate-spin" /> : <MessageSquare />}
            {conversationUpdating === "resume" ? "Reanudando..." : "Reanudar conversación"}
          </Button>
          <Button size="sm" variant="destructive" onClick={() => void updateConversation("close")} disabled={conversationUpdating !== null}>
            {conversationUpdating === "close" ? <Loader2 className="animate-spin" /> : <X />}
            {conversationUpdating === "close" ? "Finalizando..." : "Finalizar conversación"}
          </Button>
        </div>
      </div>}
      <div ref={bottomRef} />
          </div>
    </div>
    <div className="relative shrink-0 border-t bg-background px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-8 lg:assistant-composer lg:border-0 lg:px-8 lg:pt-[15px] lg:pb-5">
      <div className="lg:relative lg:mx-auto lg:w-full lg:max-w-[760px]">
      <div className="mb-2.5 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:mb-3 lg:gap-1.5" aria-label="Comandos rápidos">
        {quickCommands.map((item) => <button key={item.label} type="button" className="inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-full border bg-card px-3.5 text-xs font-semibold transition-colors hover:border-primary hover:bg-primary/5 lg:h-8 lg:px-3 lg:text-[10px]" onClick={() => setInput(item.command)}>{item.icon && <Sparkles className="h-3 w-3 text-primary" />}{item.label}</button>)}
      </div>
      {contextTargets.length > 0 && <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Contexto adjunto">
        {contextTargets.map((target) => <ContextRefChip key={contextTargetKey(target)} target={target} onRemove={() => removeContextTarget(target)} />)}
      </div>}
      {!isDesktop && <Sheet open={contextPickerOpen} onOpenChange={setContextPickerOpen}>
        <SheetContent side="bottom" className="max-h-[80dvh] rounded-t-3xl px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2">
          <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-border" aria-hidden="true" />
          <SheetTitle>Adjuntar contexto</SheetTitle>
          <p className="mt-1 mb-3 text-xs text-muted-foreground">Elige un caso, seguimiento, aprobación o conversación.</p>
          <ContextPickerPanel groups={contextGroups} loading={contextLoading} selectedKeys={new Set(contextTargets.map((target) => contextTargetKey(target)))} onSelect={(target) => { addContextTarget(target); setContextPickerOpen(false); textareaRef.current?.focus(); }} />
        </SheetContent>
      </Sheet>}
      {isDesktop && contextPickerOpen && <>
        <button type="button" aria-label="Cerrar selector de contexto" className="fixed inset-0 z-40 cursor-default" onClick={() => setContextPickerOpen(false)} />
        <div className="absolute bottom-full left-0 z-50 mb-2 flex max-h-[min(520px,65vh)] w-[min(420px,95%)] flex-col rounded-[14px] border bg-popover p-3.5 shadow-xl" role="dialog" aria-label="Adjuntar contexto">
          <div className="mb-2 flex shrink-0 items-center justify-between">
            <p className="text-xs font-bold">Adjuntar contexto</p>
            <button type="button" aria-label="Cerrar selector de contexto" className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground" onClick={() => setContextPickerOpen(false)}><X className="h-3.5 w-3.5" /></button>
          </div>
          <ContextPickerPanel compact groups={contextGroups} loading={contextLoading} selectedKeys={new Set(contextTargets.map((target) => contextTargetKey(target)))} onSelect={(target) => { addContextTarget(target); setContextPickerOpen(false); textareaRef.current?.focus(); }} />
        </div>
      </>}
      {composerMenu && <ComposerMenu
        heading={composerMenu.mode === "mention"
          ? <>Mencionar{composerMenu.rawScope ? <> · <b className="text-foreground">@{composerMenu.rawScope}:</b></> : null}{composerMenu.query ? <> — <b className="text-foreground">“{composerMenu.query}”</b></> : null}<span className="ml-auto shrink-0 rounded-md border border-primary/30 bg-primary/[0.06] px-1.5 py-0.5 text-[9px] font-bold text-primary">{composerMenu.scope ? CONTEXT_TARGET_LABELS[composerMenu.scope] : "todos los tipos"}</span></>
          : <>Comandos{composerMenu.query ? <> — <b className="text-foreground">“/{composerMenu.query}”</b></> : null}<span className="ml-auto shrink-0 rounded-md border border-primary/30 bg-primary/[0.06] px-1.5 py-0.5 text-[9px] font-bold text-primary">/ al inicio</span></>}
        sections={composerMenu.mode === "mention" ? mentionSections : commandSections}
        activeIndex={Math.min(menuIndex, Math.max(flatMenuItems.length - 1, 0))}
        loading={composerMenu.mode === "mention" && searchPending}
        error={composerMenu.mode === "mention" && searchFailed}
        onSelect={selectMenuItem}
      />}
      {attachments.length > 0 && <div className="mb-3 rounded-xl border border-primary/25 bg-primary/[0.06] p-3 shadow-sm" aria-label="Archivos adjuntos">
        <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-foreground">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Paperclip className="h-3.5 w-3.5" /></span>
          <span>{attachments.length} {attachments.length === 1 ? "archivo listo" : "archivos listos"} para analizar</span>
          <span className="ml-auto text-[10px] font-normal text-muted-foreground">Se enviarán con tu mensaje</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {attachments.map((file, index) => 
          <button key={`${file.name}-${index}`} type="button" className="group flex min-w-0 items-center gap-2 rounded-lg border border-border/70 bg-background/80 px-2.5 py-2 text-left transition-colors hover:border-primary/50 hover:bg-background" onClick={() => setAttachments((current) => current.filter((_, itemIndex) => itemIndex !== index))}>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"><Paperclip className="h-3.5 w-3.5" /></span>
            <span className="min-w-0 flex-1"><span className="block truncate text-xs font-medium">{file.name}</span>
            <span className="text-[10px] text-muted-foreground">{Math.ceil(file.size / 1024)} KB · haz clic para quitar</span></span>
            <X className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-destructive" />
          </button>)}
        </div>
      </div>}
      <form onSubmit={sendMessage} className="flex items-end gap-[7px]">
        <button type="button" aria-label="Agregar al mensaje" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground lg:hidden" onClick={() => setAttachmentMenuOpen(true)}><Plus className="h-5 w-5" /></button>
        <div className="flex min-w-0 flex-1 items-center gap-[3px] rounded-[15px] border bg-muted/40 transition-colors focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/15 lg:bg-card lg:p-2 lg:shadow-[0_6px_24px_rgba(51,37,27,0.05)]">
          <button type="button" aria-label="Mencionar o adjuntar contexto" aria-expanded={contextPickerOpen || Boolean(composerMenu)} title="Escribe @ para mencionar o / para comandos" className={`hidden h-11 w-10 shrink-0 items-center justify-center rounded-l-[15px] transition-colors hover:bg-muted lg:flex lg:h-9 lg:w-9 lg:rounded-[9px] ${contextPickerOpen || contextTargets.length || composerMenu ? "text-primary" : "text-muted-foreground"}`} onClick={() => {
            setContextPickerOpen(false);
            const el = textareaRef.current;
            const pos = el?.selectionStart ?? input.length;
            const prefix = pos > 0 && !/\s$/.test(input.slice(0, pos)) ? " @" : "@";
            const next = input.slice(0, pos) + prefix + input.slice(pos);
            const caretPos = pos + prefix.length;
            setInput(next);
            requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(caretPos, caretPos); });
            refreshComposerMenu(next, caretPos);
          }}>
            <AtSign className="h-4 w-4" />
          </button>
          <label className="hidden h-11 w-10 shrink-0 cursor-pointer items-center justify-center text-muted-foreground transition-colors hover:bg-muted lg:flex lg:h-9 lg:w-9 lg:rounded-[9px]" aria-label="Adjuntar archivos">
            <Paperclip className="h-4 w-4" />
            <input type="file" multiple className="sr-only" accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.json,.xml,.png,.jpg,.jpeg,.webp" onChange={handleAttachments} />
          </label>
          <div className="relative min-w-0 flex-1">
          <div
            ref={highlightRef}
            aria-hidden
            className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words px-3 py-3 text-[15px] leading-[1.4] lg:px-2 lg:py-[9px] lg:text-[13px]"
          >
            {mentionHighlightSegments.map((segment, index) => segment.highlight
              ? <span key={index} className="rounded-[4px] bg-gray-500/20" style={{ WebkitTextStroke: "0.45px currentColor", boxShadow: "4px 0 0 0 rgb(107 114 128 / 0.2), -4px 0 0 0 rgb(107 114 128 / 0.2)" }}>{segment.text}</span>
              : <Fragment key={index}>{segment.text}</Fragment>)}
            {"​"}
          </div>
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => { setInput(e.target.value); refreshComposerMenu(e.target.value, e.target.selectionStart); }}
            onSelect={() => refreshComposerMenu()}
            onBlur={() => setComposerMenu(null)}
            onScroll={(e) => { if (highlightRef.current) highlightRef.current.scrollTop = e.currentTarget.scrollTop; }}
            onKeyDown={(e) => {
              if (composerMenu) {
                if (e.key === "ArrowDown") { e.preventDefault(); setMenuIndex((i) => Math.min(i + 1, flatMenuItems.length - 1)); return; }
                if (e.key === "ArrowUp") { e.preventDefault(); setMenuIndex((i) => Math.max(i - 1, 0)); return; }
                if ((e.key === "Enter" || e.key === "Tab") && flatMenuItems.length) { e.preventDefault(); selectMenuItem(menuIndex); return; }
                if (e.key === "Escape") { e.preventDefault(); setComposerMenu(null); return; }
              }
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            rows={1}
            aria-label="Escribe una instrucción"
            aria-activedescendant={composerMenu && flatMenuItems.length ? `composer-opt-${Math.min(menuIndex, flatMenuItems.length - 1)}` : undefined}
            placeholder={speechSupported ? "Escribe o @ menciona · / comandos" : "Escribe una instrucción… @ menciona · / comandos"}
            className="relative z-10 min-h-11 max-h-28 w-full min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-3 py-3 text-[15px] leading-[1.4] text-transparent caret-foreground outline-none placeholder:text-muted-foreground lg:min-h-9 lg:px-2 lg:py-[9px] lg:text-[13px]"
          />
          </div>
          {speechSupported && !input.trim() && !attachments.length && !contextTargets.length ? (
            <Button type="button" size="icon" className={`m-1 hidden h-9 w-9 shrink-0 rounded-[11px] lg:m-0 lg:inline-flex lg:rounded-[9px] ${listening ? "bg-destructive text-destructive-foreground animate-pulse hover:bg-destructive" : ""}`} aria-label={listening ? "Detener dictado" : "Dictar mensaje"} aria-pressed={listening} onClick={toggleDictation}>
              {listening ? <Square /> : <Mic />}
            </Button>
          ) : (
            <Button type="submit" size="icon" className="m-1 hidden h-9 w-9 shrink-0 rounded-[11px] lg:m-0 lg:inline-flex lg:h-10 lg:w-10 lg:rounded-[9px]" aria-label="Enviar mensaje" disabled={sending || (!input.trim() && !attachments.length && !contextTargets.length)}>
              <Send />
            </Button>
          )}
        </div>
        {speechSupported && !input.trim() && !attachments.length && !contextTargets.length ? (
          <Button type="button" size="icon" className={`h-11 w-11 rounded-[14px] shadow-[inset_0_-2px_0_rgba(0,0,0,0.15)] lg:hidden ${listening ? "bg-destructive text-destructive-foreground animate-pulse hover:bg-destructive" : ""}`} aria-label={listening ? "Detener dictado" : "Dictar mensaje"} aria-pressed={listening} onClick={toggleDictation}>
            {listening ? <Square /> : <Mic />}
          </Button>
        ) : (
          <Button type="submit" size="icon" className="h-11 w-11 rounded-[14px] shadow-[inset_0_-2px_0_rgba(0,0,0,0.15)] lg:hidden" aria-label="Enviar mensaje" disabled={sending || (!input.trim() && !attachments.length && !contextTargets.length)}>
            <Send />
          </Button>
        )}
      </form>
      <Sheet open={attachmentMenuOpen} onOpenChange={setAttachmentMenuOpen}>
        <SheetContent side="bottom" className="rounded-t-3xl px-4 pb-[max(1rem,env(safe-area-inset-bottom))] lg:hidden">
          <SheetTitle>Agregar al mensaje</SheetTitle>
          <div className="mt-4 grid gap-2">
            <button type="button" className="flex min-h-14 items-center gap-3 rounded-xl p-2 text-left hover:bg-muted" onClick={() => { setAttachmentMenuOpen(false); setContextPickerOpen(true); if (!contextGroups) void loadTargets(conversationId); }}>
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><AtSign className="h-5 w-5" /></span>
              <span><span className="block text-sm font-semibold">Adjuntar contexto</span><span className="text-xs text-muted-foreground">Casos, seguimientos, aprobaciones y chats</span></span>
            </button>
            <label className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl p-2 text-left hover:bg-muted">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><Paperclip className="h-5 w-5" /></span>
              <span><span className="block text-sm font-semibold">Archivo o fotografía</span><span className="text-xs text-muted-foreground">Selecciona documentos o imágenes para analizar</span></span>
              <input type="file" multiple className="sr-only" accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.json,.xml,.png,.jpg,.jpeg,.webp" onChange={(event) => { handleAttachments(event); setAttachmentMenuOpen(false); }} />
            </label>
            <label className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl p-2 text-left hover:bg-muted">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-success/10 text-success"><Camera className="h-5 w-5" /></span>
              <span><span className="block text-sm font-semibold">Foto o escaneo</span><span className="text-xs text-muted-foreground">Captura una guía, etiqueta o documento</span></span>
              <input type="file" className="sr-only" accept="image/*" capture="environment" onChange={(event) => { handleAttachments(event); setAttachmentMenuOpen(false); }} />
            </label>
            <button type="button" className="flex min-h-14 items-center gap-3 rounded-xl p-2 text-left hover:bg-muted" onClick={() => { setAttachmentMenuOpen(false); setContextPickerOpen(true); if (!contextGroups) void loadTargets(conversationId); }}>
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-warning/10 text-warning"><Clock3 className="h-5 w-5" /></span>
              <span><span className="block text-sm font-semibold">Seguimientos</span><span className="text-xs text-muted-foreground">Adjunta un seguimiento como contexto</span></span>
            </button>
          </div>
        </SheetContent>
      </Sheet>
      <p className="text-[10px] text-muted-foreground mt-2 flex items-center gap-1 lg:px-1 lg:text-[9px]">
        <ShieldCheck className="h-3 w-3" />
        Las acciones sensibles siempre requieren confirmación humana.
        <span className="ml-auto hidden lg:inline">Enter para enviar · Shift + Enter para nueva línea</span>
      </p>
      </div>
    </div>
  </div>
</Card>
</div>
);
}
