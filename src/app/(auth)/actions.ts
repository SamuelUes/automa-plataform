"use server";

import { createClient } from "@/lib/supabase/server";
import { clientIpAddress, consumeAuthRateLimit } from "@/lib/auth-rate-limit";

type AuthRateLimitResult = { error: string | null };

const RATE_LIMIT_MESSAGE = "Demasiados intentos. Espera unos minutos e inténtalo nuevamente.";
const VALIDATION_ERROR = "No pudimos validar el límite de solicitudes. Inténtalo nuevamente.";

function validEmail(email: string) {
  return /^\S+@\S+\.\S+$/.test(email);
}

export async function consumeLoginRateLimitAction(email: string): Promise<AuthRateLimitResult> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!validEmail(normalizedEmail)) return { error: null };

  const ip = await clientIpAddress();
  try {
    const [ipAllowed, emailAllowed] = await Promise.all([
      consumeAuthRateLimit("login_ip", ip),
      consumeAuthRateLimit("login_email", normalizedEmail),
    ]);
    return { error: ipAllowed && emailAllowed ? null : RATE_LIMIT_MESSAGE };
  } catch {
    return { error: VALIDATION_ERROR };
  }
}

export async function consumeRecoveryRateLimitAction(email: string): Promise<AuthRateLimitResult> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!validEmail(normalizedEmail)) return { error: "Ingresa un correo electrónico válido." };

  const ip = await clientIpAddress();
  try {
    const [ipAllowed, emailAllowed] = await Promise.all([
      consumeAuthRateLimit("recovery_ip", ip),
      consumeAuthRateLimit("recovery_email", normalizedEmail),
    ]);
    return { error: ipAllowed && emailAllowed ? null : RATE_LIMIT_MESSAGE };
  } catch {
    return { error: VALIDATION_ERROR };
  }
}

export async function consumePasswordUpdateRateLimitAction(): Promise<AuthRateLimitResult> {
  const supabase = await createClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) return { error: "El enlace venció o ya fue utilizado. Solicita uno nuevo." };

  try {
    const allowed = await consumeAuthRateLimit("password_update", user.id);
    return { error: allowed ? null : RATE_LIMIT_MESSAGE };
  } catch {
    return { error: VALIDATION_ERROR };
  }
}
