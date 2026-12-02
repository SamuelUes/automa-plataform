"use client";

import { useCallback, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchableCombobox } from "@/components/dashboard/searchable-combobox";
import { OperationDialog, OperationDialogContent, OperationDialogDescription, OperationDialogHeader, OperationDialogTitle } from "@/components/dashboard/operation-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createClient } from "@/lib/supabase/client";
import { useActiveOrganization } from "@/lib/use-active-organization";
import { priorityLabels, statusLabels } from "@/components/cases/status-badge";
import type { CaseStatus, PriorityLevel } from "@/types/database";
import { Plus, Save, X } from "lucide-react";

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
  requires_amount: z.boolean(),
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
  const activeOrg = useActiveOrganization();
  const [values, setValues] = useState<CaseEditFormValues>({
    title: "",
    description: "",
    priority: "normal",
    status: "new",
    contact_id: "",
    assigned_to: "",
    department_id: "",
    amount: "",
    requires_amount: false,
    deadline: "",
    ...defaultValues,
  });
  const [error, setError] = useState<string | null>(null);
  const [contactDialogOpen, setContactDialogOpen] = useState(false);
  const [contactForm, setContactForm] = useState({ name: "", email: "", phone: "", company: "", physical_address: "" });
  const [contactError, setContactError] = useState<string | null>(null);
  const [creatingContact, setCreatingContact] = useState(false);

  const searchContacts = useCallback(async (query: string) => {
    const request = (createClient() as any).from("contacts").select("id,name,company,email").eq("organization_id", activeOrg.organizationId || "").order("name").limit(20);
    const { data } = query ? await request.or(`name.ilike.%${query}%,company.ilike.%${query}%,email.ilike.%${query}%`) : await request;
    return (data ?? []).map((item: any) => ({ value: item.id, label: item.name || item.email || "Contacto sin nombre", description: item.company || item.email || undefined }));
  }, [activeOrg.organizationId]);
  const searchUsers = useCallback(async (query: string) => {
    const request = (createClient() as any).from("organization_members").select("user:users(id,full_name,email)").eq("organization_id", activeOrg.organizationId || "").eq("is_active", true).limit(100);
    const { data } = query ? await request.or(`full_name.ilike.%${query}%,email.ilike.%${query}%`) : await request;
    return (data ?? []).map((membership: any) => Array.isArray(membership.user) ? membership.user[0] : membership.user).filter(Boolean).filter((item: any) => !query || `${item.full_name || ""} ${item.email || ""}`.toLowerCase().includes(query.toLowerCase())).slice(0, 20).map((item: any) => ({ value: item.id, label: item.full_name || item.email || "Usuario sin nombre", description: item.email || undefined }));
  }, [activeOrg.organizationId]);
  const searchDepartments = useCallback(async (query: string) => {
    const request = (createClient() as any).from("departments").select("id,name").eq("organization_id", activeOrg.organizationId || "").eq("is_active", true).order("name").limit(20);
    const { data } = query ? await request.ilike("name", `%${query}%`) : await request;
    return (data ?? []).map((item: any) => ({ value: item.id, label: item.name }));
  }, [activeOrg.organizationId]);

  async function createContact(event: React.FormEvent) {
    event.preventDefault();
    const name = contactForm.name.trim();
    const email = contactForm.email.trim().toLowerCase();
    if (!name && !email) {
      setContactError("Indica al menos un nombre o correo.");
      return;
    }
    setCreatingContact(true);
    setContactError(null);
    try {
      const client = createClient();
      const { data: { user } } = await client.auth.getUser();
      if (!user) throw new Error("No hay una sesión activa.");
      if (!activeOrg.organizationId) throw new Error("Organización no disponible.");
      const { data: contact, error: contactInsertError } = await (client as any).from("contacts").insert({
        organization_id: activeOrg.organizationId,
        name: name || null,
        email: email || null,
        phone: contactForm.phone.trim() || null,
        company: contactForm.company.trim() || null,
        physical_address: contactForm.physical_address.trim() || null,
      }).select("id,name,email,company").single();
      if (contactInsertError) throw contactInsertError;
      setValues((current) => ({ ...current, contact_id: contact.id }));
      setContactForm({ name: "", email: "", phone: "", company: "", physical_address: "" });
      setContactDialogOpen(false);
    } catch (contactCreationError) {
      setContactError(contactCreationError instanceof Error ? contactCreationError.message : "No se pudo crear el cliente.");
    } finally {
      setCreatingContact(false);
    }
  }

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
      <div className="grid gap-1.5 text-sm">
        <label>Cliente</label>
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <SearchableCombobox value={values.contact_id || ""} onChange={(contact_id) => setValues((v) => ({ ...v, contact_id }))} onSearch={searchContacts} placeholder="Busca por nombre, empresa o correo" aria-label="Cliente" disabled={submitting}
              initialOption={values.contact_id && optionLabels?.contact ? { value: values.contact_id, label: optionLabels.contact } : null} />
          </div>
          <Button type="button" variant="outline" size="icon" aria-label="Crear cliente" title="Crear cliente" onClick={() => { setContactError(null); setContactDialogOpen(true); }} disabled={submitting}>
            <Plus />
          </Button>
        </div>
      </div>
      <OperationDialog open={contactDialogOpen} onOpenChange={setContactDialogOpen}>
        <OperationDialogContent className="max-w-lg">
          <OperationDialogHeader>
            <OperationDialogTitle>Crear cliente</OperationDialogTitle>
            <OperationDialogDescription>Guarda el cliente y selecciónalo automáticamente en este caso.</OperationDialogDescription>
          </OperationDialogHeader>
          <form onSubmit={createContact} className="grid gap-4">
            <label className="grid gap-1.5 text-sm">Nombre
              <Input value={contactForm.name} onChange={(event) => setContactForm((current) => ({ ...current, name: event.target.value }))} disabled={creatingContact} maxLength={240} autoFocus />
            </label>
            <label className="grid gap-1.5 text-sm">Correo electrónico
              <Input type="email" value={contactForm.email} onChange={(event) => setContactForm((current) => ({ ...current, email: event.target.value }))} disabled={creatingContact} maxLength={320} />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1.5 text-sm">Empresa
                <Input value={contactForm.company} onChange={(event) => setContactForm((current) => ({ ...current, company: event.target.value }))} disabled={creatingContact} maxLength={240} />
              </label>
              <label className="grid gap-1.5 text-sm">Teléfono
                <Input value={contactForm.phone} onChange={(event) => setContactForm((current) => ({ ...current, phone: event.target.value }))} disabled={creatingContact} maxLength={80} />
              </label>
            </div>
            <label className="grid gap-1.5 text-sm">Dirección física
              <textarea value={contactForm.physical_address} onChange={(event) => setContactForm((current) => ({ ...current, physical_address: event.target.value }))} disabled={creatingContact} maxLength={1000} rows={3} className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring" />
            </label>
            {contactError && <p className="text-xs text-destructive" role="alert">{contactError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setContactDialogOpen(false)} disabled={creatingContact}>Cancelar</Button>
              <Button type="submit" disabled={creatingContact}>{creatingContact ? "Creando..." : "Crear cliente"}</Button>
            </div>
          </form>
        </OperationDialogContent>
      </OperationDialog>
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
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={values.requires_amount} onChange={(event) => setValues((current) => ({ ...current, requires_amount: event.target.checked }))} disabled={submitting} className="h-4 w-4 accent-primary" />
        Requiere monto
      </label>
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
