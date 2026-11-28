"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCheck, ExternalLink, Loader2, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { NotificationActionsMenu } from "@/components/layout/notification-actions-menu";
import { loadNotifications, updateNotifications, type NotificationCursor, type NotificationOperation, type NotificationState } from "@/lib/notification-api";
import { notificationDetailLines, notificationHref, notificationIcon, notificationIconClass, notificationTypeLabel } from "@/lib/notifications";
import { formatDateTime, formatInlineTimestamps, formatRelativeTime } from "@/lib/utils";
import { useRealtimeTable } from "@/lib/supabase/realtime";
import { toast } from "sonner";
import type { Notification, NotificationType } from "@/types/notifications";

const states: Array<{ value: NotificationState; label: string }> = [
  { value: "active", label: "Todas" },
  { value: "unread", label: "No leídas" },
  { value: "read", label: "Leídas" },
  { value: "archived", label: "Archivadas" },
];

const notificationTypes: NotificationType[] = [
  "approval_required",
  "urgent_case",
  "workflow_failed",
  "follow_up_due",
  "delegation_received",
  "customer_replied",
  "system_error",
  "missing_client_data",
  "missing_case_data",
  "upcoming_calendar_event",
  "urgent_email_unanswered",
];

function detailsOf(notification: Notification) {
  return notificationDetailLines(notification);
}

export default function NotificationCenterPage() {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [state, setState] = useState<NotificationState>("active");
  const [type, setType] = useState<NotificationType | "all">("all");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [nextCursor, setNextCursor] = useState<NotificationCursor | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadFirstPage = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const page = await loadNotifications({ state, type, search, limit: 50 });
      setNotifications(page.data);
      setNextCursor(page.next_cursor ? { created_at: page.next_cursor } : null);
      setUnreadCount(page.unread_count);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [search, state, type]);

  useEffect(() => { void loadFirstPage(); }, [loadFirstPage]);
  const refreshOnChange = useCallback(() => { void loadFirstPage(); }, [loadFirstPage]);
  useRealtimeTable("notifications", refreshOnChange);

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await loadNotifications({ state, type, search, cursor: nextCursor, limit: 50 });
      setNotifications((current) => {
        const ids = new Set(current.map((item) => item.id));
        return [...current, ...page.data.filter((item) => !ids.has(item.id))];
      });
      setNextCursor(page.next_cursor ? { created_at: page.next_cursor } : null);
      setUnreadCount(page.unread_count);
    } catch {
      toast.error("No se pudieron cargar más notificaciones.");
    } finally {
      setLoadingMore(false);
    }
  }

  async function runNotificationAction(notification: Notification, operation: NotificationOperation) {
    setBusyId(notification.id);
    try {
      await updateNotifications(operation, notification.id);
      await loadFirstPage();
    } catch {
      toast.error("No se pudo actualizar la notificación.");
    } finally {
      setBusyId(null);
    }
  }

  async function markAllRead() {
    setMarkingAll(true);
    try {
      await updateNotifications("mark_all_read");
      await loadFirstPage();
    } catch {
      toast.error("No se pudieron marcar como leídas.");
    } finally {
      setMarkingAll(false);
    }
  }

  function openNotification(notification: Notification) {
    if (!notification.read_at) void runNotificationAction(notification, "mark_read");
  }

  const visible = notifications;

  return <div className="mx-auto w-full max-w-5xl space-y-5">
    <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">
          Notificaciones
        </h1>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Revisa pendientes y abre directamente el registro relacionado.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        <Badge variant="secondary" className="tabular-nums">
          {unreadCount} sin leer
        </Badge>
        {(state === "active" || state === "unread") && unreadCount > 0 && <Button type="button" variant="outline" size="sm" onClick={() => void markAllRead()} disabled={markingAll}>
          {markingAll ? <Loader2 className="animate-spin" /> : <CheckCheck />}
          <span className="hidden sm:inline">
            Marcar todas como leídas
          </span>
          <span className="sm:hidden">
            Marcar leídas
          </span>
        </Button>}
      </div>
    </header>

    <div className="flex flex-col gap-3 rounded-xl border bg-card p-3 sm:flex-row sm:items-center">
      <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Buscar por título o descripción" className="pl-9 pr-9" aria-label="Buscar notificaciones" />
        {searchInput && <Button type="button" variant="ghost" size="icon" className="absolute right-1 top-1/2 h-8 w-8 -translate-y-1/2" aria-label="Limpiar búsqueda" onClick={() => setSearchInput("")}>
          <X />
        </Button>}
      </div>
      <Select value={state} onValueChange={(value) => setState(value as NotificationState)}>
        <SelectTrigger className="w-full sm:w-40" aria-label="Filtrar por estado">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {states.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
        </SelectContent>
      </Select>
      <Select value={type} onValueChange={(value) => setType(value as NotificationType | "all")}>
        <SelectTrigger className="w-full sm:w-52" aria-label="Filtrar por tipo">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Todos los tipos</SelectItem>
          {notificationTypes.map((item) => <SelectItem key={item} value={item}>{notificationTypeLabel(item)}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>

    {loading ? <LoadingState label="Cargando notificaciones…" /> : null}
    {!loading && loadError ? <ErrorState message="No se pudieron cargar las notificaciones." onRetry={() => void loadFirstPage()} /> : null}
    {!loading && !loadError && visible.length === 0 ? <EmptyState
      title={search || type !== "all" ? "Sin coincidencias" : state === "archived" ? "No hay avisos archivados" : state === "unread" ? "Todo está al día" : "No hay notificaciones"}
      description={search || type !== "all" ? "Prueba otro filtro o término de búsqueda." : state === "archived" ? "Los avisos que archives aparecerán aquí." : "Cuando haya un aviso, aparecerá en este centro."}
    /> : null}

    {!loading && !loadError && visible.length > 0 && <div className="space-y-2.5">
      {visible.map((notification) => {
        const Icon = notificationIcon(notification.notification_type);
        const href = notificationHref(notification);
        const details = detailsOf(notification);
        const entityLabel = typeof notification.metadata.entity_label === "string" ? notification.metadata.entity_label : null;
        const isUnread = !notification.read_at;
        return <article key={notification.id} className={`rounded-xl border p-4 sm:p-5 ${isUnread ? "border-primary/20 bg-primary/[0.025]" : "border-border bg-card"}`}>
          <div className="flex items-start gap-3">
            <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${notificationIconClass(notification)} ${isUnread ? "ring-1 ring-primary/25" : ""}`}>
              <Icon className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold">{notification.title}</h2>
                <Badge variant="outline">{notificationTypeLabel(notification.notification_type)}</Badge>
                {isUnread && <Badge variant="info">No leída</Badge>}
                {notification.archived_at && <Badge variant="secondary">Archivada</Badge>}
              </div>
              {entityLabel && <p className="mt-1 text-sm font-medium text-foreground/85">{entityLabel}</p>}
              {notification.body && <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{formatInlineTimestamps(notification.body)}</p>}
              {details.length > 0 && <details className="mt-2 text-sm">
                <summary className="w-fit cursor-pointer text-xs font-medium text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring">Más detalles</summary>
                <ul className="mt-2 grid gap-1 border-l-2 border-border pl-3 text-xs text-muted-foreground">
                  {details.map((detail) => <li key={detail}>{detail}</li>)}
                  {notification.department_id && <li>Departamento asignado</li>}
                </ul>
              </details>}
              <time dateTime={notification.created_at} title={formatDateTime(notification.created_at)} className="mt-2 block text-xs text-muted-foreground">
                {formatRelativeTime(notification.created_at)}
              </time>
            </div>
            <NotificationActionsMenu
              notification={notification}
              busy={busyId === notification.id}
              showOpen={false}
              onOpen={openNotification}
              onToggleRead={(item) => void runNotificationAction(item, item.read_at ? "mark_unread" : "mark_read")}
              onToggleArchive={(item) => void runNotificationAction(item, item.archived_at ? "unarchive" : "archive")}
            />
          </div>
          {href && <div className="mt-3 flex justify-end">
            <Button type="button" size="sm" variant="outline" asChild>
              <Link href={href} onClick={() => openNotification(notification)}><ExternalLink />Abrir destino</Link>
            </Button>
          </div>}
        </article>;
      })}
    </div>}

    {!loading && !loadError && nextCursor && <div className="flex justify-center pt-2">
      <Button type="button" variant="outline" onClick={() => void loadMore()} disabled={loadingMore}>
        {loadingMore ? <Loader2 className="animate-spin" /> : null}
        Cargar más
      </Button>
    </div>}
  </div>;
}
