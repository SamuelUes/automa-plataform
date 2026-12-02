declare const Deno: { env: { get(name: string): string | undefined } };

// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- TypeScript and Deno resolve URL imports differently.
// @ts-ignore Deno resolves URL imports at Edge Function runtime.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { timingSafeEqual } from "./secrets.ts";

export async function getAuthedClient(req: Request) {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) throw new Error("UNAUTHORIZED");
  const client = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: authHeader } } },
  );

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { data: { user }, error } = await client.auth.getUser();
    if (user) return { client, user };
    const status = error && "status" in error ? Number(error.status) : 0;
    const retryable = status === 500 || status === 502 || status === 503 || status === 504
      || error?.name === "AuthRetryableFetchError";
    if (!retryable || attempt === 1) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error("AUTH_SERVICE_UNAVAILABLE");
}

/**
 * Internal service-to-service calls (workflow-bridge executing a chat-confirmed assistant task) authenticate
 * with the ingress secret and act on behalf of an existing, active user. Everything else requires a user JWT.
 */
export async function getActingClient(req: Request) {
  const secret = Deno.env.get("N8N_INGRESS_SECRET");
  const actingUserId = req.headers.get("x-acting-user-id");
  if (secret && actingUserId && timingSafeEqual(req.headers.get("x-prologistica-secret"), secret)) {
    if (!/^[0-9a-f-]{36}$/i.test(actingUserId)) throw new Error("UNAUTHORIZED");
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data } = await admin.from("users").select("id,is_active").eq("id", actingUserId).maybeSingle();
    if (!data || data.is_active === false) throw new Error("UNAUTHORIZED");
    return { client: admin, user: { id: actingUserId as string }, internal: true };
  }
  const { client, user } = await getAuthedClient(req);
  return { client, user, internal: false };
}
