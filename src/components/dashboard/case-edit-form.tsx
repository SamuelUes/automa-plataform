"use client";

import { useCallback, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchableCombobox } from "@/components/dashboard/searchable-combobox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createClient } from "@/lib/supabase/client";
import { priorityLabels, statusLabels } from "@/components/cases/status-badge";
import type { CaseStatus, PriorityLevel } from "@/types/database";
import { Save, X } from "lucide-react";

const PRIORITIES: PriorityLevel[] = ["low", "normal", "high", "urgent", "critical"];
const STATUSES: CaseStatus[] = ["new", "evaluating", "waiting_human", "waiting_approval", "approved", "rejected", "delegated", "in_progress", "waiting_customer", "follow_up", "resolved", "waiting_verification", "closed", "cancelled"];

const schema = z.object({
  title: z.string().trim().min(1, "El título es obligatorio").max(240),
  description: z.string().trim().max(4000).optional(),
  priority: z.enum(["low", "normal", "high", "urgent", "critical"]),
  status: z.enum(["new", "evaluating", "waiting_human", "waiting_approval", "approved", "rejected", "delegated", "in_progress", "waiting_customer", "follow_up", "resolved", "waiting_verification", "closed", "cancelled"]),
  contact_id: z.string().optional(),
  assigned_to: z.string().optional(),
  department_id: z.string().optional(),
  amount: z.string().trim().regex(/^\d*\.?\d*$/, "Monto inválido").optional(),
  deadline: z.string().trim().optional(),
});
export type CaseEditFormValues = z.infer<typeof schema>;

export function CaseEditForm({ onSubmit, onCancel, submitting = false, defaultValues, optionLabels }: {
  onSubmit: (values: CaseEditFormValues) => Promise<void> | void;
  onCancel: () => void;
  submitting?: boolean;
  defaultValues?: Partial<CaseEditFormValues>;
  optionLabels?: { contact?: string; assignee?: string; department?: string };
}) {
  const [values, setValues] = useState<CaseEditFormValues>({
    title: "",
    description: "",
    priority: "normal",
    status: "new",
    contact_id: "",
    assigned_to: "",
    department_id: "",
    amount: "",
    deadline: "",
    ...defaultValues,
  });
  const [error, setError] = useState<string | null>(null);

  const searchContacts = useCallback(async (query: string) => {
    const request = (createClient() as any).from("contacts").select("id,name,company,email").order("name").limit(20);
    const { data } = query ? await request.or(`name.ilike.%${query}%,company.ilike.%${query}%,email.ilike.%${query}%`) : await request;
    return (data ?? []).map((item: any) => ({ value: item.id, label: item.name || item.email || "Contacto sin nombre", description: item.company || item.email || undefined }));
  }, []);
  const searchUsers = useCallback(async (query: string) => {
    const request = (createClient() as any).from("users").select("id,full_name,email").eq("is_active", true).order("full_name").limit(20);
    const { data } = query ? await request.or(`full_name.ilike.%${query}%,email.ilike.%${query}%`) : await request;
    return (data ?? []).map((item: any) => ({ value: item.id, label: item.full_name || item.email || "Usuario sin nombre", description: item.email || undefined }));
  }, []);
  const searchDepartments = useCallback(async (query: string) => {
    const request = (createClient() as any).from("departments").select("id,name").eq("is_active", true).order("name").limit(20);
    const { data } = query ? await request.ilike("name", `%${query}%`) : await request;
    return (data ?? []).map((item: any) => ({ value: item.id, label: item.name }));
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const result = schema.safeParse(values);
    if (!result.success) {
      setError(result.error.issues[0]?.message || "Revisa los datos.");
      return;
    }
    setError(null);
    await onSubmit(result.data);
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <label className="grid gap-1.5 text-sm">Título
        <Input value={values.title} onChange={(e) => setValues((v) => ({ ...v, title: e.target.value }))} disabled={submitting} maxLength={240} />
      </label>
      <label className="grid gap-1.5 text-sm">Descripción
        <textarea value={values.description} onChange={(e) => setValues((v) => ({ ...v, description: e.target.value }))} rows={3} className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring" disabled={submitting} />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1.5 text-sm">Prioridad
          <Select value={values.priority} onValueChange={(priority) => setValues((v) => ({ ...v, priority: priority as PriorityLevel }))} disabled={submitting}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {PRIORITIES.map((priority) => <SelectItem key={priority} value={priority}>{priorityLabels[priority]}</SelectItem>)}
            </SelectContent>
          </Select>
        </label>
        <label className="grid gap-1.5 text-sm">Estado
          <Select value={values.status} onValueChange={(status) => setValues((v) => ({ ...v, status: status as CaseStatus }))} disabled={submitting}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUSES.map((status) => <SelectItem key={status} value={status}>
                {statusLabels[status]}
            </SelectItem>)}
            </SelectContent>
          </Select>
        </label>
      </div>
      <label className="grid gap-1.5 text-sm">Cliente
        <SearchableCombobox value={values.contact_id || ""} onChange={(contact_id) => setValues((v) => ({ ...v, contact_id }))} onSearch={searchContacts} placeholder="Busca por nombre, empresa o correo" aria-label="Cliente" disabled={submitting}
          initialOption={values.contact_id && optionLabels?.contact ? { value: values.contact_id, label: optionLabels.contact } : null} />
      </label>
      <label className="grid gap-1.5 text-sm">Responsable
        <SearchableCombobox value={values.assigned_to || ""} onChange={(assigned_to) => setValues((v) => ({ ...v, assigned_to }))} onSearch={searchUsers} placeholder="Busca por nombre o correo" aria-label="Responsable" disabled={submitting}
          initialOption={values.assigned_to && optionLabels?.assignee ? { value: values.assigned_to, label: optionLabels.assignee } : null} />
      </label>
      <label className="grid gap-1.5 text-sm">Departamento
        <SearchableCombobox value={values.department_id || ""} onChange={(department_id) => setValues((v) => ({ ...v, department_id }))} onSearch={searchDepartments} placeholder="Busca un departamento" aria-label="Departamento" disabled={submitting}
          initialOption={values.department_id && optionLabels?.department ? { value: values.department_id, label: optionLabels.department } : null} />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1.5 text-sm">Monto
          <Input value={values.amount} onChange={(e) => setValues((v) => ({ ...v, amount: e.target.value }))} inputMode="decimal" placeholder="0.00" disabled={submitting} />
        </label>
        <label className="grid gap-1.5 text-sm">Fecha límite
          <Input type="date" value={values.deadline} onChange={(e) => setValues((v) => ({ ...v, deadline: e.target.value }))} disabled={submitting} />
        </label>
      </div>
      {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel}>
          <X />Cancelar
        </Button>
        <Button type="submit" disabled={submitting}>
          <Save />{submitting ? "Guardando..." : "Guardar cambios"}
        </Button>
      </div>
    </form>
  );
}
