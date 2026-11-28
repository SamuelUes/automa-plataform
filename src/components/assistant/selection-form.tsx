"use client";

import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";

export type AssistantFormOption = { value: string; label: string; description?: string };
export type AssistantFormField = { id: string; label: string; type?: "select"; required?: boolean; options: AssistantFormOption[] };
export type AssistantFormDecision = "consult" | "confirm" | "reject" | "validate" | "select";
export type AssistantSelectionForm = {
  type: "selection_form";
  title: string;
  description?: string;
  submit_label?: string;
  decision?: AssistantFormDecision;
  fields: AssistantFormField[];
  action: { type: string; requires_confirmation?: boolean; input_data?: Record<string, unknown> };
};

export function SelectionForm({ form, onSubmit, onReject, submitted = false }: { form: AssistantSelectionForm; onSubmit: (values: Record<string, string>) => Promise<void> | void; onReject?: () => Promise<void> | void; submitted?: boolean }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const complete = form.fields.every((field) => !field.required || values[field.id]);

  async function submit() {
    if (!complete || submitting || submitted) return;
    setSubmitting(true);
    try { await onSubmit(values); } finally { setSubmitting(false); }
  }

  return <Card className="mt-4 rounded-[18px] border-border/80 bg-card p-3.5 shadow-sm">
    <div className="mb-3 flex items-start gap-3">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-primary/10 text-primary">
        <Check className="h-4 w-4" />
      </div>
      <div>
        <h3 className="text-[13.5px] font-bold">
          {form.title}
        </h3>{form.description ?
       <p className="mt-1 text-[11.5px] leading-[1.4] text-muted-foreground">
        {form.description}
        </p> : null}
      </div>
    </div>
    <div className="grid gap-3">
      {form.fields.map((field) => <div key={field.id} className="grid gap-1.5">
        <Label>{field.label}{field.required ? " *" : ""}</Label>
        <div className="grid gap-1.5" role="radiogroup" aria-label={field.label}>
          {field.options.map((option) => {
            const selected = values[field.id] === option.value;
            return <button key={option.value} type="button" role="radio" aria-checked={selected} disabled={submitted || submitting} onClick={() => setValues((current) => ({ ...current, [field.id]: option.value }))} className={`flex min-h-[46px] w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-[12.5px] font-semibold transition-colors disabled:opacity-60 ${selected ? "border-primary bg-primary/5" : "hover:bg-muted/50"}`}>
              <span className={`relative h-[18px] w-[18px] shrink-0 rounded-full border-2 transition-colors ${selected ? "border-primary" : "border-border"}`} aria-hidden="true">
                {selected ? <span className="absolute inset-[3px] rounded-full bg-primary" /> : null}
              </span>
              <span className="min-w-0 flex-1">
                {option.label}
                {option.description ? <small className="mt-0.5 block text-[10.5px] font-normal text-muted-foreground">{option.description}</small> : null}
              </span>
            </button>;
          })}
        </div>
      </div>)}
    </div>
    <div className="mt-3 grid gap-2">
      <Button className="h-[46px] w-full rounded-xl" type="button" onClick={() => void submit()} disabled={!complete || submitted || submitting}>
        {submitting ? <>
          <Loader2 className="animate-spin" /> Enviando...
        </> : submitted ? "Enviado" : (form.submit_label || "Continuar")}
      </Button>
      {onReject ?
        <Button className="h-[46px] w-full rounded-xl" type="button" variant="outline" onClick={() => void onReject()} disabled={submitted || submitting}>
          Rechazar
        </Button> : null}
    </div>
  </Card>;
}
