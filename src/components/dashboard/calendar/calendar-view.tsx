"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn, formatDate, formatTime } from "@/lib/utils";
import {
  attendeeInitials,
  avatarColor,
  connectionForEvent,
  dayKey,
  eventDayKey,
  eventScope,
  eventScopeMeta,
  meetingProviderMeta,
  detectMeetingProvider,
  monthGridDays,
  parseAttendees,
  providerMeta,
  sameDay,
  weekDays,
  type Calendar,
  type CalendarConnection,
  type CalendarEvent,
  type EventScope,
} from "@/lib/calendar";
import { OperationDialog, OperationDialogBody, OperationDialogContent, OperationDialogHeader, OperationDialogTitle } from "@/components/dashboard/operation-dialog";

import { Building2, Check, ChevronLeft, ChevronRight, Globe, Info, Plus, User, Video } from "lucide-react";

export type CalendarViewMode = "month" | "week" | "agenda";

const WEEKDAY_LABELS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const WEEKDAY_MIN = ["L", "M", "M", "J", "V", "S", "D"];
const HOUR_START = 7;
const HOUR_END = 19;
const HOUR_H = 48;
const HOURS = Array.from({ length: HOUR_END - HOUR_START }, (_, i) => HOUR_START + i);

export const scopeIconMap: Record<Exclude<EventScope, "mine">, typeof User> = {
  department: Building2,
  organization: Globe,
};

function ScopeIcon({ scope, className }: { scope: EventScope; className?: string }) {
  if (scope === "mine") return null;
  const Icon = scopeIconMap[scope];
  return <Icon className={cn("shrink-0 opacity-60", className)} aria-label={eventScopeMeta[scope].label} />;
}

function EventChip({ event, provider, scope, currentTime, onSelect }: { event: CalendarEvent; provider?: string; scope: EventScope; currentTime: number; onSelect: (event: CalendarEvent) => void }) {
  const meta = provider === "google" || provider === "microsoft" ? providerMeta[provider] : null;
  const cancelled = event.status === "cancelled";
  const ended = currentTime > 0 && !cancelled && new Date(event.end_at).getTime() < currentTime;
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onSelect(event); }}
      className={cn(
        "flex h-[19px] w-full min-w-0 items-center gap-1 truncate rounded-[5px] border px-[5px] text-left text-[10px] font-semibold leading-none transition-opacity hover:opacity-80",
        meta ? meta.chipClass : "bg-muted text-foreground border-border/60",
        ended && "opacity-50",
        cancelled && "opacity-50 line-through",
      )}
      title={`${event.title || "Sin título"}${scope !== "mine" ? ` · ${eventScopeMeta[scope].label}` : ""}${ended ? " · Finalizado" : cancelled ? " · Cancelado" : ""}`}
      aria-label={`${event.title || "Sin título"}${ended ? ", finalizado" : cancelled ? ", cancelado" : ""}`}
    >
      {!event.all_day && <span className="shrink-0 font-mono text-[10px] opacity-75">{formatTime(event.start_at)}</span>}
      <span className="min-w-0 flex-1 truncate">{event.title || "Sin título"}</span>
      {ended && <Check className="h-3 w-3 shrink-0" aria-hidden="true" />}
      {event.meeting_url && <Video className="h-3 w-3 shrink-0 opacity-70" />}
      <ScopeIcon scope={scope} className="h-3 w-3" />
    </button>
  );
}

/* fila de agenda reutilizable (vista agenda + diálogo de día) */
function AgendaRow({ event, provider, scope, ended, caseNumber, onSelect }: { event: CalendarEvent; provider?: string; scope: EventScope; ended: boolean; caseNumber?: number; onSelect: (event: CalendarEvent) => void }) {
  const meetProvider = event.meeting_provider || detectMeetingProvider(event.meeting_url);
  const attendees = parseAttendees(event.attendees);
  return (
    <button
      type="button"
      onClick={() => onSelect(event)}
      className={cn(
        "flex min-h-11 w-full items-center gap-3 rounded-xl border border-border/60 bg-white px-3 py-2 text-left text-sm transition-all hover:translate-x-0.5 hover:border-border hover:bg-muted/60",
        ended && "bg-muted/40 text-muted-foreground",
      )}
      aria-label={`${event.title || "Sin título"}${ended ? ", finalizado" : event.status === "cancelled" ? ", cancelado" : ""}`}
    >
      <span className={cn("h-2 w-2 shrink-0 rounded-full", ended ? "bg-muted-foreground/50" : providerMeta[provider as "google" | "microsoft"]?.dotClass || "bg-muted-foreground")} />
      <span className="w-24 shrink-0 font-mono text-xs text-muted-foreground max-sm:w-20 max-sm:text-[10px]">
        {event.all_day ? "Todo el día" : `${formatTime(event.start_at)}–${formatTime(event.end_at)}`}
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate font-medium", event.status === "cancelled" && "line-through opacity-50")}>
          {event.title || "Sin título"}
        </span>
        {event.location && <span className="block truncate text-[11px] text-muted-foreground">{event.location}</span>}
      </span>
      {caseNumber != null && (
        <span className="hidden shrink-0 rounded-full border border-blue-500/25 bg-blue-500/10 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-blue-300 sm:inline-flex">
          #{caseNumber}
        </span>
      )}
      {meetProvider && (
        <span className="hidden shrink-0 rounded-full border bg-blue-500/10 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-blue-300 sm:inline-flex">
          {meetingProviderMeta[meetProvider].label}
        </span>
      )}
      {scope !== "mine" && (
        <span className={cn(
          "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold",
          scope === "department" ? "border-blue-500/25 bg-blue-500/10 text-blue-700 dark:text-blue-300" : "border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300",
        )}>
          <ScopeIcon scope={scope} className="h-3 w-3 opacity-100" />{eventScopeMeta[scope].label}
        </span>
      )}
      {ended && <span className="hidden shrink-0 items-center gap-1 text-[10px] sm:inline-flex"><Check className="h-3 w-3" />Finalizado</span>}
      {attendees.length > 0 && (
        <span className="flex shrink-0" aria-label={`${attendees.length} asistentes`}>
          {attendees.slice(0, 3).map((attendee, index) => (
            <span
              key={index}
              className={cn(
                "-ml-1.5 grid h-5 w-5 place-items-center rounded-full border-[1.5px] border-background text-[7px] font-extrabold first:ml-0",
                avatarColor(attendee.name || attendee.email || "?"),
              )}
            >
              {attendeeInitials(attendee.name || attendee.email || "?")}
            </span>
          ))}
          {attendees.length > 3 && <span className="-ml-1.5 grid h-5 w-5 place-items-center rounded-full border-[1.5px] border-background bg-accent text-[8px] font-bold text-muted-foreground">+{attendees.length - 3}</span>}
        </span>
      )}
    </button>
  );
}

export function CalendarView({
  events,
  connections,
  calendars,
  cases,
  myUserId,
  cursor,
  view,
  onCursorChange,
  onViewChange,
  onSelectEvent,
  onNewEvent,
}: {
  events: CalendarEvent[];
  connections: CalendarConnection[];
  calendars: Calendar[];
  cases?: { id: string; case_number: number }[];
  myUserId: string;
  cursor: Date;
  view: CalendarViewMode;
  onCursorChange: (date: Date) => void;
  onViewChange: (view: CalendarViewMode) => void;
  onSelectEvent: (event: CalendarEvent) => void;
  onNewEvent?: (date: Date) => void;
}) {
  const [currentTime, setCurrentTime] = useState(0);
  const [agendaDay, setAgendaDay] = useState<string | null>(null);
  const [dayDialog, setDayDialog] = useState<string | null>(null);

  useEffect(() => {
    const updateCurrentTime = () => setCurrentTime(Date.now());
    updateCurrentTime();
    const interval = setInterval(updateCurrentTime, 60_000);
    return () => clearInterval(interval);
  }, []);

  /* proveedor por evento: connection_id directo o inferido del dueño del calendario */
  const providerByEvent = useMemo(() => {
    const map = new Map<string, string | undefined>();
    for (const event of events) map.set(event.id, connectionForEvent(event, calendars, connections)?.provider);
    return map;
  }, [events, calendars, connections]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const event of events) {
      const key = eventDayKey(event);
      const list = map.get(key) || [];
      list.push(event);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => Number(a.all_day) - Number(b.all_day) || +new Date(a.start_at) - +new Date(b.start_at));
    }
    return map;
  }, [events]);

  const today = new Date();
  const monthLabel = new Intl.DateTimeFormat("es", { month: "long", year: "numeric" }).format(cursor);

  function shift(delta: number) {
    setAgendaDay(null);
    const next = new Date(cursor);
    if (view === "month") next.setMonth(next.getMonth() + delta);
    else if (view === "week") next.setDate(next.getDate() + delta * 7);
    else next.setDate(next.getDate() + delta * 30);
    onCursorChange(next);
  }

  const caseNumberById = useMemo(() => new Map((cases || []).map((item) => [item.id, item.case_number])), [cases]);

  const providerOf = (event: CalendarEvent) => providerByEvent.get(event.id);
  const scopeOf = (event: CalendarEvent) => eventScope(event, calendars, myUserId);
  const caseOf = (event: CalendarEvent) => event.case_id ? caseNumberById.get(event.case_id) : undefined;
  const endedOf = (event: CalendarEvent) => currentTime > 0 && event.status !== "cancelled" && new Date(event.end_at).getTime() < currentTime;
  const dateLabel = agendaDay
    ? formatDate(new Date(`${agendaDay}T12:00:00`))
    : view === "week"
      ? `${formatDate(weekDays(cursor)[0])} – ${formatDate(weekDays(cursor)[6])}`
      : monthLabel;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-border/60 bg-[linear-gradient(150deg,var(--card),var(--muted))] p-2.5 shadow-sm sm:gap-3 sm:p-3">
        <div className="flex items-center gap-0.5 rounded-[12px] bg-black/[.06] p-0.5 dark:bg-white/[.08]">
          <button
            type="button"
            aria-label="Período anterior"
            onClick={() => shift(-1)}
            className="grid h-8 w-8 place-items-center rounded-[10px] text-muted-foreground transition-colors hover:bg-white hover:text-foreground"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => { setAgendaDay(null); onCursorChange(new Date()); }}
            className="h-8 rounded-[10px] px-3 text-xs font-bold text-muted-foreground transition-colors hover:bg-white hover:text-foreground"
          >
            Hoy
          </button>
          <button
            type="button"
            aria-label="Período siguiente"
            onClick={() => shift(1)}
            className="grid h-8 w-8 place-items-center rounded-[10px] text-muted-foreground transition-colors hover:bg-white hover:text-foreground"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        <h2 className="min-w-0 text-sm font-bold capitalize tracking-tight sm:text-base">{dateLabel}</h2>
        <div className="ml-auto flex items-center gap-0.5 rounded-lg border border-border/60 bg-card p-0.5" role="tablist" aria-label="Vista">
          {(["month", "week", "agenda"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              role="tab"
              onClick={() => { setAgendaDay(null); onViewChange(mode); }}
              aria-selected={view === mode}
              className={cn(
                "min-h-8 rounded-lg px-2.5 text-[11px] font-bold transition-colors sm:px-3",
                view === mode ? "bg-foreground text-background shadow-sm" : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {mode === "month" ? "Mes" : mode === "week" ? "Semana" : "Agenda"}
            </button>
          ))}
        </div>
      </div>

      {view === "month" && (
        <div>
        <div className="min-w-0 overflow-hidden rounded-[14px] border border-border/60 bg-card">
          <div className="min-w-0">
          <div className="grid grid-cols-7 border-b border-border/60 bg-muted/40">
            {WEEKDAY_LABELS.map((label, i) => (
              <div key={label} className="min-w-0 px-1 py-1.5 text-center font-mono text-[9px] uppercase tracking-[.13em] text-muted-foreground sm:px-2 sm:py-[7px] sm:text-left">
                <span className="hidden sm:inline">{label}</span><span className="sm:hidden">{WEEKDAY_MIN[i]}</span>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {monthGridDays(cursor).map((day) => {
              const list = eventsByDay.get(dayKey(day)) || [];
              const outside = day.getMonth() !== cursor.getMonth();
              return (
                <div
                  key={dayKey(day)}
                  role="button"
                  tabIndex={0}
                  onClick={() => setDayDialog(dayKey(day))}
                  onKeyDown={(e) => { if (e.key === "Enter") setDayDialog(dayKey(day)); }}
                  className={cn(
                    "flex min-h-[52px] min-w-0 cursor-pointer flex-col items-center gap-1 border-b border-r border-border/60 px-1 py-[5px] transition-colors hover:bg-muted/40 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-primary sm:min-h-24 sm:items-stretch sm:gap-[3px] sm:p-1.5 [&:nth-child(7n)]:border-r-0 [&:nth-last-child(-n+7)]:border-b-0",
                    outside && "bg-muted/50 text-muted-foreground",
                    dayDialog === dayKey(day) && "bg-primary/[0.07] shadow-[inset_0_0_0_1.5px_var(--primary)]",
                  )}
                  aria-label={`${day.getDate()}, ${list.length} eventos`}
                >
                  <div className={cn(
                    "flex h-[22px] w-[22px] items-center justify-center rounded-full text-[11px] font-semibold",
                    outside && !sameDay(day, today) && "opacity-55",
                    sameDay(day, today) && "bg-primary font-semibold text-primary-foreground",
                  )}>
                    {day.getDate()}
                  </div>
                  {/* escritorio: chips; móvil: puntos */}
                  <div className="hidden space-y-1 sm:block">
                    {list.slice(0, 2).map((event) => (
                      <EventChip key={event.id} event={event} provider={providerOf(event)} scope={scopeOf(event)} currentTime={currentTime} onSelect={onSelectEvent} />
                    ))}
                    {list.length > 2 && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setDayDialog(dayKey(day)); }}
                        aria-label={`Ver ${list.length - 2} eventos más del ${formatDate(day)}`}
                        className="min-h-8 rounded px-1 text-left text-[10px] font-medium text-primary hover:bg-primary/5 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        +{list.length - 2} más
                      </button>
                    )}
                  </div>
                  <div className="flex max-w-11 flex-wrap justify-center gap-1 px-0.5 sm:hidden">
                    {list.slice(0, 5).map((event) => (
                      <span
                        key={event.id}
                        className={cn(
                          "h-1.5 w-1.5 rounded-full",
                          event.status === "cancelled" && "opacity-40",
                          providerMeta[providerOf(event) as "google" | "microsoft"]?.dotClass || "bg-muted-foreground",
                        )}
                      />
                    ))}
                    {list.length > 5 && <span className="text-[8px] leading-none text-muted-foreground">+{list.length - 5}</span>}
                  </div>
                </div>
              );
            })}
          </div>
          </div>
        </div>
        <p className="mt-2 flex items-start gap-1.5 text-[11px] text-muted-foreground">
          <Info className="mt-0.5 h-3 w-3 shrink-0" />
          En móvil cada punto es un evento por proveedor; toca un día para ver su agenda completa.
        </p>
        </div>
      )}

      {view === "week" && (
        <div>
        <div className="overflow-x-auto rounded-2xl border border-border/60 bg-card scrollbar-thin">
          <div className="min-w-[720px]">
            <div className="grid grid-cols-[2.75rem_repeat(7,minmax(0,1fr))] border-b border-border/60 bg-muted/40">
              <div />
              {weekDays(cursor).map((day) => (
                <div key={dayKey(day)} className="border-l border-border/60 px-2 py-2 text-center">
                  <p className="font-mono text-[10px] uppercase tracking-[.14em] text-muted-foreground">{WEEKDAY_LABELS[(day.getDay() + 6) % 7]}</p>
                  <p className={cn("mx-auto mt-0.5 flex h-6 w-6 items-center justify-center rounded-full text-sm font-bold", sameDay(day, today) && "bg-primary text-primary-foreground")}>{day.getDate()}</p>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-[2.75rem_repeat(7,minmax(0,1fr))]">
              <div className="relative">
                {HOURS.map((hour) => (
                  <span key={hour} className="block pr-1.5 text-right font-mono text-[10px] text-muted-foreground" style={{ height: HOUR_H, transform: "translateY(-5px)" }}>
                    {hour}:00
                  </span>
                ))}
              </div>
              {weekDays(cursor).map((day) => {
                const list = (eventsByDay.get(dayKey(day)) || []).filter((event) => !event.all_day);
                const allDay = (eventsByDay.get(dayKey(day)) || []).filter((event) => event.all_day);
                return (
                  <div key={dayKey(day)} className={cn("relative border-l border-border/60", sameDay(day, today) && "bg-primary/[0.03]")}>
                    {HOURS.map((hour) => <div key={hour} className="border-b border-dashed border-border/60" style={{ height: HOUR_H }} />)}
                    {allDay.map((event, index) => (
                      <button
                        key={event.id}
                        type="button"
                        onClick={() => onSelectEvent(event)}
                        className={cn("absolute inset-x-0.5 z-10 truncate rounded border px-1 text-[10px] leading-5", providerMeta[providerOf(event) as "google" | "microsoft"]?.chipClass || "bg-muted border-border")}
                        style={{ top: index * 22 + 1, height: 20 }}
                      >
                        {event.title || "Sin título"}
                      </button>
                    ))}
                    {list.map((event) => {
                      const start = new Date(event.start_at), end = new Date(event.end_at);
                      const startMin = Math.max(0, (start.getHours() - HOUR_START) * 60 + start.getMinutes());
                      const endMin = Math.min((HOUR_END - HOUR_START) * 60, (end.getHours() - HOUR_START) * 60 + end.getMinutes());
                      if (endMin <= startMin || endMin <= 0 || startMin >= (HOUR_END - HOUR_START) * 60) return null;
                      const scope = scopeOf(event);
                      const cancelled = event.status === "cancelled";
                      return (
                        <button
                          key={event.id}
                          type="button"
                          onClick={() => onSelectEvent(event)}
                          className={cn(
                            "absolute inset-x-0.5 overflow-hidden rounded border border-l-2 px-1 py-0.5 text-left text-[10px] leading-tight transition-colors hover:opacity-80",
                            providerMeta[providerOf(event) as "google" | "microsoft"]?.chipClass || "bg-muted border-border",
                            cancelled && "opacity-50 line-through",
                          )}
                          style={{ top: (startMin / 60) * HOUR_H, height: Math.max(24, ((endMin - startMin) / 60) * HOUR_H - 2) }}
                          title={`${event.title || "Sin título"} · ${formatTime(event.start_at)}–${formatTime(event.end_at)}`}
                        >
                          <span className="line-clamp-2 font-medium">{event.title || "Sin título"}</span>
                          <span className="block font-mono text-[9px] opacity-70">{formatTime(event.start_at)}–{formatTime(event.end_at)}</span>
                          <ScopeIcon scope={scope} className="absolute right-1 top-1 h-3 w-3" />
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <p className="mt-2 flex items-start gap-1.5 text-[11px] text-muted-foreground">
          <Info className="mt-0.5 h-3 w-3 shrink-0" />
          Rejilla horaria 7:00–19:00; en móvil los días se desplazan horizontalmente.
        </p>
        </div>
      )}

      {view === "agenda" && (
        <div className="space-y-4">
          {agendaDay && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-2">
              <p className="text-sm font-medium">Eventos del {dateLabel}</p>
              <Button variant="ghost" size="sm" onClick={() => setAgendaDay(null)}>Ver todo el período</Button>
            </div>
          )}
          {events.length === 0 && <p className="text-sm text-muted-foreground">No hay eventos en este período.</p>}
          {Array.from(eventsByDay.entries()).filter(([key]) => !agendaDay || key === agendaDay).sort(([a], [b]) => a.localeCompare(b)).map(([key, list]) => {
            const day = new Date(`${key}T12:00:00`);
            return (
              <div key={key}>
                <p className="mb-1.5 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[.16em] text-muted-foreground">
                  {formatDate(day)}
                  {sameDay(day, today) && <span className="rounded-full bg-primary/10 px-2 py-0.5 font-sans text-[9px] font-bold normal-case tracking-normal text-primary">Hoy</span>}
                </p>
                <div className="space-y-1.5">
                  {list.map((event) => (
                    <AgendaRow key={event.id} event={event} provider={providerOf(event)} scope={scopeOf(event)} ended={endedOf(event)} caseNumber={caseOf(event)} onSelect={onSelectEvent} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* diálogo flotante del día: centrado en escritorio, tarjeta inferior en móvil */}
      <OperationDialog open={!!dayDialog} onOpenChange={(open) => { if (!open) setDayDialog(null); }}>
      <OperationDialogContent sheetOnMobile bodyScroll className="max-w-md rounded-[18px] max-sm:rounded-[22px]">
          {dayDialog && (() => {
            const day = new Date(`${dayDialog}T12:00:00`);
            const list = eventsByDay.get(dayDialog) || [];
            return (
              <>
                <OperationDialogHeader className="-mx-4 border-b border-border/60 px-4 pb-3 pr-12 sm:-mx-5 sm:px-5 sm:pr-12">
                  <OperationDialogTitle className="capitalize">
                    {new Intl.DateTimeFormat("es", { weekday: "long", day: "numeric", month: "long" }).format(day)}
                  </OperationDialogTitle>
                </OperationDialogHeader>
                <OperationDialogBody className="space-y-1.5 pb-[18px]">
                  {list.length === 0 && <p className="py-4 text-center text-xs text-muted-foreground">Sin eventos este día.</p>}
                  {list.map((event) => (
                    <AgendaRow
                      key={event.id}
                      event={event}
                      provider={providerOf(event)}
                      scope={scopeOf(event)}
                      ended={endedOf(event)}
                      caseNumber={caseOf(event)}
                      onSelect={(ev) => { setDayDialog(null); onSelectEvent(ev); }}
                    />
                  ))}
                </OperationDialogBody>
                {onNewEvent && (
                  <div className="-mx-4 -mb-4 flex-none border-t border-border/60 bg-card px-4 py-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:-mx-5 sm:-mb-5 sm:px-5">
                    <Button type="button" className="h-10 w-full rounded-[10px] font-bold normal-case tracking-normal sm:h-11" onClick={() => { setDayDialog(null); onNewEvent(day); }}>
                      <Plus className="mr-1.5 h-4 w-4" />Nuevo evento este día
                    </Button>
                  </div>
                )}
              </>
            );
          })()}
        </OperationDialogContent>
      </OperationDialog>
    </div>
  );
}
