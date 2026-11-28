import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatRelativeTime(date: string | Date | null | undefined, timeZone?: string): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  const diffHr = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHr / 24);

  if (diffMin < 1) return "ahora";
  if (diffMin < 60) return `hace ${diffMin} min`;
  if (diffHr < 24) return `hace ${diffHr} h`;
  if (diffDay < 7) return `hace ${diffDay} d`;
  return d.toLocaleDateString("es-ES", { day: "numeric", month: "short", timeZone });
}

export function formatTime(date: string | Date | null | undefined, timeZone?: string): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", timeZone });
}

export function formatDate(date: string | Date | null | undefined, timeZone?: string): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleDateString("es-ES", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone,
  });
}

export function formatDateTime(date: string | Date | null | undefined, timeZone?: string): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleString("es-ES", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  });
}

const ISO_DATE_TIME_RE = /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?\b/g;

function dayKey(date: Date, timeZone?: string): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function formatColloquialDateTime(date: string | Date | null | undefined, timeZone?: string): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "—";
  const time = d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", timeZone });
  const now = new Date();
  const key = dayKey(d, timeZone);
  const todayKey = dayKey(now, timeZone);
  if (key === todayKey) return `hoy, ${time}`;
  if (key === dayKey(new Date(now.getTime() - 86_400_000), timeZone)) return `ayer, ${time}`;
  if (key === dayKey(new Date(now.getTime() + 86_400_000), timeZone)) return `mañana, ${time}`;
  const dateLabel = d.toLocaleDateString("es-ES", {
    day: "numeric",
    month: "short",
    ...(key.slice(0, 4) === todayKey.slice(0, 4) ? {} : { year: "numeric" }),
    timeZone,
  });
  return `${dateLabel}, ${time}`;
}

export function formatInlineTimestamps(text: string, timeZone?: string): string {
  return text.replace(ISO_DATE_TIME_RE, (match) => {
    const parsed = new Date(match);
    return Number.isNaN(parsed.getTime()) ? match : formatColloquialDateTime(parsed, timeZone);
  });
}

export function getGreeting(timeZone?: string): string {
  const h = Number(
    new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone }).format(new Date())
  ) % 24;
  if (h < 6) return "Buenas noches";
  if (h < 12) return "Buenos días";
  if (h < 20) return "Buenas tardes";
  return "Buenas noches";
}

export function getInitials(name: string | null | undefined): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
