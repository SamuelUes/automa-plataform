"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn, formatDate, formatTime } from "@/lib/utils";
import {
  dayKey,
  eventDayKey,
  monthGridDays,
  providerMeta,
  sameDay,
  weekDays,
  type CalendarConnection,
  type CalendarEvent,
} from "@/lib/calendar";
import { CalendarCheck2, Check, ChevronLeft, ChevronRight, Video } from "lucide-react";

export type CalendarViewMode = "month" | "week" | "agenda";

const WEEKDAY_LABELS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

function EventChip({ event, provider, currentTime, onSelect }: { event: CalendarEvent; provider?: string; currentTime: number; onSelect: (event: CalendarEvent) => void }) {
  const meta = provider === "google" || provider === "microsoft" ? providerMeta[provider] : null;
  const cancelled = event.status === "cancelled";
  const ended = currentTime > 0 && !cancelled && new Date(event.end_at).getTime() < currentTime;
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onSelect(event); }}
      className={cn(
        "flex w-full items-center gap-1.5 truncate rounded border px-1.5 py-0.5 text-left text-[11px] leading-4 transition-colors hover:opacity-80",
        meta ? meta.chipClass : "bg-muted text-foreground border-border",
        ended && "border-border bg-muted/70 text-muted-foreground",
        cancelled && "opacity-50 line-through",
      )}
      title={`${event.title || "Sin título"}${ended ? " · Finalizado" : cancelled ? " · Cancelado" : ""}`}
      aria-label={`${event.title || "Sin título"}${ended ? ", finalizado" : cancelled ? ", cancelado" : ""}`}
    >
      {!event.all_day && <span className="shrink-0 font-mono text-[10px] opacity-75">{formatTime(event.start_at)}</span>}
      <span className="truncate">{event.title || "Sin título"}</span>
      {ended && <Check className="ml-auto h-3 w-3 shrink-0" aria-hidden="true" />}
      {event.meeting_url && <Video className="ml-auto h-3 w-3 shrink-0 opacity-70" />}
    </button>
  );
}

export function CalendarView({
  events,
  connections,
  cursor,
  view,
  onCursorChange,
  onViewChange,
  onSelectEvent,
}: {
  events: CalendarEvent[];
  connections: CalendarConnection[];
  cursor: Date;
  view: CalendarViewMode;
  onCursorChange: (date: Date) => void;
  onViewChange: (view: CalendarViewMode) => void;
  onSelectEvent: (event: CalendarEvent) => void;
}) {
  const [currentTime, setCurrentTime] = useState(0);
  const [agendaDay, setAgendaDay] = useState<string | null>(null);

  useEffect(() => {
    const updateCurrentTime = () => setCurrentTime(Date.now());
    updateCurrentTime();
    const interval = setInterval(updateCurrentTime, 60_000);
    return () => clearInterval(interval);
  }, []);

  const providerByConnection = useMemo(() => {
    const map = new Map<string, string>();
    for (const connection of connections) map.set(connection.id, connection.provider);
    return map;
  }, [connections]);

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

  const providerOf = (event: CalendarEvent) => event.connection_id ? providerByConnection.get(event.connection_id) : undefined;
  const dateLabel = agendaDay
    ? formatDate(new Date(`${agendaDay}T12:00:00`))
    : view === "week"
      ? `${formatDate(weekDays(cursor)[0])} – ${formatDate(weekDays(cursor)[6])}`
      : monthLabel;

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-xl border bg-[linear-gradient(145deg,#f6f0e8,#e7dbca)] p-3 shadow-sm dark:bg-[linear-gradient(145deg,#2c241d,#201a14)]">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg bg-muted/50 p-1">
            <Button variant="ghost" size="icon" aria-label="Período anterior" onClick={() => shift(-1)} style={{ borderRadius: '0.5rem', backgroundColor: 'rgb(0 0 0 / 0.1)', padding: '0.25rem' }}><ChevronLeft /></Button>
            <Button variant="ghost" size="sm" onClick={() => { setAgendaDay(null); onCursorChange(new Date()); }}>Hoy</Button>
            <Button variant="ghost" size="icon" aria-label="Período siguiente" onClick={() => shift(1)} style={{ borderRadius: '0.5rem', backgroundColor: 'rgb(0 0 0 / 0.1)', padding: '0.25rem' }}><ChevronRight /></Button>
          </div>
          <h2 className="min-w-40 text-lg font-semibold capitalize tracking-tight">{dateLabel}</h2>
          <div className="ml-auto flex items-center gap-1 rounded-lg border bg-background p-1">
            {(["month", "week", "agenda"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => { setAgendaDay(null); onViewChange(mode); }}
                aria-pressed={view === mode}
                className={cn(
                  "min-h-9 rounded-md px-3 text-xs transition-colors",
                  view === mode ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {mode === "month" ? "Mes" : mode === "week" ? "Semana" : "Agenda"}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-3 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-blue-500" />Google</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-cyan-500" />Outlook</span>
          <span className="inline-flex items-center gap-1.5"><CalendarCheck2 className="h-3.5 w-3.5" />Evento finalizado</span>
        </div>
      </div>

      {view === "month" && (
        <div className="min-w-0 overflow-hidden md:overflow-x-auto md:rounded-lg md:border md:scrollbar-thin">
          <div className="min-w-0 overflow-hidden rounded-lg border md:min-w-[760px] md:rounded-none md:border-0">
          <div className="grid grid-cols-7 border-b bg-muted/40">
            {WEEKDAY_LABELS.map((label) => (
              <div key={label} className="px-2 py-1.5 font-mono text-[10px] uppercase tracking-[.14em] text-muted-foreground">{label}</div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {monthGridDays(cursor).map((day) => {
              const list = eventsByDay.get(dayKey(day)) || [];
              const outside = day.getMonth() !== cursor.getMonth();
              return (
                <div
                  key={dayKey(day)}
                  className={cn(
                    "min-h-28 space-y-1 border-b border-r p-2 transition-colors hover:bg-muted/20 [&:nth-child(7n)]:border-r-0",
                    outside && "bg-muted/30 text-muted-foreground",
                  )}
                >
                  <div className={cn(
                    "flex h-6 w-6 items-center justify-center rounded-full text-xs",
                    sameDay(day, today) && "bg-primary font-semibold text-primary-foreground",
                  )}>
                    {day.getDate()}
                  </div>
                  {list.slice(0, 3).map((event) => (
                    <EventChip key={event.id} event={event} provider={providerOf(event)} currentTime={currentTime} onSelect={onSelectEvent} />
                  ))}
                  {list.length > 3 && (
                    <button
                      type="button"
                      onClick={() => { setAgendaDay(dayKey(day)); onCursorChange(day); onViewChange("agenda"); }}
                      aria-label={`Ver ${list.length - 3} eventos más del ${formatDate(day)} en Agenda`}
                      className="min-h-8 rounded px-1 text-left text-[10px] font-medium text-primary hover:bg-primary/5 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      +{list.length - 3} más
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          </div>
        </div>
      )}

      {view === "week" && (
        <div role="region" aria-label="Días de la semana, desplázate horizontalmente para ver otros días" tabIndex={0} className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-3 scrollbar-thin focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:mx-0 sm:grid sm:snap-none sm:grid-cols-2 sm:overflow-visible sm:p-0 lg:grid-cols-7">
          {weekDays(cursor).map((day) => {
            const list = eventsByDay.get(dayKey(day)) || [];
            return (
              <div key={dayKey(day)} className={cn("min-h-40 min-w-[82vw] snap-start rounded-xl border bg-card p-3 shadow-sm sm:min-w-0", sameDay(day, today) && "border-primary/40 bg-primary/[0.03]")}>
                <div className="mb-3 flex items-baseline justify-between border-b pb-2">
                  <span className="font-mono text-[10px] uppercase tracking-[.14em] text-muted-foreground">{WEEKDAY_LABELS[(day.getDay() + 6) % 7]}</span>
                  <span className={cn("text-sm font-semibold", sameDay(day, today) && "text-primary")}>{day.getDate()}</span>
                </div>
                <div className="space-y-1">
                  {list.map((event) => <EventChip key={event.id} event={event} provider={providerOf(event)} currentTime={currentTime} onSelect={onSelectEvent} />)}
                  {list.length === 0 && <p className="text-[11px] text-muted-foreground/60">Sin eventos</p>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {view === "agenda" && (
        <div className="space-y-4">
          {agendaDay && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2">
              <p className="text-sm font-medium">Eventos del {dateLabel}</p>
              <Button variant="ghost" size="sm" onClick={() => setAgendaDay(null)}>Ver todo el período</Button>
            </div>
          )}
          {events.length === 0 && <p className="text-sm text-muted-foreground">No hay eventos en este período.</p>}
          {Array.from(eventsByDay.entries()).filter(([key]) => !agendaDay || key === agendaDay).sort(([a], [b]) => a.localeCompare(b)).map(([key, list]) => {
            const day = new Date(`${key}T12:00:00`);
            return (
              <div key={key}>
                <p className="mb-1.5 font-mono text-[10px] uppercase tracking-[.16em] text-muted-foreground">
                  {formatDate(day)}{sameDay(day, today) ? " · Hoy" : ""}
                </p>
                <div className="space-y-1.5">
                  {list.map((event) => {
                    const ended = currentTime > 0 && event.status !== "cancelled" && new Date(event.end_at).getTime() < currentTime;
                    return (
                      <button
                        key={event.id}
                        type="button"
                        onClick={() => onSelectEvent(event)}
                        className={cn(
                          "flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted/60",
                          ended && "bg-muted/40 text-muted-foreground",
                        )}
                        aria-label={`${event.title || "Sin título"}${ended ? ", finalizado" : event.status === "cancelled" ? ", cancelado" : ""}`}
                      >
                        <span className={cn("h-2 w-2 shrink-0 rounded-full", ended ? "bg-muted-foreground/50" : providerMeta[providerOf(event) as "google" | "microsoft"]?.dotClass || "bg-muted-foreground")} />
                        <span className="w-24 shrink-0 font-mono text-xs text-muted-foreground">
                          {event.all_day ? "Todo el día" : `${formatTime(event.start_at)}–${formatTime(event.end_at)}`}
                        </span>
                        <span className={cn("min-w-0 flex-1 truncate", event.status === "cancelled" && "line-through opacity-50")}>
                          {event.title || "Sin título"}
                        </span>
                        {ended && <span className="hidden items-center gap-1 text-[10px] sm:inline-flex"><Check className="h-3 w-3" />Finalizado</span>}
                        {event.meeting_url && <Video className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
