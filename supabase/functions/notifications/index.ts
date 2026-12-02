declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cors } from "../_shared/cors.ts";

const notificationTypes = new Set([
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
]);
const notificationColumns = "id,organization_id,user_id,department_id,notification_type,title,body,entity_type,entity_id,metadata,dedupe_key,read_at,archived_at,created_at";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: cors(req) });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    const client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader || "" } },
    });
    const { data: { user } } = await client.auth.getUser();

    if (!user) {
      return Response.json({ error: "No autorizado" }, { status: 401, headers: cors(req) });
    }

    const rawBody = await req.json().catch(() => ({}));
    const body = rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)
      ? rawBody as Record<string, unknown>
      : {};

    if (["mark_read", "mark_unread", "archive", "unarchive"].includes(String(body.operation))) {
      if (typeof body.id !== "string") return Response.json({ error: "Identificador requerido" }, { status: 422, headers: cors(req) });
      const update = body.operation === "mark_read"
        ? { read_at: new Date().toISOString() }
        : body.operation === "mark_unread"
          ? { read_at: null }
          : body.operation === "archive"
            ? { archived_at: new Date().toISOString() }
            : { archived_at: null };
      const { data, error } = await client.from("notifications")
        .update(update)
        .eq("id", body.id)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) return Response.json({ error: "Notificación no encontrada" }, { status: 404, headers: cors(req) });
      return Response.json({ success: true }, { headers: cors(req) });
    }

    if (body.operation === "mark_all_read") {
      const { data: memberships } = await client.from("organization_members").select("organization_id").eq("user_id", user.id).eq("is_active", true);
      const profile = (memberships || []).find((item) => item.organization_id === body.organization_id) || ((memberships || []).length === 1 ? memberships![0] : null);
      if (!profile) return Response.json({ error: "Membresía de organización no válida" }, { status: 403, headers: cors(req) });
      const { error } = await client.from("notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("organization_id", profile.organization_id)
        .or(`user_id.eq.${user.id},user_id.is.null`)
        .is("read_at", null)
        .is("archived_at", null);
      if (error) throw error;
      return Response.json({ success: true }, { headers: cors(req) });
    }

    const requestedLimit = Number(body.limit);
    const limit = Number.isFinite(requestedLimit) ? Math.max(1, Math.min(100, Math.trunc(requestedLimit))) : 30;
    const state = ["active", "unread", "read", "archived"].includes(String(body.state)) ? String(body.state) : "active";
    const { data: memberships } = await client.from("organization_members").select("organization_id").eq("user_id", user.id).eq("is_active", true);
    const membership = (memberships || []).find((item) => item.organization_id === body.organization_id) || ((memberships || []).length === 1 ? memberships![0] : null);
    if (!membership) return Response.json({ error: "Membresía de organización no válida" }, { status: 403, headers: cors(req) });
    let query = client.from("notifications")
      .select(notificationColumns)
      .eq("organization_id", membership.organization_id)
      .order("created_at", { ascending: false })
      .limit(limit + 1);
    if (state === "archived") query = query.not("archived_at", "is", null);
    else query = query.is("archived_at", null);
    if (state === "unread") query = query.is("read_at", null);
    if (state === "read") query = query.not("read_at", "is", null);
    if (typeof body.notification_type === "string" && notificationTypes.has(body.notification_type)) {
      query = query.eq("notification_type", body.notification_type);
    }
    const search = typeof body.search === "string"
      ? body.search.trim().slice(0, 80).replace(/[,.()\\%_*\"]/g, " ").replace(/\s+/g, " ").trim()
      : "";
    if (search) query = query.or(`title.ilike.%${search}%,body.ilike.%${search}%`);
    if (typeof body.cursor === "string" && Number.isFinite(Date.parse(body.cursor))) {
      query = query.lt("created_at", new Date(body.cursor).toISOString());
    }
    const unreadCountQuery = client.from("notifications")
      .select("id", { count: "exact", head: true })
      .is("read_at", null)
      .is("archived_at", null);
    const [{ data, error }, { count, error: unreadCountError }] = await Promise.all([query, unreadCountQuery]);
    if (error) throw error;
    if (unreadCountError) throw unreadCountError;
    const rows = data || [];
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    return Response.json({
      data: page,
      next_cursor: hasMore ? page[page.length - 1]?.created_at || null : null,
      unread_count: count || 0,
    }, { headers: cors(req) });
  } catch {
    return Response.json({ error: "No se pudieron cargar las notificaciones" }, { status: 500, headers: cors(req) });
  }
});
