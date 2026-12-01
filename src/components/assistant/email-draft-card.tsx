"use client";

import { useRef, useState } from "react";
import { ArrowRight, Mail } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { createAction, getOperationError } from "@/lib/actions";
import type { AssistantMessage } from "@/lib/assistant-demo-data";
import { EmailComposeForm, type ComposeMailbox, type EmailComposeValues } from "@/components/dashboard/email-compose-form";
import { OperationDialog, OperationDialogContent, OperationDialogDescription, OperationDialogHeader, OperationDialogTitle } from "@/components/dashboard/operation-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type Draft = NonNullable<AssistantMessage["draft"]>;
const labels: Record<string, string> = { draft: "Borrador", pending_review: "Pendiente de revisión", approved: "Aprobado", rejected: "Rechazado", sent: "Enviado", discarded: "Descartado" };

export function EmailDraftCard({ draft, conversationId }: { draft: Draft; conversationId: string | null }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [resolution, setResolution] = useState<"rejected" | "submitted" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mailboxes, setMailboxes] = useState<ComposeMailbox[]>([]);
  const [connectionId, setConnectionId] = useState("");
  const [initial, setInitial] = useState<Partial<EmailComposeValues>>({});
  const [emailId, setEmailId] = useState<string | null>(null);
  const [caseId, setCaseId] = useState<string | null>(draft.caseId || null);
  const idempotencyKey = useRef<string | null>(null);

  async function prepare() {
    setLoading(true);
    setNotice(null);
    try {
      const client = createClient() as any;
      const { data: { user } } = await client.auth.getUser();
      if (!user) throw new Error("Inicia sesión para preparar el envío.");
      const { data: connections, error } = await client.from("email_connections")
        .select("id,provider,provider_account_email").eq("owner_type", "personal").eq("user_id", user.id).eq("status", "active").order("created_at");
      if (error) throw error;
      const available = (connections || []) as ComposeMailbox[];
      setMailboxes(available);
      setConnectionId(available[0]?.id || "");
      let recipient = draft.recipients?.[0] || "";
      let relatedEmailId: string | null = null;
      let caseId = draft.caseId;
      if (draft.draftId) {
        const { data, error: draftError } = await client.from("email_drafts").select("to_address,email_id,case_id").eq("id", draft.draftId).maybeSingle();
        if (draftError) throw draftError;
        if (data) {
          recipient ||= data.to_address || "";
          relatedEmailId = data.email_id || null;
          caseId ||= data.case_id || undefined;
        }
      }
      if (!recipient && caseId) {
        const { data: caseRow, error: caseError } = await client.from("cases").select("contact_id").eq("id", caseId).maybeSingle();
        if (caseError) throw caseError;
        if (caseRow?.contact_id) {
          const { data: contact, error: contactError } = await client.from("contacts").select("email").eq("id", caseRow.contact_id).maybeSingle();
          if (contactError) throw contactError;
          recipient = contact?.email || "";
        }
      }
      setInitial({ to: recipient, subject: draft.subject || "", body: draft.body || "" });
      setEmailId(relatedEmailId);
      setCaseId(caseId || null);
      idempotencyKey.current ||= `send_email:${crypto.randomUUID()}`;
      setOpen(true);
    } catch (error) {
      setNotice(getOperationError(error));
    } finally {
      setLoading(false);
    }
  }

  async function submit(values: EmailComposeValues) {
    if (!connectionId) {
      setNotice("Conecta un buzón personal activo antes de enviar.");
      return;
    }
    setSubmitting(true);
    setNotice(null);
    try {
      const result = await createAction("send_email", {
        case_id: caseId,
        conversation_id: conversationId,
        idempotency_key: idempotencyKey.current,
        input_data: { ...values, connection_id: connectionId, email_id: emailId },
      });
      setResolution("submitted");
      setOpen(false);
      setNotice(result?.approval_id ? "Envío registrado; quedó pendiente de aprobación." : "Correo enviado a procesamiento.");
    } catch (error) {
      setNotice(getOperationError(error));
    } finally {
      setSubmitting(false);
    }
  }

  return <div className="mt-3 overflow-hidden rounded-xl border border-primary/20 bg-card text-xs" aria-label="Borrador de correo">
    <div className="flex items-start gap-3 bg-primary/5 px-4 py-4">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Mail className="size-4" aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">Respuesta al cliente</p>
        <p className="mt-0.5 text-muted-foreground">Borrador de correo</p>
      </div>
      <Badge variant="secondary">{labels[draft.status || "pending_review"] || draft.status}</Badge>
    </div>
    <div className="px-4 py-4">
      {draft.recipients?.length ? <p className="mb-3 border-b pb-3 text-muted-foreground"><span className="font-semibold text-foreground">{draft.recipients.join(", ")}</span><span className="block">Destinatario</span></p> : null}
      {draft.subject ? <p className="text-sm font-semibold leading-snug">{draft.subject}</p> : null}
      {draft.body ? <p className="mt-3 whitespace-pre-wrap break-words leading-relaxed text-muted-foreground">{draft.body}</p> : null}
      {resolution === "rejected" ? <p className="mt-3 text-muted-foreground">Envío rechazado. El borrador se conserva.</p> : null}
      {resolution === "submitted" ? <p className="mt-3 text-muted-foreground">{notice}</p> : null}
      {notice && !open && resolution !== "submitted" ? <p className="mt-2 text-destructive" role="alert">{notice}</p> : null}
    </div>
    {!resolution && !["sent", "discarded"].includes(draft.status || "") ? <div className="flex flex-wrap items-center gap-2 border-t bg-muted/20 px-4 py-3">
      <Button size="sm" onClick={() => void prepare()} disabled={loading}>{loading ? "Preparando..." : "Revisar correo"}<ArrowRight className="size-4" aria-hidden="true" /></Button>
      <Button size="sm" variant="outline" onClick={() => { setResolution("rejected"); setNotice(null); }} disabled={loading}>Rechazar</Button>
      <span className="hidden text-muted-foreground sm:ml-auto sm:inline">Podrás editarlo antes de confirmar</span>
    </div> : null}
    <OperationDialog open={open} onOpenChange={(value) => { if (!submitting && !preparing) setOpen(value); }}>
      <OperationDialogContent className="max-h-[90dvh] max-w-2xl">
        <OperationDialogHeader className="rounded-lg border border-primary/15 bg-primary/5 p-4 pr-12">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Mail className="size-4" aria-hidden="true" /></span>
            <div className="min-w-0">
              <OperationDialogTitle className="text-base">Respuesta al cliente</OperationDialogTitle>
              <OperationDialogDescription className="mt-0.5 text-xs text-muted-foreground">Borrador de correo · Sin enviar</OperationDialogDescription>
            </div>
          </div>
        </OperationDialogHeader>
        {!mailboxes.length ? <p className="text-sm text-destructive">Necesitas conectar un buzón personal activo para enviar.</p> : null}
        {notice ? <p className="text-sm text-destructive" role="alert">{notice}</p> : null}
        <EmailComposeForm initial={initial} mailboxes={mailboxes} fromConnectionId={connectionId} onFromChange={setConnectionId}
          onSubmit={submit} onCancel={() => setOpen(false)} onPreparingChange={setPreparing} submitting={submitting} />
      </OperationDialogContent>
    </OperationDialog>
  </div>;
}
