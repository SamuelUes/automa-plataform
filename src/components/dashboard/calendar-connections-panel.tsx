"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { createAction, getOperationError } from "@/lib/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, LoadingState } from "@/components/ui/states";
import { useRealtimeTable } from "@/lib/supabase/realtime";
import { connectionStatusMeta, providerMeta, type CalendarConnection, type CalendarProvider } from "@/lib/calendar";
import { formatRelativeTime } from "@/lib/utils";
import { CalendarDays, Plug, Unplug } from "lucide-react";
import { toast } from "sonner";

const connectButtons: { provider: CalendarProvider; label: string }[] = [
  { provider: "google", label: "Conectar Google Calendar" },
  { provider: "microsoft", label: "Conectar Outlook (Microsoft 365)" },
];

export function CalendarConnectionsPanel() {
  const [connections, setConnections] = useState<CalendarConnection[]>([]);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState<CalendarProvider | null>(null);
  const [disconnecting, setDisconnecting] = useState<string | null>(null);
  const searchParams = useSearchParams();

  useEffect(() => {
    const result = searchParams.get("calendar");
    const errorCode = searchParams.get("calendar_error");
    if (result === "connected") toast.success("Calendario conectado correctamente.");
    if (errorCode) toast.error(`No se pudo conectar el calendario (${errorCode}).`);
  }, [searchParams]);

  const loadConnections = useCallback(async () => {
    const { data, error } = await (createClient() as any)
      .from("calendar_connections")
      .select("id,user_id,provider,provider_account_email,calendars,status,last_synced_at,last_error,created_at")
      .order("created_at", { ascending: true });
    if (error) throw error;
    setConnections(data || []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadConnections().catch((error) => {
      toast.error(getOperationError(error));
      setLoading(false);
    });
  }, [loadConnections]);

  useRealtimeTable("calendar_connections", () => { void loadConnections().catch(() => {}); });

  async function connect(target: CalendarProvider) {
    if (connecting) return;
    const tab = window.open("", "_blank");
    setConnecting(target);
    try {
      const result = await createAction("connect_calendar", {
        input_data: { provider: target },
        idempotency_key: `connect-calendar:${target}:${crypto.randomUUID()}`,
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
    } catch (error) {
      tab?.close();
      toast.error(getOperationError(error));
    } finally {
      setConnecting(null);
    }
  }

  async function disconnect(connection: CalendarConnection) {
    if (disconnecting) return;
    setDisconnecting(connection.id);
    try {
      await createAction("disconnect_calendar", {
        input_data: { connection_id: connection.id },
        idempotency_key: `disconnect-calendar:${connection.id}:${crypto.randomUUID()}`,
      });
      toast.success("Conexión pausada. Los eventos quedan congelados.");
      await loadConnections();
    } catch (error) {
      toast.error(getOperationError(error));
    } finally {
      setDisconnecting(null);
    }
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Conectar un calendario</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Se abrirá en una pestaña nueva la pantalla de autorización del proveedor
            para conceder acceso a tu calendario. Puedes desconectarla en cualquier momento.
          </p>
          <div className="flex flex-wrap gap-2">
            {connectButtons.map((button) => (
              <Button
                key={button.provider}
                variant="outline"
                onClick={() => void connect(button.provider)}
                disabled={connecting !== null}
              >
                <Plug className="mr-2 h-4 w-4" />
                {connecting === button.provider ? "Redirigiendo…" : button.label}
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Conexiones registradas</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {loading && <LoadingState label="Cargando conexiones…" />}
          {!loading && connections.length === 0 && (
            <EmptyState
              title="Sin conexiones"
              description="Conecta tu primer calendario para ver los eventos unificados en /calendar."
              action={<CalendarDays className="h-8 w-8 text-muted-foreground/40" />}
            />
          )}
          {connections.map((connection) => {
            const status = connectionStatusMeta[connection.status];
            const lastError = connection.last_error && typeof connection.last_error === "object"
              ? String((connection.last_error as Record<string, unknown>).message || (connection.last_error as Record<string, unknown>).code || "")
              : "";
            return (
              <div key={connection.id} className="flex flex-wrap items-center gap-3 rounded-md border px-3 py-2.5">
                <span className={`h-2.5 w-2.5 rounded-full ${providerMeta[connection.provider].dotClass}`} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {providerMeta[connection.provider].label} · {connection.provider_account_email || "Cuenta sin identificar"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {connection.last_synced_at
                      ? `Último sync ${formatRelativeTime(connection.last_synced_at)}`
                      : "Sin sincronizar todavía"}
                    {lastError ? ` · ${lastError}` : ""}
                  </p>
                </div>
                <Badge variant={status.variant}>{status.label}</Badge>
                {connection.status !== "paused" && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={disconnecting === connection.id}
                    onClick={() => void disconnect(connection)}
                  >
                    <Unplug className="mr-1.5 h-3.5 w-3.5" />
                    {disconnecting === connection.id ? "Pausando…" : "Desconectar"}
                  </Button>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
