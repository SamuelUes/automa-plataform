"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { RealtimePostgresChangesPayload } from "@supabase/supabase-js";
import { demoEmails, type DemoEmail, type EmailDraftSummary } from "@/lib/email-demo-data";
import { formatRelativeTime } from "@/lib/utils";
import { createAction, getOperationError } from "@/lib/actions";
import { setEmailCaseLinks } from "@/lib/email-case-links";
import { isDemoId } from "@/components/dashboard/action-feedback";
import { EmailComposeForm, type EmailComposeValues } from "@/components/dashboard/email-compose-form";
import { OperationDialog, OperationDialogContent, OperationDialogDescription, OperationDialogFooter, OperationDialogHeader, OperationDialogTitle } from "@/components/dashboard/operation-dialog";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/states";
import { PriorityBadge } from "@/components/cases/status-badge";
import { ActionCenter } from "@/components/dashboard/action-center";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useRealtimeTable } from "@/lib/supabase/realtime";
import { Loader2, Archive, ArrowDownLeft, ArrowUpRight, ArrowUpDown, BriefcaseBusiness, ChevronLeft, Code2, FileCheck2, Inbox, Mail, MoreHorizontal, Paperclip, RefreshCw, Reply, RotateCcw, Search, Send, Sparkles, Star } from "lucide-react";

const demoMode = process.env.NEXT_PUBLIC_DEMO_MODE === "true";
type LinkableCase = { id: string; case_number: number; title: string };
type MailboxOption = {
  id: string;
  owner_type: "personal" | "department";
  provider: string;
  provider_account_email: string | null;
  user_id: string | null;
  department_id: string | null;
  status: string;
};

function parseJsonValue<T>(value: unknown, fallback: T): T {
  if (typeof value === "object" && value !== null) return value as T;
  if (typeof value !== "string") return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function sanitizeEmailHtml(html: string) {
  if (typeof DOMParser === "undefined") return "";
  const document = new DOMParser().parseFromString(html, "text/html");
  document.querySelectorAll("script, iframe, object, embed, form, meta, link, style").forEach((element) => element.remove());
  document.querySelectorAll("*").forEach((element) => {
    Array.from(element.attributes).forEach((attribute) => {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim();
      if (name.startsWith("on") || ((name === "href" || name === "src") && /^(javascript|data):/i.test(value))) {
        element.removeAttribute(attribute.name);
      }
    });
  });
  return document.body.innerHTML;
}

function formatEmailBody(body: string) {
  return body
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");

  // if (!bodyHtml || body.includes("\n")) return decodeEntities(body);

  // const document = new DOMParser().parseFromString(bodyHtml, "text/html");
  // const blockTags = new Set(["ADDRESS", "ARTICLE", "DIV", "LI", "P", "SECTION", "TD", "TR"]);
  // const lines: string[] = [];

  // function visit(node: Node) {
  //   if (node.nodeType === Node.TEXT_NODE) {
  //     lines.push(node.textContent || "");
  //     return;
  //   }
  //   if (!(node instanceof Element)) return;
  //   if (node.tagName === "BR") lines.push("\n");
  //   if (node.tagName === "LI") lines.push("\n- ");
  //   for (const child of Array.from(node.childNodes)) visit(child);
  //   if (blockTags.has(node.tagName)) lines.push("\n");
  // }

  // visit(document.body);
  // return lines.join("")
  //   .replace(/[ \t]+/g, " ")
  //   .replace(/\n[ \t]+/g, "\n")
  //   .replace(/\n{3,}/g, "\n\n")
  //   .trim();
}

export default function EmailsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const emailIdFromUrl = searchParams.get("emailId");
  const [emails, setEmails] = useState<DemoEmail[]>(demoMode ? demoEmails : []);
  const [emailDrafts, setEmailDrafts] = useState<Record<string, EmailDraftSummary>>({});
  const [selectedId, setSelectedId] = useState(emailIdFromUrl || (demoMode ? demoEmails[0].id : ""));
  const [mobilePanel, setMobilePanel] = useState<"inbox" | "detail">("inbox");
  const [filter, setFilter] = useState("all");
  const [directionFilter, setDirectionFilter] = useState<"all" | "inbound" | "outbound">("all");
  const [search, setSearch] = useState("");
  const [composeOpen, setComposeOpen] = useState(false);
  const [actionCenterOpen, setActionCenterOpen] = useState(false);
  const [linkCaseOpen, setLinkCaseOpen] = useState(false);
  const [linkCaseSaving, setLinkCaseSaving] = useState(false);
  const [availableCases, setAvailableCases] = useState<LinkableCase[]>([]);
  const [composeMode, setComposeMode] = useState<"new" | "reply" | "forward">("new");
  const [sending, setSending] = useState(false);
  const [preparingEmail, setPreparingEmail] = useState(false);
  const [creatingDraft, setCreatingDraft] = useState(false);
  const [discardingDraft, setDiscardingDraft] = useState(false);
  const [usingDraft, setUsingDraft] = useState(false);
  const [draftOpen, setDraftOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [showRawBody, setShowRawBody] = useState(false);
  const [mailboxes, setMailboxes] = useState<MailboxOption[]>([]);
  const [mailboxScope, setMailboxScope] = useState<"mine" | "department" | "all">("mine");
  const [fromConnectionId, setFromConnectionId] = useState("");
  const [canSeeAll, setCanSeeAll] = useState(false);
  const [myDepartmentId, setMyDepartmentId] = useState<string | null>(null);
  const [myUserId, setMyUserId] = useState("");
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeOpen, setAnalyzeOpen] = useState(false);
  const [analyzeScope, setAnalyzeScope] = useState<"mine" | "department" | "all">("mine");
  const [analyzeMode, setAnalyzeMode] = useState<"count" | "hours">("count");
  const [analyzeCount, setAnalyzeCount] = useState(10);
  const [analyzeHours, setAnalyzeHours] = useState(24);
  const [creatingCase, setCreatingCase] = useState(false);
  const waitingForSyncRef = useRef(false);
  const previousIdsRef = useRef<Set<string>>(new Set());
  const syncTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadMailboxes = useCallback(async () => {
    const client = createClient() as any;
    const { data: { user } } = await client.auth.getUser();
    if (!user) return;
    const [{ data: profile }, { data: connections, error: connectionsError }, { data: departmentRows, error: departmentsError }] = await Promise.all([
      client.from("users").select("role,department_id").eq("id", user.id).maybeSingle(),
      client.from("email_connections").select("id,owner_type,provider,provider_account_email,user_id,department_id,status").order("created_at", { ascending: true }),
      client.from("departments").select("id,name").order("name"),
    ]);
    if (connectionsError) throw connectionsError;
    if (departmentsError) throw departmentsError;
    setDepartments((departmentRows || []) as Array<{ id: string; name: string }>);
    const role = String(profile?.role || "viewer");
    const isPrivileged = ["owner", "admin"].includes(role);
    setCanSeeAll(isPrivileged);
    setMyDepartmentId(profile?.department_id || null);
    setMyUserId(user.id);
    const rows = (connections || []) as MailboxOption[];
    setMailboxes(rows.filter((mailbox) =>
      mailbox.owner_type === "personal"
        ? mailbox.user_id === user.id || isPrivileged
        : mailbox.department_id === profile?.department_id || isPrivileged
    ));
    const personal = (rows as MailboxOption[]).find((mailbox) => mailbox.owner_type === "personal" && mailbox.user_id === user.id && mailbox.status === "active");
    setFromConnectionId((current) => current || personal?.id || "");
  }, []);

  const loadEmails = useCallback(async (): Promise<DemoEmail[]> => {
    const client = createClient() as any;
    const { data, error } = await client
      .from("emails")
      .select("id,subject,body_text,body_html,direction,evaluation,sender,received_at,case_id,email_connection_id,department_id,metadata")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw error;
    if (!data?.length) {
      setEmails([]);
      setEmailDrafts({});
      return [];
    }

    const { data: drafts, error: draftsError } = await client
      .from("email_drafts")
      .select("id,email_id,subject,body,status,created_at")
      .in("email_id", data.map((email: { id: string }) => email.id))
      .in("status", ["draft", "pending_review", "approved"])
      .order("created_at", { ascending: false });
    if (draftsError) throw draftsError;

    const latestDrafts = (drafts || []).reduce((result: Record<string, EmailDraftSummary>, draft: { id: string; email_id: string | null; subject: string | null; body: string; status: string; created_at: string }) => {
      if (draft.email_id && !result[draft.email_id]) {
        result[draft.email_id] = {
          id: draft.id,
          subject: draft.subject,
          body: draft.body,
          status: draft.status,
          createdAt: draft.created_at,
        };
      }
      return result;
    }, {});
    setEmailDrafts(latestDrafts);

    const mappedEmails = data.map((email: {
      id: string;
      subject: string | null;
      body_text: string | null;
      body_html: string | null;
      direction: DemoEmail["direction"];
      evaluation: DemoEmail["priority"] | null;

      sender: unknown;
      metadata: unknown;
      received_at: string | null;
      case_id: string | null;
      email_connection_id: string | null;
      department_id: string | null;
    }) => {
      const sender = parseJsonValue<Record<string, unknown>>(email.sender, {});
      const metadata = parseJsonValue<Record<string, unknown>>(email.metadata, {});
      return {
        id: email.id,
        caseId: email.case_id || undefined,
        sender: String(sender.name || sender.email || "Remitente"),
        email: String(sender.email || ""),
        subject: email.subject || "Sin asunto",
        preview: (email.body_text || "").slice(0, 80),
        receivedAt: email.received_at || new Date().toISOString(),
        priority: email.evaluation || (metadata.priority as DemoEmail["priority"]) || "normal",
        caseNumber: Number(metadata.case_number || 0),
        company: String(metadata.company || "Cliente"),
        direction: email.direction,
        requiresApproval: Boolean(metadata.requires_approval),
        body: email.body_text || "",
        bodyHtml: email.body_html || undefined,
        draft: latestDrafts[email.id],
        emailConnectionId: email.email_connection_id || undefined,
        departmentId: email.department_id || undefined,
      } as DemoEmail;
    });
    setEmails(mappedEmails);
    return mappedEmails;
  }, []);

  const finishInboxRefresh = useCallback(async () => {
    if (!waitingForSyncRef.current) return;
    waitingForSyncRef.current = false;
    if (syncTimeoutRef.current) clearTimeout(syncTimeoutRef.current);
    syncTimeoutRef.current = null;
    try {
      const updatedEmails = await loadEmails();
      const newCount = updatedEmails.filter((email) => !previousIdsRef.current.has(email.id)).length;
      if (newCount === 0) toast.info("No hay correos nuevos para mostrar.");
      else toast.success(`${newCount} correo${newCount === 1 ? "" : "s"} nuevo${newCount === 1 ? "" : "s"} encontrado${newCount === 1 ? "" : "s"}.`);
    } catch (error) {
      toast.error(getOperationError(error));
    } finally {
      setRefreshing(false);
    }
  }, [loadEmails]);

  const handleEmailRealtimeChange = useCallback((payload: RealtimePostgresChangesPayload<Record<string, unknown>>) => {
    if (payload.eventType === "INSERT") {
      if (!waitingForSyncRef.current) return;
      const emailId = typeof payload.new.id === "string" ? payload.new.id : "";
      if (!emailId || previousIdsRef.current.has(emailId)) return;
      void finishInboxRefresh();
      return;
    }
    if (payload.eventType === "UPDATE") {
      // PE01 persists the analysis on the same row: refresh the badge live.
      const updated = payload.new as { id?: unknown; evaluation?: unknown };
      const emailId = typeof updated.id === "string" ? updated.id : "";
      const evaluation = typeof updated.evaluation === "string" ? updated.evaluation : null;
      if (!emailId || !evaluation) return;
      setEmails((current) => current.map((email) => email.id === emailId ? { ...email, priority: (evaluation as DemoEmail["priority"]) } : email));
    }
  }, [finishInboxRefresh]);

  useRealtimeTable("emails", handleEmailRealtimeChange);

  const handleDraftRealtimeChange = useCallback(() => {
    if (!demoMode) void loadEmails().catch((error) => toast.error(getOperationError(error)));
  }, [loadEmails]);

  useRealtimeTable("email_drafts", handleDraftRealtimeChange);

  useEffect(() => () => {
    waitingForSyncRef.current = false;
    if (syncTimeoutRef.current) clearTimeout(syncTimeoutRef.current);
  }, []);

  async function refreshInbox() {
    if (refreshing) return;
    previousIdsRef.current = new Set(emails.map((email) => email.id));
    waitingForSyncRef.current = true;
    setRefreshing(true);
    syncTimeoutRef.current = setTimeout(() => {
      void finishInboxRefresh();
    }, 15000);
    try {
      await createAction("sync_emails", {
        idempotency_key: `pe14:inbound_sync:${crypto.randomUUID()}`,
      });
    } catch (error) {
      waitingForSyncRef.current = false;
      if (syncTimeoutRef.current) clearTimeout(syncTimeoutRef.current);
      syncTimeoutRef.current = null;
      setRefreshing(false);
      toast.error(getOperationError(error));
    }
  }

  async function createEmailDraft() {
    if (!selected || creatingDraft) return;
    if (isDemoId(selected.id)) {
      toast.info("Los correos simulados no generan borradores en Supabase.");
      return;
    }

    setCreatingDraft(true);
    try {
      await createAction("create_email_draft", {
        case_id: selected.caseId || null,
        input_data: { email_id: selected.id, replace_draft_id: selectedDraft?.id || null },
        idempotency_key: `email-draft:${selected.id}:${crypto.randomUUID()}`,
      });
      toast.success("Solicitud de borrador enviada. Aparecerá aquí cuando termine.");
    } catch (error) {
      toast.error(getOperationError(error));
    } finally {
      setCreatingDraft(false);
    }
  }

  async function discardEmailDraft() {
    if (!selected || !selectedDraft || discardingDraft) return;
    setDiscardingDraft(true);
    try {
      await createAction("discard_email_draft", {
        input_data: { draft_id: selectedDraft.id, email_id: selected.id },
        idempotency_key: `discard-email-draft:${selectedDraft.id}`,
      });
      setDraftOpen(false);
      toast.success("Borrador descartado.");
      await loadEmails();
    } catch (error) {
      toast.error(getOperationError(error));
    } finally {
      setDiscardingDraft(false);
    }
  }

  async function sendEmail(values: EmailComposeValues) {
    setSending(true);
    try { 
      if (isDemoId(selected?.id)) toast.success("Correo simulado; no se guardó en Supabase."); 
      else {
        const result = await createAction("send_email", {
          case_id: selected?.caseId || null,
          input_data: { ...values, connection_id: fromConnectionId || null, email_id: selected?.id },
          idempotency_key: `send_email:${crypto.randomUUID()}`,
        });
        toast.success(result?.approval_id
          ? "Envío registrado; quedó pendiente de aprobación."
          : "Correo enviado a procesamiento.");
      }
      setComposeOpen(false);
    }
    catch (error) { toast.error(getOperationError(error)); }
    finally { setSending(false); }
  }

  async function createCaseFromEmail() {
    if (!selected || creatingCase) return;
    setActionCenterOpen(false);
    if (isDemoId(selected.id)) {
      toast.info("Los correos simulados no generan casos en Supabase.");
      return;
    }
    setCreatingCase(true);
    try {
      const result = await createAction("create_case", {
        input_data: {
          title: selected.subject || `Correo de ${selected.sender}`,
          description: `De: ${selected.sender} <${selected.email}>\n\n${selected.body}`.slice(0, 12000),
          priority: selected.priority === "urgent" || selected.priority === "critical" ? "urgent" : "normal",
          source_email_id: selected.id,
        },
        idempotency_key: `create-case-email:${selected.id}:${crypto.randomUUID()}`,
      });
      const newCase = result?.case;
      if (newCase?.id) {
        await setEmailCaseLinks([selected.id], newCase.id);
        setEmails((current) => current.map((email) => email.id === selected.id ? { ...email, caseId: newCase.id, caseNumber: newCase.case_number || 0 } : email));
        toast.success(`Caso #${newCase.case_number} creado desde el correo.`);
        router.push(`/cases/${newCase.id}`);
      } else {
        toast.success("Caso creado desde el correo.");
      }
      setActionCenterOpen(false);
    } catch (error) {
      toast.error(getOperationError(error));
    } finally {
      setCreatingCase(false);
    }
  }

  async function openLinkCase() {
    if (!selected) return;
    setActionCenterOpen(false);
    if (isDemoId(selected.id)) {
      toast.info("Los correos simulados no se actualizan en Supabase.");
      return;
    }
    try {
      const { data, error } = await (createClient() as any)
        .from("cases")
        .select("id,case_number,title")
        .order("updated_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      setAvailableCases(data || []);
      setLinkCaseOpen(true);
    } catch (error) {
      toast.error(getOperationError(error));
    }
  }

  async function runAnalysis(emailIds: string[], label: string) {
    if (!emailIds.length) {
      toast.info(`No hay correos para analizar en ${label}.`);
      return;
    }
    setAnalyzing(true);
    try {
      for (let index = 0; index < emailIds.length; index += 15) {
        const chunk = emailIds.slice(index, index + 15);
        const workflowCode = chunk.length === 1 ? "PE01" : "PE01_BATCH";
        await createAction("execute_workflow", {
          workflow_code: workflowCode,
          input_data: { email_ids: chunk, mode: "email_analysis" },
          idempotency_key: `${workflowCode.toLowerCase()}:analyze:${crypto.randomUUID()}`,
        });
      }
      toast.success(`Análisis enviado para ${emailIds.length} correo${emailIds.length === 1 ? "" : "s"} (${label}).`);
      setAnalyzeOpen(false);
    } catch (error) {
      toast.error(getOperationError(error));
    } finally {
      setAnalyzing(false);
    }
  }

  function analyzeSelected() {
    if (!selected || isDemoId(selected.id)) {
      toast.info("Los correos simulados no se pueden analizar.");
      return;
    }
    void runAnalysis([selected.id], "el correo seleccionado");
  }

  function analyzeBulk(now: number) {
    const myMailboxIds = new Set(mailboxes
      .filter((mailbox) => mailbox.owner_type === "personal" && mailbox.user_id === myUserId)
      .map((mailbox) => mailbox.id));
    const inScope = emails.filter((email) =>
      (analyzeScope === "all" || (analyzeScope === "mine"
        ? Boolean(email.emailConnectionId && myMailboxIds.has(email.emailConnectionId))
        : Boolean(myDepartmentId && email.departmentId === myDepartmentId)))
    && !isDemoId(email.id))
      .sort((a, b) => +new Date(b.receivedAt) - +new Date(a.receivedAt));
    const cutoff = analyzeMode === "hours" ? now - analyzeHours * 3600_000 : null;
    const ids = (cutoff === null
      ? inScope.slice(0, analyzeCount)
      : inScope.filter((email) => +new Date(email.receivedAt) >= cutoff))
      .map((email) => email.id);
    void runAnalysis(ids, analyzeScope === "mine" ? "mi buzón" : analyzeScope === "department" ? "mi departamento" : "toda la organización");
  }

  async function linkSelectedCase(caseId: string) {
    if (!selected || isDemoId(selected.id)) {
      setLinkCaseOpen(false);
      toast.info("Los correos simulados no se actualizan en Supabase.");
      return;
    }
    setLinkCaseSaving(true);
    try {
      const [link] = await setEmailCaseLinks([selected.id], caseId || null);
      const linkedCaseId = link.case_id;
      const linkedCase = availableCases.find((item) => item.id === linkedCaseId);
      setEmails((current) => current.map((email) => email.id === selected.id ? { ...email, caseId: linkedCaseId || undefined, caseNumber: linkedCase?.case_number || 0 } : email));
      setLinkCaseOpen(false);
      toast.success(caseId ? "Correo enlazado al caso." : "Enlace del correo eliminado.");
    } catch (error) {
      toast.error(getOperationError(error));
    } finally {
      setLinkCaseSaving(false);
    }
  }

  useEffect(() => {
    if (!demoMode) {
      void loadMailboxes().catch((error) => toast.error(getOperationError(error)));
      void loadEmails().catch((error) => toast.error(getOperationError(error)));
    }
  }, [loadEmails, loadMailboxes]);

  const hasPersonalMailbox = useMemo(() =>
    mailboxes.some((mailbox) => mailbox.owner_type === "personal" && mailbox.user_id === myUserId),
  [mailboxes, myUserId]);

  useEffect(() => {
    if (demoMode || hasPersonalMailbox) return;
    setMailboxScope((current) => current === "mine" && myDepartmentId ? "department" : current);
  }, [hasPersonalMailbox, myDepartmentId]);

  const accessibleEmails = useMemo(() => {
    const myMailboxIds = new Set(mailboxes
      .filter((mailbox) => mailbox.owner_type === "personal" && mailbox.user_id === myUserId)
      .map((mailbox) => mailbox.id));
    return emails.filter((email) => mailboxScope === "all"
      ? canSeeAll
      : mailboxScope === "mine"
        ? Boolean(email.emailConnectionId && myMailboxIds.has(email.emailConnectionId))
        : Boolean(myDepartmentId && email.departmentId === myDepartmentId));
  }, [emails, mailboxScope, mailboxes, myUserId, myDepartmentId, canSeeAll]);

  const visible = useMemo(() => accessibleEmails
    .filter((email) => (!search || `${email.subject} ${email.sender} ${email.company}`.toLowerCase().includes(search.toLowerCase()))
      && (directionFilter === "all" || email.direction === directionFilter)
      && (filter === "all" || (filter === "approval" && email.requiresApproval) || filter === email.priority))
    .sort((a, b) => sortDir === "desc"
      ? +new Date(b.receivedAt) - +new Date(a.receivedAt)
      : +new Date(a.receivedAt) - +new Date(b.receivedAt)),
  [accessibleEmails, filter, directionFilter, search, sortDir]);

  const mailboxLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const mailbox of mailboxes) {
      const departmentName = departments.find((department) => department.id === mailbox.department_id)?.name;
      map.set(mailbox.id, mailbox.owner_type === "department"
        ? `Departamento · ${departmentName || mailbox.provider_account_email || "buzón"}`
        : `Personal · ${mailbox.provider_account_email || mailbox.provider}`);
    }
    return map;
  }, [mailboxes, departments]);

  const mailboxKindById = useMemo(() => {
    const map = new Map<string, "personal" | "department">();
    for (const mailbox of mailboxes) map.set(mailbox.id, mailbox.owner_type);
    return map;
  }, [mailboxes]);

  const visibleSections = useMemo(() => {
    if (mailboxScope === "mine") {
      return visible.length ? [{ label: "Mi buzón personal", emails: visible }] : [];
    }
    const byLabel = new Map<string, DemoEmail[]>();
    for (const email of visible) {
      const label = (email.emailConnectionId && mailboxLabelById.get(email.emailConnectionId)) || "Bandeja compartida";
      const bucket = byLabel.get(label);
      if (bucket) bucket.push(email);
      else byLabel.set(label, [email]);
    }
    return [...byLabel.entries()].map(([label, sectionEmails]) => ({ label, emails: sectionEmails }));
  }, [visible, mailboxScope, mailboxLabelById]);

  useEffect(() => {
    if (emailIdFromUrl && accessibleEmails.some((email) => email.id === emailIdFromUrl)) {
      setSelectedId(emailIdFromUrl);
      setMobilePanel("detail");
    }
  }, [emailIdFromUrl, accessibleEmails]);

  function selectEmail(emailId: string) {
    setSelectedId(emailId);
    setMobilePanel("detail");
    router.replace(`/emails?emailId=${encodeURIComponent(emailId)}`, { scroll: false });
  }

  function clearFilters() {
    setSearch("");
    setMailboxScope("mine");
    setDirectionFilter("all");
    setFilter("all");
    setSortDir("desc");
  }

  const hasActiveFilters = Boolean(search || mailboxScope !== "mine" || directionFilter !== "all" || filter !== "all" || sortDir !== "desc");
  const selected = visible.find((email) => email.id === selectedId) || visible[0];
  const selectedDraft = selected ? emailDrafts[selected.id] : undefined;
  const selectedBodyHtml = useMemo(() => selected?.bodyHtml ? sanitizeEmailHtml(selected.bodyHtml) : "", [selected]);
  
  return (
  <>
  <ActionCenter
    open={actionCenterOpen}
    onOpenChange={setActionCenterOpen}
    title="Acciones del correo"
    description={selected ? `${selected.subject || "Sin asunto"}. Elige una acción.` : "Selecciona un correo para continuar."}
    actions={selected ? [
      { id: "reply", 
        label: "Responder", 
        description: "Prepara una respuesta dirigida al remitente.", 
        workflow: "PE07", 
        icon: <Reply className="h-4 w-4" />, 
        onSelect: () => { setActionCenterOpen(false); 
        setUsingDraft(false); 
        setComposeMode("reply"); 
        setComposeOpen(true); } },
      { id: "forward", 
        label: "Reenviar", 
        description: "Prepara una copia del mensaje para otro destinatario.", 
        workflow: "PE07", 
        icon: <ArrowUpRight className="h-4 w-4" />, 
        onSelect: () => { setActionCenterOpen(false); 
        setUsingDraft(false); 
        setComposeMode("forward"); 
        setComposeOpen(true); } },
      { id: "case", 
        label: "Abrir caso relacionado", 
        description: "Navega al caso asociado al correo.", 
        icon: <BriefcaseBusiness className="h-4 w-4" />, 
        disabled: !selected.caseId, 
        onSelect: () => { if (selected.caseId) router.push(`/cases/${selected.caseId}`);  
        setActionCenterOpen(false); } },
      { id: "create-case", 
        label: "Crear caso desde este correo", 
        description: "Genera un nuevo caso con el contenido del correo y lo enlaza.", 
        icon: <BriefcaseBusiness className="h-4 w-4" />, 
        disabled: creatingCase, 
        onSelect: () => { void createCaseFromEmail(); } },
      { id: "link-case", 
        label: selected.caseId ? "Cambiar caso relacionado" : "Enlazar a un caso", 
        description: selected.caseId ? "Cambia o elimina el caso asociado al correo." : "Asocia este correo a un caso existente.", 
        icon: <BriefcaseBusiness className="h-4 w-4" />, 
        onSelect: () => { void openLinkCase(); } },
      { id: "copy-subject", 
        label: "Copiar asunto", 
        description: "Copia el asunto para usarlo en otra acción.", 
        icon: <FileCheck2 className="h-4 w-4" />, 
        onSelect: () => { void navigator.clipboard?.writeText(selected.subject || "Sin asunto"); setActionCenterOpen(false); toast.success("Asunto copiado."); } },
    ] : []}
  />
  <OperationDialog open={linkCaseOpen} onOpenChange={setLinkCaseOpen}>
    <OperationDialogContent>
      <OperationDialogHeader>
        <OperationDialogTitle>Enlazar correo a un caso</OperationDialogTitle>
        <OperationDialogDescription>
          {selected ? `${selected.subject || "Sin asunto"}. Selecciona un caso existente.` : "Selecciona un correo para continuar."}
        </OperationDialogDescription>
      </OperationDialogHeader>
      <div className="grid gap-4">
        <label className="grid gap-1.5 text-sm">Caso relacionado
          <select
            value={selected?.caseId || ""}
            onChange={(event) => { void linkSelectedCase(event.target.value); }}
            disabled={linkCaseSaving}
            className="h-10 rounded-md border bg-background px-3 text-sm"
          >
            <option value="">Sin caso relacionado</option>
            {availableCases.map((item) => <option key={item.id} value={item.id}>#{item.case_number} · {item.title}</option>)}
          </select>
        </label>
        {linkCaseSaving && <p className="text-xs text-muted-foreground">Guardando enlace…</p>}
      </div>
    </OperationDialogContent>
  </OperationDialog>
  <OperationDialog open={composeOpen} onOpenChange={(open) => { if (!sending && !preparingEmail) setComposeOpen(open); }}>
    <OperationDialogContent className="max-h-[90dvh] max-w-2xl">
      <OperationDialogHeader className="rounded-lg border border-primary/15 bg-primary/5 p-4 pr-12">
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Mail className="size-4" aria-hidden="true" /></span>
          <div className="min-w-0">
            <OperationDialogTitle className="text-base">{composeMode === "reply" ? "Responder correo" : composeMode === "forward" ? "Reenviar correo" : "Redactar correo"}</OperationDialogTitle>
            <OperationDialogDescription className="mt-0.5 text-xs text-muted-foreground">Correo sin enviar</OperationDialogDescription>
          </div>
        </div>
      </OperationDialogHeader>
      <EmailComposeForm
        key={`${selected?.id || "email"}:${composeMode}:${usingDraft ? selectedDraft?.id || "draft" : "empty"}`}
        initial={composeMode === "reply" ? { to: selected?.email, subject: selectedDraft?.subject || (selected?.subject ? `Re: ${selected.subject}` : ""), body: usingDraft ? selectedDraft?.body || "" : "" } : composeMode === "forward" ? { subject: selected?.subject ? `Fwd: ${selected.subject}` : "", body: selected?.body || "", bodyHtml: selected?.bodyHtml || "", format: "text" } : undefined}
        mailboxes={mailboxes.filter((mailbox) => mailbox.owner_type === "personal" && mailbox.user_id === myUserId && mailbox.status === "active")}
        fromConnectionId={fromConnectionId}
        onFromChange={setFromConnectionId}
        onSubmit={sendEmail}
        onCancel={() => { setUsingDraft(false); setComposeOpen(false); }}
        onPreparingChange={setPreparingEmail}
        simulate={isDemoId(selected?.id)}
        submitting={sending}
      />
    </OperationDialogContent>
  </OperationDialog>
  <OperationDialog open={analyzeOpen} onOpenChange={setAnalyzeOpen}>
    <OperationDialogContent>
      <OperationDialogHeader>
        <OperationDialogTitle>Analizar correos con IA</OperationDialogTitle>
        <OperationDialogDescription>
          PE01 clasifica intención, urgencia y resumen de cada correo seleccionado. El análisis corre en segundo plano.
        </OperationDialogDescription>
      </OperationDialogHeader>
      <div className="grid gap-4">
        <label className="grid gap-1.5 text-sm">Alcance
          <select
            value={analyzeScope}
            onChange={(event) => setAnalyzeScope(event.target.value as "mine" | "department" | "all")}
            className="h-10 rounded-md border bg-background px-3 text-sm"
          >
            <option value="mine">Mi buzón</option>
            <option value="department">Mi departamento</option>
            {canSeeAll && <option value="all">Toda la organización</option>}
          </select>
        </label>
        <label className="grid gap-1.5 text-sm">Criterio
          <select
            value={analyzeMode}
            onChange={(event) => setAnalyzeMode(event.target.value as "count" | "hours")}
            className="h-10 rounded-md border bg-background px-3 text-sm"
          >
            <option value="count">Los últimos N correos</option>
            <option value="hours">Recibidos en las últimas X horas</option>
          </select>
        </label>
        {analyzeMode === "count" ? (
          <label className="grid gap-1.5 text-sm">Cantidad
            <Input
              type="number"
              min={1}
              max={50}
              value={analyzeCount}
              onChange={(event) => setAnalyzeCount(Math.max(1, Math.min(50, Number(event.target.value) || 1)))}
            />
          </label>
        ) : (
          <label className="grid gap-1.5 text-sm">Horas hacia atrás
            <Input
              type="number"
              min={1}
              max={72}
              value={analyzeHours}
              onChange={(event) => setAnalyzeHours(Math.max(1, Math.min(72, Number(event.target.value) || 1)))}
            />
          </label>
        )}
        <p className="text-xs text-muted-foreground">Se analizan hasta 15 correos por llamada; los lotes grandes se envían en varios grupos.</p>
      </div>
      <OperationDialogFooter>
        <Button variant="outline" onClick={() => setAnalyzeOpen(false)} disabled={analyzing}>Cancelar</Button>
        <Button
          className="border-transparent text-white shadow-sm hover:brightness-110 disabled:grayscale"
          onClick={() => analyzeBulk(Date.now())}
          disabled={analyzing}
          style={{ background: "linear-gradient(90deg, #d9620e 0%, #a84a08 80%)", color: "#f8fafc" }}
        >
          {analyzing ? <Loader2 className="animate-spin" /> : <Sparkles />}
          {analyzing ? "Enviando…" : "Analizar correos"}
        </Button>
      </OperationDialogFooter>
    </OperationDialogContent>
  </OperationDialog>
  <Sheet open={draftOpen} onOpenChange={setDraftOpen}>
    <SheetContent className="w-[calc(100%-1rem)] max-w-md overflow-y-auto border-l p-5 sm:p-7">
      {selectedDraft && (
        <div className="flex min-h-full flex-col gap-6 pr-1">
          <div className="border-b pb-5">
            <div className="flex items-center gap-2">
              <Sparkles className="text-muted-foreground" />
              <p className="font-mono text-[10px] uppercase tracking-[.16em] text-muted-foreground">
                Borrador generado
              </p>
              <Badge className="ml-auto" variant={selectedDraft.status === "draft" ? "secondary" : "warning"}>{selectedDraft.status}</Badge>
            </div>
            <SheetTitle className="mt-4 pr-6 text-xl tracking-tight">{selectedDraft.subject || `Re: ${selected.subject}`}</SheetTitle>
            <p className="mt-2 text-xs text-muted-foreground">Generado con el contexto autorizado de este correo.</p>
          </div>
          <div className="whitespace-pre-wrap text-sm leading-7 text-foreground">{selectedDraft.body}</div>
          <div className="mt-auto grid gap-2 border-t pt-5 sm:grid-cols-2">
            <Button
              type="button"
              onClick={() => { setUsingDraft(true); setDraftOpen(false); setComposeMode("reply"); setComposeOpen(true); }}
            >
              <Reply />Utilizar borrador
            </Button>
            <Button type="button" variant="outline" onClick={() => void discardEmailDraft()} disabled={discardingDraft}>
              {discardingDraft ? "Descartando…" : "Descartar borrador"}
            </Button>
          </div>
        </div>
      )}
    </SheetContent>
  </Sheet>
  <div className="space-y-7">
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="font-mono text-[11px] uppercase tracking-[.18em] text-muted-foreground mb-3">Centro de control / Correos</p>
        <h1 className="text-3xl font-semibold tracking-[-.04em]">Correos
          </h1>
           <p className="text-muted-foreground mt-1.5">Revisa, responde y convierte cada mensaje en una acción clara.</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={refreshInbox} disabled={refreshing}>
          <RefreshCw className={refreshing ? "animate-spin" : undefined} />
          {refreshing ? "Esperando correos…" : "Buscar correos nuevos"}
        </Button>
        <Button onClick={() => { setUsingDraft(false); setComposeMode("new"); setComposeOpen(true); }}>
          <Mail />Redactar correo
        </Button>
        <Button
          variant="outline"
          className="border-transparent text-white shadow-sm hover:brightness-110 disabled:grayscale"
          onClick={() => { setAnalyzeScope(mailboxScope); setAnalyzeOpen(true); }}
          disabled={analyzing}
          style={{ background: "linear-gradient(90deg, #d9620e 0%, #a84a08 80%)", color: "#f8fafc" }}
        >
          <Sparkles />{analyzing ? "Analizando…" : "Analizar"}
        </Button>
      </div>
    </div>
    <div className="space-y-3 rounded-xl border bg-card p-3 shadow-sm sm:p-4">
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="relative min-w-0">
          <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por remitente, asunto o empresa"
            aria-label="Buscar correos por remitente, asunto o empresa"
            className="h-11 bg-background pl-9 sm:h-10"
          />
        </div>
        <select
          aria-label="Buzón"
          value={mailboxScope}
          onChange={(event) => setMailboxScope(event.target.value as "mine" | "department" | "all")}
          className="h-11 rounded-md border bg-background px-3 text-sm sm:h-10"
        >
          <option value="mine">Mi buzón</option>
          <option value="department">Mi departamento</option>
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-3 border-t pt-3">
        <span className="mr-1 text-[10px] font-semibold uppercase tracking-[.12em] text-muted-foreground">Dirección</span>
        <Button variant={directionFilter === "all" ? "secondary" : "ghost"} size="sm" aria-pressed={directionFilter === "all"} onClick={() => setDirectionFilter("all")}>
          <Inbox />Todos <span className="font-mono text-[10px]">{accessibleEmails.length}</span>
        </Button>
        <Button variant={directionFilter === "inbound" ? "secondary" : "ghost"} size="sm" aria-pressed={directionFilter === "inbound"} onClick={() => setDirectionFilter("inbound")}>
          <ArrowDownLeft />Recibidos <span className="font-mono text-[10px]">{accessibleEmails.filter((email) => email.direction === "inbound").length}</span>
        </Button>
        <Button variant={directionFilter === "outbound" ? "secondary" : "ghost"} size="sm" aria-pressed={directionFilter === "outbound"} onClick={() => setDirectionFilter("outbound")}>
          <Send />Enviados <span className="font-mono text-[10px]">{accessibleEmails.filter((email) => email.direction === "outbound").length}</span>
        </Button>
        <span className="mx-1 hidden h-5 w-px bg-border sm:block" aria-hidden="true" />
        <span className="mr-1 text-[10px] font-semibold uppercase tracking-[.12em] text-muted-foreground">Atención</span>
        <Button variant={filter === "urgent" ? "secondary" : "ghost"} size="sm" aria-pressed={filter === "urgent"} onClick={() => setFilter("urgent")}>Urgentes</Button>
        <Button variant={filter === "approval" ? "secondary" : "ghost"} size="sm" aria-pressed={filter === "approval"} onClick={() => setFilter("approval")}>
          <FileCheck2 />Requieren aprobación
        </Button>
        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSortDir((current) => current === "desc" ? "asc" : "desc")}
            aria-label={sortDir === "desc" ? "Ordenar por más antiguos" : "Mostrar más recientes"}
            title={sortDir === "desc" ? "Mostrando más recientes primero" : "Mostrando más antiguos primero"}
          >
            <ArrowUpDown />
            {sortDir === "desc" ? "Más recientes" : "Más antiguos"}
          </Button>
          {hasActiveFilters ? (
            <Button variant="ghost" size="sm" onClick={clearFilters} title="Restablecer filtros">
              <RotateCcw />Limpiar filtros
            </Button>
          ) : null}
        </div>
      </div>
    </div>

      <Card className="overflow-hidden">
      <div className="grid min-w-0 grid-cols-1 divide-x md:grid-cols-[minmax(260px,300px)_minmax(0,1fr)]">
        <div className={`min-w-0 md:block ${mobilePanel === "inbox" ? "block" : "hidden"}`}>
          <div className="flex h-12 items-center justify-between border-b bg-muted/20 px-4">
            <span className="text-xs font-semibold">Bandeja de entrada</span>
            <span className="text-[11px] tabular-nums text-muted-foreground">{visible.length} mensajes</span>
          </div>
            {visibleSections.map((section) => (
              <section key={section.label} aria-label={section.label}>
                <div className="flex items-center justify-between gap-2 border-b bg-muted/40 px-4 py-1.5">
                  <span className="truncate text-[10px] font-mono uppercase tracking-[.14em] text-muted-foreground">{section.label}</span>
                  <span className="shrink-0 text-[10px] text-muted-foreground">{section.emails.length}</span>
                </div>
                {section.emails.map((email) => (
                <button
                  key={email.id}
                  type="button"
                  onClick={() => selectEmail(email.id)}
                  aria-current={selected?.id === email.id ? "true" : undefined}
                  className={`w-full border-b p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${selected?.id === email.id ? "bg-primary/5" : "hover:bg-muted/40"}`}
                >
                  <div className="flex items-center gap-2">
                    <PriorityBadge priority={email.priority} />
                    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-medium uppercase tracking-[.06em] ${email.direction === "outbound" ? "border-blue-500/25 bg-blue-500/10 text-blue-700 dark:text-blue-300" : "border-red-500/25 bg-purple-500/10 text-purple-700 dark:text-red-300"}`}>
                      {email.direction === "outbound" ? <Send className="h-3 w-3" /> : <ArrowDownLeft className="h-3 w-3" />}
                      {email.direction === "outbound" ? "Enviado" : "Recibido"}
                    </span>
                    <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
                      {formatRelativeTime(email.receivedAt)}
                    </span>
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <p className={`min-w-0 truncate text-xs ${selected?.id === email.id ? "font-semibold" : "font-medium"}`}>{email.sender}</p>
                    {email.emailConnectionId ? (
                      <span
                        className="ml-auto shrink-0 rounded-full px-2 py-0.5 text-[9px]"
                        style={
                          mailboxKindById.get(email.emailConnectionId) === "department"
                            ? { background: "linear-gradient(90deg, #d9620e 0%, #a84a08 80%)", color: "#f8fafc", border: "1px solid #a84a08" }
                            : { background: "linear-gradient(90deg, #ffffff 20%, #c6c6c6 60%)", color: "#3f3f46", border: "1px solid #bcbcbc" }
                        }
                      >
                        {mailboxKindById.get(email.emailConnectionId) === "department" ? "Departamento" : "Personal"}
                      </span>
                    ) : (
                      <span
                        className="ml-auto shrink-0 rounded-full px-2 py-0.5 text-[9px]"
                        style={{ background: "linear-gradient(90deg, #3d3d3d 0%, #1f1f1f 80%)", color: "#f5f5f5" }}
                      >
                        Compartida
                      </span>
                    )}
                  </div>
                  <p className="mt-1 truncate text-xs font-medium" title={email.subject}>{email.subject || "Sin asunto"}</p>
                  <p className="mt-1.5 line-clamp-2 text-[11px] leading-4 text-muted-foreground" title={email.preview}>{email.preview}</p>
                  {email.requiresApproval && (
                    <Badge variant="warning" className="mt-3">
                      <FileCheck2 className="mr-1 h-3 w-3" />Aprobación
                    </Badge>
                  )}
                </button>
                ))}
            </section>
            ))}
            {visible.length === 0 ? <EmptyState compact title="Sin correos" description="No hay mensajes que coincidan con los filtros seleccionados." /> : null}
              </div>{selected && (
                <div className={`min-w-0 md:block ${mobilePanel === "detail" ? "block" : "hidden"}`}>
                  <div className="flex min-h-12 items-center justify-between gap-2 border-b px-3 sm:px-5">
                    <div className="flex min-w-0 items-center gap-2">
                      <Button variant="ghost" size="sm" className="shrink-0 md:hidden" onClick={() => setMobilePanel("inbox")}>
                        <ChevronLeft />Bandeja
                      </Button>

                      <span className="truncate text-xs font-mono text-muted-foreground">CASO #{selected.caseNumber}</span>
                      <Link href={`/cases/demo-${selected.caseNumber}`} className="text-xs text-muted-foreground hover:text-foreground flex items-center">
                        <span>Ver caso</span>
                        <ArrowUpRight className="h-3 w-3 ml-1" />
                      </Link>
                    </div>
                    <div className="flex gap-1">
                      <Button variant="ghost" size="icon" aria-label="Archivar" disabled title="Archivar requiere un campo de estado persistente en el backend.">
                        <Archive />
                      </Button>
                      <Button variant="ghost" size="icon" aria-label="Más opciones" onClick={() => setActionCenterOpen(true)}>
                        <MoreHorizontal />
                      </Button>
                    </div>
                  </div>
                  <div className="min-w-0 p-5 sm:p-8">

                    <div className="flex items-center gap-3 pb-6 border-b">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-foreground">
                        {selected.sender.split(" ").map((n) => n[0]).join("").slice(0,2)}
                      </div>
                      <div>
                        <p className="text-xs font-medium">{selected.sender}</p>
                        <p className="text-[11px] text-muted-foreground">{selected.email}</p>
                      </div>
                      <span className="ml-auto text-[11px] text-muted-foreground">Para tu cuenta</span>
                    </div>


                    <div className="flex min-w-0 items-start mt-3 justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2 mb-3">
                          <PriorityBadge priority={selected.priority} />
                          <span className="text-[11px] text-muted-foreground">{formatRelativeTime(selected.receivedAt)}</span>
                        </div>
                        <h2 className="text-xl font-semibold tracking-tight">{selected.subject}</h2>
                      </div>
                      <Star className="h-4 w-4 text-muted-foreground" />
                    </div>
                    <div className="min-w-0 py-7">
                      {selected.bodyHtml && (
                        <div className="mb-4 flex justify-end">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setShowRawBody((visible) => !visible)}
                          >
                            <Code2 />
                            {showRawBody ? "Mostrar HTML" : "Mostrar texto sin formato"}
                          </Button>
                        </div>
                      )}
                      {selectedBodyHtml && !showRawBody ? (
                        <div
                          aria-label={`Contenido de ${selected.subject}`}
                          className="email-html-content w-full min-w-0 overflow-x-auto rounded-md border bg-white p-4 text-sm leading-6 text-slate-900 break-words [&_a]:break-words [&_img]:h-auto [&_img]:max-w-full [&_table]:max-w-full [&_td]:break-words [&_body]:bg-white [&_body]:text-slate-900"
                          dangerouslySetInnerHTML={{ __html: selectedBodyHtml }}
                        />
                      ) : (
                        <div className="rounded-md border bg-muted/20 p-4 text-sm leading-7 whitespace-pre-wrap break-words">{formatEmailBody(selected.body)}</div>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2 border-t pt-5">
                      <Button className="w-full sm:w-fit" onClick={() => void createEmailDraft()} disabled={creatingDraft}>
                        <Sparkles />{creatingDraft ? "Creando borrador…" : selectedDraft ? "Actualizar borrador" : "Crear borrador"}
                      </Button>
                      {selectedDraft && (
                        <Button
                          type="button"
                          variant="secondary"
                          className="w-full sm:w-fit"
                          onClick={() => setDraftOpen(true)}
                          aria-label="Abrir borrador generado"
                        >
                          <Sparkles />
                          Ver borrador
                        </Button>
                      )}
                      <Button variant="outline" onClick={() => { setUsingDraft(false); setComposeMode("reply"); setComposeOpen(true); }}><Reply />
                        Responder
                      </Button>
                      <Button variant="outline" type="button" disabled title="Adjuntos aún no están configurados"><Paperclip />
                        Adjuntar
                      </Button>
                      <Button variant="outline" onClick={() => { setUsingDraft(false); setComposeMode("forward"); setComposeOpen(true); }}>
                        Reenviar
                      </Button>
                      <Button
                        variant="outline"
                        className="border-transparent text-white shadow-sm hover:brightness-110 disabled:grayscale"
                        onClick={() => analyzeSelected()}
                        disabled={analyzing}
                        style={{ background: "linear-gradient(90deg, #d9620e 0%, #a84a08 80%)", color: "#f8fafc" }}
                      >
                        <Sparkles />{analyzing ? "Analizando…" : "Analizar"}
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </Card>
        </div>
      </>
    );
  }
