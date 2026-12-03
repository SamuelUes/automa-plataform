"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { consumeLoginRateLimitAction } from "@/app/(auth)/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { Logo } from "@/components/brand/logo";
import { AuthBrandPanel } from "@/components/auth/auth-brand-panel";
import { AlertCircle, ArrowRight, Loader2 } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [redirectPath, setRedirectPath] = useState("/assistant");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const redirect = new URLSearchParams(window.location.search).get("redirect");
    if (redirect) {
      try {
        const target = new URL(redirect, window.location.origin);
        if (target.origin === window.location.origin) setRedirectPath(`${target.pathname}${target.search}${target.hash}`);
      } catch {}
    }
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true); setError(null);
    try {
      const rateLimit = await consumeLoginRateLimitAction(email);
      if (rateLimit.error) { setError(rateLimit.error); setLoading(false); return; }

      const { error: authError } = await createClient().auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
      if (authError) {
        const limited = authError.status === 429 || authError.message.toLowerCase().includes("rate limit");
        setError(limited ? "Demasiados intentos. Espera unos minutos e inténtalo nuevamente." : "No pudimos iniciar sesión. Revisa tus credenciales.");
        setLoading(false);
        return;
      }
      router.push(redirectPath); router.refresh();
    } catch {
      setError("No pudimos iniciar sesión. Revisa tu conexión e inténtalo nuevamente.");
      setLoading(false);
    }
  }

  return (
  <main className="flex min-h-dvh flex-col bg-background lg:flex-row">
    <AuthBrandPanel
      image="/images/manisa/montacargas-manisa.jpg"
      imageAlt="Montacargas MANISA en una operación logística"
      headline="La inteligencia que mantiene todo en movimiento."
      description="Un centro de control para convertir cada correo, decisión y seguimiento en operaciones claras."
    />
   
    <section className="flex-1 flex items-center justify-center p-6 sm:p-12">
      <div className="w-full max-w-95">
        <div className="lg:hidden flex items-center gap-3 mb-16">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-white">
            <Logo className="h-5 w-5" />
          </div>
          <span className="font-semibold">Pulso</span>
          </div>
      <p className="font-mono text-[11px] uppercase tracking-[.2em] text-muted-foreground mb-4">Centro de control
        </p>
        <h2 className="text-3xl font-semibold tracking-[-.035em]">Bienvenida de vuelta</h2>
        <p className="text-muted-foreground mt-2 mb-8">Accede a tu espacio de operaciones.</p>
      <form onSubmit={onSubmit} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="email">Correo electrónico</Label>
          <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="tu@empresa.com" required autoComplete="email" />
        </div>
        <div className="space-y-2">
          <div className="flex justify-between items-center">
            <Label htmlFor="password">Contraseña</Label>
            <Link href="/forgot-password" className="text-xs text-muted-foreground hover:text-foreground transition-colors">¿La olvidaste?</Link>
          </div>
          <PasswordInput id="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" required autoComplete="current-password" />
        </div>
        {error && <div role="alert" className="flex items-center gap-2 text-sm text-destructive bg-destructive/10 rounded-md px-3 py-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>}
        <Button type="submit" className="w-full h-10" disabled={loading}>
          {loading ? <Loader2 className="animate-spin" /> : <>Entrar al centro de control <ArrowRight /></>}
        </Button>
      </form>
      <div className="mt-8 space-y-4">
        <p className="text-center text-xs text-muted-foreground">¿Necesitas acceso? 
          <span className="text-foreground">Contacta a tu administrador.</span>
        </p>
        <p className="text-center text-xs text-muted-foreground">
          ¿Recibiste una invitación?{" "}
          <Link href="/accept-invite" className="text-foreground font-medium hover:underline transition-colors">
            Acepta tu invitación
          </Link>
        </p>
        <p className="flex justify-center gap-3 text-[11px] text-muted-foreground/80">
          <Link href="/privacy" className="hover:text-foreground hover:underline">Privacidad</Link>
          <span aria-hidden="true">·</span>
          <Link href="/terms" className="hover:text-foreground hover:underline">Condiciones de servicio</Link>
        </p>
      </div>
      </div>
    </section>
  </main>
  );
}
