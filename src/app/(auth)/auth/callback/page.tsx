"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Loader2 } from "lucide-react";

export default function AuthCallbackPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const requestedNext = params.get("next");
    const next = requestedNext === "/reset-password" || requestedNext === "/accept-invite"
      ? requestedNext
      : "/assistant";
    const hashParams = new URLSearchParams(window.location.hash.slice(1));
    const authError = params.get("error_code") || params.get("error")
      || hashParams.get("error_code") || hashParams.get("error");

    if (authError) {
      setError("El enlace venció o ya fue utilizado. Solicita uno nuevo para restablecer tu contraseña.");
      return;
    }

    if (!code) {
      router.replace(next);
      return;
    }

    void createClient().auth.getSession().then(({ data, error: sessionError }) => {
      if (sessionError || !data.session) {
        setError("El enlace ya no es válido. Solicita uno nuevo.");
        return;
      }

      router.replace(next);
      router.refresh();
    }).catch(() => {
      setError("El enlace ya no es válido. Solicita uno nuevo.");
    });
  }, [router]);

  if (error) {
    return (
      <main className="min-h-screen flex flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-sm text-destructive">{error}</p>
        <Link href="/forgot-password" className="text-sm font-medium hover:underline">
          Solicitar nuevo enlace
        </Link>
      </main>
    );
  }

  return (
    <main className="min-h-screen flex items-center justify-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" />
      Validando sesión segura...
    </main>
  );
}
