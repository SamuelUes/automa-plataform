const DEFAULT_TIME_ZONE = "UTC";

export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || !value) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function decodeTimeZoneParam(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function resolveTimeZone(...candidates: Array<unknown>): string {
  for (const candidate of candidates) {
    if (isValidTimeZone(candidate)) return candidate;
  }
  return DEFAULT_TIME_ZONE;
}

function offsetParts(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour") % 24,
    minute: get("minute"),
    second: get("second"),
  };
}

function timeZoneOffsetMs(timeZone: string, instant: Date): number {
  const wall = offsetParts(instant, timeZone);
  const wallUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  return wallUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

export function startOfDayInTimeZone(timeZone: string, now = new Date()): Date {
  const day = offsetParts(now, timeZone);
  const midnightUtc = Date.UTC(day.year, day.month - 1, day.day);
  const instant = new Date(midnightUtc - timeZoneOffsetMs(timeZone, new Date(midnightUtc)));
  return new Date(midnightUtc - timeZoneOffsetMs(timeZone, instant));
}
