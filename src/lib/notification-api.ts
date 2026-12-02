import { createClient } from "@/lib/supabase/client";
import { withOrganizationBody } from "@/lib/organization-client";
import type { Notification, NotificationType } from "@/types/notifications";

export type NotificationState = "active" | "unread" | "read" | "archived";
export type NotificationCursor = { created_at: string };

type NotificationPage = {
  data: Notification[];
  next_cursor: string | null;
  unread_count: number;
};

export async function loadNotifications(options: {
  state?: NotificationState;
  type?: NotificationType | "all";
  cursor?: NotificationCursor | null;
  limit?: number;
  search?: string;
} = {}) {
  const { data, error } = await createClient().functions.invoke("notifications", {
    body: withOrganizationBody({
      operation: "list",
      state: options.state || "active",
      notification_type: options.type && options.type !== "all" ? options.type : undefined,
      cursor: options.cursor?.created_at,
      limit: options.limit || 50,
      search: options.search || "",
    }),
  });
  if (error) throw error;
  if (!data || !Array.isArray(data.data)) throw new Error("Respuesta de notificaciones no válida.");
  return data as NotificationPage;
}

export type NotificationOperation = "mark_read" | "mark_unread" | "archive" | "unarchive" | "mark_all_read";

export async function updateNotifications(operation: NotificationOperation, id?: string) {
  const { data, error } = await createClient().functions.invoke("notifications", {
    body: withOrganizationBody({ operation, ...(id ? { id } : {}) }),
  });
  if (error) throw error;
  if (data?.error) throw new Error(String(data.error));
  return data;
}
