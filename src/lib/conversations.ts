import { createClient } from "@/lib/supabase/client";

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
};

export function getMessageText(message: Pick<ConversationMessage, "content" | "content_json">) {
  if (message.content) return message.content;
  const json = message.content_json || {};
  const value = json.response || json.content || json.text;
  return typeof value === "string" ? value : "";
}

export function getCreationRefs(message: Pick<ConversationMessage, "content_json">) {
  const refs = message.content_json?.creation_refs;
  return Array.isArray(refs)
    ? refs.filter((ref): ref is { creation_id: string } => Boolean(ref && typeof ref === "object" && typeof (ref as { creation_id?: unknown }).creation_id === "string"))
    : [];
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
  const { data, error } = await createClient().from("messages").select("id,conversation_id,user_id,sender_type,role,channel,content,content_json,metadata,created_at").eq("conversation_id", conversationId).order("created_at", { ascending: true }).order("id", { ascending: true });
  if (error) throw error;
  return (data || []) as ConversationMessage[];
}

export async function findCaseConversation(caseId: string): Promise<{ id: string; title: string | null; updated_at: string } | null> {
  const { data, error } = await createClient().from("conversations").select("id,title,updated_at").eq("case_id", caseId).eq("conversation_type", "case").order("updated_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return data as { id: string; title: string | null; updated_at: string } | null;
}
