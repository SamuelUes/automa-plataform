import { CalendarClock, FileCheck2, Mail, TriangleAlert, Users, type LucideIcon } from "lucide-react";
import { formatDateTime } from "@/lib/utils";
import type { Notification, NotificationType } from "@/types/notifications";

const entityPaths: Record<string, (id: string) => string> = {
  case: (id) => `/cases/${encodeURIComponent(id)}`,
  contact: (id) => `/contacts?contactId=${encodeURIComponent(id)}`,
  email: (id) => `/emails?emailId=${encodeURIComponent(id)}`,
  calendar_event: (id) => `/calendar?eventId=${encodeURIComponent(id)}`,
};

const genericEntityPaths: Record<string, string> = {
  contact: "/contacts",
  email: "/emails",
  calendar_event: "/calendar",
};

const labels: Record<NotificationType, string> = {
  approval_required: "Aprobación",
  urgent_case: "Caso urgente",
  workflow_failed: "Workflow fallido",
  follow_up_due: "Seguimiento",
  delegation_received: "Delegación",
  customer_replied: "Respuesta de cliente",
  system_error: "Error del sistema",
  missing_client_data: "Datos del cliente",
  missing_case_data: "Datos del caso",
  upcoming_calendar_event: "Calendario",
  urgent_email_unanswered: "Correo urgente",
};

export function notificationTypeLabel(type: NotificationType) {
  return labels[type] || "Notificación";
}

export type NotificationTone = "danger" | "warning" | "success" | "info" | "neutral";

const toneClasses: Record<NotificationTone, string> = {
  danger: "bg-destructive/10 text-destructive",
  warning: "bg-warning/10 text-warning",
  success: "bg-success/10 text-success",
  info: "bg-info/10 text-info",
  neutral: "bg-muted text-muted-foreground",
};

export function notificationIcon(type: NotificationType): LucideIcon {
  if (type === "approval_required") return FileCheck2;
  if (type === "upcoming_calendar_event" || type === "follow_up_due") return CalendarClock;
  if (type === "missing_client_data" || type === "delegation_received") return Users;
  if (["workflow_failed", "urgent_case", "system_error", "missing_case_data", "urgent_email_unanswered"].includes(type)) return TriangleAlert;
  return Mail;
}

export function notificationTone(notification: Notification): NotificationTone {
  const details = notification.metadata?.details && typeof notification.metadata.details === "object" && !Array.isArray(notification.metadata.details)
    ? notification.metadata.details as Record<string, unknown>
    : {};
  const priority = typeof details.priority === "string" ? details.priority.toLowerCase() : "";
  if (["critical", "urgent"].includes(priority)) return "danger";
  if (["workflow_failed", "system_error", "urgent_case", "urgent_email_unanswered"].includes(notification.notification_type)) return "danger";
  if (["approval_required", "missing_client_data", "missing_case_data", "follow_up_due", "delegation_received"].includes(notification.notification_type)) return "warning";
  if (notification.notification_type === "customer_replied") return "success";
  if (notification.notification_type === "upcoming_calendar_event") return "info";
  return "neutral";
}

export function notificationIconClass(notification: Notification) {
  return toneClasses[notificationTone(notification)];
}

export function notificationHref(notification: Notification) {
  const fallback = notification.entity_id ? entityPaths[notification.entity_type || ""]?.(notification.entity_id) : null;
  const genericPath = genericEntityPaths[notification.entity_type || ""];
  const metadataHref = notification.metadata?.href;
  if (typeof metadataHref === "string" && metadataHref.startsWith("/") && !metadataHref.startsWith("//") && metadataHref !== genericPath) {
    return metadataHref;
  }
  return fallback || (typeof metadataHref === "string" && metadataHref.startsWith("/") && !metadataHref.startsWith("//") ? metadataHref : null);
}

export function notificationDetailLines(notification: Notification) {
  const metadata = notification.metadata || {};
  const details = metadata.details && typeof metadata.details === "object" && !Array.isArray(metadata.details)
    ? metadata.details as Record<string, unknown>
    : {};
  const lines: string[] = [];
  if (typeof details.missing_label === "string") lines.push(`Dato pendiente: ${details.missing_label}`);
  if (typeof details.case_number === "number") lines.push(`Caso #${details.case_number}`);
  if (typeof details.case_title === "string" && details.case_title) lines.push(details.case_title);
  if (typeof details.company === "string" && details.company) lines.push(`Empresa: ${details.company}`);
  if (typeof details.sender === "string" && details.sender) lines.push(`De: ${details.sender}`);
  if (typeof details.received_at === "string") lines.push(`Recibido: ${formatDateTime(details.received_at)}`);
  if (typeof details.start_at === "string") lines.push(`Inicia: ${formatDateTime(details.start_at)}`);
  if (typeof details.end_at === "string") lines.push(`Finaliza: ${formatDateTime(details.end_at)}`);
  if (typeof details.location === "string" && details.location) lines.push(`Ubicación: ${details.location}`);
  if (typeof details.priority === "string" && details.priority) lines.push(`Prioridad: ${details.priority}`);
  return [...new Set(lines)];
}
