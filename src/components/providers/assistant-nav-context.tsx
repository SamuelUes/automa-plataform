"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useRealtimeTable } from "@/lib/supabase/realtime";
import { contextTargetKey, loadContextTargets, type ContextTarget, type ContextTargetGroups } from "@/lib/context-targets";
import { useCurrentUser } from "@/components/providers/current-user-context";
import { orgPath } from "@/lib/org-path";

export type ConversationSummary = { id: string; title: string | null; updated_at: string; status?: string | null };

type AssistantNavValue = {
  conversations: ConversationSummary[];
  refreshConversations: () => Promise<void>;
  openConversation: (id: string) => void;
  deleteConversation: (target: ConversationSummary) => Promise<void>;
  requestNewConversation: () => void;
  newConversationSignal: number;
  activeConversationId: string | null;
  contextTargets: ContextTarget[];
  addContextTarget: (target: ContextTarget) => void;
  removeContextTarget: (target: ContextTarget) => void;
  clearContextTargets: () => void;
  contextGroups: ContextTargetGroups | null;
  contextLoading: boolean;
  loadTargets: (conversationId?: string | null) => Promise<void>;
  requestComposerFocus: () => void;
  composerFocusSignal: number;
  notice: string | null;
  setNotice: (notice: string | null) => void;
};

const AssistantNavContext = createContext<AssistantNavValue | null>(null);

export function useAssistantNav(): AssistantNavValue {
  const value = useContext(AssistantNavContext);
  if (!value) throw new Error("useAssistantNav debe usarse dentro de AssistantNavProvider");
  return value;
}

export function AssistantNavProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const currentUser = useCurrentUser();
  const organizationId = currentUser?.organizationId || null;
  const organizationSlug = currentUser?.organizationSlug || null;
  const activeConversationId = pathname.match(/^\/[^/]+\/assistant\/([^/]+)$/)?.[1] || null;
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [newConversationSignal, setNewConversationSignal] = useState(0);
  const [composerFocusSignal, setComposerFocusSignal] = useState(0);
  const [contextTargets, setContextTargets] = useState<ContextTarget[]>([]);
  const [contextGroups, setContextGroups] = useState<ContextTargetGroups | null>(null);
  const [contextLoading, setContextLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const refreshConversations = useCallback(async () => {
    const client = createClient();
    const { data: { user } } = await client.auth.getUser();
    if (!user) {
      setConversations([]);
      return;
    }
    const { data, error } = await client.from("conversations").select("id,title,updated_at,status").eq("user_id", user.id).eq("organization_id", organizationId || "").eq("conversation_type", "assistant").eq("is_show", true).order("updated_at", { ascending: false }).limit(12);
    if (error) throw error;
    setConversations((data || []) as ConversationSummary[]);
  }, [organizationId]);

  useEffect(() => {
    void refreshConversations().catch(() => {});
  }, [refreshConversations]);
  const handleConversationsChange = useCallback(() => { void refreshConversations().catch(() => {}); }, [refreshConversations]);
  useRealtimeTable("conversations", handleConversationsChange);

  const openConversation = useCallback((id: string) => {
    router.push(organizationSlug ? `${orgPath(organizationSlug, "/assistant")}/${id}` : `/assistant/${id}`);
  }, [router, organizationSlug]);

  const deleteConversation = useCallback(async (target: ConversationSummary) => {
    const { data, error } = await (createClient() as any).from("conversations").update({ is_show: false }).eq("id", target.id).eq("is_show", true).select("id,is_show").maybeSingle();
    if (error || !data || data.is_show !== false) {
      setNotice("No se pudo borrar la conversación. Verifica que la migración esté aplicada.");
      return;
    }
    setConversations((current) => current.filter((conversation) => conversation.id !== target.id));
    if (activeConversationId === target.id) router.push(organizationSlug ? orgPath(organizationSlug, "/assistant") : "/assistant");
    setNotice("Conversación borrada.");
  }, [activeConversationId, router, organizationSlug]);

  const requestNewConversation = useCallback(() => {
    router.push(organizationSlug ? orgPath(organizationSlug, "/assistant") : "/assistant");
    setNewConversationSignal((current) => current + 1);
  }, [router, organizationSlug]);

  const addContextTarget = useCallback((target: ContextTarget) => {
    setContextTargets((current) => current.some((item) => contextTargetKey(item) === contextTargetKey(target)) ? current : [...current, target].slice(0, 4));
  }, []);

  const removeContextTarget = useCallback((target: ContextTarget) => {
    setContextTargets((current) => current.filter((item) => contextTargetKey(item) !== contextTargetKey(target)));
  }, []);

  const clearContextTargets = useCallback(() => setContextTargets([]), []);

  const loadTargets = useCallback(async (conversationId?: string | null) => {
    setContextLoading(true);
    try { setContextGroups(await loadContextTargets(conversationId ?? null, organizationId || "", organizationSlug || "")); }
    catch { /* Los accesos de contexto son opcionales; la lista queda vacía. */ }
    finally { setContextLoading(false); }
  }, [organizationId, organizationSlug]);

  const requestComposerFocus = useCallback(() => {
    setComposerFocusSignal((current) => current + 1);
  }, []);

  return (
    <AssistantNavContext.Provider value={{
      conversations,
      refreshConversations,
      openConversation,
      deleteConversation,
      requestNewConversation,
      newConversationSignal,
      activeConversationId,
      contextTargets,
      addContextTarget,
      removeContextTarget,
      clearContextTargets,
      contextGroups,
      contextLoading,
      loadTargets,
      requestComposerFocus,
      composerFocusSignal,
      notice,
      setNotice,
    }}>
      {children}
    </AssistantNavContext.Provider>
  );
}
