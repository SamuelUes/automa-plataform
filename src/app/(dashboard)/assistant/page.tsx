"use client";

import { ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { createAction } from "@/lib/actions";
import { getAssistantDraft, getAssistantForm, getAssistantForms, getCreationRefs, getMessageText, getTaskResults, loadCachedConversationMessages, loadConversationCreations, loadConversationMessages, saveCachedConversationMessages, type ConversationMessage, type CreationRecord } from "@/lib/conversations";
import { useRealtimeTable } from "@/lib/supabase/realtime";
import { type AssistantAttachment, type AssistantMessage } from "@/lib/assistant-demo-data";
import { MarkdownMessage } from "@/components/format-message";
import { CreationCard } from "@/components/assistant/creation-card";
import { SelectionForm } from "@/components/assistant/selection-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Bot, Check, CheckCircle2, CircleAlert, CircleDashed, Clock3, Command, Expand, FileCheck2, FileText, Loader2, MessageSquare, Minimize2, Paperclip, PanelRight, Plus, Send, ShieldCheck, Sparkles, Trash2, UserRound, X } from "lucide-react";
import { useCurrentUser } from "@/components/providers/current-user-context";

const welcomeMessages: AssistantMessage[] = [{ id: "welcome", role: "assistant", content: "Hola!, Soy Pulso 👋.\n\nPuedo ayudarte a consultar la operación y preparar acciones. Las acciones sensibles siempre requieren tu confirmación.", createdAt: "ahora" }];
const quickCommands = ["¿Qué requiere mi atención?", "Muéstrame los seguimientos vencidos", "Resume los casos urgentes"];

type ConversationSummary = { id: string; title: string | null; updated_at: string };
type ProgressState = { status: string; label: string } | null;
type PlanState = { id: string; created_at: string; status: string; intent_kind: string; current_step: string | null; tasks: Array<{ task_id: string; workflow_code: string; action_type?: string; status: string }> };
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
  const planMeta = planStatusMeta(plan.status);
  const completedTasks = plan.tasks.filter((task) => ["completed", "success"].includes(task.status)).length;
  const PlanIcon = planMeta.Icon;
  return (
    <div className="mx-auto mb-4 w-full max-w-[650px] overflow-hidden rounded-2xl border border-border/80 bg-card shadow-sm" aria-label="Plan de ejecución">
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
        </div>
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-border/60"><div className={`h-full rounded-full transition-[width] duration-300 ${plan.status === "failed" ? "bg-red-500" : plan.status === "completed" ? "bg-emerald-500" : "bg-primary"}`} style={{ width: `${Math.round((completedTasks / plan.tasks.length) * 100)}%` }} /></div>
      </div>
      <div className="divide-y divide-border/60 px-4 sm:px-5">
        {plan.tasks.map((task, index) => {
          const taskMeta = taskStatusMeta(task.status);
          const TaskIcon = taskMeta.Icon;
          return <div key={task.task_id} className="flex items-center gap-3 py-3">
            <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border/70 bg-muted/20 ${taskMeta.tone}`}><TaskIcon className={`h-3.5 w-3.5 ${task.status === "running" ? "animate-spin" : ""}`} /></div>
            <div className="min-w-0 flex-1"><div className="flex items-center gap-2">
              <span className="truncate text-xs font-medium text-foreground">{taskLabel({ task_id: task.action_type || task.task_id, workflow_code: task.workflow_code })}</span>
              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[9px] font-medium tracking-wide text-muted-foreground">{task.workflow_code}</span>
            </div>
            <p className={`mt-0.5 text-[11px] ${taskMeta.tone}`}>{taskMeta.label}</p></div>
            <span className="hidden text-[10px] tabular-nums text-muted-foreground sm:block">Paso {index + 1}</span>
          </div>;
        })}
      </div>
    </div>
  );
}

function analysisPreviewRecord(messageId: string, taskId: string, conversationId: string | null, analysis: string): CreationRecord {
  const now = new Date().toISOString();
  const title = "Análisis del documento";
  return {
    id: `analysis-preview-${crypto.randomUUID()}`,
    organization_id: "",
    case_id: null,
    conversation_id: conversationId,
    source_message_id: messageId,
    creation_type: "document",
    status: "completed",
    title,
    prompt: null,
    output_json: { kind: "markdown", markdown: analysis, title, suggested_filename: "analisis-del-documento" },
    storage_path: null,
    mime_type: "text/markdown",
    byte_size: null,
    metadata: { temporary_preview: true, task_id: taskId },
    created_at: now,
    updated_at: now,
    completed_at: now,
  };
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
    draft: getAssistantDraft(message),
    attachments: Array.isArray(message.metadata?.document_attachments)
      ? message.metadata.document_attachments.filter((attachment): attachment is AssistantAttachment => Boolean(attachment && typeof attachment === "object" && typeof (attachment as { id?: unknown }).id === "string" && typeof (attachment as { name?: unknown }).name === "string"))
      : undefined,
  };
}

export default function AssistantPage() {
  const currentUser = useCurrentUser();
  const pathname = usePathname();
  const router = useRouter();
  const routeConversationId = pathname.match(/^\/assistant\/([^/]+)$/)?.[1] || null;
  const [messages, setMessages] = useState<AssistantMessage[]>(welcomeMessages);
  const [creations, setCreations] = useState<CreationRecord[]>([]);
  const [analysisPreview, setAnalysisPreview] = useState<CreationRecord | null>(null);
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<File[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [recentConversations, setRecentConversations] = useState<ConversationSummary[]>([]);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState<ProgressState>(null);
  const [plans, setPlans] = useState<PlanState[]>([]);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [submittedForms, setSubmittedForms] = useState<Set<string>>(() => new Set());
  const [conversationUpdating, setConversationUpdating] = useState<"resume" | "close" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [conversationStatus, setConversationStatus] = useState<"active" | "paused" | "closed">("active");
  const [conversationsOpen, setConversationsOpen] = useState(false);
  const [chatExpanded, setChatExpanded] = useState(false);
  const pendingMessagesRef = useRef(new Map<string, AssistantMessage>());
  const inFlightRequestsRef = useRef(0);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);
  useEffect(() => {
    if (conversationId && messages.length) void saveCachedConversationMessages(conversationId, messages);
  }, [conversationId, messages]);
  useEffect(() => {
    if (!conversationsOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setConversationsOpen(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [conversationsOpen]);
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
        ? await (createClient() as any).from("assistant_orchestration_tasks").select("plan_record_id,task_id,workflow_code,action_type,status,created_at").eq("conversation_id", targetConversationId).in("plan_record_id", planIds).order("created_at", { ascending: true })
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
          tasks: tasks.filter((task: unknown): task is { task_id: string; workflow_code: string; action_type?: string; status: string } => Boolean(task && typeof task === "object" && typeof (task as { task_id?: unknown }).task_id === "string" && typeof (task as { workflow_code?: unknown }).workflow_code === "string")).map((task: { task_id: string; workflow_code: string; action_type?: string; status: string }) => ({
            task_id: task.task_id,
            workflow_code: task.workflow_code,
            action_type: task.action_type,
            status: task.status || "planned",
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
  }, [conversationId]);
  useRealtimeTable("messages", () => { void refreshMessages(); }, conversationId ? { column: "conversation_id", value: conversationId } : undefined);
  useRealtimeTable("assistant_request_progress", () => { void refreshMessages(); }, conversationId ? { column: "conversation_id", value: conversationId } : undefined);
  useRealtimeTable("creations", () => { void refreshMessages(); }, conversationId ? { column: "conversation_id", value: conversationId } : undefined);
  useRealtimeTable("assistant_orchestration_plans", () => { void refreshMessages(); }, conversationId ? { column: "conversation_id", value: conversationId } : undefined);
  useRealtimeTable("assistant_orchestration_tasks", () => { void refreshMessages(); }, conversationId ? { column: "conversation_id", value: conversationId } : undefined);
  useEffect(() => {
    if (conversationId) void refreshMessages(conversationId);
  }, [conversationId, refreshMessages]);
  const loadConversation = useCallback(async (id: string) => {
    const cached = await loadCachedConversationMessages(id);
    if (cached?.length) setMessages(cached);
    const [stored, storedCreations] = await Promise.all([loadConversationMessages(id), loadConversationCreations(id)]);
    setCreations(storedCreations);
    setConversationId(id);
    setConversationsOpen(false);
    const { data: conversation } = await (createClient() as any).from("conversations").select("status,is_show").eq("id", id).eq("is_show", true).maybeSingle();
    if (!conversation) throw new Error("Conversación no disponible.");
    setConversationStatus(conversation?.status === "paused"
      || conversation?.status === "closed" ? conversation.status : "active");
    pendingMessagesRef.current.clear();
    const storedMessages = orderAssistantMessages(stored).map(toAssistantMessage);
    setMessages(storedMessages);
    await saveCachedConversationMessages(id, storedMessages);
  }, []);
  const loadRecentConversations = useCallback(async () => {
    const { data, error } = await createClient().from("conversations").select("id,title,updated_at").eq("conversation_type", "assistant").eq("is_show", true).order("updated_at", { ascending: false }).limit(12);
    if (error) throw error;
    setRecentConversations((data || []) as ConversationSummary[]);
  }, []);
  useEffect(() => {
    (async () => {
      try {
        await loadRecentConversations();
        if (routeConversationId) {
          await loadConversation(routeConversationId);
          return;
        }
        pendingMessagesRef.current.clear();
        setConversationId(null);
        setMessages(welcomeMessages);
        setCreations([]);
        setProgress(null);
        setPlans([]);
        setConversationStatus("active");
      } catch { setNotice("No se pudieron cargar tus conversaciones."); }
    })();
  }, [loadConversation, loadRecentConversations, routeConversationId]);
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
    const { data: profile } = await (client as any).from("users").select("organization_id").eq("id", user.id).single();
    if (!profile?.organization_id) throw new Error("Organización no disponible.");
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

  async function submitAssistantForm(form: NonNullable<AssistantMessage["form"]>, formId: string, values: Record<string, string>) {
    const selectedLabels = form.fields.flatMap((field) => {
      const option = field.options.find((candidate) => candidate.value === values[field.id]);
      return option ? [`${field.label}: ${option.label}`] : [];
    });
    const content = JSON.stringify({
      type: "assistant_form_submission",
      action: form.action.type,
      input_data: { ...(form.action.input_data || {}), ...values },
      selected_labels: selectedLabels,
      decision: form.decision || (form.action.requires_confirmation ? "confirm" : "select"),
      confirmed: (form.decision || (form.action.requires_confirmation ? "confirm" : "select")) === "confirm",
      rejected: form.decision === "reject",
      validated: form.decision === "validate",
      consult: form.decision === "consult",
      explicit_order: false,
      parent_request_id: typeof form.action.input_data?.request_id === "string" ? form.action.input_data.request_id : undefined,
      parent_plan_id: typeof form.action.input_data?.plan_id === "string" ? form.action.input_data.plan_id : undefined,
    });
    await sendAssistantContent(content);
    setSubmittedForms((current) => new Set(current).add(formId));
  }

  async function sendAssistantContent(content: string) {
    if (!content.trim()) return;
    setNotice(null);
    const optimisticMessage = { id: crypto.randomUUID(), role: "user" as const, content, createdAt: "ahora", createdAtIso: new Date().toISOString() };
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
    } catch (error) {
      pendingMessagesRef.current.delete(optimisticMessage.id);
      setMessages((current) => current.filter((message) => message.id !== optimisticMessage.id));
      setNotice(error instanceof Error && error.message ? error.message : "Error en la solicitud. No se pudo procesar la selección.");
    } finally { endAssistantRequest(); }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) { event.preventDefault();
    const content = input.trim();
    if (!content && !attachments.length) return;
    setInput("");
    const filesToUpload = attachments;
    setAttachments([]);
    setNotice(null);
    const optimisticMessage = { id: crypto.randomUUID(),
      role: "user" as const,
      content: `${content || "Analiza estos archivos"}${filesToUpload.length ? "" : ""}`,
      // content: `${content || "Analiza estos archivos"}${filesToUpload.length ? `\n\nArchivos: ${filesToUpload.map((file) => file.name).join(", ")}` : ""}`,
      createdAt: "ahora",
      createdAtIso: new Date().toISOString(),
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
      const { data, error } = await createClient().functions.invoke("assistant", { body: { content: content || "Analiza estos archivos", conversation_id: conversationId, analysis_ids: analysisIds, analysis_files: analysisFiles } });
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
        content: "Error en el flujo o la solicitud. No pude conectar con el Command Center. Inténtalo de nuevo en unos segundos.",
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
          title: creation.title || "Artifact",
          instructions: creation.prompt || "Regenera el artifact con el mismo contenido y contexto.",
          context_snapshot: creation.output_json,
        },
      });
      setNotice("La solicitud se reintentó.");
      await refreshMessages();
    } catch { setNotice("No se pudo reintentar la creación."); }
  }

  async function hideConversation(id: string) {
    const { data, error } = await (createClient() as any).from("conversations").update({ is_show: false }).eq("id", id).eq("is_show", true).select("id,is_show").maybeSingle();
    if (error || !data || data.is_show !== false) {
      setNotice("No se pudo borrar la conversación. Verifica que la migración esté aplicada.");
      return;
    }
    setRecentConversations((current) => current.filter((conversation) => conversation.id !== id));
    if (conversationId === id) {
      router.push("/assistant");
      pendingMessagesRef.current.clear();
      setConversationId(null);
      setPlans([]);
      setMessages(welcomeMessages);
      setConversationStatus("active");
    }
    setNotice("Conversación borrada.");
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

  const timelineItems: ChatTimelineItem[] = [
    ...messages.map((message): ChatTimelineItem => ({ type: "message", timestamp: Date.parse(message.createdAtIso || "") || 0, message })),
    ...plans.filter((plan) => plan.tasks.length > 0).map((plan): ChatTimelineItem => ({ type: "plan", timestamp: Date.parse(plan.created_at) || 0, plan })),
  ].sort((left, right) => left.timestamp - right.timestamp
    || (left.type === "message" && left.message.role === "user" ? -1 : left.type === "plan" ? 0 : 1)
      - (right.type === "message" && right.message.role === "user" ? -1 : right.type === "plan" ? 0 : 1));

  return (
  <div className="h-[calc(100vh-9.5rem)] min-h-155 flex flex-col">
    <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between mb-6">
      <div>
        <p className="font-mono text-[11px] uppercase tracking-[.18em] text-muted-foreground mb-3">
          Command Center / AI
        </p>
        <h1 className="text-3xl font-semibold tracking-[-.04em]">
          Chat AI
        </h1>
        <p className="text-muted-foreground mt-1.5">
          Tu contexto operativo, disponible para conversar y actuar.
        </p>
      </div>
      <Button variant="outline" onClick={() => { router.push("/assistant"); pendingMessagesRef.current.clear(); setMessages(welcomeMessages); setConversationId(null); setPlans([]); setConversationStatus("active"); setNotice(null); setConversationsOpen(false); }}>
        <Plus />Nueva conversación
      </Button>
    </div>
    <Card className={`relative flex-1 min-h-0 overflow-visible grid grid-rows-[minmax(0,1fr)] md:grid-cols-[1fr_240px] lg:grid-cols-[1fr_280px] ${chatExpanded ? "fixed inset-3 z-[60] h-[calc(100vh-1.5rem)] w-[calc(100vw-1.5rem)] shadow-2xl" : ""}`}>
      <div className="flex min-h-0 min-w-0 flex-col">
        <div className="h-14 px-4 sm:px-5 border-b flex items-center gap-3">
          <Button type="button" variant="ghost" size="icon" className="order-last shrink-0 md:hidden" aria-label="Abrir conversaciones" style={{ position: 'absolute', right: '1rem' }} onClick={() => setConversationsOpen(true)}>
            <PanelRight />
          </Button>
          <div className="h-7 w-7 rounded-md bg-primary text-primary-foreground flex items-center justify-center">
            <Command className="h-3.5 w-3.5" />
          </div>
          <div>
            <p className="text-xs font-semibold">
              Asistente ejecutivo
            </p>
            <p className="text-[10px] text-success flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-success" />
              Contexto conectado
            </p>
          </div>
          <Badge variant="secondary" className="ml-auto hidden sm:flex">
            <ShieldCheck className="h-3 w-3 mr-1" />
            Human-in-the-loop
          </Badge>
          <Button type="button" variant="ghost" size="icon" className="inline-flex" aria-label={chatExpanded ? "Restaurar tamaño del chat" : "Expandir chat"} title={chatExpanded ? "Restaurar tamaño" : "Expandir chat"} onClick={() => setChatExpanded((expanded) => !expanded)}>
            {chatExpanded ? <Minimize2 /> : <Expand />}
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 space-y-6 scrollbar-thin">{timelineItems.map((item) => {
          if (item.type === "plan") return <ExecutionPlanCard key={item.plan.id} plan={item.plan} />;
          const message = item.message;
          return <div key={message.id} className={`flex gap-3 ${message.role === "user" ? "justify-end" : ""}`}>{message.role === "assistant" &&
            <div className="h-8 w-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shrink-0">
              <Bot className="h-4 w-4" />
            </div>}
            <div className={`max-w-[min(650px,85%)] ${message.role === "user" ? "items-end" : ""}`}>
              <div className={`rounded-xl px-4 py-3 text-sm leading-relaxed ${message.role === "user" ? "bg-[#106353] text-primary-foreground" : "bg-muted/50"}`}>
                {message.content ? <MarkdownMessage content={message.content} className={message.role === "user" ? "!text-primary-foreground [&_*]:!text-primary-foreground" : undefined} /> : null}
                {message.form ? <SelectionForm form={message.form} submitted={submittedForms.has(message.id)} onSubmit={(values) => submitAssistantForm(message.form!, message.id, values)} /> : null}
                {message.forms?.map((form, index) => <SelectionForm key={`${message.id}-form-${index}`} form={form} submitted={submittedForms.has(`${message.id}:${index}`)} onSubmit={(values) => submitAssistantForm(form, `${message.id}:${index}`, values)} />)}
                {message.taskResults?.length ? <div className="mt-3 grid gap-2" aria-label="Resultados de la solicitud">
                  {message.taskResults.map((task) => <div key={task.taskId} className="rounded-lg border bg-background/50 px-3 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2"><span className="font-medium">{task.label || task.taskId}</span><span className="text-[10px] uppercase text-muted-foreground">{task.status}</span></div>
                    {task.summary ? <p className="mt-1 text-muted-foreground">{task.summary}</p> : null}
                    {task.analysis ? <details open className="mt-2 rounded-md border bg-muted/20 p-2">
                      <summary className="cursor-pointer font-medium text-primary">
                        Análisis completo
                      </summary>
                      <div className="mt-2 flex justify-end">
                        <Button type="button" size="sm" variant="outline" onClick={() => setAnalysisPreview(analysisPreviewRecord(message.id, task.taskId, conversationId, task.analysis!))}>
                          <FileText />
                          Abrir
                        </Button>
                      </div>
                      <div className="mt-2 max-h-[60vh] overflow-auto">
                        <MarkdownMessage content={task.analysis} />
                      </div>
                    </details> : null}
                    {analysisPreview?.source_message_id === message.id && analysisPreview.metadata.task_id === task.taskId ? <CreationCard key={analysisPreview.id} creation={analysisPreview} openOnMount /> : null}
                    {task.error ? <p className="mt-1 text-destructive">{task.error}</p> : null}
                  </div>)}
                </div> : null}
                {message.draft ? <div className="mt-3 rounded-lg border bg-background/70 p-3 text-xs" aria-label="Borrador de correo">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">
                      Borrador para validar
                    </span>
                    <Badge variant="secondary">{message.draft.status || "pending_review"}</Badge>
                  </div>
                  {message.draft.subject ? 
                    <p className="mt-2 font-medium">{message.draft.subject}</p> : null}
                  {message.draft.recipients?.length ? 
                    <p className="mt-1 text-muted-foreground">Para: {message.draft.recipients.join(", ")}</p> : null}
                  {message.draft.body ? 
                    <pre className="mt-2 whitespace-pre-wrap font-sans leading-relaxed text-foreground">{message.draft.body}</pre> : null}
                </div> : null}
                {message.attachments?.length ? <div className="mt-3 grid gap-2 sm:grid-cols-2" aria-label="Archivos del mensaje">
                  {message.attachments.map((attachment) => <div key={attachment.id} className="flex min-w-0 items-center gap-2 rounded-lg border border-white/15 bg-background/20 px-3 py-2 text-xs shadow-sm">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-background/30"><Paperclip className="h-3.5 w-3.5" /></span>
                    <span className="min-w-0"><span className="block truncate font-medium">{attachment.name}</span><span className="text-[10px] opacity-70">{attachment.size ? `${Math.ceil(attachment.size / 1024)} KB` : "Archivo adjunto"}</span></span>
                  </div>)}
                </div> : null}
                {message.role === "assistant" && message.creationRefs?.map((ref) => {
                  const creation = creations.find((item) => item.id === ref.creation_id);
                  return creation ? <CreationCard key={creation.id} creation={creation} onRetry={retryCreation} onCancel={cancelCreation} /> : null;
                })}
              </div>
              <p className={`mt-1.5 text-[10px] text-muted-foreground ${message.role === "user" ? "text-right" : ""}`}>
                {message.createdAt}
              </p>
              {message.action?.requiresConfirmation && <div className="mt-3 rounded-lg border border-warning/40 bg-warning/8 p-3"><div className="flex items-start gap-2">
                <FileCheck2 className="h-4 w-4 text-warning mt-0.5 shrink-0" />
                <div className="flex-1">
                  <p className="text-xs font-semibold">
                    Confirmación requerida
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-1">
                    {message.action.label}
                  </p>
                  <div className="flex gap-2 mt-3">
                    <Button size="sm" onClick={() => confirmAction(message)} disabled={confirming === message.id}>
                      <Check />
                      {confirming === message.id ? "Creando acción..." : "Confirmar acción"}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setNotice("Acción cancelada. No se realizó ningún cambio.")}>
                      <X />
                      Cancelar
                    </Button>
                  </div>
                </div>
              </div>
            </div>}
          </div>
          {message.role === "user" &&
          <div className="h-8 w-8 rounded-full bg-[#d7e7e2] text-[#28584e] flex items-center justify-center shrink-0 overflow-hidden">
            {currentUser?.avatarUrl
              ? <img src={currentUser.avatarUrl} alt={currentUser.fullName} className="h-full w-full object-cover" />
              : <UserRound className="h-4 w-4" />}
          </div>}
        </div>;
        })}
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
    <div className="shrink-0 border-t p-4 sm:px-8">
      <div className="mb-3 flex gap-2 overflow-x-auto pb-1">
        {quickCommands.map((command) => <Button key={command} type="button" variant="outline" size="sm" className="shrink-0" onClick={() => setInput(command)}>{command}</Button>)}
      </div>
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
            <span className="min-w-0 flex-1"><span className="block truncate text-xs font-medium">{file.name}</span><span className="text-[10px] text-muted-foreground">{Math.ceil(file.size / 1024)} KB · haz clic para quitar</span></span>
            <X className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-destructive" />
          </button>)}
        </div>
      </div>}
      <form onSubmit={sendMessage} className="flex items-end gap-2">
        <label className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border hover:bg-muted" aria-label="Adjuntar archivos">
          <Paperclip className="h-4 w-4" />
          <input type="file" multiple className="sr-only" accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.json,.xml,.png,.jpg,.jpeg,.webp" onChange={handleAttachments} />
        </label>
        <textarea
          ref={textareaRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
          rows={1}
          aria-label="Escribe una instrucción"
          placeholder="Escribe una instrucción..."
          className="min-h-10 max-h-28 flex-1 resize-none overflow-y-auto rounded-lg border bg-background px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring"
        />
        <Button type="submit" size="icon" aria-label="Enviar mensaje" disabled={sending || (!input.trim() && !attachments.length)}>
          <Send />
        </Button>
      </form>
      <p className="text-[10px] text-muted-foreground mt-2 flex items-center gap-1">
        <ShieldCheck className="h-3 w-3" />
        Las acciones sensibles siempre requieren confirmación humana.
      </p>
    </div>
  </div>
  {conversationsOpen && <button type="button" aria-label="Cerrar conversaciones" className="fixed inset-0 z-40 bg-foreground/20 backdrop-blur-[1px] md:hidden" onClick={() => setConversationsOpen(false)} />}
  <aside className={`fixed inset-y-0 right-0 z-50 flex w-[min(88vw,360px)] flex-col border-l bg-background p-4 shadow-xl transition-transform duration-200 ease-out md:static md:z-auto md:w-auto md:translate-x-0 md:border-l md:bg-muted/15 md:p-4 md:shadow-none ${conversationsOpen ? "translate-x-0 pointer-events-auto" : "translate-x-full pointer-events-none md:translate-x-0 md:pointer-events-auto"}`}>
    <div className="mb-3 flex items-center justify-between">
      <p className="text-[10px] uppercase tracking-[.15em] text-muted-foreground">Chats recientes</p>
      <div className="flex items-center gap-1">
        <span className="text-[10px] text-muted-foreground">{recentConversations.length}</span>
        <Button type="button" variant="ghost" size="icon" className="-mr-2 md:hidden" aria-label="Cerrar conversaciones" onClick={() => setConversationsOpen(false)}>
          <X />
        </Button>
      </div>
    </div>
    <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto scrollbar-thin">
      <section>
        <div className="space-y-1.5">
          {recentConversations.length ? recentConversations.map((conversation) => (
            <div key={conversation.id} className={`group flex items-center gap-1 rounded-lg border px-2 py-1.5 transition-colors hover:bg-muted/50 ${conversation.id === conversationId ? "border-primary/40 bg-primary/5" : "border-transparent bg-background/70"}`}>
              <button type="button" onClick={() => { router.push(`/assistant/${conversation.id}`); void loadConversation(conversation.id); }} className="min-w-0 flex-1 px-1 text-left">
                <p className="truncate text-xs font-medium">{conversation.title || "Conversación sin título"}</p>
                <p className="mt-1 text-[10px] text-muted-foreground">{new Date(conversation.updated_at).toLocaleDateString("es-ES", { day: "numeric", month: "short" })}</p>
              </button>
              <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-muted-foreground opacity-60 hover:text-destructive group-hover:opacity-100" aria-label="Borrar conversación" onClick={() => void hideConversation(conversation.id)}>
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          )) : <p className="rounded-lg border border-dashed p-3 text-[11px] text-muted-foreground">Tus conversaciones aparecerán aquí.</p>}
        </div>
      </section>
      <section>
        <p className="mb-3 text-[10px] uppercase tracking-[.15em] text-muted-foreground">Accesos rápidos</p>
        <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-1">
          {[
            ["Casos", "/cases", MessageSquare],
            ["Aprobaciones", "/approvals", FileCheck2],
            ["Seguimientos", "/follow-ups", Clock3],
            ["Automatizaciones", "/automations", Sparkles]
          ].map(([label, href, Icon]) => (
            <Link key={label as string} href={href as string} className="flex min-h-11 items-center gap-2 rounded-lg border bg-background p-3 transition-colors hover:bg-muted/40">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-muted"><Icon className="h-3.5 w-3.5 text-muted-foreground" /></span>
              <span className="text-xs font-medium">{label as string}</span>
              <span className="ml-auto text-[10px] text-muted-foreground">Abrir</span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  </aside>
</Card>
</div>
);
}
