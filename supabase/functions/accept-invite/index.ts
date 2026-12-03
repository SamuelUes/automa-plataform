declare const Deno: {
  env: {
    get(name: string): string | undefined;
  };
  serve(
    handler: (request: Request) => Response | Promise<Response>
  ): void;
};

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cors } from "../_shared/cors.ts";
import { consumeUserRateLimit } from "../_shared/auth.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

// SECURITY: this endpoint used to set the password of ANY existing account
// with nothing but the victim's email — an unauthenticated account-takeover
// primitive. It now requires a valid user session whose email matches the
// request, so it can only ever be used by the authenticated invitee themselves
// (the same capability they already have via auth.updateUser client-side).
// Users without a session must use the signed invite/recovery link flow.
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: cors(req) });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return Response.json(
        { error: "Se requiere una sesión activa. Usa el enlace de invitación o recupera tu contraseña." },
        { status: 401, headers: cors(req) }
      );
    }

    const userClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user?.email) {
      return Response.json(
        { error: "Se requiere una sesión activa. Usa el enlace de invitación o recupera tu contraseña." },
        { status: 401, headers: cors(req) }
      );
    }

    let allowed = false;
    try {
      allowed = await consumeUserRateLimit(userClient, user.id, "accept-invite:password", 8, 600);
    } catch {
      return Response.json(
        { error: "No se pudo validar el límite de solicitudes. Inténtalo de nuevo." },
        { status: 503, headers: cors(req) }
      );
    }
    if (!allowed) {
      return Response.json(
        { error: "Demasiados intentos. Espera unos minutos e inténtalo nuevamente." },
        { status: 429, headers: cors(req) }
      );
    }

    const body = await req.json().catch(() => ({}));
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!email || !/^\S+@\S+\.\S+$/.test(email)) {
      return Response.json(
        { error: "El correo no es válido." },
        { status: 422, headers: cors(req) }
      );
    }

    // The session email must match the target account exactly; otherwise an
    // authenticated low-privilege user could reset someone else's password.
    if (user.email.trim().toLowerCase() !== email || !user.id) {
      return Response.json(
        { error: "Solo puedes establecer la contraseña de tu propia cuenta." },
        { status: 403, headers: cors(req) }
      );
    }

    if (password.length < 8) {
      return Response.json(
        { error: "La contraseña debe tener al menos 8 caracteres." },
        { status: 422, headers: cors(req) }
      );
    }

    if (password.length > 128) {
      return Response.json(
        { error: "La contraseña no puede exceder 128 caracteres." },
        { status: 422, headers: cors(req) }
      );
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { error: updateError } = await adminClient.auth.admin.updateUserById(
      user.id,
      { password }
    );

    if (updateError) {
      const message = updateError.message || "";
      if (message.includes("password") && message.includes("weak")) {
        return Response.json(
          { error: "La contraseña es demasiado débil. Usa una combinación de letras, números y símbolos." },
          { status: 422, headers: cors(req) }
        );
      }
      throw updateError;
    }

    return Response.json(
      { accepted: true, email: user.email },
      { headers: cors(req) }
    );
  } catch (error) {
    console.error("accept-invite edge function error:", error);
    const message = error instanceof Error ? error.message : "No se pudo completar el registro.";
    return Response.json(
      { error: message },
      { status: 500, headers: cors(req) }
    );
  }
});
