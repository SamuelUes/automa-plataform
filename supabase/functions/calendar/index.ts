declare const Deno: { serve(handler: (request: Request) => Response | Promise<Response>): void };

import { cors } from "../_shared/cors.ts";
import { getAuthedClient } from "../_shared/auth.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  try {
    const { client, user } = await getAuthedClient(req);
    try {
      const rateLimit = await client.rpc("check_rate_limit", {
        p_key: `calendar:${user.id}`,
        p_limit: 120,
        p_window_seconds: 60,
      });
      if (rateLimit.error) throw rateLimit.error;
      if (!rateLimit.data) {
        return Response.json(
          { error: "Demasiadas solicitudes. Inténtalo de nuevo en un momento." },
          { status: 429, headers: cors(req) },
        );
      }
    } catch {
      return Response.json(
        { error: "No se pudo validar el límite de solicitudes. Inténtalo de nuevo." },
        { status: 503, headers: cors(req) },
      );
    }

    const url = new URL(req.url);
    const now = Date.now();
    const fromParam = url.searchParams.get("from");
    const toParam = url.searchParams.get("to");
    const from = fromParam && !Number.isNaN(Date.parse(fromParam))
      ? new Date(fromParam).toISOString()
      : new Date(now - 30 * 86400000).toISOString();
    const to = toParam && !Number.isNaN(Date.parse(toParam))
      ? new Date(toParam).toISOString()
      : new Date(now + 30 * 86400000).toISOString();
    const connectionId = url.searchParams.get("connection_id");
    const caseId = url.searchParams.get("case_id");

    let query = client
      .from("calendar_events")
      .select("id,connection_id,external_event_id,external_calendar_id,title,description,location,start_at,end_at,all_day,time_zone,status,organizer,attendees,meeting_url,recurrence,case_id,created_by_action_id,external_updated_at,calendar_connections(provider,provider_account_email,status,user_id)")
      .gte("start_at", from)
      .lte("start_at", to)
      .order("start_at", { ascending: true })
      .limit(500);
    if (connectionId) query = query.eq("connection_id", connectionId);
    if (caseId) query = query.eq("case_id", caseId);
    const { data: events, error: eventsError } = await query;
    if (eventsError) throw eventsError;

    const { data: connections, error: connectionsError } = await client
      .from("calendar_connections")
      .select("id,user_id,provider,provider_account_email,calendars,status,last_synced_at,last_error,created_at")
      .order("created_at", { ascending: true });
    if (connectionsError) throw connectionsError;

    return Response.json({ events: events || [], connections: connections || [], from, to }, { headers: cors(req) });
  } catch (error) {
    const status = error instanceof Error && error.message === "UNAUTHORIZED" ? 401 : 500;
    return Response.json(
      { error: status === 401 ? "No autorizado" : "No se pudieron cargar los eventos de calendario" },
      { status, headers: cors(req) },
    );
  }
});
