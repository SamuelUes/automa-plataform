import { createClient } from "@/lib/supabase/client";
import type { AssistantContextRef, AssistantMessage } from "@/lib/assistant-demo-data";

const MESSAGE_CACHE_TTL_MS = 72 * 60 * 60 * 1000;
const MESSAGE_CACHE_PREFIX = "assistant-messages:v1";

type MessageCache = { version: 1; savedAt: number; messages: AssistantMessage[] };

async function messageCacheKey(conversationId: string) {
  const { data: { user } } = await createClient().auth.getUser();
  return user ? `${MESSAGE_CACHE_PREFIX}:${user.id}:${conversationId}` : null;
}

export async function loadCachedConversationMessages(conversationId: string) {
  if (typeof window === "undefined") return null;
  const key = await messageCacheKey(conversationId);
  if (!key) return null;
  try {
    const cached = JSON.parse(window.localStorage.getItem(key) || "null") as MessageCache | null;
    if (!cached || cached.version !== 1 || Date.now() - cached.savedAt > MESSAGE_CACHE_TTL_MS || !Array.isArray(cached.messages)) {
      window.localStorage.removeItem(key);
      return null;
    }
    return cached.messages;
  } catch {
    window.localStorage.removeItem(key);
    return null;
  }
}

export async function saveCachedConversationMessages(conversationId: string, messages: AssistantMessage[]) {
  if (typeof window === "undefined") return;
  const key = await messageCacheKey(conversationId);
  if (!key) return;
  try {
    window.localStorage.setItem(key, JSON.stringify({ version: 1, savedAt: Date.now(), messages } satisfies MessageCache));
  } catch {
    // localStorage can be unavailable or full; Supabase remains the source of truth.
  }
}

export type CreationRecord = {
  id: string;
  organization_id: string;
  case_id: string | null;
  conversation_id: string | null;
  source_message_id: string | null;
  creation_type: "email_draft" | "document" | "pdf" | "spreadsheet" | "image";
  status: string;
  title: string | null;
  prompt: string | null;
  output_json: Record<string, unknown>;
  storage_path: string | null;
  mime_type: string | null;
  byte_size: number | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
};

export type ConversationMessage = {
  id: string;
  conversation_id: string;
  user_id: string | null;
  sender_type: "human" | "ai" | "system" | "workflow";
  role: "user" | "assistant" | "system" | "tool";
  channel: "dashboard" | "whatsapp" | "system" | null;
  content: string | null;
  content_json: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  created_at: string;
  request_id: string | null;
  plan_id?: string | null;
  task_id?: string | null;
};

function formatStructuredAnswer(answer: unknown): string | null {
  if (!answer || typeof answer !== "object") return null;
  const record = answer as Record<string, unknown>;
  const emails = Array.isArray(record.emails_with_drafts) ? record.emails_with_drafts as Array<Record<string, unknown>> : [];
  if (emails.length) {
    const lines = [`Encontré ${typeof record.total_emails === "number" ? record.total_emails : emails.length} correos${record.total_drafts ? ` y ${record.total_drafts} borradores` : ""}:`];
    emails.forEach((email, index) => {
      const sender = email.sender && typeof email.sender === "object" ? email.sender as Record<string, unknown> : {};
      lines.push(`\n${index + 1}. *${String(email.subject || "Sin asunto")}*`);
      lines.push(`   De: ${String(sender.name || sender.email || "Remitente desconocido")}`);
      if (email.body_preview || email.body_text) lines.push(`   ${String(email.body_preview || email.body_text).trim().slice(0, 500)}`);
      lines.push(`   ${email.has_draft ? "Tiene borrador disponible." : "Sin borrador."}`);
    });
    return lines.join("\n");
  }
  if (typeof record.summary === "string") return record.summary;
  if (typeof record.message === "string") return record.message;
  return null;
}

function normalizeAssistantText(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value.trim();
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").replace(/^`(?:json)?\s*/i, "").replace(/\s*`$/i, "").trim();
  if (!cleaned.startsWith("{")) return value;
  try {
    const candidate = cleaned.startsWith("{") ? cleaned : cleaned.slice(cleaned.indexOf("{"), cleaned.lastIndexOf("}") + 1);
    const parsed = JSON.parse(candidate) as Record<string, unknown>;
    if (parsed.type === "assistant_form_submission") {
      const labels = Array.isArray(parsed.selected_labels)
        ? parsed.selected_labels.filter((label): label is string => typeof label === "string" && label.trim().length > 0)
        : [];
      if (labels.length) return labels.join("\n");
      if (parsed.decision === "reject") return "Rechacé la acción.";
      return "Confirmé la acción.";
    }
    return formatStructuredAnswer(parsed.answer) || (typeof parsed.answer === "string" ? parsed.answer : typeof parsed.summary === "string" ? parsed.summary : value);
  } catch {
    return value;
  }
}

export function getMessageText(message: Pick<ConversationMessage, "content" | "content_json">) {
  if (message.content) return normalizeAssistantText(message.content);
  const json = message.content_json || {};
  const value = json.response || json.content || json.text;
  return normalizeAssistantText(value);
}

export function getAssistantForm(message: Pick<ConversationMessage, "content_json">) {
  const form = message.content_json?.ui;
  if (!form || typeof form !== "object" || (form as { type?: unknown }).type !== "selection_form") return undefined;
  return form as import("@/components/assistant/selection-form").AssistantSelectionForm;
}

export function getAssistantForms(message: Pick<ConversationMessage, "content_json">) {
  const forms = message.content_json?.uis || (Array.isArray(message.content_json?.ui) ? message.content_json?.ui : []);
  if (!Array.isArray(forms)) return [];
  return forms.filter((form): form is import("@/components/assistant/selection-form").AssistantSelectionForm => Boolean(form && typeof form === "object" && (form as { type?: unknown }).type === "selection_form"));
}

function formatTaskError(error: unknown) {
  if (typeof error === "string") return error.trim() || undefined;
  if (!error || typeof error !== "object" || Array.isArray(error)) return undefined;
  const details = error as Record<string, unknown>;
  const code = typeof details.code === "string" ? details.code.trim() : "";
  const message = typeof details.message === "string" ? details.message.trim() : "";
  const nodeName = typeof details.node_name === "string" ? details.node_name.trim() : "";
  const summary = [code, message].filter(Boolean).join(": ");
  return [summary || "La tarea falló.", nodeName ? `(${nodeName})` : ""].filter(Boolean).join(" ");
}

function extractTaskAnalysis(value: unknown, depth = 0): string | undefined {
  if (depth > 5 || !value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (typeof record.response === "string" && record.response.trim()) return record.response.trim().slice(0, 30000);
  for (const key of ["analyses", "source_analyses"]) {
    const analyses = record[key];
    if (!Array.isArray(analyses)) continue;
    const text = analyses.map((item) => item && typeof item === "object" && typeof (item as Record<string, unknown>).analysis === "string" ? ((item as Record<string, unknown>).analysis as string).trim() : "").filter(Boolean).join("\n\n");
    if (text) return text.slice(0, 30000);
  }
  for (const key of ["analysis", "result", "result_data"]) {
    const text = extractTaskAnalysis(record[key], depth + 1);
    if (text) return text;
  }
  return undefined;
}

export function getTaskResults(message: Pick<ConversationMessage, "content_json">) {
  const results = message.content_json?.task_results || (message.content_json?.orchestration && typeof message.content_json.orchestration === "object" ? (message.content_json.orchestration as Record<string, unknown>).task_results : []);
  if (!Array.isArray(results)) return [];
  return results.filter((result): result is Record<string, unknown> => Boolean(result && typeof result === "object" && !Array.isArray(result) && typeof (result as { task_id?: unknown }).task_id === "string" && typeof (result as { status?: unknown }).status === "string")).map((result) => {
    const actionType = typeof result.action_type === "string" ? result.action_type : undefined;
    const isAnalysis = actionType === "analyze_documents" || actionType === "document_analysis" || (result.task_id as string).includes("analyze");
    const status = result.status as string;
    return {
      taskId: result.task_id as string,
      label: typeof result.label === "string" ? result.label : undefined,
      status,
      actionType,
      creationId: extractCreationRef(result)?.creation_id,
      summary: typeof result.summary === "string" ? result.summary : typeof result.summary_es === "string" ? result.summary_es : undefined,
      analysis: isAnalysis && (status === "completed" || status === "success") ? extractTaskAnalysis(result.result) ?? extractTaskAnalysis(result.result_data) : undefined,
      error: formatTaskError(result.error) || formatTaskError(result.error_data),
    };
  });
}

function extractCreationRef(value: unknown, taskId?: string, depth = 0): { creation_id: string; task_id?: string } | undefined {
  if (depth > 5) return undefined;
  if (typeof value === "string") {
    try { return extractCreationRef(JSON.parse(value), taskId, depth + 1); } catch { return undefined; }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  if (typeof record.creation_id === "string") return { creation_id: record.creation_id, ...(taskId ? { task_id: taskId } : {}) };
  for (const key of ["result_data", "result", "output_data", "data"]) {
    const ref = extractCreationRef(record[key], taskId, depth + 1);
    if (ref) return ref;
  }
  return undefined;
}

export function getCreationRefs(message: Pick<ConversationMessage, "content_json">) {
  const directRefs = message.content_json?.creation_refs;
  const validDirectRefs = Array.isArray(directRefs)
    ? directRefs.filter((ref): ref is { creation_id: string; task_id?: string } => Boolean(ref && typeof ref === "object" && typeof (ref as { creation_id?: unknown }).creation_id === "string"))
    : [];
  if (validDirectRefs.length) return validDirectRefs;
  const orchestration = message.content_json?.orchestration;
  const results = message.content_json?.task_results || (orchestration && typeof orchestration === "object" ? (orchestration as Record<string, unknown>).task_results : []);
  if (!Array.isArray(results)) return [];
  const refs = results.map((task) => {
    if (!task || typeof task !== "object" || Array.isArray(task)) return undefined;
    const record = task as Record<string, unknown>;
    const taskId = typeof record.task_id === "string" ? record.task_id : undefined;
    for (const candidate of [record.result_data, record.result, record.output_data, record]) {
      const ref = extractCreationRef(candidate, taskId);
      if (ref) return ref;
    }
    return undefined;
  }).filter((ref): ref is { creation_id: string; task_id?: string } => Boolean(ref));
  return [...new Map(refs.map((ref) => [ref.creation_id, ref])).values()];
}

const contextRefHrefs: Record<string, (id: string) => string> = {
  case: (id) => `/cases/${id}`,
  follow_up: () => "/follow-ups",
  approval: () => "/approvals",
  conversation: (id) => `/assistant/${id}`,
  email: () => "/emails",
  document: () => "/assistant",
};

export function getContextRefs(message: Pick<ConversationMessage, "content_json" | "metadata">): AssistantContextRef[] {
  const candidates = [
    ...(Array.isArray(message.content_json?.context_refs) ? message.content_json.context_refs : []),
    ...(Array.isArray(message.metadata?.context_refs) ? message.metadata.context_refs : []),
  ];
  const refs: AssistantContextRef[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
    const record = candidate as Record<string, unknown>;
    const type = typeof record.type === "string" ? record.type : typeof record.kind === "string" ? record.kind : null;
    const id = typeof record.id === "string" ? record.id : null;
    if (!type || !id) continue;
    const key = `${type}:${id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push({
      type,
      id,
      label: typeof record.label === "string" ? record.label : typeof record.title === "string" ? record.title : undefined,
      detail: typeof record.detail === "string" ? record.detail : typeof record.source === "string" ? record.source : undefined,
      href: typeof record.href === "string" ? record.href : contextRefHrefs[type]?.(id),
      case_id: typeof record.case_id === "string" ? record.case_id : null,
    });
    if (refs.length >= 10) break;
  }
  return refs;
}

export function getAssistantDraft(message: Pick<ConversationMessage, "content_json">) {
  const candidate = message.content_json?.draft || message.content_json?.email_draft;
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return undefined;
  const draft = candidate as Record<string, unknown>;
  return {
    draftId: typeof draft.draft_id === "string" ? draft.draft_id : undefined,
    subject: typeof draft.subject === "string" ? draft.subject : undefined,
    recipients: Array.isArray(draft.recipients) ? draft.recipients.filter((item): item is string => typeof item === "string") : undefined,
    body: typeof draft.body === "string" ? draft.body : undefined,
    caseId: typeof draft.case_id === "string" ? draft.case_id : typeof draft.caseId === "string" ? draft.caseId : undefined,
    status: typeof draft.status === "string" ? draft.status : undefined,
  };
}

export async function loadConversationCreations(conversationId: string) {
  const { data, error } = await createClient()
    .from("creations")
    .select("id,organization_id,case_id,conversation_id,source_message_id,creation_type,status,title,prompt,output_json,storage_path,mime_type,byte_size,metadata,created_at,updated_at,completed_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data || []) as CreationRecord[];
}

export async function loadConversationMessages(conversationId: string) {
  const { data, error } = await createClient().from("messages").select("id,conversation_id,user_id,sender_type,role,channel,content,content_json,metadata,created_at,request_id").eq("conversation_id", conversationId).order("created_at", { ascending: true }).order("id", { ascending: true });
  if (error) throw error;
  return ((data || []) as ConversationMessage[]).sort((left, right) => {
    const leftRequest = left.request_id || left.metadata?.request_id;
    const rightRequest = right.request_id || right.metadata?.request_id;
    if (typeof leftRequest === "string" && leftRequest === rightRequest && left.sender_type !== right.sender_type) {
      return left.sender_type === "human" ? -1 : 1;
    }
    return left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id);
  });
}

export async function findCaseConversation(caseId: string): Promise<{ id: string; title: string | null; updated_at: string } | null> {
  const client = createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return null;
  const { data, error } = await client.from("conversations").select("id,title,updated_at").eq("case_id", caseId).eq("conversation_type", "case").eq("user_id", user.id).order("updated_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return data as { id: string; title: string | null; updated_at: string } | null;
}
