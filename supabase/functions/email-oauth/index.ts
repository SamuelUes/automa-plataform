declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

// @ts-expect-error Deno resolves URL imports at Edge Function runtime.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cors } from "../_shared/cors.ts";
import { encryptSecret } from "../_shared/calendarCrypto.ts";
import {
  exchangeMailCode,
  fetchMailAccountIdentity,
  isMailProvider,
  verifyMailState,
} from "../_shared/emailOAuth.ts";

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
  return frontendRedirect({ email_error: code.slice(0, 120) });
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
    const state = await verifyMailState(stateParam);
    if (!state || !isMailProvider(state.provider)) return errorRedirect("invalid_state");

    const tokens = await exchangeMailCode(state.provider, code);
    if (!tokens.refresh_token) return errorRedirect("no_refresh_token");

    const identity = await fetchMailAccountIdentity(state.provider, tokens.access_token);
    if (!identity.email) return errorRedirect("no_account_identity");
    const accountEmail = identity.email.trim().toLowerCase();

    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    if (!serviceKey || !supabaseUrl) throw new Error("SUPABASE_ADMIN_NOT_CONFIGURED");
    const admin = createClient(supabaseUrl, serviceKey);

    const { data: conflict } = await admin.from("email_connections")
      .select("id,owner_type,user_id,department_id")
      .eq("organization_id", state.org_id)
      .eq("provider", state.provider)
      .eq("provider_account_email", accountEmail)
      .eq("status", "active")
      .maybeSingle();
    if (conflict && conflict.owner_type !== state.owner_type) {
      return errorRedirect("account_in_use");
    }
    if (conflict && conflict.owner_type === "personal" && conflict.user_id !== state.user_id) {
      return errorRedirect("account_in_use");
    }
    if (conflict && conflict.owner_type === "department" && conflict.department_id !== state.department_id) {
      return errorRedirect("account_in_use");
    }

    const expiresAt = new Date(Date.now() + tokens.expires_in * 1000).toISOString();
    const [accessEncrypted, refreshEncrypted] = await Promise.all([
      encryptSecret(tokens.access_token),
      encryptSecret(tokens.refresh_token),
    ]);
    const finalizeToken = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, "");
    const finalizeTokenHash = await sha256Hex(finalizeToken);

    const { data: upserted, error } = await admin.from("email_connections").upsert({
      organization_id: state.org_id,
      owner_type: state.owner_type,
      user_id: state.owner_type === "personal" ? state.user_id : null,
      department_id: state.owner_type === "department" ? state.department_id : null,
      provider: state.provider,
      provider_account_email: accountEmail,
      provider_account_id: identity.id,
      access_token_encrypted: accessEncrypted,
      refresh_token_encrypted: refreshEncrypted,
      token_expires_at: expiresAt,
      oauth_scope: tokens.scope,
      // SECURITY: the connection stays in `pending` until the initiating user
      // finalizes it from an authenticated app session with the one-time token
      // (blocks OAuth account-linking CSRF). The department email is only
      // applied at finalization time.
      status: "pending",
      oauth_initiated_by: state.user_id,
      oauth_finalize_token_hash: finalizeTokenHash,
      last_error: null,
      sync_cursor: null,
      idempotency_key: `oauth:${state.org_id}:${state.owner_type}:${state.provider}:${accountEmail}`,
    }, { onConflict: "organization_id,provider,provider_account_email" }).select("id").single();
    if (error) throw error;
    const connectionId = (upserted as { id: string } | null)?.id || null;
    if (!connectionId) throw new Error("OAUTH_CONNECTION_NOT_CREATED");

    return frontendRedirect({ email: "pending", provider: state.provider, finalize_id: connectionId, finalize_token: finalizeToken });
  } catch (error) {
    const code = error instanceof Error ? error.message : "oauth_callback_failed";
    return errorRedirect(code.startsWith("OAUTH_") ? code.slice(0, 80) : "oauth_callback_failed");
  }
});
