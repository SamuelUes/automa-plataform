"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { createAction, getOperationError } from "@/lib/actions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { CalendarView, type CalendarViewMode } from "@/components/dashboard/calendar-view";
import { CalendarEventDialog, CalendarApprovalDialog, type CalendarApprovalRequest, type CalendarEventFormValues } from "@/components/dashboard/calendar-event-dialog";
import { useRealtimeTable } from "@/lib/supabase/realtime";
import { monthRange, type Calendar, type CalendarConnection, type CalendarEvent } from "@/lib/calendar";
import { CalendarDays, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";

type LinkableCase = { id: string; case_number: number; title: string };
const calendarEventSelect = "id,calendar_id,event_type,connection_id,external_event_id,external_calendar_id,title,description,location,start_at,end_at,all_day,time_zone,status,organizer,attendees,meeting_url,recurrence,case_id,follow_up_id,created_by_action_id";

export default function CalendarPage() {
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
    const [{ data: profile, error: profileError }, { data: eventRows, error: eventsError }, { data: calendarRows, error: calendarsError }, { data: connectionRows, error: connectionsError }] = await Promise.all([
      client.from("users").select("role,department_id").eq("id", user.id).maybeSingle(),
      client
        .from("calendar_events")
        .select(calendarEventSelect)
        .gte("start_at", range.from)
        .lte("start_at", range.to)
        .order("start_at", { ascending: true })
        .limit(500),
      client.from("calendars").select("id,organization_id,name,calendar_type,user_id,department_id,is_active").eq("is_active", true).order("name"),
      client
        .from("calendar_connections")
        .select("id,owner_type,user_id,department_id,provider,provider_account_email,calendars,status,last_synced_at,last_error,created_at")
        .order("created_at", { ascending: true }),
    ]);
    if (profileError) throw profileError;
    if (eventsError) throw eventsError;
    if (calendarsError) throw calendarsError;
    if (connectionsError) throw connectionsError;
    setMyUserId(user.id);
    setMyDepartmentId(profile?.department_id || null);
    setRole(String(profile?.role || "viewer"));
    setEvents(eventRows || []);
    setCalendars(calendarRows || []);
    setConnections(connectionRows || []);
    setError(null);
    setLoading(false);
  }, [cursor]);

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
      router.replace("/calendar", { scroll: false });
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
    const attendees = values.attendees
      .split(",")
      .map((email) => email.trim())
      .filter((email) => email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      .map((email) => ({ email }));
    return {
      connection_id: values.connection_id,
      title: values.title.trim(),
      ...buildTimes(values),
      all_day: values.all_day,
      attendees,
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
          <p className="text-muted-foreground mt-1.5">
            Vista unificada de tus calendarios conectados. Crear o editar eventos pasa por aprobación.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={refreshing}>
            <RefreshCw className={refreshing ? "mr-1.5 h-4 w-4 animate-spin" : "mr-1.5 h-4 w-4"} />
            Actualizar
          </Button>
          <Button size="sm" onClick={() => { setSelectedEvent(null); setDialogOpen(true); }} disabled={!hasActive}>
            <Plus className="mr-1.5 h-4 w-4" />
            Nuevo evento
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1 rounded-md border p-1 w-fit">
        {([
          ["mine", "Mi calendario"],
          ["department", "Mi departamento"],
          ...(canSeeAll ? [["all", "Toda la organización"]] : []),
        ] as Array<["mine" | "department" | "all", string]>).map(([value, label]) => (
          <button key={value} type="button" onClick={() => setCalendarScope(value)} className={`rounded px-3 py-1.5 text-xs ${calendarScope === value ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground"}`}>
            {label}
          </button>
        ))}
      </div>

      {loading && <Card><LoadingState label="Cargando calendario…" /></Card>}
      {error && !loading && <Card><ErrorState message={error} onRetry={() => void loadData()} /></Card>}

      {!loading && !error && !hasConnections && (
        <Card>
          <EmptyState
            title="Sin calendarios conectados"
            description="Conecta Google Calendar u Outlook desde Configuración para ver tus eventos aquí."
            action={
              <Link href="/settings">
                <Button variant="outline" size="sm">
                  <CalendarDays className="mr-1.5 h-4 w-4" />
                  Ir a Configuración
                </Button>
              </Link>
            }
          />
        </Card>
      )}

      {!loading && !error && hasConnections && (
        <CalendarView
          events={visibleEvents}
          connections={connections}
          cursor={cursor}
          view={view}
          onCursorChange={setCursor}
          onViewChange={setView}
          onSelectEvent={(event) => { setSelectedEvent(event); setDialogOpen(true); }}
        />
      )}

      <CalendarEventDialog
        open={dialogOpen}
        onOpenChange={(open) => { setDialogOpen(open); if (!open) setSelectedEvent(null); }}
        event={selectedEvent}
        connections={connections}
        cases={cases}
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
