"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { createAction, getOperationError } from "@/lib/actions";
import { useActiveOrganization } from "@/lib/use-active-organization";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { CalendarView, type CalendarViewMode } from "@/components/dashboard/calendar/calendar-view";
import { CalendarEventDialog, CalendarApprovalDialog, type CalendarApprovalRequest, type CalendarEventFormValues } from "@/components/dashboard/calendar/calendar-event-dialog";
import { useRealtimeTable } from "@/lib/supabase/realtime";
import { dayKey, detectMeetingProvider, monthRange, type Calendar, type CalendarConnection, type CalendarEvent, type DirectoryUser } from "@/lib/calendar";
import { directoryScopeForRole } from "@/lib/permissions";
import { Building2, CalendarDays, Globe, Plus, RefreshCw, User, Video } from "lucide-react";
import { toast } from "sonner";

type LinkableCase = { id: string; case_number: number; title: string };

type DirectoryRow = {
  id: string;
  full_name: string | null;
  email: string | null;
  avatar_url: string | null;
  role: string | null;
  department_id: string | null;
  departments: { name: string } | { name: string }[] | null;
};

function mapDirectoryRows(rows: DirectoryRow[]): DirectoryUser[] {
  return rows.map((row) => ({
    id: row.id,
    full_name: row.full_name,
    email: row.email,
    avatar_url: row.avatar_url,
    role: row.role,
    department_id: row.department_id,
    department_name: Array.isArray(row.departments) ? row.departments[0]?.name || null : row.departments?.name || null,
  }));
}
const calendarEventSelect = "id,calendar_id,event_type,connection_id,external_event_id,external_calendar_id,title,description,location,start_at,end_at,all_day,time_zone,status,organizer,attendees,meeting_url,meeting_provider,recurrence,case_id,follow_up_id,created_by_action_id";

export default function CalendarPage() {
  const activeOrg = useActiveOrganization();
  const router = useRouter();
  const eventIdFromUrl = useSearchParams().get("eventId");
  const openedEventIdRef = useRef<string | null>(null);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [calendars, setCalendars] = useState<Calendar[]>([]);
  const [connections, setConnections] = useState<CalendarConnection[]>([]);
  const [cases, setCases] = useState<LinkableCase[]>([]);
  const [calendarScope, setCalendarScope] = useState<"mine" | "department" | "all">("mine");
  const [myUserId, setMyUserId] = useState("");
  const [myDepartmentId, setMyDepartmentId] = useState<string | null>(null);
  const [role, setRole] = useState("viewer");
  const [directory, setDirectory] = useState<DirectoryUser[]>([]);
  const [formDate, setFormDate] = useState<string | null>(null);
  const [cursor, setCursor] = useState(() => new Date());
  const [view, setView] = useState<CalendarViewMode>("month");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);
  const [saving, setSaving] = useState(false);
  const [pendingApproval, setPendingApproval] = useState<CalendarApprovalRequest | null>(null);
  const [deciding, setDeciding] = useState<"approve" | "reject" | null>(null);

  const loadData = useCallback(async () => {
    const client = createClient() as any;
    const range = monthRange(cursor);
    const { data: { user } } = await client.auth.getUser();
    if (!user) throw new Error("No autenticado");
    const [{ data: eventRows, error: eventsError }, { data: calendarRows, error: calendarsError }, { data: connectionRows, error: connectionsError }, { data: directoryRows }] = await Promise.all([
      client
        .from("calendar_events")
        .select(calendarEventSelect)
        .eq("organization_id", activeOrg.organizationId || "")
        .gte("start_at", range.from)
        .lte("start_at", range.to)
        .order("start_at", { ascending: true })
        .limit(500),
      client.from("calendars").select("id,organization_id,name,calendar_type,user_id,department_id,is_active").eq("organization_id", activeOrg.organizationId || "").eq("is_active", true).order("name"),
      client
        .from("calendar_connections")
        .select("id,owner_type,user_id,department_id,provider,provider_account_email,calendars,status,last_synced_at,last_error,created_at")
        .eq("organization_id", activeOrg.organizationId || "")
        .order("created_at", { ascending: true }),
      client.from("organization_members").select("role,department_id,is_active,user:users(id,full_name,email,avatar_url),department:departments(name)").eq("organization_id", activeOrg.organizationId || "").eq("is_active", true),
    ]);
    if (eventsError) throw eventsError;
    if (calendarsError) throw calendarsError;
    if (connectionsError) throw connectionsError;
    setMyUserId(user.id);
    setMyDepartmentId(activeOrg.departmentId);
    const nextRole = activeOrg.role;
    setRole(nextRole);
    setEvents(eventRows || []);
    setCalendars(calendarRows || []);
    setConnections(connectionRows || []);
    // directorio de personas: admin/owner → toda la organización; otros → su departamento
    const flattenedDirectory = (directoryRows || []).map((membershipRow: Record<string, unknown>) => {
      const memberUser = Array.isArray(membershipRow.user) ? membershipRow.user[0] : membershipRow.user;
      return {
        ...(memberUser && typeof memberUser === "object" ? memberUser as Record<string, unknown> : {}),
        role: membershipRow.role,
        department_id: membershipRow.department_id,
        departments: membershipRow.department,
      };
    });
    const allDirectory = mapDirectoryRows(flattenedDirectory as DirectoryRow[]);
    setDirectory(
      directoryScopeForRole(nextRole) === "organization"
        ? allDirectory
        : allDirectory.filter((entry) => entry.department_id === activeOrg.departmentId),
    );
    setError(null);
    setLoading(false);
  }, [cursor, activeOrg.organizationId, activeOrg.role, activeOrg.departmentId]);

  useEffect(() => {
    void loadData().catch((err) => {
      setError(getOperationError(err));
      setLoading(false);
    });
  }, [loadData]);

  useEffect(() => {
    void (createClient() as any)
      .from("cases")
      .select("id,case_number,title")
      .eq("organization_id", activeOrg.organizationId || "")
      .order("updated_at", { ascending: false })
      .limit(50)
      .then(({ data, error: casesError }: { data: LinkableCase[] | null; error: unknown }) => {
        if (!casesError) setCases(data || []);
      });
  }, []);

  useRealtimeTable("calendar_events", () => { void loadData().catch(() => {}); });
  useRealtimeTable("calendar_connections", () => { void loadData().catch(() => {}); });

  useEffect(() => {
    if (!eventIdFromUrl) {
      openedEventIdRef.current = null;
      return;
    }
    if (loading || openedEventIdRef.current === eventIdFromUrl) return;
    openedEventIdRef.current = eventIdFromUrl;
    let cancelled = false;
    void (async () => {
      const { data, error: eventError } = await (createClient() as any).from("calendar_events")
        .select(calendarEventSelect)
        .eq("id", eventIdFromUrl)
        .maybeSingle();
      if (cancelled) return;
      if (eventError || !data) {
        toast.info("El evento ya no está disponible.");
        return;
      }
      const calendar = calendars.find((item) => item.id === data.calendar_id);
      const canSeeAll = role === "owner" || role === "admin";
      const ownCalendar = calendar?.calendar_type === "personal" && calendar.user_id === myUserId;
      const departmentCalendar = calendar?.calendar_type === "department" && calendar.department_id === myDepartmentId;
      if (!calendar || (!canSeeAll && !ownCalendar && !departmentCalendar)) {
        toast.info("No tienes acceso a ese calendario.");
        return;
      }
      setCalendarScope(departmentCalendar ? "department" : ownCalendar ? "mine" : "all");
      setCursor(new Date(data.start_at));
      setSelectedEvent(data as CalendarEvent);
      setDialogOpen(true);
      router.replace(activeOrg.path("/calendar"), { scroll: false });
    })();
    return () => { cancelled = true; };
  }, [calendars, eventIdFromUrl, loading, myDepartmentId, myUserId, role, router]);

  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await createAction("sync_calendar", {
        input_data: { scope: "active" },
        idempotency_key: `sync-calendar:${crypto.randomUUID()}`,
      });
      await loadData();
      toast.success("Sincronización iniciada. La vista se actualizará al recibir los eventos.");
    } catch (err) {
      toast.error(getOperationError(err));
    } finally {
      setRefreshing(false);
    }
  }

  function buildTimes(values: CalendarEventFormValues) {
    if (values.all_day) {
      return {
        start_at: new Date(`${values.date}T00:00:00`).toISOString(),
        end_at: new Date(`${values.date}T23:59:59`).toISOString(),
      };
    }
    return {
      start_at: new Date(`${values.date}T${values.start_time}:00`).toISOString(),
      end_at: new Date(`${values.date}T${values.end_time}:00`).toISOString(),
    };
  }

  function buildInput(values: CalendarEventFormValues) {
    const meetingUrl = values.meeting_mode === "custom" ? values.meeting_url.trim() : "";
    return {
      connection_id: values.connection_id,
      title: values.title.trim(),
      ...buildTimes(values),
      all_day: values.all_day,
      attendees: values.attendees,
      reminders: { email_minutes: values.reminder_minutes, notify_attendees: values.notify_attendees },
      meeting_url: values.meeting_mode === "custom" ? meetingUrl : null,
      meeting_provider: values.meeting_mode === "generate" ? "google_meet" : values.meeting_mode === "custom" ? detectMeetingProvider(meetingUrl) : null,
      location: values.location.trim() || undefined,
      description: values.description.trim() || undefined,
      case_id: values.case_id || undefined,
    };
  }

  async function submit(values: CalendarEventFormValues) {
    if (saving) return;
    setSaving(true);
    try {
      const input = selectedEvent
        ? { ...buildInput(values), event_id: selectedEvent.id }
        : buildInput(values);
      const actionType = selectedEvent ? "update_meeting" as const : "schedule_meeting" as const;
      const result = await createAction(actionType, {
        case_id: values.case_id || null,
        input_data: input,
        idempotency_key: `${selectedEvent ? `update-meeting:${selectedEvent.id}` : "schedule-meeting"}:${crypto.randomUUID()}`,
      });
      if (result?.action?.status === "pending" && result?.approval_id && result?.action?.id) {
        setPendingApproval({
          actionId: result.action.id,
          approvalId: result.approval_id,
          actionType,
          caseId: values.case_id || null,
          input,
          title: input.title,
          startAt: input.start_at,
          endAt: input.end_at,
        });
      } else {
        toast.success(selectedEvent ? "Cambios enviados." : "Evento enviado.");
      }
      setDialogOpen(false);
      setSelectedEvent(null);
    } catch (err) {
      toast.error(getOperationError(err));
    } finally {
      setSaving(false);
    }
  }

  async function cancelEvent(event: CalendarEvent) {
    if (saving) return;
    setSaving(true);
    try {
      const result = await createAction("cancel_meeting", {
        input_data: { event_id: event.id },
        idempotency_key: `cancel-meeting:${event.id}:${crypto.randomUUID()}`,
      });
      if (result?.action?.status === "pending" && result?.approval_id && result?.action?.id) {
        setPendingApproval({
          actionId: result.action.id,
          approvalId: result.approval_id,
          actionType: "cancel_meeting",
          caseId: event.case_id || null,
          input: { event_id: event.id },
          title: event.title || "Evento sin título",
          startAt: event.start_at,
          endAt: event.end_at,
        });
      } else {
        toast.success("Cancelación enviada.");
      }
      setDialogOpen(false);
      setSelectedEvent(null);
    } catch (err) {
      toast.error(getOperationError(err));
    } finally {
      setSaving(false);
    }
  }

  async function decideApproval(approval: CalendarApprovalRequest, approve: boolean) {
    if (deciding) return;
    setDeciding(approve ? "approve" : "reject");
    const client = createClient() as any;
    try {
      const { error } = await client
        .from("approvals")
        .update({ status: approve ? "approved" : "rejected", responded_at: new Date().toISOString() })
        .eq("id", approval.approvalId)
        .eq("status", "pending");
      if (error) throw error;
      try {
        await createAction(approve ? approval.actionType : "reject_approval", {
          case_id: approval.caseId,
          approval_id: approval.approvalId,
          input_data: {
            ...(approve ? approval.input : {}),
            supersedes_action_id: approval.actionId,
          },
          idempotency_key: `${approval.actionType}:${approval.approvalId}:${approve ? "approve" : "reject"}`,
        });
      } catch (dispatchError) {
        await client.from("approvals").update({ status: "pending", responded_at: null }).eq("id", approval.approvalId);
        throw dispatchError;
      }
      toast.success(approve ? "Aprobado. El calendario externo se está actualizando." : "Solicitud rechazada.");
      setPendingApproval(null);
    } catch (err) {
      toast.error(getOperationError(err));
    } finally {
      setDeciding(null);
    }
  }

  const canSeeAll = role === "owner" || role === "admin";
  const myDepartmentName = directory.find((entry) => entry.id === myUserId)?.department_name ?? null;
  const activeCount = connections.filter((connection) => connection.status === "active").length;
  const lastSyncedAt = connections.reduce<string | null>((latest, connection) => {
    const stamp = connection.last_synced_at;
    return stamp && (!latest || stamp > latest) ? stamp : latest;
  }, null);
  const syncLabel = (() => {
    if (!lastSyncedAt) return "Sin sincronizar aún";
    const minutes = Math.max(0, Math.round((new Date().getTime() - new Date(lastSyncedAt).getTime()) / 60000));
    if (minutes < 1) return "Sincronizado ahora";
    if (minutes < 60) return `Sincronizado hace ${minutes} min`;
    const hours = Math.floor(minutes / 60);
    return `Sincronizado hace ${hours} h`;
  })();
  const todayLabel = new Intl.DateTimeFormat("es", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
  const visibleCalendarIds = new Set(calendars.filter((calendar) => {
    if (calendarScope === "all") return canSeeAll;
    if (calendarScope === "department") return calendar.calendar_type === "department" && calendar.department_id === myDepartmentId;
    return calendar.calendar_type === "personal" && calendar.user_id === myUserId;
  }).map((calendar) => calendar.id));
  const visibleEvents = events.filter((event) => visibleCalendarIds.has(event.calendar_id));
  const hasConnections = connections.length > 0;
  const hasActive = connections.some((connection) => connection.status === "active");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[.18em] text-muted-foreground mb-3">
            Centro de control / Calendario
          </p>
          <h1 className="text-3xl font-semibold tracking-[-.04em]">Calendario</h1>
          <p className="text-muted-foreground mt-1.5 text-sm">
            <span className="font-semibold text-emerald-600 dark:text-emerald-400">●</span> {activeCount} calendario{activeCount === 1 ? "" : "s"} conectado{activeCount === 1 ? "" : "s"} · <b className="font-semibold text-foreground capitalize">hoy {todayLabel}</b>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={refreshing}
            title="Actualizar ahora"
            className="hidden h-8 items-center gap-1.5 rounded-full border border-border/60 bg-card px-3 text-[11px] font-semibold text-muted-foreground transition-colors hover:border-border hover:text-foreground disabled:opacity-60 sm:inline-flex"
          >
            <RefreshCw className={cn("h-3 w-3", refreshing && "animate-spin")} />
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            {syncLabel}
          </button>
          <Button size="sm" onClick={() => { setSelectedEvent(null); setFormDate(null); setDialogOpen(true); }} disabled={!hasActive} className="max-sm:hidden">
            <Plus className="mr-1.5 h-4 w-4" />
            Nuevo evento
          </Button>
        </div>
      </div>

    

      {loading && <Card><LoadingState label="Cargando calendario…" /></Card>}
      {error && !loading && <Card><ErrorState message={error} onRetry={() => void loadData()} /></Card>}

      {!loading && !error && !hasConnections && (
        <Card>
          <EmptyState
            title="Sin calendarios conectados"
            description="Conecta Google Calendar u Outlook desde Configuración para ver tus eventos aquí."
            action={
              <Link href={activeOrg.path("/settings")}>
                <Button variant="outline" size="sm">
                  <CalendarDays className="mr-1.5 h-4 w-4" />
                  Ir a Configuración
                </Button>
              </Link>
            }
          />
        </Card>
      )}

        <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-0.5 rounded-lg bg-muted p-0.5">
          {([
            ["mine", "Mío", User],
            ["department", "Departamento", Building2],
            ...(canSeeAll ? [["all", "Organización", Globe] as const] : []),
          ] as Array<readonly ["mine" | "department" | "all", string, typeof User]>).map(([value, label, Icon]) => (
            <button
              key={value}
              type="button"
              onClick={() => setCalendarScope(value)}
              aria-pressed={calendarScope === value}
              className={cn(
                "inline-flex min-h-7 items-center gap-1.5 rounded-md px-3 text-[11px] font-semibold transition-colors",
                calendarScope === value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="h-3 w-3" />{label}
            </button>
          ))}
        </div>
        {/* leyenda: proveedor (punto) · alcance (icono) · enlace */}
        <div className="ml-auto hidden items-center gap-x-3.5 text-[10px] text-muted-foreground sm:flex">
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-blue-500" />Google Calendar</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-cyan-500" />Outlook</span>
          <span className="h-3 w-px bg-border" />
          <span className="inline-flex items-center gap-1"><User className="h-3 w-3" />Mío</span>
          <span className="inline-flex items-center gap-1"><Building2 className="h-3 w-3" />Depto</span>
          <span className="inline-flex items-center gap-1"><Globe className="h-3 w-3" />Org</span>
          <span className="inline-flex items-center gap-1"><Video className="h-3 w-3" />Con enlace</span>
        </div>
      </div>

      {!loading && !error && hasConnections && (
        <CalendarView
          events={visibleEvents}
          connections={connections}
          calendars={calendars}
          cases={cases}
          myUserId={myUserId}
          cursor={cursor}
          view={view}
          onCursorChange={setCursor}
          onViewChange={setView}
          onSelectEvent={(event) => { setSelectedEvent(event); setFormDate(null); setDialogOpen(true); }}
          onNewEvent={(day) => { setSelectedEvent(null); setFormDate(dayKey(day)); setDialogOpen(true); }}
        />
      )}

      {/* FAB móvil: el botón de cabecera se oculta en pantallas pequeñas */}
      {!loading && !error && hasConnections && hasActive && (
        <button
          type="button"
          aria-label="Nuevo evento"
          onClick={() => { setSelectedEvent(null); setFormDate(null); setDialogOpen(true); }}
          className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-4 z-40 grid h-14 w-14 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-[0_8px_22px_rgb(204_90_13/0.45),0_2px_6px_rgb(204_90_13/0.3)] transition-transform active:scale-90 sm:hidden"
        >
          <Plus className="h-6 w-6" />
        </button>
      )}


      <CalendarEventDialog
        open={dialogOpen}
        onOpenChange={(open) => { setDialogOpen(open); if (!open) { setSelectedEvent(null); setFormDate(null); } }}
        event={selectedEvent}
        connections={connections}
        calendars={calendars}
        cases={cases}
        defaultDate={formDate}
        directory={directory}
        directoryScope={directoryScopeForRole(role)}
        myDepartmentName={myDepartmentName}
        myUserId={myUserId}
        saving={saving}
        onSubmit={(values) => void submit(values)}
        onCancelEvent={(event) => void cancelEvent(event)}
      />

      <CalendarApprovalDialog
        approval={pendingApproval}
        deciding={deciding}
        onApprove={(approval) => void decideApproval(approval, true)}
        onReject={(approval) => void decideApproval(approval, false)}
        onDismiss={() => {
          if (deciding) return;
          setPendingApproval(null);
          toast.info("La solicitud queda pendiente en Aprobaciones.");
        }}
      />
    </div>
  );
}
