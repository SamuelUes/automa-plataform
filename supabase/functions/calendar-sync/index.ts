declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

// @ts-expect-error Deno resolves URL imports at Edge Function runtime.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cors } from "../_shared/cors.ts";
import { timingSafeEqual } from "../_shared/secrets.ts";
import { isUuid } from "../_shared/integration.ts";
import { decryptSecret, encryptSecret } from "../_shared/calendarCrypto.ts";
import { isCalendarProvider, refreshAccessToken } from "../_shared/calendarOAuth.ts";

const connectionStatuses = new Set(["pending", "active", "paused", "error"]);
const eventStatuses = new Set(["confirmed", "tentative", "cancelled"]);

type NormalizedEvent = {
  external_event_id: string;
  external_calendar_id: string | null;
  title: string | null;
  description: string | null;
  location: string | null;
  start_at: string | null;
  end_at: string | null;
  all_day: boolean;
  time_zone: string | null;
  status: string;
  organizer: Record<string, unknown>;
  attendees: unknown[];
  meeting_url: string | null;
  meeting_provider: string | null;
  recurrence: string | null;
  case_id: string | null;
  created_by_action_id: string | null;
  raw: Record<string, unknown>;
  external_updated_at: string | null;
};

function text(value: unknown, max = 4000): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
}

function isoDate(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
}

const meetingProviders = new Set(["google_meet", "zoom", "teams", "other"]);

function normalizeMeetingProvider(value: unknown, meetingUrl: string | null): string | null {
  if (typeof value === "string" && meetingProviders.has(value)) return value;
  if (!meetingUrl) return null;
  const url = meetingUrl.toLowerCase();
  if (url.includes("meet.google.com")) return "google_meet";
  if (url.includes("zoom.us") || url.includes("zoomgov.com")) return "zoom";
  if (url.includes("teams.microsoft.com") || url.includes("teams.live.com")) return "teams";
  return "other";
}

function normalizeEvent(raw: unknown): NormalizedEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const source = raw as Record<string, unknown>;
  const externalId = text(source.external_event_id, 1024);
  if (!externalId) return null;
  const status = eventStatuses.has(String(source.status)) ? String(source.status) : "confirmed";
  const meetingUrl = text(source.meeting_url, 2000);
  return {
    external_event_id: externalId,
    external_calendar_id: text(source.external_calendar_id, 1024),
    title: text(source.title, 500),
    description: text(source.description),
    location: text(source.location, 1000),
    start_at: isoDate(source.start_at),
    end_at: isoDate(source.end_at),
    all_day: source.all_day === true,
    time_zone: text(source.time_zone, 120),
    status,
    organizer: source.organizer && typeof source.organizer === "object" ? source.organizer as Record<string, unknown> : {},
    attendees: Array.isArray(source.attendees) ? source.attendees : [],
    meeting_url: meetingUrl,
    meeting_provider: normalizeMeetingProvider(source.meeting_provider, meetingUrl),
    recurrence: text(source.recurrence, 2000),
    case_id: isUuid(source.case_id) ? source.case_id : null,
    created_by_action_id: isUuid(source.created_by_action_id) ? source.created_by_action_id : null,
    raw: source,
    external_updated_at: isoDate(source.external_updated_at),
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });

  const expectedSecret = Deno.env.get("N8N_WEBHOOK_SECRET");
  const ingressSecret = Deno.env.get("N8N_INGRESS_SECRET");
  const suppliedSecret = req.headers.get("x-n8n-webhook-secret") || req.headers.get("x-prologistica-secret");
  if ((!expectedSecret || !timingSafeEqual(suppliedSecret, expectedSecret)) && (!ingressSecret || !timingSafeEqual(suppliedSecret, ingressSecret))) {
    return Response.json({ error: "Webhook no autorizado" }, { status: 401, headers: cors(req) });
  }

  try {
    const body = await req.json();
    const operation = body.operation;
    if (!["sync", "connection", "token"].includes(operation)) {
      return Response.json({ error: "operation debe ser sync, connection o token." }, { status: 422, headers: cors(req) });
    }
    if (!isUuid(body.connection_id) || !isUuid(body.organization_id)) {
      return Response.json({ error: "connection_id y organization_id son obligatorios." }, { status: 422, headers: cors(req) });
    }

    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    if (!serviceKey || !supabaseUrl) throw new Error("SUPABASE_ADMIN_NOT_CONFIGURED");
    const admin = createClient(supabaseUrl, serviceKey);

    const { data: connection, error: connectionError } = await admin
      .from("calendar_connections")
      .select("id,organization_id,status,owner_type,user_id,department_id,provider,access_token_encrypted,refresh_token_encrypted,token_expires_at,oauth_scope")
      .eq("id", body.connection_id)
      .maybeSingle();
    if (connectionError) throw connectionError;
    if (!connection || connection.organization_id !== body.organization_id) {
      return Response.json({ error: "Conexión de calendario no encontrada." }, { status: 404, headers: cors(req) });
    }

    if (operation === "token") {
      if (!isCalendarProvider(connection.provider)) {
        return Response.json({ error: "Proveedor de conexión no soportado." }, { status: 422, headers: cors(req) });
      }
      if (connection.status !== "active") {
        return Response.json({ error: `La conexión no está activa (estado: ${connection.status}).` }, { status: 409, headers: cors(req) });
      }
      let accessToken = await decryptSecret(connection.access_token_encrypted);
      let expiresAt = connection.token_expires_at;
      const needsRefresh = !accessToken || !expiresAt || Date.parse(expiresAt) < Date.now() + 60_000;
      if (needsRefresh) {
        const refreshToken = await decryptSecret(connection.refresh_token_encrypted);
        if (!refreshToken) {
          await admin.from("calendar_connections").update({
            status: "error",
            last_error: { code: "no_refresh_token", message: "La conexión no tiene refresh token; vuelve a conectarla." },
          }).eq("id", connection.id);
          return Response.json({ error: "La conexión requiere reautorización." }, { status: 409, headers: cors(req) });
        }
        try {
          const refreshed = await refreshAccessToken(connection.provider, refreshToken);
          const nextRefreshToken = refreshed.refresh_token || refreshToken;
          expiresAt = new Date(Date.now() + refreshed.expires_in * 1000).toISOString();
          const { error: updateError } = await admin.from("calendar_connections").update({
            access_token_encrypted: await encryptSecret(refreshed.access_token),
            refresh_token_encrypted: await encryptSecret(nextRefreshToken),
            token_expires_at: expiresAt,
            oauth_scope: refreshed.scope || connection.oauth_scope,
            last_error: null,
          }).eq("id", connection.id);
          if (updateError) throw updateError;
          accessToken = refreshed.access_token;
        } catch (refreshError) {
          const code = refreshError instanceof Error ? refreshError.message : "refresh_failed";
          const invalidGrant = code.includes("invalid_grant") || code.includes("invalid_client");
          await admin.from("calendar_connections").update({
            ...(invalidGrant ? { status: "error" } : {}),
            last_error: { code: code.slice(0, 200), message: "No se pudo refrescar el token OAuth." },
          }).eq("id", connection.id);
          return Response.json(
            { error: "No se pudo refrescar el token de la conexión.", code: code.slice(0, 200) },
            { status: invalidGrant ? 409 : 502, headers: cors(req) },
          );
        }
      }
      return Response.json({ access_token: accessToken, provider: connection.provider, expires_at: expiresAt }, { headers: cors(req) });
    }

    const batchKey = typeof body.idempotency_key === "string" && body.idempotency_key.trim()
      ? body.idempotency_key.trim().slice(0, 200)
      : null;
    if (batchKey) {
      const { data: existingEvent } = await admin
        .from("workflow_events")
        .select("id")
        .eq("organization_id", body.organization_id)
        .eq("idempotency_key", batchKey)
        .maybeSingle();
      if (existingEvent) return Response.json({ success: true, duplicate: true }, { headers: cors(req) });
    }

    if (operation === "connection") {
      const update: Record<string, unknown> = {};
      if (typeof body.status === "string" && connectionStatuses.has(body.status)) {
        update.status = body.status;
        if (body.status === "active" && body.last_error === undefined) update.last_error = null;
      }
      if (Array.isArray(body.calendars)) update.calendars = body.calendars;
      if (typeof body.provider_account_email === "string") update.provider_account_email = text(body.provider_account_email, 320);
      if (body.last_error !== undefined) update.last_error = body.last_error && typeof body.last_error === "object" ? body.last_error : null;
      if (body.reset_cursor === true) update.sync_cursor = null;
      if (Object.keys(update).length === 0) {
        return Response.json({ error: "Sin campos válidos para actualizar la conexión." }, { status: 422, headers: cors(req) });
      }
      const { error } = await admin.from("calendar_connections").update(update)
        .eq("id", connection.id).eq("organization_id", body.organization_id);
      if (error) throw error;
      if (batchKey) {
        await admin.from("workflow_events").insert({
          organization_id: body.organization_id,
          event_type: "calendar.connection.updated",
          event_data: { connection_id: connection.id, update },
          idempotency_key: batchKey,
        });
      }
      return Response.json({ success: true, connection_id: connection.id, update }, { headers: cors(req) });
    }

    let calendarQuery = admin.from("calendars")
      .select("id")
      .eq("organization_id", connection.organization_id)
      .eq("calendar_type", connection.owner_type === "department" ? "department" : "personal");
    calendarQuery = connection.owner_type === "department"
      ? calendarQuery.eq("department_id", connection.department_id)
      : calendarQuery.eq("user_id", connection.user_id);
    let { data: logicalCalendar } = await calendarQuery.maybeSingle();
    if (!logicalCalendar?.id) {
      const { data: createdCalendar, error: calendarError } = await admin.from("calendars").insert({
        organization_id: connection.organization_id,
        name: connection.owner_type === "department" ? "Calendario departamental" : "Calendario personal",
        calendar_type: connection.owner_type === "department" ? "department" : "personal",
        user_id: connection.owner_type === "department" ? null : connection.user_id,
        department_id: connection.owner_type === "department" ? connection.department_id : null,
      }).select("id").single();
      if (calendarError) {
        const { data: retriedCalendar } = await calendarQuery.maybeSingle();
        logicalCalendar = retriedCalendar;
        if (!logicalCalendar?.id) throw calendarError;
      } else {
        logicalCalendar = createdCalendar;
      }
    }

    const events = Array.isArray(body.events) ? body.events : [];
    const deletedIds = Array.isArray(body.deleted_ids)
      ? body.deleted_ids.filter((id: unknown) => typeof id === "string" && id.trim()).map((id: string) => id.trim().slice(0, 1024))
      : [];

    let upserted = 0;
    let skipped = 0;
    for (const rawEvent of events.slice(0, 500)) {
      const event = normalizeEvent(rawEvent);
      if (!event) { skipped += 1; continue; }
      if (event.start_at && event.end_at) {
        const { data: storedEvent, error } = await admin.from("calendar_events").upsert({
          organization_id: body.organization_id,
          calendar_id: logicalCalendar.id,
          connection_id: connection.id,
          ...event,
          idempotency_key: `cal-sync:${connection.id}:${event.external_event_id}`,
        }, { onConflict: "connection_id,external_event_id" }).select("id,follow_up_id").single();
        if (error) throw error;
        if (storedEvent?.follow_up_id && event.start_at) {
          await admin.from("follow_ups").update({ scheduled_for: event.start_at, metadata: { source: "calendar_sync", external_event_id: event.external_event_id } })
            .eq("id", storedEvent.follow_up_id).eq("organization_id", body.organization_id);
        }
        if (storedEvent?.id) {
          await admin.from("calendar_event_projections").upsert({
            organization_id: body.organization_id,
            calendar_event_id: storedEvent.id,
            connection_id: connection.id,
            external_event_id: event.external_event_id,
            external_calendar_id: event.external_calendar_id,
            status: "active",
            last_synced_at: new Date().toISOString(),
            external_updated_at: event.external_updated_at,
          }, { onConflict: "calendar_event_id,connection_id" });
        }
        upserted += 1;
      } else {
        const { error } = await admin.from("calendar_events").update({ status: "cancelled" })
          .eq("connection_id", connection.id)
          .eq("external_event_id", event.external_event_id);
        if (error) throw error;
        skipped += 1;
      }
    }

    if (deletedIds.length) {
      const { error } = await admin.from("calendar_events").update({ status: "cancelled" })
        .eq("connection_id", connection.id)
        .in("external_event_id", deletedIds);
      if (error) throw error;
    }

    const { error: cursorError } = await admin.from("calendar_connections").update({
      ...(body.reset_cursor === true
        ? { sync_cursor: null }
        : typeof body.sync_cursor === "string" && body.sync_cursor.trim() ? { sync_cursor: body.sync_cursor.trim().slice(0, 4000) } : {}),
      last_synced_at: new Date().toISOString(),
      last_error: null,
    }).eq("id", connection.id).eq("organization_id", body.organization_id);
    if (cursorError) throw cursorError;

    if (batchKey) {
      await admin.from("workflow_events").insert({
        organization_id: body.organization_id,
        event_type: "calendar.sync.batch",
        event_data: { connection_id: connection.id, upserted, deleted: deletedIds.length, skipped },
        idempotency_key: batchKey,
      });
    }

    return Response.json({ success: true, connection_id: connection.id, upserted, deleted: deletedIds.length, skipped }, { headers: cors(req) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "UNKNOWN_ERROR";
    return Response.json({ error: "No se pudo procesar la sincronización de calendario.", code: message }, { status: 500, headers: cors(req) });
  }
});
