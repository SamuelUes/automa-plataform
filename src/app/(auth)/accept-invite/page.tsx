"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { getAuthCallbackUrl } from "@/lib/site-url";
import { consumePasswordUpdateRateLimitAction, consumeRecoveryRateLimitAction } from "@/app/(auth)/actions";
import { createAction, getOperationError } from "@/lib/actions";
import { OAUTH_RESULT_MESSAGE_TYPE } from "@/lib/oauth-popup";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { Logo } from "@/components/brand/logo";
import { AuthBrandPanel } from "@/components/auth/auth-brand-panel";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Mail,
  Plug,
} from "lucide-react";
import { toast } from "sonner";

export default function AcceptInvitePage() {
  const router = useRouter();
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [loading, setLoading] = useState(false);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [linkSent, setLinkSent] = useState(false);

  useEffect(() => {
    void (async () => {
      const client = createClient();
      const { data: { user } } = await client.auth.getUser();
      if (user?.email) {
        setSessionEmail(user.email);
        setEmail(user.email);
      }
      setCheckingSession(false);
    })();
  }, []);

  // The provider OAuth popup lands on /settings and posts its result params
  // back to this tab before closing itself.
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      const payload = event.data as { type?: string; params?: Record<string, string> } | null;
      if (payload?.type !== OAUTH_RESULT_MESSAGE_TYPE || !payload.params) return;
      if (payload.params.email === "connected") toast.success("Buzón conectado correctamente.");
      else if (payload.params.email_error) toast.error(`No se pudo conectar el buzón (${payload.params.email_error}).`);
      else if (payload.params.calendar === "connected") toast.success("Calendario conectado correctamente.");
      else if (payload.params.calendar_error) toast.error(`No se pudo conectar el calendario (${payload.params.calendar_error}).`);
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (sessionEmail) {
      if (password.length < 8) {
        setError("La contraseña debe tener al menos 8 caracteres.");
        return;
      }

      if (password !== confirmation) {
        setError("Las contraseñas no coinciden.");
        return;
      }
    }

    setLoading(true);

    if (sessionEmail) {
      // Mode A: user has a session from the email link — set password client-side.
      const rateLimit = await consumePasswordUpdateRateLimitAction();
      if (rateLimit.error) {
        setLoading(false);
        setError(rateLimit.error);
        return;
      }

      const client = createClient();
      const { error: updateError } = await client.auth.updateUser({ password });

      if (updateError) {
        const limited = updateError.status === 429 || updateError.message.toLowerCase().includes("rate limit");
        setLoading(false);
        setError(limited ? "Demasiados intentos. Espera unos minutos e inténtalo nuevamente." : "No pudimos guardar la contraseña. Inténtalo nuevamente.");
        return;
      }

      await (client as any).rpc("accept_pending_organization_invitations").catch(() => null);
      setLoading(false);
      setDone(true);
      return;
    }

    // Mode B: no session — passwords can no longer be set with just an email
    // (that was an account-takeover vector). Send a signed recovery link that
    // authenticates the invitee and lands them back here in Mode A.
    const rateLimit = await consumeRecoveryRateLimitAction(email);

    if (rateLimit.error) {
      setLoading(false);
      setError(rateLimit.error);
      return;
    }

    const { error: resetError } = await createClient().auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: getAuthCallbackUrl("/accept-invite"),
    });

    setLoading(false);

    if (resetError) {
      const limited = resetError.status === 429 || resetError.message.toLowerCase().includes("rate limit");
      setError(limited ? "Demasiados intentos. Espera unos minutos e inténtalo nuevamente." : "No pudimos enviar el enlace seguro. Revisa el correo e inténtalo nuevamente.");
      return;
    }

    setLinkSent(true);
  }

  async function connectMailbox(provider: "microsoft" | "google") {
    if (connecting) return;
    const tab = window.open("", "_blank");
    setConnecting(provider);
    try {
      const result = await createAction("connect_mailbox", {
        input_data: { provider, owner_type: "personal" },
        idempotency_key: `connect-mailbox:${provider}:${crypto.randomUUID()}`,
      });
      const authorizeUrl = result?.authority?.authorize_url;
      if (typeof authorizeUrl !== "string" || !authorizeUrl) {
        throw new Error("El servidor no devolvió la URL de autorización del proveedor.");
      }
      if (tab) {
        tab.location.href = authorizeUrl;
        toast.success("Completa la autorización en la pestaña que se abrió.");
      } else {
        window.location.assign(authorizeUrl);
        return;
      }
    } catch (connectError) {
      tab?.close();
      toast.error(getOperationError(connectError));
    } finally {
      setConnecting(null);
    }
  }

  if (checkingSession) {
    return (
      <main className="min-h-dvh bg-background lg:flex">
        <AuthBrandPanel
          image="/images/manisa/servicio-tecnico-manisa.jpg"
          imageAlt="Servicio técnico MANISA en una bodega"
          headline="Bienvenido al centro de control."
          description="Activa tu cuenta para coordinar casos, correo y seguimiento en un solo espacio."
        />
        <section className="flex min-h-dvh flex-1 items-center justify-center px-6 py-12">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-dvh bg-background lg:flex">
      <AuthBrandPanel
        image="/images/manisa/servicio-tecnico-manisa.jpg"
        imageAlt="Servicio técnico MANISA en una bodega"
        headline="Bienvenido al centro de control."
        description="Activa tu cuenta para coordinar casos, correo y seguimiento en un solo espacio."
      />
      <section className="flex min-h-dvh flex-1 items-center justify-center px-6 py-12">
      <div className="w-full max-w-md">
        <Link
          href="/login"
          className="inline-flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground mb-12"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Volver a iniciar sesión
        </Link>

        <div className="flex items-center gap-3 mb-10">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-white">
            <Logo className="h-5 w-5" />
          </div>
          <span className="font-semibold tracking-tight">
            Pulso
          </span>
        </div>

        {done ? (
          sessionEmail ? (
            <div className="space-y-6">
              <div className="space-y-4">
                <CheckCircle2 className="h-10 w-10 text-success" />
                <h1 className="text-3xl font-semibold tracking-tight">Cuenta lista</h1>
                <p className="text-sm text-muted-foreground">
                  Tu contraseña se guardó correctamente. Conecta tu buzón para leer tu bandeja
                  y enviar correo desde la plataforma, o continúa al centro de control.
                </p>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Button
                  variant="outline"
                  onClick={() => void connectMailbox("microsoft")}
                  disabled={connecting !== null}
                >
                  <Plug className="mr-2 h-4 w-4" />
                  {connecting === "microsoft" ? "Redirigiendo…" : "Microsoft 365"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => void connectMailbox("google")}
                  disabled={connecting !== null}
                >
                  <Plug className="mr-2 h-4 w-4" />
                  {connecting === "google" ? "Redirigiendo…" : "Gmail"}
                </Button>
              </div>
              <Button className="w-full h-10" onClick={() => router.push("/")}>
                Continuar al centro de control
                <ArrowRight />
              </Button>
              <p className="text-xs text-muted-foreground">
                Puedes conectar tu buzón más tarde en Configuración → Correos conectados.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <CheckCircle2 className="h-10 w-10 text-success" />
              <h1 className="text-3xl font-semibold tracking-tight">Contraseña creada</h1>
              <p className="text-sm text-muted-foreground">
                Ya puedes iniciar sesión con tu correo y la contraseña que acabas de crear.
              </p>
            </div>
          )
        ) : (
          <>
            <p className="font-mono text-[11px] uppercase tracking-[.18em] text-muted-foreground mb-3">
             Aceptar Invitación
            </p>
            <h1 className="text-3xl font-semibold tracking-tight">Acepta tu invitación</h1>
            <p className="text-sm text-muted-foreground mt-2 mb-8">
              {sessionEmail
                ? "Crea una contraseña para activar tu cuenta y acceder al centro de control."
                : "Ingresa el correo al que fuiste invitado y te enviaremos un enlace seguro para activar tu cuenta."}
            </p>

            {linkSent ? (
              <div className="space-y-4">
                <CheckCircle2 className="h-10 w-10 text-success" />
                <h2 className="text-xl font-semibold tracking-tight">Revisa tu correo</h2>
                <p className="text-sm text-muted-foreground">
                  Si el correo tiene una invitación o cuenta asociada, recibirás un enlace seguro
                  para activar tu cuenta y crear tu contraseña.
                </p>
              </div>
            ) : (
            <form onSubmit={submit} className="space-y-5">
              <div className="space-y-2">
                <Label htmlFor="email">Correo electrónico</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="tu@empresa.com"
                    className="pl-9"
                    disabled={!!sessionEmail}
                    required
                    autoComplete="email"
                  />
                </div>
              </div>

              {sessionEmail && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="password">Nueva contraseña</Label>
                    <PasswordInput
                      id="password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="••••••••"
                      autoComplete="new-password"
                      required
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="confirmation">Confirmar contraseña</Label>
                    <PasswordInput
                      id="confirmation"
                      value={confirmation}
                      onChange={(event) => setConfirmation(event.target.value)}
                      placeholder="••••••••"
                      autoComplete="new-password"
                      required
                      aria-invalid={confirmation.length > 0 && password !== confirmation}
                    />
                    {confirmation.length > 0 && password !== confirmation && (
                      <p className="text-xs text-destructive">Las contraseñas no coinciden.</p>
                    )}
                    {confirmation.length > 0 && password === confirmation && (
                      <p className="text-xs text-success">Las contraseñas coinciden.</p>
                    )}
                  </div>
                </>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-center gap-2 text-sm text-destructive bg-destructive/10 rounded-md px-3 py-2"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {error}
                </div>
              )}

              <Button
                type="submit"
                className="w-full h-10"
                disabled={loading || (sessionEmail !== null && !!confirmation && password !== confirmation)}
              >
                {loading ? (
                  <Loader2 className="animate-spin" />
                ) : sessionEmail ? (
                  <>
                    Activar cuenta
                    <ArrowRight />
                  </>
                ) : (
                  <>
                    Enviar enlace seguro
                    <ArrowRight />
                  </>
                )}
              </Button>
            </form>
            )}
          </>
        )}
      </div>
      </section>
    </main>
  );
}
