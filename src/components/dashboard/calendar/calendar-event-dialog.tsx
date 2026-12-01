"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { OperationDialog, OperationDialogBody, OperationDialogContent, OperationDialogDescription, OperationDialogHeader, OperationDialogTitle } from "@/components/dashboard/operation-dialog";
import { PeoplePicker } from "@/components/dashboard/calendar/people-picker";
import { cn, formatDate, formatDateTime, formatTime } from "@/lib/utils";
import {
  attendeeInitials,
  avatarColor,
  connectionForEvent,
  detectMeetingProvider,
  eventScope,
  eventScopeMeta,
  meetingProviderMeta,
  parseAttendees,
  providerMeta,
  type AttendeePick,
  type Calendar,
  type CalendarConnection,
  type CalendarEvent,
  type DirectoryUser,
  type EventScope,
} from "@/lib/calendar";
import { Briefcase, Building2, Check, ChevronRight, Clock, ExternalLink, Globe, Info, Mail, MapPin, Pencil, ShieldCheck, User, Users, Video, X } from "lucide-react";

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

export type MeetingMode = "none" | "generate" | "custom";

export type CalendarEventFormValues = {
  connection_id: string;
  title: string;
  date: string;
  start_time: string;
  end_time: string;
  all_day: boolean;
  attendees: AttendeePick[];
  reminder_minutes: number | null;
  notify_attendees: boolean;
  meeting_mode: MeetingMode;
  meeting_url: string;
  location: string;
  description: string;
  case_id: string | null;
};

type LinkableCase = { id: string; case_number: number; title: string };

const REMINDER_OPTIONS: Array<{ value: number | null; label: string }> = [
  { value: 15, label: "15 min antes" },
  { value: 60, label: "1 h antes" },
  { value: 1440, label: "1 día antes" },
  { value: null, label: "Sin aviso" },
];

const DURATION_OPTIONS: Array<{ label: string; minutes: number }> = [
  { label: "15 min", minutes: 15 },
  { label: "30 min", minutes: 30 },
  { label: "1 h", minutes: 60 },
  { label: "2 h", minutes: 120 },
];

const scopeIcon: Record<EventScope, typeof User> = { mine: User, department: Building2, organization: Globe };

const FIELD_LABEL = "font-mono text-[10px] font-semibold uppercase tracking-[.14em] text-muted-foreground";

function ScopeChip({ scope, className }: { scope: EventScope; className?: string }) {
  const Icon = scopeIcon[scope];
  return (
    <Badge variant="outline" className={cn(
      scope === "mine" && "border-border/60 bg-muted text-muted-foreground",
      scope === "department" && "bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25",
      scope === "organization" && "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25",
      className,
    )}>
      <Icon className="mr-1 h-3 w-3" />{eventScopeMeta[scope].label}
    </Badge>
  );
}

function toLocalDate(iso: string | Date) {
  const date = new Date(iso);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function toLocalTime(iso: string | Date) {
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
  const reminders = approval?.input.reminders as { email_minutes?: number | null; notify_attendees?: boolean } | undefined;
  const reminderLabel = reminders
    ? reminders.email_minutes == null
      ? "Sin recordatorio por correo"
      : `Recordatorio ${reminders.email_minutes === 15 ? "15 min" : reminders.email_minutes === 60 ? "1 h" : reminders.email_minutes === 1440 ? "1 día" : `${reminders.email_minutes} min`} antes`
    : null;
  const meetingProvider = approval?.input.meeting_provider as keyof typeof meetingProviderMeta | undefined;
  const meetingUrl = typeof approval?.input.meeting_url === "string" ? approval.input.meeting_url : null;
  const meetingLabel = meetingProvider === "google_meet" && !meetingUrl
    ? "Se generará enlace de Google Meet"
    : meetingUrl
      ? `Enlace de ${meetingProvider ? meetingProviderMeta[meetingProvider].label : "reunión"} · ${(() => { try { return new URL(meetingUrl).host; } catch { return meetingUrl; } })()}`
      : null;
  return (
    <OperationDialog open={!!approval} onOpenChange={(open) => { if (!open) onDismiss(); }}>
      <OperationDialogContent sheetOnMobile bodyScroll className="max-w-md rounded-[18px] max-sm:rounded-[22px]">
        <OperationDialogHeader className="-mx-4 border-b border-border/60 px-4 pb-3 pr-12 sm:-mx-5 sm:px-5 sm:pr-12">
          <OperationDialogTitle>Aprobación requerida</OperationDialogTitle>
          <OperationDialogDescription className="max-sm:sr-only">
            Revisa la solicitud. Solo se aplicará en el calendario externo si la apruebas.
          </OperationDialogDescription>
        </OperationDialogHeader>
        <OperationDialogBody className="grid content-start gap-3 pb-[18px]">
        {approval && (
          <div className="grid gap-2 rounded-xl border border-border/60 bg-muted p-3 text-xs">
            <Badge variant="outline" className="w-fit">
              {approvalActionLabels[approval.actionType]}
            </Badge>
            <p className="text-sm font-medium">{approval.title}</p>
            {approval.startAt && (
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <Clock className="h-3 w-3" />{formatDateTime(approval.startAt)}{approval.endAt ? ` → ${formatDateTime(approval.endAt)}` : ""}
              </span>
            )}
            {attendees > 0 && (
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <Users className="h-3 w-3" /> {attendees} invitado{attendees === 1 ? "" : "s"} · recibirán correo
              </span>
            )}
            {reminderLabel && (
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <Clock className="h-3 w-3" />{reminderLabel}{reminders?.notify_attendees ? " · avisa a invitados" : ""}
              </span>
            )}
            {meetingLabel && (
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <Video className="h-3 w-3" />{meetingLabel}
              </span>
            )}
          </div>
        )}
        <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
          <Info className="mt-px h-3 w-3 shrink-0" />
          Solo se aplicará en el calendario externo si apruebas la solicitud.
        </p>
        </OperationDialogBody>
        <div className="-mx-4 -mb-4 flex flex-none flex-wrap gap-2 border-t border-border/60 bg-card px-4 py-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:-mx-5 sm:-mb-5 sm:px-5">
          <Button type="button" variant="outline" size="sm" className="min-w-0 flex-1 border-border bg-card font-bold normal-case tracking-normal" onClick={onDismiss} disabled={!!deciding}>
            Decidir después
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-w-0 flex-1 border-border bg-card font-bold normal-case tracking-normal text-destructive hover:bg-destructive/10 hover:text-destructive"
            disabled={!!deciding}
            onClick={() => approval && onReject(approval)}
          >
            {deciding === "reject" ? "Rechazando…" : "Rechazar"}
          </Button>
          <Button type="button" size="sm" className="min-w-0 flex-[1.4] font-bold normal-case tracking-normal" disabled={!!deciding} onClick={() => approval && onApprove(approval)}>
            {deciding === "approve" ? "Enviando…" : "Aprobar y ejecutar"}
          </Button>
        </div>
      </OperationDialogContent>
    </OperationDialog>
  );
}

/* ------------------------- detalle del evento ------------------------- */

function EventDetail({
  event,
  connection,
  cases,
  scope,
  onEdit,
  onCancelEvent,
  onClose,
}: {
  event: CalendarEvent;
  connection: CalendarConnection | undefined;
  cases: LinkableCase[];
  scope: EventScope;
  onEdit: () => void;
  onCancelEvent: () => void;
  onClose: () => void;
}) {
  const cancelled = event.status === "cancelled";
  const ended = !cancelled && new Date(event.end_at).getTime() < new Date().getTime();
  const attendees = parseAttendees(event.attendees);
  const provider = event.meeting_provider || detectMeetingProvider(event.meeting_url);
  const meta = provider ? meetingProviderMeta[provider] : null;
  const caseNumber = event.case_id ? cases.find((item) => item.id === event.case_id)?.case_number : undefined;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <OperationDialogBody className="grid content-start gap-3 pb-[18px]">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant="outline" className={providerMeta[connection?.provider || "google"].chipClass}>
          {connection ? providerMeta[connection.provider].label : "Manual"}
        </Badge>
        <ScopeChip scope={scope} />
        {event.case_id && (
          <Badge variant="outline" className="bg-muted/60">
            <Briefcase className="mr-1 h-3 w-3" />#{caseNumber ?? "caso"}
          </Badge>
        )}
        {cancelled && <Badge variant="danger" className="border-destructive/25">Cancelado</Badge>}
        {ended && <Badge variant="outline" className="border-border/60 text-muted-foreground"><Check className="mr-1 h-3 w-3" />Finalizado</Badge>}
      </div>
      <p className={cn("text-[17px] font-bold leading-snug tracking-tight", cancelled && "line-through opacity-60")}>{event.title || "Sin título"}</p>
      <div className="grid gap-2.5 text-sm">
        <div className="flex items-start gap-2.5">
          <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <div>
            <b>{event.all_day ? "Todo el día" : `${formatTime(event.start_at)} – ${formatTime(event.end_at)}`}</b>
            <span className="block text-xs capitalize text-muted-foreground">{formatDate(event.start_at)}</span>
          </div>
        </div>
        {event.location && (
          <div className="flex items-start gap-2.5">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0">{event.location}</span>
          </div>
        )}
        {attendees.length > 0 && (
          <div className="flex items-start gap-2.5">
            <Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <b>{attendees.length} asistente{attendees.length === 1 ? "" : "s"}</b>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {attendees.map((attendee, index) => (
                  <span key={index} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border/60 bg-muted/50 py-0.5 pl-0.5 pr-2 text-[11px] font-medium">
                    <span className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-full text-[8px] font-extrabold", avatarColor(attendee.email || "?"))}>
                      {attendeeInitials(attendee.name || attendee.email || "?")}
                    </span>
                    <span className="min-w-0 truncate">{attendee.name || attendee.email}</span>
                    <span
                      className={cn("h-1.5 w-1.5 shrink-0 rounded-full", attendee.response_status === "accepted" ? "bg-emerald-500" : "bg-border")}
                      title={attendee.response_status === "accepted" ? "Confirmado" : "Sin respuesta"}
                    />
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}
        {event.description && (
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 whitespace-pre-wrap text-muted-foreground">{event.description}</span>
          </div>
        )}
      </div>
      {event.meeting_url && meta && (
        <a
          href={event.meeting_url}
          target="_blank"
          rel="noreferrer"
          className={cn("inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border text-sm font-semibold transition-colors hover:opacity-80", meta.joinClass)}
        >
          <Video className="h-4 w-4" />{meta.joinLabel}<ExternalLink className="h-3 w-3 opacity-60" />
        </a>
      )}
      </OperationDialogBody>
      <div className="-mx-4 -mb-4 flex flex-none gap-2 border-t border-border/60 bg-card px-4 py-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:-mx-5 sm:-mb-5 sm:px-5">
        {!cancelled && (
          <Button type="button" variant="outline" size="sm" className="min-w-0 flex-1 border-border bg-card font-bold normal-case tracking-normal text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={onCancelEvent}>
            <span className="truncate">Cancelar evento</span>
          </Button>
        )}
        <Button type="button" variant="outline" size="sm" className="min-w-0 flex-1 border-border bg-card font-bold normal-case tracking-normal" onClick={onClose}>Cerrar</Button>
        {!cancelled && (
          <Button type="button" size="sm" className="min-w-0 flex-1 font-bold normal-case tracking-normal" onClick={onEdit}><Pencil className="mr-1.5 h-3.5 w-3.5 shrink-0" /><span className="truncate">Editar</span></Button>
        )}
      </div>
    </div>
  );
}

/* ------------------------- diálogo ------------------------- */

export function CalendarEventDialog({
  open,
  onOpenChange,
  event,
  connections,
  calendars,
  cases,
  defaultDate,
  directory,
  directoryScope,
  myDepartmentName,
  myUserId,
  saving,
  onSubmit,
  onCancelEvent,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  event: CalendarEvent | null;
  connections: CalendarConnection[];
  calendars: Calendar[];
  cases: LinkableCase[];
  defaultDate?: string | null;
  directory: DirectoryUser[];
  directoryScope: "organization" | "department";
  myDepartmentName: string | null;
  myUserId: string;
  saving: boolean;
  onSubmit: (values: CalendarEventFormValues) => void;
  onCancelEvent: (event: CalendarEvent) => void;
}) {
  const activeConnections = connections.filter((connection) => connection.status === "active");
  const [mode, setMode] = useState<"detail" | "edit">("detail");
  const editing = !!event;
  const scope = event ? eventScope(event, calendars, myUserId) : "mine";
  const eventConnection = event ? connectionForEvent(event, calendars, connections) : undefined;
  const showDetail = editing && mode === "detail" && open;

  return (
    <OperationDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setMode("detail");
        onOpenChange(next);
      }}
    >
      <OperationDialogContent sheetOnMobile bodyScroll className={cn("rounded-[18px] max-sm:rounded-[22px]", showDetail ? "max-w-md" : "max-w-lg")}>
        <OperationDialogHeader className="-mx-4 border-b border-border/60 px-4 pb-3 pr-12 sm:-mx-5 sm:px-5 sm:pr-12">
          <OperationDialogTitle>{showDetail ? "Detalle del evento" : editing ? "Editar evento" : "Nuevo evento"}</OperationDialogTitle>
          <OperationDialogDescription className={showDetail ? "sr-only" : "text-xs text-muted-foreground max-sm:sr-only"}>
            {showDetail
              ? "Información del evento"
              : editing
                ? "Los cambios se envían a aprobación antes de aplicarse en el calendario externo."
                : "El evento se envía a aprobación antes de crearse en el calendario externo."}
          </OperationDialogDescription>
        </OperationDialogHeader>
        {showDetail && event ? (
          <EventDetail
            event={event}
            connection={eventConnection}
            cases={cases}
            scope={scope}
            onEdit={() => setMode("edit")}
            onCancelEvent={() => onCancelEvent(event)}
            onClose={() => onOpenChange(false)}
          />
        ) : (
          <EventForm
            key={`${event?.id || "new"}-${defaultDate || ""}`}
            event={event}
            activeConnections={activeConnections}
            cases={cases}
            defaultDate={defaultDate}
            directory={directory}
            directoryScope={directoryScope}
            myDepartmentName={myDepartmentName}
            myUserId={myUserId}
            saving={saving}
            onSubmit={onSubmit}
            onClose={() => onOpenChange(false)}
          />
        )}
      </OperationDialogContent>
    </OperationDialog>
  );
}

function EventForm({
  event,
  activeConnections,
  cases,
  defaultDate,
  directory,
  directoryScope,
  myDepartmentName,
  myUserId,
  saving,
  onSubmit,
  onClose,
}: {
  event: CalendarEvent | null;
  activeConnections: CalendarConnection[];
  cases: LinkableCase[];
  defaultDate?: string | null;
  directory: DirectoryUser[];
  directoryScope: "organization" | "department";
  myDepartmentName: string | null;
  myUserId: string;
  saving: boolean;
  onSubmit: (values: CalendarEventFormValues) => void;
  onClose: () => void;
}) {
  const initialAttendees: AttendeePick[] = event
    ? parseAttendees(event.attendees)
        .map((a) => ({ email: a.email || "", name: a.name }))
        .filter((a) => a.email)
    : [];
  const [values, setValues] = useState<CalendarEventFormValues>(() => ({
    connection_id: event?.connection_id || activeConnections[0]?.id || "",
    title: event?.title || "",
    date: event ? toLocalDate(event.start_at) : (defaultDate || toLocalDate(new Date())),
    start_time: event ? toLocalTime(event.start_at) : "09:00",
    end_time: event ? toLocalTime(event.end_at) : "10:00",
    all_day: event?.all_day || false,
    attendees: initialAttendees,
    reminder_minutes: 15,
    notify_attendees: true,
    meeting_mode: event?.meeting_url
      ? (event.meeting_provider === "google_meet" ? "generate" : "custom")
      : event?.meeting_provider === "google_meet" ? "generate" : "none",
    meeting_url: event?.meeting_url || "",
    location: event?.location || "",
    description: event?.description || "",
    case_id: event?.case_id || null,
  }));
  const [pickerOpen, setPickerOpen] = useState(false);
  const editing = !!event;
  const cancelled = event?.status === "cancelled";
  const detected = detectMeetingProvider(values.meeting_url);

  const set = (patch: Partial<CalendarEventFormValues>) => setValues((current) => ({ ...current, ...patch }));
  const valid = values.connection_id && values.title.trim() && values.date
    && (values.all_day || (values.start_time && values.end_time && values.start_time < values.end_time))
    && (values.meeting_mode !== "custom" || /^https:\/\//i.test(values.meeting_url.trim()));

  function setDuration(minutes: number) {
    const [h, m] = values.start_time.split(":").map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return;
    const end = new Date(2000, 0, 1, h, m + minutes);
    set({ end_time: toLocalTime(end) });
  }

  const duration = (() => {
    const [sh, sm] = values.start_time.split(":").map(Number);
    const [eh, em] = values.end_time.split(":").map(Number);
    const diff = (eh * 60 + em) - (sh * 60 + sm);
    return DURATION_OPTIONS.some((o) => o.minutes === diff) ? diff : null;
  })();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <OperationDialogBody className="grid content-start gap-4 pb-[18px]">
      <div className="flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2.5 text-[11px] leading-snug text-amber-800 dark:text-amber-300">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {editing
          ? "Los cambios se envían a aprobación antes de aplicarse en el calendario externo."
          : "El evento se crea en el calendario externo solo cuando apruebes la solicitud."}
      </div>

      <div className="grid gap-1.5 text-sm">
        <Label htmlFor="cal-title" className="sr-only">Título</Label>
        <Input id="cal-title" value={values.title} onChange={(e) => set({ title: e.target.value })} placeholder="Título del evento" maxLength={240} className="h-11 text-[15px] font-semibold" />
      </div>

      <div className="grid gap-1.5 text-sm">
        <Label htmlFor="cal-connection" className={FIELD_LABEL}>Calendario</Label>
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
        <Label className={FIELD_LABEL}>Fecha y hora</Label>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="col-span-2 grid min-w-0 gap-1 sm:col-span-2">
            <Label htmlFor="cal-date" className="text-[10px] font-semibold text-muted-foreground">Fecha</Label>
            <Input id="cal-date" type="date" value={values.date} onChange={(e) => set({ date: e.target.value })} className="min-w-0" />
          </div>
          <div className="grid min-w-0 gap-1">
            <Label htmlFor="cal-start" className="text-[10px] font-semibold text-muted-foreground">Inicio</Label>
            <Input id="cal-start" type="time" value={values.start_time} onChange={(e) => set({ start_time: e.target.value })} disabled={values.all_day} className="min-w-0" />
          </div>
          <div className="grid min-w-0 gap-1">
            <Label htmlFor="cal-end" className="text-[10px] font-semibold text-muted-foreground">Fin</Label>
            <Input id="cal-end" type="time" value={values.end_time} onChange={(e) => set({ end_time: e.target.value })} disabled={values.all_day} className="min-w-0" />
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {DURATION_OPTIONS.map((option) => (
            <button
              key={option.minutes}
              type="button"
              onClick={() => setDuration(option.minutes)}
              disabled={values.all_day}
              className={cn(
                "min-h-8 rounded-full border px-3 text-[11px] font-semibold transition-colors hover:border-primary hover:text-primary disabled:opacity-40",
                duration === option.minutes && !values.all_day ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground",
              )}
            >
              {option.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => set({ all_day: !values.all_day })}
            className={cn(
              "min-h-8 rounded-full border px-3 text-[11px] font-semibold transition-colors hover:border-primary hover:text-primary",
              values.all_day ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground",
            )}
          >
            Todo el día
          </button>
        </div>
      </div>

      <div className="grid gap-1.5 text-sm">
        <Label className={FIELD_LABEL}>Personas</Label>
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="flex min-h-10 w-full items-center gap-2 rounded-lg border-[1.5px] border-dashed border-border bg-background px-3 text-left text-sm text-muted-foreground transition-colors hover:border-primary hover:bg-primary/5 hover:text-foreground"
        >
          <Users className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">Añadir personas o correos externos</span>
          <ChevronRight className="h-4 w-4 shrink-0" />
        </button>
        {values.attendees.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {values.attendees.map((attendee) => (
              <span key={attendee.user_id || attendee.email} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border/60 bg-muted/50 py-0.5 pl-0.5 pr-1.5 text-[11px] font-medium">
                <span className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-full text-[8px] font-extrabold", avatarColor(attendee.user_id || attendee.email))}>
                  {attendee.user_id ? attendeeInitials(attendee.name || attendee.email) : "@"}
                </span>
                <span className="min-w-0 truncate">{attendee.name || attendee.email}</span>
                <button
                  type="button"
                  className="grid h-4.5 w-4.5 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-destructive hover:text-white"
                  onClick={() => set({ attendees: values.attendees.filter((a) => (a.user_id || a.email) !== (attendee.user_id || attendee.email)) })}
                  aria-label={`Quitar a ${attendee.name || attendee.email}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
          <Mail className="mt-px h-3 w-3 shrink-0" />
          Los seleccionados reciben la invitación por correo al aprobarse el evento.
        </p>
      </div>

      <div className="grid gap-1.5 text-sm">
        <Label className={FIELD_LABEL}>Recordatorio por correo</Label>
        <div className="flex flex-wrap gap-1.5">
          {REMINDER_OPTIONS.map((option) => (
            <button
              key={String(option.value)}
              type="button"
              onClick={() => set({ reminder_minutes: option.value })}
              className={cn(
                "min-h-8 rounded-full border px-3 text-[11px] font-semibold transition-colors hover:border-primary hover:text-primary",
                values.reminder_minutes === option.value ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        {values.attendees.length > 0 && (
          <button
            type="button"
            role="switch"
            aria-checked={values.notify_attendees}
            onClick={() => set({ notify_attendees: !values.notify_attendees })}
            className="mt-0.5 flex w-fit items-center gap-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <span className={cn("relative h-5 w-[34px] shrink-0 rounded-full transition-colors", values.notify_attendees ? "bg-primary" : "bg-border")}>
              <span className={cn("absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform", values.notify_attendees && "translate-x-3.5")} />
            </span>
            Avisar también a los invitados
          </button>
        )}
      </div>

      <div className="grid gap-1.5 text-sm">
        <Label className={FIELD_LABEL}>Enlace de reunión</Label>
        <div className="flex flex-wrap gap-1.5">
          {([
            ["none", "Sin enlace"],
            ["generate", "Generar Google Meet"],
            ["custom", "Pegar enlace"],
          ] as Array<[MeetingMode, string]>).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => set({ meeting_mode: mode })}
              className={cn(
                "inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-[11px] font-semibold transition-colors hover:border-primary hover:text-primary",
                values.meeting_mode === mode ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground",
              )}
            >
              {mode === "generate" && <Video className="h-3 w-3" />}{label}
            </button>
          ))}
        </div>
        {values.meeting_mode === "generate" && (
          <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
            <Video className="mt-px h-3 w-3 shrink-0" />
            Al aprobarse, Google Calendar crea el enlace de Meet en la invitación.
          </p>
        )}
        {values.meeting_mode === "custom" && (
          <>
            <div className="relative">
              <Input
                value={values.meeting_url}
                onChange={(e) => set({ meeting_url: e.target.value })}
                placeholder="https://… (Zoom, Meet, Teams)"
                inputMode="url"
                className="pr-24"
                aria-label="Enlace de reunión"
              />
              {detected && (
                <span className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full bg-primary/10 px-2.5 py-1 text-[10px] font-bold text-primary">
                  {detected === "other" ? "Enlace" : meetingProviderMeta[detected].label}
                </span>
              )}
            </div>
            <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
              <Info className="mt-px h-3 w-3 shrink-0" />
              Pega un enlace de Zoom, Google Meet o Teams; la plataforma se detecta sola.
            </p>
          </>
        )}
      </div>

      <div className="grid gap-1.5 text-sm">
        <Label htmlFor="cal-location" className={FIELD_LABEL}>Ubicación</Label>
        <Input id="cal-location" value={values.location} onChange={(e) => set({ location: e.target.value })} placeholder="Oficina / dirección del cliente" maxLength={500} />
      </div>

      {cases.length > 0 && (
        <div className="grid gap-1.5 text-sm">
          <Label htmlFor="cal-case" className={FIELD_LABEL}>Caso relacionado (opcional)</Label>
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

      <div className="grid gap-1.5 text-sm">
        <Label htmlFor="cal-description" className={FIELD_LABEL}>Notas</Label>
        <textarea
          id="cal-description"
          value={values.description}
          onChange={(e) => set({ description: e.target.value })}
          rows={3}
          maxLength={4000}
          placeholder="Agenda, contexto del cliente, preparación…"
          className="min-h-20 w-full appearance-none rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
        />
      </div>
      </OperationDialogBody>

      <div className="-mx-4 -mb-4 flex flex-none gap-2 border-t border-border/60 bg-card px-4 py-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:-mx-5 sm:-mb-5 sm:px-5">
        <Button type="button" variant="outline" size="sm" className="min-w-0 flex-1 border-border bg-card font-bold normal-case tracking-normal sm:flex-none" onClick={onClose} disabled={saving}>Descartar</Button>
        {!cancelled && (
          <Button type="button" className="min-w-0 h-10 flex-[2] rounded-[10px] font-bold normal-case tracking-normal sm:h-11 sm:min-w-44 sm:flex-none" disabled={!valid || saving} onClick={() => onSubmit(values)}>
            <ShieldCheck className="mr-1.5 h-4 w-4 shrink-0" />
            <span className="truncate">{saving ? "Enviando…" : "Enviar a aprobación"}</span>
          </Button>
        )}
      </div>

      <PeoplePicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        directory={directory}
        directoryScope={directoryScope}
        myDepartmentName={myDepartmentName}
        myUserId={myUserId}
        picked={values.attendees}
        onChange={(attendees) => set({ attendees })}
      />
    </div>
  );
}
