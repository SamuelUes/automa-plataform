export type CalendarProvider = "google" | "microsoft";
export type CalendarOwnerType = "personal" | "department";
export type CalendarType = "personal" | "department" | "organization" | "project" | "sprint" | "goal";
export type CalendarEventType = "manual" | "case_follow_up" | "external" | "project" | "sprint" | "goal";
export type CalendarProjectionStatus = "pending" | "active" | "failed" | "cancelled";

export type CalendarConnection = {
  id: string;
  owner_type: CalendarOwnerType;
  user_id: string | null;
  department_id: string | null;
  provider: CalendarProvider;
  provider_account_email: string | null;
  calendars: unknown;
  status: "pending" | "active" | "paused" | "error";
  last_synced_at: string | null;
  last_error: unknown;
  created_at: string;
};

export type CalendarAttendee = {
  email?: string;
  name?: string;
  response_status?: string;
};

export type CalendarEvent = {
  id: string;
  calendar_id: string;
  event_type: CalendarEventType;
  connection_id: string | null;
  external_event_id: string | null;
  external_calendar_id: string | null;
  title: string | null;
  description: string | null;
  location: string | null;
  start_at: string;
  end_at: string;
  all_day: boolean;
  time_zone: string | null;
  status: "confirmed" | "tentative" | "cancelled";
  organizer: unknown;
  attendees: unknown;
  meeting_url: string | null;
  recurrence: string | null;
  case_id: string | null;
  follow_up_id: string | null;
  created_by_action_id: string | null;
};

export type Calendar = {
  id: string;
  organization_id: string;
  name: string;
  calendar_type: CalendarType;
  user_id: string | null;
  department_id: string | null;
  is_active: boolean;
};

export type CalendarEventProjection = {
  id: string;
  calendar_event_id: string;
  connection_id: string;
  external_event_id: string | null;
  external_calendar_id: string | null;
  status: CalendarProjectionStatus;
  last_synced_at: string | null;
  last_error: unknown;
};

export const providerMeta: Record<CalendarProvider, { label: string; chipClass: string; dotClass: string }> = {
  google: {
    label: "Google Calendar",
    chipClass: "bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25",
    dotClass: "bg-blue-500",
  },
  microsoft: {
    label: "Outlook",
    chipClass: "bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 border-cyan-500/25",
    dotClass: "bg-cyan-500",
  },
};

export const connectionStatusMeta: Record<CalendarConnection["status"], { label: string; variant: "secondary" | "warning" | "destructive" | "outline" }> = {
  pending: { label: "Pendiente", variant: "warning" },
  active: { label: "Activa", variant: "secondary" },
  paused: { label: "Pausada", variant: "outline" },
  error: { label: "Error", variant: "destructive" },
};

export function connectionLabel(connection: CalendarConnection | undefined): string {
  if (!connection) return "Calendario";
  return connection.provider_account_email || providerMeta[connection.provider]?.label || "Calendario";
}

export function parseAttendees(value: unknown): CalendarAttendee[] {
  return Array.isArray(value) ? value.filter((item): item is CalendarAttendee => !!item && typeof item === "object") : [];
}

export function monthRange(cursor: Date) {
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const last = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
  const from = new Date(first);
  from.setDate(from.getDate() - 7);
  const to = new Date(last);
  to.setDate(to.getDate() + 7);
  return { from: from.toISOString(), to: to.toISOString() };
}

export function monthGridDays(cursor: Date): Date[] {
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const startOffset = (first.getDay() + 6) % 7;
  const start = new Date(first);
  start.setDate(start.getDate() - startOffset);
  return Array.from({ length: 42 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return day;
  });
}

export function weekDays(cursor: Date): Date[] {
  const start = new Date(cursor);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return day;
  });
}

export function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function eventDayKey(event: CalendarEvent): string {
  const date = new Date(event.start_at);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
