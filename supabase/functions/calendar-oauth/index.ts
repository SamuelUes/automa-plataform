declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

// @ts-expect-error Deno resolves URL imports at Edge Function runtime.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cors } from "../_shared/cors.ts";
import { encryptSecret } from "../_shared/calendarCrypto.ts";
import {
  exchangeCode,
  fetchAccountIdentity,
  isCalendarProvider,
  listCalendars,
  verifyState,
} from "../_shared/calendarOAuth.ts";

function frontendRedirect(params: Record<string, string>): Response {
  const first = (Deno.env.get("FRONTEND_ORIGIN") || "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)[0] || "";
  const origin = first
    ? (/^https?:\/\//i.test(first) ? first : `https://${first}`).replace(/\/+$/, "")
    : "http://localhost:3000";
  const target = new URL(`${origin}/settings`);
  for (const [key, value] of Object.entries(params)) target.searchParams.set(key, value);
  return Response.redirect(target.toString(), 302);
}

function errorRedirect(code: string): Response {
  return frontendRedirect({ calendar_error: code.slice(0, 120) });
}

// SHA-256 hex of the one-time finalization token. Only the hash is stored;
// the plaintext token travels once in the post-callback redirect to the app.
async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });

  const url = new URL(req.url);
  if (!url.pathname.endsWith("/callback")) {
    return Response.json({ error: "Not found" }, { status: 404, headers: cors(req) });
  }

  const providerError = url.searchParams.get("error");
  if (providerError) return errorRedirect(`provider_${providerError}`);

  const code = url.searchParams.get("code");
  const stateParam = url.searchParams.get("state");
  if (!code) return errorRedirect("missing_code");

  try {
    const state = await verifyState(stateParam);
    if (!state || !isCalendarProvider(state.provider)) return errorRedirect("invalid_state");

    const tokens = await exchangeCode(state.provider, code);
    if (!tokens.refresh_token) return errorRedirect("no_refresh_token");

    const identity = await fetchAccountIdentity(state.provider, tokens.access_token);
    if (!identity.email) return errorRedirect("no_account_identity");

    const calendars = await listCalendars(state.provider, tokens.access_token).catch(() => []);

    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    if (!serviceKey || !supabaseUrl) throw new Error("SUPABASE_ADMIN_NOT_CONFIGURED");
    const admin = createClient(supabaseUrl, serviceKey);

    const ownerType = state.owner_type === "department" ? "department" : "personal";
    const departmentId = ownerType === "department" ? state.department_id : null;
    if (ownerType === "department" && !departmentId) return errorRedirect("invalid_state");

    const { data: conflicts } = await admin.from("calendar_connections")
      .select("id,owner_type,user_id,department_id")
      .eq("organization_id", state.org_id)
      .eq("provider", state.provider)
      .eq("provider_account_email", identity.email)
      .eq("status", "active");
    const conflict = (conflicts || []).find((connection: { owner_type: string; user_id: string | null; department_id: string | null }) =>
      !(ownerType === "department" && connection.owner_type === "department" && connection.department_id === departmentId)
      && !(ownerType === "personal" && connection.owner_type === "personal" && connection.user_id === state.user_id),
    );
    if (conflict) return errorRedirect("account_in_use");

    let existingQuery = admin.from("calendar_connections")
      .select("id")
      .eq("organization_id", state.org_id)
      .eq("provider", state.provider)
      .eq("owner_type", ownerType);
    existingQuery = ownerType === "department"
      ? existingQuery.eq("department_id", departmentId)
      : existingQuery.eq("user_id", state.user_id);
    const { data: existing } = await existingQuery.maybeSingle();

    const expiresAt = new Date(Date.now() + tokens.expires_in * 1000).toISOString();
    const [accessEncrypted, refreshEncrypted] = await Promise.all([
      encryptSecret(tokens.access_token),
      encryptSecret(tokens.refresh_token),
    ]);
    const finalizeToken = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, "");
    const finalizeTokenHash = await sha256Hex(finalizeToken);

    const connectionPayload = {
      organization_id: state.org_id,
      owner_type: ownerType,
      user_id: ownerType === "personal" ? state.user_id : null,
      department_id: departmentId,
      provider: state.provider,
      provider_account_email: identity.email,
      provider_account_id: identity.id,
      access_token_encrypted: accessEncrypted,
      refresh_token_encrypted: refreshEncrypted,
      token_expires_at: expiresAt,
      oauth_scope: tokens.scope,
      calendars,
      // SECURITY: the connection stays in `pending` until the initiating user
      // finalizes it from an authenticated app session with the one-time token.
      // This blocks OAuth account-linking CSRF, where a victim is tricked into
      // consenting with their own account on a flow the attacker initiated.
      status: "pending",
      oauth_initiated_by: state.user_id,
      oauth_finalize_token_hash: finalizeTokenHash,
      last_error: null,
      sync_cursor: null,
      idempotency_key: `oauth:${state.org_id}:${ownerType}:${departmentId || state.user_id}:${state.provider}:${identity.email}`,
    };
    let connectionId: string | null = null;
    if (existing?.id) {
      const { error: updateError } = await admin.from("calendar_connections").update(connectionPayload).eq("id", existing.id);
      if (updateError) throw updateError;
      connectionId = existing.id;
    } else {
      const { data: inserted, error: insertError } = await admin.from("calendar_connections").insert(connectionPayload).select("id").single();
      if (insertError) throw insertError;
      connectionId = (inserted as { id: string } | null)?.id || null;
    }
    if (!connectionId) throw new Error("OAUTH_CONNECTION_NOT_CREATED");

    return frontendRedirect({ calendar: "pending", provider: state.provider, finalize_id: connectionId, finalize_token: finalizeToken });
  } catch (error) {
    const code = error instanceof Error ? error.message : "oauth_callback_failed";
    return errorRedirect(code.startsWith("OAUTH_") ? code.slice(0, 80) : "oauth_callback_failed");
  }
});
