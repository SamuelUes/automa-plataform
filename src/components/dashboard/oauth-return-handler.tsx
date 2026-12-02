"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { OAUTH_RESULT_MESSAGE_TYPE, OAUTH_RESULT_PARAM_KEYS } from "@/lib/oauth-popup";

// Mounted on /settings: when the provider OAuth popup lands back here after
// the callback, completes the connection handshake and then reports the result.
//
// Since the provider callback hardening, connections are created in `pending`
// status and must be finalized from an authenticated session of the SAME user
// who initiated the flow, using the one-time token present only in this
// redirect URL. That blocks account-linking CSRF (a victim consenting with
// their own account on a flow an attacker initiated can never activate it).
//
// After finalizing, forwards the result params to the opener tab and closes
// this window so the original tab can refresh instead of leaving a duplicate.
export function OAuthReturnHandler() {
  const searchParams = useSearchParams();
  const [closing, setClosing] = useState(false);
  const ranRef = useRef(false);

  useEffect(() => {
    if (ranRef.current) return;
    ranRef.current = true;

    void (async () => {
      const params: Record<string, string> = {};
      for (const key of OAUTH_RESULT_PARAM_KEYS) {
        const value = searchParams.get(key);
        if (value) params[key] = value;
      }

      // Finalize pending connections before reporting anything. The plaintext
      // token never leaves this browser except inside the authenticated call.
      const finalizeId = searchParams.get("finalize_id");
      const finalizeToken = searchParams.get("finalize_token");
      const pendingKind = params.calendar === "pending" ? "calendar" : params.email === "pending" ? "email" : null;

      if (pendingKind && finalizeId && finalizeToken) {
        const { data, error } = await createClient().functions.invoke("settings", {
          body: {
            operation: "finalize_oauth_connection",
            connection_type: pendingKind,
            connection_id: finalizeId,
            token: finalizeToken,
          },
        });

        if (!error && data?.finalized) {
          params[pendingKind] = "connected";
        } else {
          let message = "finalize_failed";
          try {
            const body = await (error as { context?: Response } | null)?.context?.json();
            if (body?.error) message = "finalize_rejected";
          } catch {}
          delete params[pendingKind];
          params[pendingKind === "calendar" ? "calendar_error" : "email_error"] = message;
        }

        // Scrub the one-time token from the address bar as soon as possible.
        const clean = new URL(window.location.href);
        clean.searchParams.delete("finalize_id");
        clean.searchParams.delete("finalize_token");
        for (const key of OAUTH_RESULT_PARAM_KEYS) clean.searchParams.delete(key);
        for (const [key, value] of Object.entries(params)) clean.searchParams.set(key, value);
        window.history.replaceState(null, "", clean.toString());
      }

      const hasResult = Boolean(
        params.email || params.email_error || params.calendar || params.calendar_error
      );
      if (!hasResult || !window.opener || window.opener.closed) return;

      try {
        window.opener.postMessage(
          { type: OAUTH_RESULT_MESSAGE_TYPE, params },
          window.location.origin,
        );
      } catch {
        // Without a reachable opener the page keeps its normal fallback flow.
      }
      setClosing(true);
      window.close();
    })();
  }, [searchParams]);

  // On finalization failure the rewritten URL already carries the *_error
  // param, so the connection panels render their own error banner; no overlay.
  if (!closing) return null;
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-background px-6 text-center">
      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      <p className="text-sm text-muted-foreground">
        Conexión completada. Esta pestaña se cierra sola; si no sucede, puedes cerrarla.
      </p>
    </div>
  );
}
