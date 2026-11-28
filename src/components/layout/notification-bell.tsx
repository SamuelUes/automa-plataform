"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NotificationActionsMenu } from "@/components/layout/notification-actions-menu";
import { loadNotifications, updateNotifications, type NotificationOperation } from "@/lib/notification-api";
import { notificationHref, notificationIcon, notificationIconClass } from "@/lib/notifications";
import { formatInlineTimestamps } from "@/lib/utils";
import { useRealtimeTable } from "@/lib/supabase/realtime";
import type { Notification } from "@/types/notifications";

export function NotificationBell({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const page = await loadNotifications({ state: "active", limit: 8 });
      setNotifications(page.data);
      setUnreadCount(page.unread_count);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useRealtimeTable("notifications", load);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onOpenChange(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || rootRef.current?.contains(event.target)) return;
      if (event.target instanceof Element && event.target.closest("[data-notification-actions]")) return;
      onOpenChange(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [onOpenChange, open]);

  async function runOperation(notification: Notification, operation: NotificationOperation) {
    setBusyId(notification.id);
    try {
      await updateNotifications(operation, notification.id);
      await load();
    } catch {
      setLoadError(true);
    } finally {
      setBusyId(null);
    }
  }

  function openNotification(notification: Notification) {
    onOpenChange(false);
    if (!notification.read_at) void runOperation(notification, "mark_read");
  }

  async function markAllRead() {
    setMarkingAll(true);
    try {
      await updateNotifications("mark_all_read");
      await load();
    } catch {
      setLoadError(true);
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Notificaciones${unreadCount ? `, ${unreadCount} sin leer` : ""}`}
        aria-expanded={open}
        aria-controls="notification-popover"
        onClick={() => onOpenChange(!open)}
        className="relative"
      >
        <Bell />
        {unreadCount > 0 && <span className="absolute right-1.5 top-1.5 h-1.5 min-w-1.5 rounded-full bg-destructive" />}
      </Button>

      {open && <div id="notification-popover" role="region" aria-label="Notificaciones" className="fixed right-3 top-[4.5rem] z-[60] w-[min(400px,calc(100vw-1.5rem))] overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg sm:absolute sm:right-0 sm:top-11 sm:z-50 sm:w-[min(400px,calc(100vw-2rem))]">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div>
            <p className="text-sm font-semibold">Notificaciones</p>
            <p className="text-xs text-muted-foreground">{unreadCount} sin leer</p>
          </div>
          <div className="flex items-center gap-2">
            {unreadCount > 0 && <Button type="button" size="sm" variant="ghost" onClick={() => void markAllRead()} disabled={markingAll}>
              {markingAll ? <Loader2 className="animate-spin" /> : null}
              <span className="hidden sm:inline">Marcar todas</span>
              <span className="sm:hidden">Marcar leídas</span>
            </Button>}
            <Button type="button" variant="ghost" size="icon" aria-label="Cerrar notificaciones" onClick={() => onOpenChange(false)}>
              <X />
            </Button>
          </div>
        </div>

        <div className="max-h-[min(28rem,55dvh)] overflow-y-auto">
          {loading ? <div className="flex items-center justify-center gap-2 px-4 py-8 text-xs text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Cargando…</div> : null}
          {!loading && loadError ? <div className="px-4 py-6 text-center">
            <p className="text-xs text-destructive">No se pudieron cargar las notificaciones.</p>
            <Button type="button" size="sm" variant="outline" className="mt-3" onClick={() => void load()}>Reintentar</Button>
          </div> : null}
          {!loading && !loadError && notifications.length === 0 ? <p className="px-4 py-8 text-center text-xs text-muted-foreground">No hay notificaciones activas.</p> : null}
          {!loading && !loadError && notifications.map((notification) => {
            const Icon = notificationIcon(notification.notification_type);
            const href = notificationHref(notification);
            const entityLabel = typeof notification.metadata.entity_label === "string" ? notification.metadata.entity_label : null;
            const content = <>
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md ${notificationIconClass(notification)}`}>
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium">{notification.title}</span>
                {entityLabel && entityLabel !== notification.title ? <span className="mt-0.5 block truncate text-[11px] text-foreground/80">{entityLabel}</span> : null}
                {notification.body ? <span className="mt-1 block line-clamp-2 text-[12px] text-muted-foreground">{formatInlineTimestamps(notification.body)}</span> : null}
              </span>
              {!notification.read_at && <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-info" />}
            </>;
            return <div key={notification.id} className={`flex items-start gap-1 border-b px-3 py-2 last:border-0 ${notification.read_at ? "" : "bg-muted/20"}`}>
              {href ? <Link href={href} onClick={() => openNotification(notification)} className="flex min-w-0 flex-1 gap-3 rounded-md p-1 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{content}</Link> : <div className="flex min-w-0 flex-1 gap-3 p-1">{content}</div>}
              <NotificationActionsMenu
                notification={notification}
                busy={busyId === notification.id}
                onOpen={openNotification}
                onToggleRead={(item) => void runOperation(item, item.read_at ? "mark_unread" : "mark_read")}
                onToggleArchive={(item) => void runOperation(item, item.archived_at ? "unarchive" : "archive")}
              />
            </div>;
          })}
        </div>

        <div className="border-t px-4 py-3">
          <Link href="/notification-center" onClick={() => onOpenChange(false)} className="text-sm font-medium text-primary hover:underline">
            Ver centro de notificaciones
          </Link>
        </div>
      </div>}
    </div>
  );
}
