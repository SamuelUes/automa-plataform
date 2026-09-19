"use client";

import { useState } from "react";
import { z } from "zod";
import { Mail } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatRelativeTime } from "@/lib/utils";

export type CaseEmailOption = {
  id: string;
  subject: string | null;
  senderName: string | null;
  senderEmail: string | null;
  receivedAt: string | null;
  direction: "inbound" | "outbound" | null;
  caseId: string | null;
};

const schema = z.object({ title: z.string().trim().min(1, "El título es obligatorio").max(500), description: z.string().trim().max(5000).optional(), priority: z.enum(["low", "normal", "high", "urgent"]), emailIds: z.array(z.string()) });
export type CaseFormValues = z.infer<typeof schema>;

export function CaseForm({ onSubmit, onCancel, submitting = false, emailOptions = [] }: { onSubmit: (values: CaseFormValues) => Promise<void> | void; onCancel: () => void; submitting?: boolean; emailOptions?: CaseEmailOption[] }) {
  const [values, setValues] = useState<CaseFormValues>({ title: "", description: "", priority: "normal", emailIds: [] });
  const [error, setError] = useState<string | null>(null);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const result = schema.safeParse(values);
    if (!result.success) { setError(result.error.issues[0]?.message || "Revisa los datos."); return; }
    setError(null); await onSubmit(result.data);
  }
  return (
    <form onSubmit={submit} className="grid gap-4">
    <label className="grid gap-1.5 text-sm">Título
      <Input value={values.title} onChange={(e) => setValues((v) => ({ ...v, title: e.target.value }))} aria-invalid={Boolean(error)} /></label>
    <label className="grid gap-1.5 text-sm">Descripción
      <textarea value={values.description} onChange={(e) => setValues((v) => ({ 
        ...v, 
        description: e.target.value 
      }))} className="min-h-24 rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring" /></label>
    
    <label className="grid gap-1.5 text-sm">Prioridad
      <select value={values.priority} onChange={(e) => setValues((v) => ({ 
        ...v, 
        priority: e.target.value as CaseFormValues["priority"] 
      }))} className="h-9 rounded-md border bg-background px-3 text-sm">
        <option value="low">Baja</option>
        <option value="normal">Normal</option>
        <option value="high">Alta</option>
        <option value="urgent">Urgente</option>
      </select>
    </label>

    {emailOptions.length > 0 && (
      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">Correos para asociar <span className="font-normal text-muted-foreground">(opcional)</span></legend>
        <p className="-mt-1 text-xs leading-relaxed text-muted-foreground">Selecciona uno o varios. Los correos seleccionados quedarán vinculados a este caso.</p>
        <div className="max-h-52 overflow-y-auto rounded-xl border bg-muted/20 p-1.5">
          <div className="grid gap-1">
            {emailOptions.map((email) => {
              const checked = values.emailIds.includes(email.id);
              const sender = email.senderName || email.senderEmail || "Remitente sin identificar";
              return (
                <label key={email.id} className={`group flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${checked ? "border-primary/30 bg-primary/5" : "border-transparent hover:border-border hover:bg-background"}`}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => setValues((current) => ({ ...current, emailIds: checked ? current.emailIds.filter((id) => id !== email.id) : [...current.emailIds, email.id] }))}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                        {email.subject || "Sin asunto"}
                      </span>
                      {email.receivedAt && <span className="shrink-0 text-[11px] text-muted-foreground">
                        {formatRelativeTime(email.receivedAt)}
                      </span>}
                    </span>
                    <span className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                      <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {sender}{email.senderName && email.senderEmail ? ` · ${email.senderEmail}` : ""}
                      </span>
                    </span>
                    {email.caseId && <Badge variant="warning" className="mt-2">Ya asociado a otro caso</Badge>}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      </fieldset>
    )}

    {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
    <div className="flex justify-end gap-2">
      <Button type="button" variant="outline" onClick={onCancel}>Cancelar</Button>
      <Button type="submit" disabled={submitting}>{submitting ? "Guardando..." : "Crear caso"}</Button>
    </div>
  </form>
  );
}
