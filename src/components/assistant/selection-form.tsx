"use client";

import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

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

export function SelectionForm({ form, onSubmit, submitted = false }: { form: AssistantSelectionForm; onSubmit: (values: Record<string, string>) => Promise<void> | void; submitted?: boolean }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const complete = form.fields.every((field) => !field.required || values[field.id]);

  async function submit() {
    if (!complete || submitting || submitted) return;
    setSubmitting(true);
    try { await onSubmit(values); } finally { setSubmitting(false); }
  }

  return <Card className="mt-4 border-primary/20 bg-background/80 p-4 shadow-sm">
    <div className="mb-4 flex items-start gap-3">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
        <Check className="h-4 w-4" />
      </div>
      <div>
        <h3 className="text-sm font-semibold">
          {form.title}
        </h3>{form.description ? 
       <p className="mt-1 text-xs text-muted-foreground">
        {form.description}
        </p> : null}
      </div>
    </div>
    <div className="grid gap-4">
      {form.fields.map((field) => <div key={field.id} className="grid gap-1.5">
        <Label htmlFor={`assistant-${field.id}`}>{field.label}{field.required ? " *" : ""}</Label>
        <Select value={values[field.id] || ""} onValueChange={(value) => setValues((current) => ({ ...current, [field.id]: value }))} disabled={submitted || submitting}>
          <SelectTrigger id={`assistant-${field.id}`}>
            <SelectValue placeholder={`Selecciona ${field.label.toLowerCase()}`} />
          </SelectTrigger>
          <SelectContent>{field.options.map((option) => 
            <SelectItem key={option.value} value={option.value}>
              {option.label}{option.description ? ` — ${option.description}` : ""}
            </SelectItem>
          )}</SelectContent>
        </Select>
      </div>)}
    </div>
    <Button type="button" className="mt-4 w-full sm:w-auto" onClick={() => void submit()} disabled={!complete || submitted || submitting}>
      {submitting ? <>
        <Loader2 className="animate-spin" /> Enviando...
      </> : submitted ? "Enviado" : (form.submit_label || "Continuar")}
    </Button>
  </Card>;
}
