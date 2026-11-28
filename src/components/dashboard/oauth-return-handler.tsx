"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { OAUTH_RESULT_MESSAGE_TYPE, OAUTH_RESULT_PARAM_KEYS } from "@/lib/oauth-popup";

// Mounted on /settings: when the provider OAuth popup lands back here with a
// result (?email=connected, ?calendar=connected or *_error), forwards the
// params to the opener tab and closes this window so the original tab can
// refresh and show the new connection instead of leaving a duplicate tab.
export function OAuthReturnHandler() {
  const searchParams = useSearchParams();
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    const params: Record<string, string> = {};
    for (const key of OAUTH_RESULT_PARAM_KEYS) {
      const value = searchParams.get(key);
      if (value) params[key] = value;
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
  }, [searchParams]);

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
