"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useActiveOrganization } from "@/lib/use-active-organization";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { createAction, getOperationError, type ActionType } from "@/lib/actions";
import { formatDateTime, formatRelativeTime } from "@/lib/utils";
import { ActionCenter } from "@/components/dashboard/action-center";
import { MarkdownMessage } from "@/components/format-message";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { OperationDialog, OperationDialogContent, OperationDialogDescription, OperationDialogHeader, OperationDialogTitle } from "@/components/dashboard/operation-dialog";
import { ArrowUpRight, BriefcaseBusiness, Check, CheckCircle2, ChevronRight, Eye, FileCheck2, Mail, MoreHorizontal, Pencil, ShieldAlert, Sparkles, X, Grip } from "lucide-react";

type ApprovalPriority = "urgent" | "high" | "medium" | "low";
type Approval = {
  id: string;
  actionId: string | null;
  caseId: string | null;
  caseNumber: number;
  title: string;
  company: string;
  requestedAt: string;
  draft: string;
  reason: string;
  priority: ApprovalPriority;
  decisionPayload: Record<string, unknown>;
  actionType: string | null;
};

type ApprovalGroup = {
  key: string;
  caseId: string | null;
  caseNumber: number;
  title: string;
  company: string;
  priority: ApprovalPriority;
  lastRequestedAt: string;
  approvals: Approval[];
  actionType: string | null;
};

const priorityMeta: Record<ApprovalPriority, { label: string; variant: "danger" | "warning" | "info" | "secondary" }> = {
  urgent: { label: "Urgente", variant: "danger" },
  high: { label: "Alta", variant: "warning" },
  medium: { label: "Media", variant: "info" },
  low: { label: "Baja", variant: "secondary" },
};
const priorityRank: Record<ApprovalPriority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
const emailActions = new Set(["approve_email", "reject_approval", "send_email", "create_email_draft", "discard_email_draft", "connect_mailbox", "disconnect_mailbox"]);
const calendarActions = new Set(["sync_calendar", "schedule_meeting", "update_meeting", "cancel_meeting", "connect_calendar", "disconnect_calendar"]);

function approvalCategory(group: ApprovalGroup) {
  if (group.caseId) return `CASO #${group.caseNumber}`;
  if (group.actionType && emailActions.has(group.actionType)) return "CORREO";
  if (group.actionType && calendarActions.has(group.actionType)) return "CALENDARIO";
  return "ACCIÓN";
}

export function ApprovalsPanel() {
  const activeOrg = useActiveOrganization();
  const router = useRouter();
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [openCaseId, setOpenCaseId] = useState<string | null>(null);
  const [processing, setProcessing] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [rejecting, setRejecting] = useState<Approval | null>(null);
  const [rejectComment, setRejectComment] = useState("");
  const [actionItem, setActionItem] = useState<ApprovalGroup | null>(null);
  const [draftApprovalId, setDraftApprovalId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState("");
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftPos, setDraftPos] = useState<{ x: number; y: number } | null>(null);
  const draftPanelRef = useRef<HTMLDivElement>(null);
  const dragOffset = useRef({ dx: 0, dy: 0 });

  const loadApprovals = useCallback(async () => {
    const { data, error } = await (createClient() as any)
      .from("approvals")
      .select("id,case_id,action_id,status,requested_at,decision,comment,cases(case_number,title,priority,contacts(company))")
      .eq("status", "pending")
      .order("requested_at", { ascending: true });
    setLoading(false);
    setLoadError(Boolean(error));
    const next = data?.map((row: any) => {
      const relatedCase = Array.isArray(row.cases) ? row.cases[0] : row.cases;
      const contact = Array.isArray(relatedCase?.contacts) ? relatedCase.contacts[0] : relatedCase?.contacts;
      const decisionPayload = row.decision && typeof row.decision === "object" ? row.decision : {};
      const priority = typeof relatedCase?.priority === "string" && relatedCase.priority in priorityMeta
        ? relatedCase.priority as ApprovalPriority
        : "medium";
      const actionType = typeof decisionPayload.action_type === "string" ? decisionPayload.action_type : null;
      return {
        id: row.id,
        actionId: typeof row.action_id === "string" ? row.action_id : null,
        caseId: row.case_id ?? null,
        caseNumber: relatedCase?.case_number || 0,
        title: relatedCase?.title || (typeof decisionPayload.title === "string" ? decisionPayload.title : null) || "Aprobación pendiente",
        company: contact?.company || "Cliente sin empresa",
        requestedAt: row.requested_at,
        draft: decisionPayload.draft ? String(decisionPayload.draft) : "Consulta el caso relacionado para revisar el contenido propuesto.",
        reason: row.comment || "Esta acción requiere validación humana.",
        priority,
        decisionPayload,
        actionType,
      };
    }) ?? [];
    setApprovals(next);
  }, []);

  useEffect(() => { void loadApprovals(); }, [loadApprovals]);

  const groups = useMemo<ApprovalGroup[]>(() => {
    const byCase = new Map<string, Approval[]>();
    for (const approval of approvals) {
      const key = approval.caseId ?? approval.id;
      const list = byCase.get(key) ?? [];
      list.push(approval);
      byCase.set(key, list);
    }
    return [...byCase.entries()].map(([key, items]) => {
      const sorted = [...items].sort((a, b) => +new Date(a.requestedAt) - +new Date(b.requestedAt));
      const first = sorted[0];
      const priority = sorted.reduce<ApprovalPriority>(
        (top, current) => (priorityRank[current.priority] < priorityRank[top] ? current.priority : top),
        "low",
      );
      return {
        key,
        caseId: first.caseId,
        caseNumber: first.caseNumber,
        title: first.title,
        company: first.company,
        priority,
        lastRequestedAt: sorted[sorted.length - 1].requestedAt,
        approvals: sorted,
        actionType: first.actionType,
      };
    }).sort((a, b) => +new Date(a.approvals[0].requestedAt) - +new Date(b.approvals[0].requestedAt));
  }, [approvals]);

  const openCase = groups.find((group) => group.key === openCaseId) ?? null;
  const draftApproval = approvals.find((approval) => approval.id === draftApprovalId) ?? null;

  function openGroup(group: ApprovalGroup) {
    setOpenCaseId(group.key);
    setDraftApprovalId(null);
    setDraftPos(null);
    setEditingId(null);
    setFeedback(null);
  }

  function closeGroup() {
    setOpenCaseId(null);
    setDraftApprovalId(null);
    setDraftPos(null);
    setEditingId(null);
    setFeedback(null);
  }

  function beginDraftDrag(event: React.PointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button, a, textarea, input")) return;
    if (!window.matchMedia("(min-width: 768px)").matches) return;
    const rect = draftPanelRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragOffset.current = { dx: event.clientX - rect.left, dy: event.clientY - rect.top };
    setDraftPos({ x: rect.left, y: rect.top });
    const onMove = (move: PointerEvent) => {
      const panel = draftPanelRef.current;
      const width = panel?.offsetWidth ?? 460;
      const height = panel?.offsetHeight ?? 400;
      setDraftPos({
        x: Math.min(Math.max(move.clientX - dragOffset.current.dx, 8), window.innerWidth - width - 8),
        y: Math.min(Math.max(move.clientY - dragOffset.current.dy, 8), window.innerHeight - height - 8),
      });
    };
    const onUp = () => window.removeEventListener("pointermove", onMove);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
  }

  async function decide(approval: Approval, decision: "approve_email" | "reject_approval", comment?: string) {
    setProcessing(approval.id);
    setFeedback(null);
    const client = createClient();
    const newStatus = decision === "approve_email" ? "approved" : "rejected";
    try {
      const { error: updateError } = await (client as any)
        .from("approvals")
        .update({
          status: newStatus,
          ...(comment ? { comment } : {}),
          responded_at: new Date().toISOString(),
        })
        .eq("id", approval.id)
        .eq("status", "pending");
      if (updateError) throw updateError;
      try {
        const payloadAction = approval.actionType && !["approve_email", "reject_approval"].includes(approval.actionType)
          ? approval.actionType
          : null;
        const dispatchType = decision === "approve_email" && payloadAction ? payloadAction : decision;
        const payloadInput = approval.decisionPayload.input_data && typeof approval.decisionPayload.input_data === "object"
          ? approval.decisionPayload.input_data as Record<string, unknown>
          : {};
        await createAction(dispatchType as ActionType, {
          case_id: approval.caseId,
          approval_id: approval.id,
          input_data: {
            ...(dispatchType === payloadAction ? payloadInput : { decision, draft: approval.draft }),
            ...(comment ? { comment } : {}),
            ...(approval.actionId ? { supersedes_action_id: approval.actionId } : {}),
          },
        });
      } catch (actionError) {
        await (client as any)
          .from("approvals")
          .update({ status: "pending", responded_at: null })
          .eq("id", approval.id);
        throw actionError;
      }
      setApprovals((current) => current.filter((item) => item.id !== approval.id));
      setFeedback(decision === "approve_email"
        ? "Aprobación registrada. El workflow procesará el envío."
        : "Aprobación rechazada. El caso permanece sin cambios.");
    } catch (error) {
      toast.error(getOperationError(error));
      setFeedback("No se pudo ejecutar la acción. El caso permanece sin cambios.");
    } finally {
      setProcessing(null);
    }
  }

  async function rejectApproval() {
    if (!rejecting || !rejectComment.trim()) return;
    await decide(rejecting, "reject_approval", rejectComment.trim());
    setRejecting(null);
    setRejectComment("");
  }

  function startEditing(approval: Approval) {
    setEditingId(approval.id);
    setDraftText(approval.draft);
    setDraftApprovalId(approval.id);
  }

  async function saveDraft(approval: Approval) {
    if (!draftText.trim()) return;
    setSavingDraft(true);
    try {
      const decisionPayload = { ...approval.decisionPayload, draft: draftText };
      const { error } = await (createClient() as any)
        .from("approvals")
        .update({ decision: decisionPayload })
        .eq("id", approval.id);
      if (error) throw error;
      setApprovals((current) => current.map((item) => item.id === approval.id ? { ...item, draft: draftText, decisionPayload } : item));
      setEditingId(null);
      toast.success("Borrador actualizado.");
    } catch (error) {
      toast.error(getOperationError(error));
    } finally {
      setSavingDraft(false);
    }
  }

  return (
  <>
  <ActionCenter
    open={Boolean(actionItem)}
    onOpenChange={(open) => { if (!open) setActionItem(null); }}
    title="Opciones del caso"
    description={actionItem ? `${actionItem.title}. Elige una acción.` : "Elige una acción."}
    actions={actionItem ? [
      { id: "review", label: "Revisar aprobaciones", description: "Abre la cola de aprobaciones pendientes del caso.",
        icon: <Eye className="h-4 w-4" />,
        onSelect: () => { openGroup(actionItem); setActionItem(null); } },
      ...(actionItem.caseId ? [{ id: "case", label: "Abrir caso", description: "Consulta el contexto completo del caso relacionado.",
        icon: <BriefcaseBusiness className="h-4 w-4" />,
        onSelect: () => { router.push(activeOrg.path(`/cases/${actionItem.caseId}`)); setActionItem(null); } }] : []),
    ] : []}
  />
  <OperationDialog open={Boolean(rejecting)} onOpenChange={(open) => { if (!open) { setRejecting(null); setRejectComment(""); } }}>
    <OperationDialogContent>
      <OperationDialogHeader>
        <OperationDialogTitle>
          Rechazar aprobación
        </OperationDialogTitle>
        <OperationDialogDescription>
          Explica por qué no debe ejecutarse esta recomendación.
        </OperationDialogDescription>
      </OperationDialogHeader>

      <label className="grid gap-1.5 text-sm">
        Motivo del rechazo
        <textarea value={rejectComment} onChange={(event) => setRejectComment(event.target.value)} autoFocus rows={4} className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring" placeholder="Describe el ajuste o la razón de rechazo..." />
      </label>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={() => setRejecting(null)}>
          Cancelar
        </Button>
        <Button type="button" variant="destructive" disabled={!rejectComment.trim() || processing === rejecting?.id} onClick={() => void rejectApproval()}>
          {processing === rejecting?.id ? "Guardando..." : "Confirmar rechazo"}
        </Button>
      </div>
    </OperationDialogContent>
  </OperationDialog>

  <div className="space-y-7">
    <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="font-mono text-[11px] uppercase tracking-[.18em] text-muted-foreground mb-3">
          Operaciones / Decisión humana
        </p>
        <h1 className="text-3xl font-semibold tracking-[-.04em]">
          Aprobaciones pendientes
        </h1>
        <p className="text-muted-foreground mt-1.5">
          Revisa las recomendaciones de los agentes antes de que se conviertan en acciones.
        </p>
      </div>
      <Badge variant="warning">
        <ShieldAlert className="h-3.5 w-3.5 mr-1.5" />
        {approvals.length} requieren tu atención
      </Badge>
      </div>
      {loading ?
        <Card>
          <LoadingState label="Cargando aprobaciones..." />
        </Card>
        : null}
      {loadError ?
        <Card>
          <ErrorState message="No pudimos cargar la cola de aprobaciones." />
        </Card>
        : null}
      {!loading && !loadError && groups.length === 0 ?
        <Card>
          <EmptyState title="Sin aprobaciones pendientes" description="No hay decisiones que requieran atención humana en este momento." />
        </Card>
        : null}
      <div className={loading || loadError || groups.length === 0 ? "hidden" : "space-y-3"}>
        {groups.map((group) =>
          <Card key={group.key} className="cursor-pointer transition-colors hover:border-foreground/35" onClick={() => openGroup(group)}>
            <CardContent className="p-5">
              <div className="flex items-start gap-3">
                <div className="h-9 w-9 rounded-lg bg-warning/12 text-warning flex items-center justify-center shrink-0">
                  <FileCheck2 className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {approvalCategory(group)}
                    </span>
                    <Badge variant={priorityMeta[group.priority].variant}>
                      {priorityMeta[group.priority].label}
                    </Badge>
                    <Badge variant="warning">
                      {group.approvals.length} {group.approvals.length === 1 ? "aprobación" : "aprobaciones"}
                    </Badge>
                  </div>
                  <h2 className="font-medium text-sm mt-2">
                    {group.title}
                  </h2>
                  <p className="text-xs text-muted-foreground mt-1">
                    {group.company} · última solicitud {formatRelativeTime(group.lastRequestedAt)}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button aria-label="Más opciones" onClick={(event) => { event.stopPropagation(); setActionItem(group); }}>
                    <MoreHorizontal className="h-4 w-4 text-muted-foreground" />
                  </button>
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </div>
              </div>
            </CardContent>
          </Card>)}
        </div>
      </div>

  {openCase && (
    <div className="fixed inset-0 z-40 flex flex-col items-center gap-4 overflow-y-auto p-4 xl:flex-row xl:justify-center">
      <div className="absolute inset-0 bg-background/60 backdrop-blur-sm" onClick={closeGroup} />
      <Card className="relative z-10 my-auto flex max-h-[calc(100dvh-4rem)] w-[min(680px,100%)] shrink-0 flex-col overflow-hidden border-foreground/15 shadow-2xl">
        <div className="flex items-center gap-2 border-b px-5 py-4">
          <Mail className="h-4 w-4 text-muted-foreground" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold">
              Aprobaciones pendientes
            </p>
            <p className="text-[11px] text-muted-foreground truncate">
              {openCase.caseId ? `Caso #${openCase.caseNumber}` : "Acción"} · {openCase.title} · {openCase.company}
            </p>
          </div>
          {openCase.caseId && (
            <Link href={activeOrg.path(`/cases/${openCase.caseId}`)}>
              <Button size="sm" variant="outline">
                <ArrowUpRight />Ver caso
              </Button>
            </Link>
          )}
          <Button size="icon" variant="ghost" aria-label="Cerrar" onClick={closeGroup}>
            <X />
          </Button>
        </div>
        <div className="overflow-y-auto px-5 py-5">
          <div className="relative space-y-6 pl-6 before:absolute before:left-2 before:top-2 before:bottom-2 before:w-px before:bg-border">
            {openCase.approvals.map((approval, index) => (
              <article key={approval.id} className="relative">
                <span className="absolute -left-6 top-1 flex h-4.5 w-4.5 items-center justify-center rounded-full bg-warning/15 text-warning">
                  <FileCheck2 className="h-2.5 w-2.5" />
                </span>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-semibold">
                    Solicitud {index + 1}
                  </span>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {formatDateTime(approval.requestedAt)}
                  </span>
                  <Badge variant={priorityMeta[approval.priority].variant}>
                    {priorityMeta[approval.priority].label}
                  </Badge>
                </div>
                <div className="mt-3 rounded-md border border-warning/20 bg-warning/5 p-3">
                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground mb-2">
                    Motivo del agente
                  </p>
                  <p className="text-xs leading-relaxed">
                    {approval.reason}
                  </p>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => setDraftApprovalId(draftApprovalId === approval.id ? null : approval.id)}>
                    <Eye />{draftApprovalId === approval.id ? "Ocultar detalle" : approval.actionType ? "Ver detalle" : "Ver borrador"}
                  </Button>
                  <Button size="sm" onClick={() => void decide(approval, "approve_email")} disabled={processing === approval.id}>
                    <Check />{processing === approval.id ? "Enviando..." : approval.actionType ? "Aprobar" : "Aprobar y enviar"}
                  </Button>
                  <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => setRejecting(approval)} disabled={processing === approval.id}>
                    <X />Rechazar
                  </Button>
                </div>
              </article>
            ))}
          </div>
          <div className="mt-6 rounded-md border bg-primary/10 p-3">
            <div className="flex gap-2">
              <Sparkles className="h-4 w-4 text-primary shrink-0" />
              <p className="text-xs leading-relaxed text-primary">
                La IA ha validado el tono, los datos del cliente y la intención de respuesta. No se muestra razonamiento interno.
              </p>
            </div>
          </div>
          {feedback && (
            <p role="status" className="text-xs text-muted-foreground mt-4 flex gap-2">
              <CheckCircle2 className="h-4 w-4 text-success shrink-0" />
              {feedback}
            </p>
          )}
        </div>
      </Card>
      {draftApproval && (
      <div
        ref={draftPanelRef}
        className={draftPos
          ? "fixed z-50 w-[min(460px,calc(100vw-2rem))]"
          : "fixed inset-x-0 bottom-0 z-50 w-full xl:static xl:z-10 xl:my-auto xl:w-[min(460px,100%)] xl:shrink-0"}
        style={draftPos ? { left: draftPos.x, top: draftPos.y } : undefined}
      >
      <Card className="max-h-[75dvh] overflow-y-auto border-foreground/15 shadow-2xl max-xl:rounded-b-none max-xl:border-b-0 xl:max-h-[calc(100dvh-4rem)]">
        <CardContent className="p-5">
          <div
            className="flex items-center gap-2 pb-4 border-b cursor-move select-none touch-none"
            onPointerDown={beginDraftDrag}
          >
            <Mail className="h-4 w-4 text-muted-foreground" />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold">
                {draftApproval.actionType ? "Detalle de la solicitud" : "Borrador de respuesta"}
              </p>
              <p className="text-[11px] text-muted-foreground truncate">
                Caso #{draftApproval.caseNumber} · {draftApproval.company}
                {openCase ? ` · Solicitud ${openCase.approvals.findIndex((item) => item.id === draftApproval.id) + 1}` : ""}
              </p>
            </div>
            <Grip className="h-4 w-4 text-muted-foreground" />
            <Button size="icon" variant="ghost" aria-label="Cerrar borrador" onClick={() => { setDraftApprovalId(null); setEditingId(null); }}>
              <X />
            </Button>
          </div>
          <div className="mt-5">
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground mb-2">
              Contenido propuesto
            </p>
            {editingId === draftApproval.id ? (
              <>
                <textarea
                  value={draftText}
                  onChange={(event) => setDraftText(event.target.value)}
                  autoFocus
                  rows={14}
                  className="w-full rounded-md border bg-background p-4 text-xs leading-6 outline-none focus:ring-2 focus:ring-ring"
                />
                <div className="mt-2 flex gap-2">
                  <Button variant="outline" size="sm" className="flex-1" onClick={() => setEditingId(null)} disabled={savingDraft}>
                    Cancelar
                  </Button>
                  <Button size="sm" className="flex-1" onClick={() => void saveDraft(draftApproval)} disabled={savingDraft || !draftText.trim()}>
                    {savingDraft ? "Guardando..." : "Guardar borrador"}
                  </Button>
                </div>
              </>
            ) : (
              <div className="rounded-md border bg-muted/20 p-4 text-xs leading-6">
                <MarkdownMessage content={draftApproval.draft} />
              </div>
            )}
          </div>
          {editingId !== draftApproval.id && (
            <div className="mt-5 flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => startEditing(draftApproval)}>
                <Pencil />Editar
              </Button>
              <Button className="flex-1" onClick={() => void decide(draftApproval, "approve_email")} disabled={processing === draftApproval.id}>
                <Check />{processing === draftApproval.id ? "Enviando..." : draftApproval.actionType ? "Aprobar" : "Aprobar y enviar"}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
      </div>
      )}
    </div>
  )}
  </>
  );
}
