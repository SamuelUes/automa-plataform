"use client";

import { useState } from "react";
import { Briefcase, CalendarClock, CalendarPlus, CalendarX, Check, CheckCircle2, FileText, Link2, Loader2, Mail, Send, ShieldCheck, XCircle, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AssistantSelectionForm } from "@/components/assistant/selection-form";

export type ConfirmationResolution = "confirmed" | "rejected";

const ACTION_META: Record<string, { label: string; icon: LucideIcon }> = {
  schedule_meeting: { label: "Agendar reunión", icon: CalendarPlus },
  update_meeting: { label: "Actualizar evento", icon: CalendarClock },
  cancel_meeting: { label: "Cancelar evento", icon: CalendarX },
  create_case: { label: "Crear caso", icon: Briefcase },
  link_emails_to_case: { label: "Vincular correos", icon: Link2 },
  link_document_to_case: { label: "Vincular documento", icon: Link2 },
  send_email: { label: "Enviar correo", icon: Send },
  create_email_draft: { label: "Preparar borrador", icon: Mail },
  create_document: { label: "Crear documento", icon: FileText },
};

export function actionTypeLabel(type?: string) {
  if (!type) return "Acción";
  return ACTION_META[type]?.label || type.replace(/_/g, " ");
}

export function actionDescription(description: string | undefined | null, actionType?: string, fallback = "Revisa los datos antes de continuar.") {
  const text = (description || "").trim();
  if (!text) return fallback;
  const normalized = text.toLowerCase().replace(/[\s-]+/g, "_");
  if (normalized === (actionType || "").toLowerCase() || /^[a-z0-9_]+$/.test(normalized)) return fallback;
  return text;
}

export function ConfirmationCard({ form, onConfirm, onReject, resolution }: {
  form: AssistantSelectionForm;
  onConfirm: () => Promise<void> | void;
  onReject: () => Promise<void> | void;
  resolution?: ConfirmationResolution | null;
}) {
  const [pending, setPending] = useState(false);
  const busy = pending || Boolean(resolution);
  const actionType = form.action?.type || "";
  const meta = ACTION_META[actionType];
  const ActionIcon = meta?.icon || ShieldCheck;
  const actionLabel = meta?.label || actionTypeLabel(actionType);

  async function run(action: () => Promise<void> | void) {
    if (busy) return;
    setPending(true);
    try { await action(); } finally { setPending(false); }
  }

  return <section className={`mt-3 overflow-hidden rounded-2xl border ${resolution === "confirmed" ? "border-success/40 bg-success/[0.08]" : resolution === "rejected" ? "border-border/70 bg-muted/40" : "border-warning/40 bg-warning/[0.08]"}`} aria-label="Confirmación requerida">
    <div className="flex items-start gap-3 px-4 pt-4">
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] ${resolution === "confirmed" ? "bg-success/15 text-success" : resolution === "rejected" ? "bg-muted text-muted-foreground" : "bg-warning/15 text-warning"}`}>
        <ShieldCheck className="h-[18px] w-[18px]" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-[13px] font-bold leading-tight">Confirmación requerida</p>
          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${resolution === "confirmed" ? "border-success/30 bg-success/10 text-success" : resolution === "rejected" ? "border-border/70 bg-muted text-muted-foreground" : "border-warning/40 bg-warning/10 text-foreground"}`}>
            <ActionIcon className="h-3 w-3" />
            {actionLabel}
          </span>
        </div>
        <p className="mt-1 text-[11.5px] leading-[1.45] text-muted-foreground">
          {actionDescription(form.description, actionType)}
        </p>
      </div>
    </div>
    <div className="px-4 pb-4 pt-3">
      {resolution ? (
        <p className={`flex items-center gap-2 border-t pt-3 text-[12.5px] font-bold ${resolution === "confirmed" ? "border-success/25 text-success" : "border-border/60 text-muted-foreground"}`}>
          {resolution === "confirmed" ? <><CheckCircle2 className="h-4 w-4" />Confirmación enviada</> : <><XCircle className="h-4 w-4" />Rechazo enviado</>}
        </p>
      ) : (
        <div className="flex gap-2">
          <Button
            className="h-10 flex-1 rounded-[10px] border-border bg-card text-xs font-bold normal-case tracking-normal hover:bg-destructive/10 hover:text-destructive"
            type="button" variant="outline" onClick={() => void run(onReject)} disabled={pending}
          >
            Rechazar
          </Button>
          <Button
            className="h-10 flex-[1.6] rounded-[10px] text-xs font-bold normal-case tracking-normal"
            type="button" onClick={() => void run(onConfirm)} disabled={pending}
          >
            {pending ? <Loader2 className="animate-spin" /> : <Check />}
            {pending ? "Enviando..." : (form.submit_label || "Confirmar")}
          </Button>
        </div>
      )}
      {!resolution && <p className="mt-2 text-[10.5px] leading-[1.4] text-muted-foreground">No se aplicará ningún cambio hasta que confirmes.</p>}
    </div>
  </section>;
}
