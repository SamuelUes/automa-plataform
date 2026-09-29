"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { OperationDialog, OperationDialogContent, OperationDialogDescription, OperationDialogFooter, OperationDialogHeader, OperationDialogTitle } from "@/components/dashboard/operation-dialog";
import { providerMeta, parseAttendees, type CalendarConnection, type CalendarEvent } from "@/lib/calendar";
import { formatDateTime } from "@/lib/utils";
import { ExternalLink, MapPin, Users, Video } from "lucide-react";

export type CalendarApprovalRequest = {
  actionId: string;
  approvalId: string;
  actionType: "schedule_meeting" | "update_meeting" | "cancel_meeting" | "schedule_follow_up";
  caseId: string | null;
  input: Record<string, unknown>;
  title: string;
  startAt: string | null;
  endAt: string | null;
};

const approvalActionLabels: Record<CalendarApprovalRequest["actionType"], string> = {
  schedule_meeting: "Agendar evento",
  update_meeting: "Actualizar evento",
  cancel_meeting: "Cancelar evento",
  schedule_follow_up: "Programar seguimiento",
};

export type CalendarEventFormValues = {
  connection_id: string;
  title: string;
  date: string;
  start_time: string;
  end_time: string;
  all_day: boolean;
  attendees: string;
  location: string;
  description: string;
  case_id: string | null;
};

type LinkableCase = { id: string; case_number: number; title: string };

function toLocalDate(iso: string) {
  const date = new Date(iso);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function toLocalTime(iso: string) {
  const date = new Date(iso);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

export function CalendarApprovalDialog({
  approval,
  deciding,
  onApprove,
  onReject,
  onDismiss,
}: {
  approval: CalendarApprovalRequest | null;
  deciding: "approve" | "reject" | null;
  onApprove: (approval: CalendarApprovalRequest) => void;
  onReject: (approval: CalendarApprovalRequest) => void;
  onDismiss: () => void;
}) {
  const attendees = Array.isArray(approval?.input.attendees) ? approval.input.attendees.length : 0;
  return (
    <OperationDialog open={!!approval} onOpenChange={(open) => { if (!open) onDismiss(); }}>
      <OperationDialogContent>
        <OperationDialogHeader>
          <OperationDialogTitle>Aprobación requerida</OperationDialogTitle>
          <OperationDialogDescription>
            Revisa la solicitud. Solo se aplicará en el calendario externo si la apruebas.
          </OperationDialogDescription>
        </OperationDialogHeader>
        {approval && (
          <div className="grid gap-2 rounded-md border bg-muted/30 p-3 text-xs">
            <Badge variant="outline" className="w-fit">
              {approvalActionLabels[approval.actionType]}
            </Badge>
            <p className="text-sm font-medium">{approval.title}</p>
            {approval.startAt && (
              <p className="text-muted-foreground">
                {formatDateTime(approval.startAt)}{approval.endAt ? ` → ${formatDateTime(approval.endAt)}` : ""}
              </p>
            )}
            {attendees > 0 && (
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <Users className="h-3 w-3" /> {attendees} asistente{attendees === 1 ? "" : "s"}
              </span>
            )}
          </div>
        )}
        <OperationDialogFooter>
          <Button type="button" variant="ghost" onClick={onDismiss} disabled={!!deciding} style={{ borderColor: "gray"}}>
            Decidir después
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="text-destructive hover:text-destructive"
            disabled={!!deciding}
            onClick={() => approval && onReject(approval)}
          >
            {deciding === "reject" ? "Rechazando…" : "Rechazar"}
          </Button>
          <Button type="button" disabled={!!deciding} onClick={() => approval && onApprove(approval)}>
            {deciding === "approve" ? "Enviando…" : "Aprobar y ejecutar"}
          </Button>
        </OperationDialogFooter>
      </OperationDialogContent>
    </OperationDialog>
  );
}

export function CalendarEventDialog({
  open,
  onOpenChange,
  event,
  connections,
  cases,
  saving,
  onSubmit,
  onCancelEvent,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  event: CalendarEvent | null;
  connections: CalendarConnection[];
  cases: LinkableCase[];
  saving: boolean;
  onSubmit: (values: CalendarEventFormValues) => void;
  onCancelEvent: (event: CalendarEvent) => void;
}) {
  const activeConnections = connections.filter((connection) => connection.status === "active");
  const editing = !!event;
  const attendees = event ? parseAttendees(event.attendees) : [];

  return (
    <OperationDialog open={open} onOpenChange={onOpenChange}>
      <OperationDialogContent>
        <OperationDialogHeader>
          <OperationDialogTitle>{editing ? "Editar evento" : "Nuevo evento"}</OperationDialogTitle>
          <OperationDialogDescription>
            {editing
              ? "Los cambios se envían a aprobación antes de aplicarse en el calendario externo."
              : "El evento se envía a aprobación antes de crearse en el calendario externo."}
          </OperationDialogDescription>
        </OperationDialogHeader>
        <EventForm
          key={event?.id || "new"}
          event={event}
          activeConnections={activeConnections}
          cases={cases}
          saving={saving}
          onSubmit={onSubmit}
          onCancelEvent={onCancelEvent}
          onClose={() => onOpenChange(false)}
          attendees={attendees}
        />
      </OperationDialogContent>
    </OperationDialog>
  );
}

function EventForm({
  event,
  activeConnections,
  cases,
  saving,
  onSubmit,
  onCancelEvent,
  onClose,
  attendees,
}: {
  event: CalendarEvent | null;
  activeConnections: CalendarConnection[];
  cases: LinkableCase[];
  saving: boolean;
  onSubmit: (values: CalendarEventFormValues) => void;
  onCancelEvent: (event: CalendarEvent) => void;
  onClose: () => void;
  attendees: ReturnType<typeof parseAttendees>;
}) {
  const eventConnection = event ? activeConnections.find((c) => c.id === event.connection_id) : undefined;
  const [values, setValues] = useState<CalendarEventFormValues>(() => ({
    connection_id: event?.connection_id || activeConnections[0]?.id || "",
    title: event?.title || "",
    date: event ? toLocalDate(event.start_at) : toLocalDate(new Date().toISOString()),
    start_time: event ? toLocalTime(event.start_at) : "09:00",
    end_time: event ? toLocalTime(event.end_at) : "10:00",
    all_day: event?.all_day || false,
    attendees: event ? attendees.map((a) => a.email).filter(Boolean).join(", ") : "",
    location: event?.location || "",
    description: event?.description || "",
    case_id: event?.case_id || null,
  }));
  const editing = !!event;
  const cancelled = event?.status === "cancelled";

  const set = (patch: Partial<CalendarEventFormValues>) => setValues((current) => ({ ...current, ...patch }));
  const valid = values.connection_id && values.title.trim() && values.date
    && (values.all_day || (values.start_time && values.end_time && values.start_time < values.end_time));

  return (
    <div className="grid gap-4">
      {editing && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <Badge variant="outline" className={providerMeta[eventConnection?.provider || "google"].chipClass}>
            {eventConnection ? providerMeta[eventConnection.provider].label : "Calendario"}
          </Badge>
          <span>{formatDateTime(event!.start_at)}</span>
          {event!.meeting_url && (
            <a href={event!.meeting_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-foreground underline underline-offset-2">
              <Video className="h-3 w-3" /> Unirse <ExternalLink className="h-3 w-3" />
            </a>
          )}
          {attendees.length > 0 && (
            <span className="inline-flex items-center gap-1"><Users className="h-3 w-3" /> {attendees.length} asistente{attendees.length === 1 ? "" : "s"}</span>
          )}
          {event!.location && <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" /> {event!.location}</span>}
          {cancelled && <Badge variant="destructive">Cancelado</Badge>}
        </div>
      )}

      <div className="grid gap-1.5 text-sm">
        <Label htmlFor="cal-connection">Calendario</Label>
        <Select value={values.connection_id} onValueChange={(value) => set({ connection_id: value })} disabled={editing || activeConnections.length === 0}>
          <SelectTrigger id="cal-connection">
            <SelectValue placeholder={activeConnections.length ? "Selecciona un calendario" : "No hay conexiones activas"} />
          </SelectTrigger>
          <SelectContent>
            {activeConnections.map((connection) => (
              <SelectItem key={connection.id} value={connection.id}>
                {providerMeta[connection.provider].label} · {connection.provider_account_email || connection.id.slice(0, 8)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-1.5 text-sm">
        <Label htmlFor="cal-title">Título</Label>
        <Input id="cal-title" value={values.title} onChange={(e) => set({ title: e.target.value })} placeholder="Reunión con cliente" maxLength={240} />
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="col-span-2 grid gap-1.5 text-sm sm:col-span-2">
          <Label htmlFor="cal-date">Fecha</Label>
          <Input id="cal-date" type="date" value={values.date} onChange={(e) => set({ date: e.target.value })} />
        </div>
        <div className="grid gap-1.5 text-sm">
          <Label htmlFor="cal-start">Inicio</Label>
          <Input id="cal-start" type="time" value={values.start_time} onChange={(e) => set({ start_time: e.target.value })} disabled={values.all_day} />
        </div>
        <div className="grid gap-1.5 text-sm">
          <Label htmlFor="cal-end">Fin</Label>
          <Input id="cal-end" type="time" value={values.end_time} onChange={(e) => set({ end_time: e.target.value })} disabled={values.all_day} />
        </div>
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={values.all_day} onChange={(e) => set({ all_day: e.target.checked })} className="h-4 w-4 rounded border" />
        Todo el día
      </label>

      <div className="grid gap-1.5 text-sm">
        <Label htmlFor="cal-attendees">Asistentes (emails separados por coma)</Label>
        <Input id="cal-attendees" value={values.attendees} onChange={(e) => set({ attendees: e.target.value })} placeholder="ana@empresa.com, luis@cliente.com" />
      </div>

      <div className="grid gap-1.5 text-sm">
        <Label htmlFor="cal-location">Ubicación o enlace</Label>
        <Input id="cal-location" value={values.location} onChange={(e) => set({ location: e.target.value })} placeholder="Oficina / Google Meet" maxLength={500} />
      </div>

      <div className="grid gap-1.5 text-sm">
        <Label htmlFor="cal-description">Descripción</Label>
        <textarea
          id="cal-description"
          value={values.description}
          onChange={(e) => set({ description: e.target.value })}
          rows={3}
          maxLength={4000}
          className="min-h-20 w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
        />
      </div>

      {cases.length > 0 && (
        <div className="grid gap-1.5 text-sm">
          <Label htmlFor="cal-case">Caso relacionado (opcional)</Label>
          <Select value={values.case_id || "none"} onValueChange={(value) => set({ case_id: value === "none" ? null : value })}>
            <SelectTrigger id="cal-case">
              <SelectValue placeholder="Sin caso relacionado" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Sin caso relacionado</SelectItem>
              {cases.map((item) => (
                <SelectItem key={item.id} value={item.id}>#{item.case_number} · {item.title}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <OperationDialogFooter>
        {editing && !cancelled && (
          <Button type="button" variant="destructive" disabled={saving} onClick={() => onCancelEvent(event!)}>
            Cancelar evento
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>Cerrar</Button>
        {!cancelled && (
          <Button type="button" disabled={!valid || saving} onClick={() => onSubmit(values)}>
            {saving ? "Enviando…" : editing ? "Enviar cambios a aprobación" : "Enviar a aprobación"}
          </Button>
        )}
      </OperationDialogFooter>
    </div>
  );
}
