"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Mail, MapPin, Pencil, Phone, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { OperationDialog, OperationDialogContent, OperationDialogDescription, OperationDialogHeader, OperationDialogTitle } from "@/components/dashboard/operation-dialog";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { createClient } from "@/lib/supabase/client";

type Contact = { 
  id: string; 
  name: string | null; 
  email: string | null; 
  phone: string | null; 
  company: string | null; 
  physical_address: string | null; 
  created_at: string 
};
type ContactForm = { 
  name: string; 
  email: string; 
  phone: string; 
  company: string; 
  physical_address: string 
};
const emptyForm: ContactForm = { 
  name: "", 
  email: "", 
  phone: "", 
  company: "", 
  physical_address: "" 
};

export default function ContactsPage() {
  const router = useRouter();
  const contactIdFromUrl = useSearchParams().get("contactId");
  const openedContactIdRef = useRef<string | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [form, setForm] = useState<ContactForm>(emptyForm);
  const [saving, setSaving] = useState(false);

  const loadContacts = useCallback(async () => {
    setLoading(true);
    const { data, error } = await (createClient() as any).from("contacts").select("id,name,email,phone,company,physical_address,created_at").order("name", { ascending: true, nullsFirst: false });
    setLoadError(Boolean(error));
    if (!error) setContacts((data ?? []) as Contact[]);
    setLoading(false);
  }, []);

  useEffect(() => { void loadContacts(); }, [loadContacts]);

  useEffect(() => {
    if (!contactIdFromUrl) {
      openedContactIdRef.current = null;
      return;
    }
    if (loading || openedContactIdRef.current === contactIdFromUrl) return;
    const contact = contacts.find((item) => item.id === contactIdFromUrl);
    if (!contact) return;
    openedContactIdRef.current = contact.id;
    setEditing(contact);
    setForm({ name: contact.name || "", email: contact.email || "", phone: contact.phone || "", company: contact.company || "", physical_address: contact.physical_address || "" });
    setDialogOpen(true);
    router.replace("/contacts", { scroll: false });
  }, [contactIdFromUrl, contacts, loading, router]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return contacts;
    return contacts.filter((contact) => [
      contact.name, 
      contact.email, 
      contact.phone, 
      contact.company, 
      contact.physical_address
    ].some((value) => value?.toLowerCase().includes(normalized)));
  }, [contacts, query]);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setDialogOpen(true);
  }

  function openEdit(contact: Contact) {
    setEditing(contact);
    setForm({ name: contact.name || "", email: contact.email || "", phone: contact.phone || "", company: contact.company || "", physical_address: contact.physical_address || "" });
    setDialogOpen(true);
  }

  async function saveContact(event: React.FormEvent) {
    event.preventDefault();
    const name = form.name.trim();
    const email = form.email.trim().toLowerCase();
    if (!name && !email) { toast.error("Indica al menos un nombre o correo."); return; }
    setSaving(true);
    const client = createClient() as any;
    const payload = { name: name || null, email: email || null, phone: form.phone.trim() || null, company: form.company.trim() || null, physical_address: form.physical_address.trim() || null };
    const result = editing
      ? await client.from("contacts").update(payload).eq("id", editing.id)
      : await (async () => {
          const { data: { user } } = await client.auth.getUser();
          if (!user) return { error: new Error("No hay una sesión activa.") };
          const { data: profile, error: profileError } = await client.from("users").select("organization_id").eq("id", user.id).single();
          if (profileError) return { error: profileError };
          return client.from("contacts").insert({ ...payload, organization_id: profile.organization_id });
        })();
    setSaving(false);
    if (result.error) { toast.error(result.error.message || "No se pudo guardar el cliente."); return; }
    toast.success(editing ? "Cliente actualizado." : "Cliente creado.");
    setDialogOpen(false);
    await loadContacts();
  }

  async function deleteContact(contact: Contact) {
    if (!window.confirm(`¿Eliminar a ${contact.name || contact.email || "este cliente"}?`)) return;
    const { error } = await (createClient() as any).from("contacts").delete().eq("id", contact.id);
    if (error) { toast.error(error.message || "No se pudo eliminar el cliente."); return; }
    toast.success("Cliente eliminado.");
    await loadContacts();
  }

  return <div className="mx-auto w-full max-w-7xl space-y-6 p-4 md:p-6 lg:p-8">
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div><p className="text-xs font-mono uppercase tracking-[.16em] text-muted-foreground">Directorio</p><h1 className="mt-2 text-2xl font-semibold tracking-tight">Clientes</h1><p className="mt-1 text-sm text-muted-foreground">Consulta y administra los clientes disponibles para vincular a tus casos.</p></div>
      <Button onClick={openCreate}><Plus />Nuevo cliente</Button>
    </div>
    <Card>
      <CardHeader className="gap-4 sm:flex-row sm:items-center sm:justify-between"><CardTitle className="text-base">Todos los clientes <span className="ml-2 text-xs font-normal text-muted-foreground">{filtered.length}</span></CardTitle><div className="relative w-full sm:max-w-xs"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar cliente..." className="pl-9" aria-label="Buscar clientes" /></div></CardHeader>
      <CardContent className="p-0">
        {loading ? <LoadingState /> : loadError ? <ErrorState message="No se pudieron cargar los clientes." onRetry={() => void loadContacts()} /> : !filtered.length ? <EmptyState title={query ? "Sin resultados" : "Aún no hay clientes"} description={query ? "Prueba con otro término de búsqueda." : "Crea el primer cliente para poder vincularlo a tus casos."} action={!query ? <Button onClick={openCreate}><Plus />Crear cliente</Button> : undefined} /> : <>
          <div className="md:hidden">
            {filtered.map((contact) => <div key={contact.id} className="border-t p-4 first:border-t-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium truncate">{contact.name || "Sin nombre"}</p>
                  <p className="text-xs text-muted-foreground truncate">{contact.company || "Sin empresa"}</p>
                </div>
                <div className="flex gap-1">
                  <Button variant="ghost" size="icon" aria-label="Editar cliente" onClick={() => openEdit(contact)}><Pencil /></Button>
                  <Button variant="ghost" size="icon" aria-label="Eliminar cliente" onClick={() => void deleteContact(contact)}><Trash2 /></Button>
                </div>
              </div>
              <div className="mt-3 grid gap-1 text-xs text-muted-foreground">
                {contact.email && <span className="flex items-center gap-2">
                  <Mail className="h-3.5 w-3.5" />
                  {contact.email}
                </span>}
                {contact.phone && <span className="flex items-center gap-2">
                  <Phone className="h-3.5 w-3.5" />
                  {contact.phone}
                </span>}
                {contact.physical_address && <span className="flex items-start gap-2">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{contact.physical_address}</span>
                </span>}
              </div>
            </div>)}
          </div>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-t text-left text-xs text-muted-foreground">
                  <th className="px-5 py-3 font-medium">Cliente</th>
                  <th className="px-3 py-3 font-medium">Empresa</th>
                  <th className="px-3 py-3 font-medium">Correo</th>
                  <th className="px-3 py-3 font-medium">Teléfono</th>
                  <th className="px-3 py-3 font-medium">Dirección física</th>
                  <th className="px-5 py-3 text-right font-medium">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((contact) => <tr key={contact.id} className="border-t hover:bg-muted/25">
                  <td className="px-5 py-4 font-medium">{contact.name || "Sin nombre"}</td>
                  <td className="px-3 py-4 text-muted-foreground">{contact.company || "—"}</td>
                  <td className="px-3 py-4 text-muted-foreground">{contact.email || "—"}</td>
                  <td className="px-3 py-4 text-muted-foreground">{contact.phone || "—"}</td>
                  <td className="max-w-xs px-3 py-4 text-muted-foreground">{contact.physical_address || "—"}</td>
                  <td className="px-5 py-4">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="icon" aria-label="Editar cliente" onClick={() => openEdit(contact)}>
                        <Pencil />
                      </Button>
                      <Button variant="ghost" size="icon" aria-label="Eliminar cliente" onClick={() => void deleteContact(contact)}>
                        <Trash2 />
                      </Button>
                    </div>
                  </td>
                </tr>)}
              </tbody>
            </table>
          </div>
        </>}
      </CardContent>
    </Card>
    <OperationDialog open={dialogOpen} onOpenChange={setDialogOpen}>
      <OperationDialogContent className="max-w-lg">
        <OperationDialogHeader>
          <OperationDialogTitle>{editing ? "Editar cliente" : "Nuevo cliente"}</OperationDialogTitle>
          <OperationDialogDescription>Completa los datos que quieras guardar para reutilizarlos en tus casos.</OperationDialogDescription>
        </OperationDialogHeader>
        <form onSubmit={saveContact} className="grid gap-4">
          <label className="grid gap-1.5 text-sm">
            Nombre
            <Input value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} maxLength={240} autoFocus disabled={saving} />
          </label>
          <label className="grid gap-1.5 text-sm">
            Correo electrónico
            <Input type="email" value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} maxLength={320} disabled={saving} />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1.5 text-sm">
              Empresa
              <Input value={form.company} onChange={(event) => setForm((current) => ({ ...current, company: event.target.value }))} maxLength={240} disabled={saving} />
            </label>
            <label className="grid gap-1.5 text-sm">
              Teléfono
              <Input value={form.phone} onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))} maxLength={80} disabled={saving} />
            </label>
          </div>
          <label className="grid gap-1.5 text-sm">
            Dirección física
            <textarea value={form.physical_address} onChange={(event) => setForm((current) => ({ ...current, physical_address: event.target.value }))} maxLength={1000} rows={3} disabled={saving} className="rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring" />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>Cancelar</Button>
            <Button type="submit" disabled={saving}>{saving ? "Guardando..." : editing ? "Guardar cambios" : "Crear cliente"}</Button>
          </div>
        </form>
      </OperationDialogContent>
    </OperationDialog>
  </div>;
}
