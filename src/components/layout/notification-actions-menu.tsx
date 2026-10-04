"use client";

import Link from "next/link";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Archive, ArchiveRestore, Check, ExternalLink, MailOpen, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { notificationHref } from "@/lib/notifications";
import type { Notification } from "@/types/notifications";

type NotificationActionsMenuProps = {
  notification: Notification;
  busy?: boolean;
  showOpen?: boolean;
  onOpen?: (notification: Notification) => void;
  onToggleRead: (notification: Notification) => void;
  onToggleArchive: (notification: Notification) => void;
};

export function NotificationActionsMenu({ notification, busy = false, showOpen = true, onOpen, onToggleRead, onToggleArchive }: NotificationActionsMenuProps) {
  const href = notificationHref(notification);
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button type="button" variant="ghost" size="icon" aria-label={`Opciones: ${notification.title}`} disabled={busy}>
          <MoreHorizontal />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} data-notification-actions className="z-[80] min-w-48 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg">
          {showOpen && href && <DropdownMenu.Item asChild>
            <Link href={href} onClick={() => onOpen?.(notification)} className="flex min-h-9 cursor-default items-center gap-2 rounded-md px-2 text-sm outline-none focus:bg-accent focus:text-accent-foreground">
              <ExternalLink className="h-4 w-4" />Abrir elemento
            </Link>
          </DropdownMenu.Item>}
          <DropdownMenu.Item disabled={busy} onSelect={() => onToggleRead(notification)} className="flex min-h-9 cursor-default items-center gap-2 rounded-md px-2 text-sm outline-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50">
            {notification.read_at ? <MailOpen className="h-4 w-4" /> : <Check className="h-4 w-4" />}
            {notification.read_at ? "Marcar como no leída" : "Marcar como leída"}
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Item disabled={busy} onSelect={() => onToggleArchive(notification)} className="flex min-h-9 cursor-default items-center gap-2 rounded-md px-2 text-sm outline-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50">
            {notification.archived_at ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
            {notification.archived_at ? "Restaurar" : "Archivar"}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
