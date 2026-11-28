"use client";

import { useState } from "react";
import { Check, Loader2, ShieldCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AssistantSelectionForm } from "@/components/assistant/selection-form";

export type ConfirmationResolution = "confirmed" | "rejected";

export function ConfirmationCard({ form, onConfirm, onReject, resolution }: {
  form: AssistantSelectionForm;
  onConfirm: () => Promise<void> | void;
  onReject: () => Promise<void> | void;
  resolution?: ConfirmationResolution | null;
}) {
  const [pending, setPending] = useState(false);
  const busy = pending || Boolean(resolution);
  const actionLabel = form.action?.type ? form.action.type.replace(/_/g, " ") : "acción";

  async function run(action: () => Promise<void> | void) {
    if (busy) return;
    setPending(true);
    try { await action(); } finally { setPending(false); }
  }

  return <section className={`mt-3 rounded-[18px] border p-3.5 ${resolution === "confirmed" ? "border-success/40 bg-success/10" : "border-warning/40 bg-warning/10"}`} aria-label="Confirmación requerida">
    <div className="flex items-start gap-2.5">
      <span className={`flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[9px] ${resolution === "confirmed" ? "bg-success/15 text-success" : "bg-warning/15 text-warning"}`}>
        <ShieldCheck className="h-4 w-4" />
      </span>
      <div className="min-w-0">
        <p className="text-[13px] font-bold">Confirmación requerida</p>
        <p className="mt-0.5 text-[11.5px] leading-[1.4] text-muted-foreground">{form.description || "Revisa los datos antes de continuar."}</p>
      </div>
    </div>
    <div className="mt-2.5 rounded-[10px] border border-border/60 bg-background px-3 py-2.5 text-[11.5px] leading-[1.45] text-muted-foreground">
      <b className="font-semibold text-foreground">Acción:</b> {actionLabel}
    </div>
    {resolution ? (
      <p className={`mt-3 flex items-center gap-2 text-[12.5px] font-bold ${resolution === "confirmed" ? "text-success" : "text-muted-foreground"}`}>
        {resolution === "confirmed" ? <><Check className="h-4 w-4" />Acción confirmada y enviada al flujo</> : <><X className="h-4 w-4" />Acción rechazada</>}
      </p>
    ) : (
      <div className="mt-3 grid gap-2">
        <Button className="h-[46px] w-full rounded-xl" type="button" onClick={() => void run(onConfirm)} disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Check />}
          {pending ? "Enviando..." : (form.submit_label || "Confirmar acción")}
        </Button>
        <Button className="h-[46px] w-full rounded-xl" type="button" variant="outline" onClick={() => void run(onReject)} disabled={pending}>
          Rechazar
        </Button>
      </div>
    )}
  </section>;
}
