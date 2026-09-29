"use client";

import { useMemo } from "react";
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
import { ChevronLeft, ChevronRight, Video } from "lucide-react";

export type CalendarViewMode = "month" | "week" | "agenda";

const WEEKDAY_LABELS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

function EventChip({ event, provider, onSelect }: { event: CalendarEvent; provider?: string; onSelect: (event: CalendarEvent) => void }) {
  const meta = provider === "google" || provider === "microsoft" ? providerMeta[provider] : null;
  const cancelled = event.status === "cancelled";
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onSelect(event); }}
      className={cn(
        "flex w-full items-center gap-1.5 truncate rounded border px-1.5 py-0.5 text-left text-[11px] leading-4 transition-colors hover:opacity-80",
        meta ? meta.chipClass : "bg-muted text-foreground border-border",
        cancelled && "opacity-50 line-through",
      )}
      title={event.title || "Sin título"}
    >
      {!event.all_day && <span className="shrink-0 font-mono text-[10px] opacity-75">{formatTime(event.start_at)}</span>}
      <span className="truncate">{event.title || "Sin título"}</span>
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
    const next = new Date(cursor);
    if (view === "month") next.setMonth(next.getMonth() + delta);
    else if (view === "week") next.setDate(next.getDate() + delta * 7);
    else next.setDate(next.getDate() + delta * 30);
    onCursorChange(next);
  }

  const providerOf = (event: CalendarEvent) => event.connection_id ? providerByConnection.get(event.connection_id) : undefined;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" aria-label="Anterior" onClick={() => shift(-1)}><ChevronLeft /></Button>
          <Button variant="outline" size="icon" aria-label="Siguiente" onClick={() => shift(1)}><ChevronRight /></Button>
          <Button variant="ghost" size="sm" onClick={() => onCursorChange(new Date())}>Hoy</Button>
        </div>
        <h2 className="min-w-40 text-lg font-semibold capitalize tracking-tight">{monthLabel}</h2>
        <div className="ml-auto flex items-center gap-1 rounded-md border p-0.5">
          {(["month", "week", "agenda"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => onViewChange(mode)}
              className={cn(
                "rounded px-3 py-1 text-xs transition-colors",
                view === mode ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {mode === "month" ? "Mes" : mode === "week" ? "Semana" : "Agenda"}
            </button>
          ))}
        </div>
      </div>

      {view === "month" && (
        <div className="overflow-hidden rounded-lg border">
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
                    "min-h-24 space-y-1 border-b border-r p-1.5 [&:nth-child(7n)]:border-r-0",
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
                    <EventChip key={event.id} event={event} provider={providerOf(event)} onSelect={onSelectEvent} />
                  ))}
                  {list.length > 3 && (
                    <p className="px-1 text-[10px] text-muted-foreground">+{list.length - 3} más</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {view === "week" && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-7">
          {weekDays(cursor).map((day) => {
            const list = eventsByDay.get(dayKey(day)) || [];
            return (
              <div key={dayKey(day)} className={cn("min-h-40 rounded-lg border p-2.5", sameDay(day, today) && "border-primary/50 bg-primary/5")}>
                <div className="mb-2 flex items-baseline justify-between border-b pb-2">
                  <span className="font-mono text-[10px] uppercase tracking-[.14em] text-muted-foreground">{WEEKDAY_LABELS[(day.getDay() + 6) % 7]}</span>
                  <span className={cn("text-sm font-semibold", sameDay(day, today) && "text-primary")}>{day.getDate()}</span>
                </div>
                <div className="space-y-1">
                  {list.map((event) => <EventChip key={event.id} event={event} provider={providerOf(event)} onSelect={onSelectEvent} />)}
                  {list.length === 0 && <p className="text-[11px] text-muted-foreground/60">Sin eventos</p>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {view === "agenda" && (
        <div className="space-y-4">
          {events.length === 0 && <p className="text-sm text-muted-foreground">No hay eventos en este período.</p>}
          {Array.from(eventsByDay.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([key, list]) => {
            const day = new Date(`${key}T12:00:00`);
            return (
              <div key={key}>
                <p className="mb-1.5 font-mono text-[10px] uppercase tracking-[.16em] text-muted-foreground">
                  {formatDate(day)}{sameDay(day, today) ? " · Hoy" : ""}
                </p>
                <div className="space-y-1.5">
                  {list.map((event) => (
                    <button
                      key={event.id}
                      type="button"
                      onClick={() => onSelectEvent(event)}
                      className="flex w-full items-center gap-3 rounded-md border px-3 py-2 text-left text-sm transition-colors hover:bg-muted/60"
                    >
                      <span className={cn("h-2 w-2 shrink-0 rounded-full", providerMeta[providerOf(event) as "google" | "microsoft"]?.dotClass || "bg-muted-foreground")} />
                      <span className="w-24 shrink-0 font-mono text-xs text-muted-foreground">
                        {event.all_day ? "Todo el día" : `${formatTime(event.start_at)}–${formatTime(event.end_at)}`}
                      </span>
                      <span className={cn("min-w-0 flex-1 truncate", event.status === "cancelled" && "line-through opacity-50")}>
                        {event.title || "Sin título"}
                      </span>
                      {event.meeting_url && <Video className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
