export type CalendarProvider = "google" | "microsoft";
export type MeetingProvider = "google_meet" | "zoom" | "teams" | "other";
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
  meeting_provider: MeetingProvider | null;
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

export const meetingProviderMeta: Record<MeetingProvider, { label: string; joinLabel: string; chipClass: string; joinClass: string }> = {
  google_meet: { label: "Google Meet", joinLabel: "Unirse con Google Meet", chipClass: "bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25", joinClass: "border-blue-600 bg-blue-600 text-white" },
  zoom: { label: "Zoom", joinLabel: "Unirse con Zoom", chipClass: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/25", joinClass: "border-indigo-600 bg-indigo-600 text-white" },
  teams: { label: "Microsoft Teams", joinLabel: "Unirse con Teams", chipClass: "bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/25", joinClass: "border-violet-600 bg-violet-600 text-white" },
  other: { label: "Enlace de reunión", joinLabel: "Unirse a la reunión", chipClass: "bg-muted text-foreground border-border", joinClass: "border-border bg-muted text-foreground" },
};

/** Detecta el proveedor a partir de una URL de reunión; null si no hay enlace. */
export function detectMeetingProvider(url: string | null | undefined): MeetingProvider | null {
  if (!url) return null;
  const value = url.toLowerCase();
  if (value.includes("meet.google.com")) return "google_meet";
  if (value.includes("zoom.us") || value.includes("zoomgov.com")) return "zoom";
  if (value.includes("teams.microsoft.com") || value.includes("teams.live.com")) return "teams";
  return "other";
}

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

/** Alcance visible de un evento según el calendario al que pertenece. */
export type EventScope = "mine" | "department" | "organization";

export const eventScopeMeta: Record<EventScope, { label: string }> = {
  mine: { label: "Mío" },
  department: { label: "Departamento" },
  organization: { label: "Organización" },
};

/**
 * Deriva el alcance del evento desde `calendars.calendar_type`:
 * personal del propio usuario → mine, department → department, el resto → organization.
 */
export function eventScope(
  event: Pick<CalendarEvent, "calendar_id">,
  calendars: Pick<Calendar, "id" | "calendar_type" | "user_id">[],
  myUserId: string,
): EventScope {
  const calendar = calendars.find((item) => item.id === event.calendar_id);
  if (!calendar) return "mine";
  if (calendar.calendar_type === "personal") return calendar.user_id === myUserId ? "mine" : "organization";
  if (calendar.calendar_type === "department") return "department";
  return "organization";
}

/**
 * Resuelve la conexión que origina el evento: `connection_id` directo; si no,
 * la conexión que posee el calendario lógico (personal→user, department→dept),
 * desambiguando por `external_calendar_id` cuando hay varias del mismo dueño.
 */
export function connectionForEvent(
  event: Pick<CalendarEvent, "connection_id" | "calendar_id" | "external_calendar_id">,
  calendars: Pick<Calendar, "id" | "calendar_type" | "user_id" | "department_id">[],
  connections: CalendarConnection[],
): CalendarConnection | undefined {
  const direct = event.connection_id ? connections.find((item) => item.id === event.connection_id) : undefined;
  if (direct) return direct;
  const calendar = calendars.find((item) => item.id === event.calendar_id);
  if (!calendar || (calendar.calendar_type !== "personal" && calendar.calendar_type !== "department")) return undefined;
  const candidates = connections.filter((item) =>
    item.owner_type === calendar.calendar_type
    && (calendar.calendar_type === "department" ? item.department_id === calendar.department_id : item.user_id === calendar.user_id));
  if (candidates.length > 1 && event.external_calendar_id) {
    const match = candidates.find((item) => Array.isArray(item.calendars)
      && (item.calendars as Array<{ id?: unknown }>).some((entry) => entry?.id === event.external_calendar_id));
    if (match) return match;
  }
  return candidates.length === 1 ? candidates[0] : undefined;
}

/** Miembro del directorio de la organización para el selector de asistentes. */
export type DirectoryUser = {
  id: string;
  full_name: string | null;
  email: string | null;
  avatar_url: string | null;
  role: string | null;
  department_id: string | null;
  department_name: string | null;
};

/** Asistente seleccionado en el formulario (interno u externo). */
export type AttendeePick = { email: string; name?: string; user_id?: string };

const AVATAR_PALETTE = [
  "bg-orange-500/15 text-orange-800 dark:text-orange-300",
  "bg-blue-500/15 text-blue-800 dark:text-blue-300",
  "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
  "bg-cyan-500/15 text-cyan-800 dark:text-cyan-300",
  "bg-rose-500/15 text-rose-800 dark:text-rose-300",
  "bg-violet-500/15 text-violet-800 dark:text-violet-300",
];

export function attendeeInitials(name: string) {
  return name.split(/\s+/).map((word) => word[0]).join("").slice(0, 2).toUpperCase();
}

export function avatarColor(key: string) {
  let hash = 0;
  for (const char of key) hash += char.charCodeAt(0);
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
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
