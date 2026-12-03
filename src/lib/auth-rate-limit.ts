import { createHmac } from "crypto";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";

export type AuthRateLimitScope =
  | "login_ip"
  | "login_email"
  | "recovery_ip"
  | "recovery_email"
  | "password_update";

const RATE_LIMIT_SALT = process.env.AUTH_RATE_LIMIT_SALT || "prologistica-auth-rate-limit-v1";

function digestIdentifier(scope: AuthRateLimitScope, identifier: string) {
  return createHmac("sha256", RATE_LIMIT_SALT)
    .update(`${scope}:${identifier.trim().toLowerCase()}`)
    .digest("hex");
}

export async function clientIpAddress() {
  const headerList = await headers();
  const forwardedFor = headerList.get("x-forwarded-for")?.split(",")[0]?.trim();
  return headerList.get("cf-connecting-ip")?.trim()
    || headerList.get("x-vercel-forwarded-for")?.split(",")[0]?.trim()
    || forwardedFor
    || headerList.get("x-real-ip")?.trim()
    || "unknown";
}

export async function consumeAuthRateLimit(scope: AuthRateLimitScope, identifier: string) {
  const supabase = await createClient();
  const { data, error } = await (supabase as any).rpc("consume_auth_rate_limit", {
    p_scope: scope,
    p_identifier: digestIdentifier(scope, identifier),
  });

  if (error) {
    console.error("[auth-rate-limit] RPC error", scope, error);
    throw error;
  }
  return data === true;
}
