"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { createAction, getOperationError } from "@/lib/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { IntegrationConnectDialog, type IntegrationProviderOption } from "@/components/dashboard/integration-connect-dialog";
import { EmptyState, LoadingState } from "@/components/ui/states";
import { useRealtimeTable } from "@/lib/supabase/realtime";
import { useActiveOrganization } from "@/lib/use-active-organization";
import { connectionStatusMeta, providerMeta, type CalendarConnection, type CalendarProvider } from "@/lib/calendar";
import { formatRelativeTime } from "@/lib/utils";
import { Building2, CalendarDays, Plug, Plus, Unplug } from "lucide-react";
import { toast } from "sonner";

const calendarProviders: IntegrationProviderOption[] = [
  {
    id: "google",
    label: "Google Calendar",
    description: "Lectura de disponibilidad y creación con aprobación",
    badge: "G",
  },
  {
    id: "microsoft",
    label: "Outlook Calendar",
    description: "Sincronización personal mediante Microsoft 365",
    badge: "O",
  },
];

export function CalendarConnectionsPanel({ refreshKey = 0 }: { refreshKey?: number }) {
  const activeOrg = useActiveOrganization();
  const [connections, setConnections] = useState<CalendarConnection[]>([]);
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [currentUserId, setCurrentUserId] = useState("");
  const [myDepartmentId, setMyDepartmentId] = useState<string | null>(null);
  const [role, setRole] = useState("viewer");
  const [connectDialogOpen, setConnectDialogOpen] = useState(false);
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
    const client = createClient() as any;
    const { data: { user } } = await client.auth.getUser();
    if (!user) return;
    const [{ data, error }, { data: departmentRows, error: departmentsError }] = await Promise.all([
      client.from("calendar_connections").select("id,owner_type,user_id,department_id,provider,provider_account_email,calendars,status,last_synced_at,last_error,created_at").eq("organization_id", activeOrg.organizationId || "").order("created_at", { ascending: true }),
      client.from("departments").select("id,name").eq("organization_id", activeOrg.organizationId || "").order("name"),
    ]);
    if (error) throw error;
    if (departmentsError) throw departmentsError;
    setCurrentUserId(user.id);
    setMyDepartmentId(activeOrg.departmentId);
    setRole(activeOrg.role);
    setDepartments(departmentRows || []);
    setConnections(data || []);
    setLoading(false);
  }, [activeOrg.organizationId, activeOrg.departmentId, activeOrg.role]);

  useEffect(() => {
    void loadConnections().catch((error) => {
      toast.error(getOperationError(error));
      setLoading(false);
    });
  }, [loadConnections]);

  const realtimeFilter = useMemo(() => ({ column: "organization_id", value: activeOrg.organizationId || "00000000-0000-0000-0000-000000000000" }), [activeOrg.organizationId]);
  useRealtimeTable("calendar_connections", () => { void loadConnections().catch(() => {}); }, realtimeFilter);

  useEffect(() => {
    if (refreshKey > 0) void loadConnections().catch(() => {});
  }, [refreshKey, loadConnections]);

  async function connect(target: CalendarProvider, ownerType: "personal" | "department" = "personal", targetDepartmentId = "") {
    if (connecting) return;
    const tab = window.open("", "_blank");
    setConnecting(target);
    try {
      const result = await createAction("connect_calendar", {
        input_data: {
          provider: target,
          owner_type: ownerType,
          ...(ownerType === "department" ? { department_id: targetDepartmentId } : {}),
        },
        idempotency_key: `connect-calendar:${target}:${ownerType}:${targetDepartmentId || "self"}:${crypto.randomUUID()}`,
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

  const canManageDepartments = role === "owner" || role === "admin";
  const visibleConnections = connections.filter((connection) =>
    connection.owner_type === "department"
      ? canManageDepartments || connection.department_id === myDepartmentId
      : connection.user_id === currentUserId || canManageDepartments,
  );
  const personalConnections = visibleConnections.filter((connection) => connection.owner_type === "personal");
  const departmentConnections = visibleConnections.filter((connection) => connection.owner_type === "department");
  const unavailableDepartmentIds = [...new Set(
    departmentConnections
      .filter((connection) => connection.status !== "error" && connection.department_id)
      .map((connection) => connection.department_id as string)
  )];
  const renderConnection = (connection: CalendarConnection) => {
    const status = connectionStatusMeta[connection.status];
    const lastError = connection.last_error && typeof connection.last_error === "object"
      ? String((connection.last_error as Record<string, unknown>).message || (connection.last_error as Record<string, unknown>).code || "")
      : "";
    const department = departments.find((item) => item.id === connection.department_id);
    const canDisconnect = connection.owner_type === "personal"
      ? connection.user_id === currentUserId || canManageDepartments
      : canManageDepartments;
    return (
      <div key={connection.id} className="rounded-xl border bg-background px-3.5 py-3 shadow-sm sm:flex sm:items-center sm:gap-3 sm:rounded-md sm:py-2.5 sm:shadow-none">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${providerMeta[connection.provider].dotClass}`} />
          <div className="min-w-0 flex-1">
            <p className="break-all text-sm font-medium leading-snug sm:truncate">
              {providerMeta[connection.provider].label} · {connection.provider_account_email || "Cuenta sin identificar"}
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs leading-relaxed text-muted-foreground">
              <span>{connection.owner_type === "department" ? `Departamento · ${department?.name || "sin asignar"}` : "Personal"}</span>
              <span aria-hidden="true">·</span>
              <span>{connection.last_synced_at ? `Último sync ${formatRelativeTime(connection.last_synced_at)}` : "Sin sincronizar todavía"}</span>
              {lastError ? <span className="basis-full text-destructive">{lastError}</span> : null}
            </p>
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between gap-2 border-t pl-7 pt-3 sm:mt-0 sm:shrink-0 sm:justify-end sm:border-0 sm:pl-0 sm:pt-0">
          <Badge variant={status.variant}>{status.label}</Badge>
          {canDisconnect && (
            connection.status !== "paused" ? (
              <Button variant="ghost" size="sm" disabled={disconnecting === connection.id} onClick={() => void disconnect(connection)}>
                <Unplug className="mr-1.5 h-3.5 w-3.5" />
                {disconnecting === connection.id ? "Pausando…" : "Desconectar"}
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                disabled={connecting !== null}
                onClick={() => void connect(connection.provider, connection.owner_type, connection.department_id || "")}
              >
                <Plug className="mr-1.5 h-3.5 w-3.5" />
                {connecting === connection.provider ? "Redirigiendo…" : "Reconectar"}
              </Button>
            )
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div>
            <CardTitle className="text-sm">Conectar un calendario</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              Elige proveedor y alcance antes de iniciar la autorización OAuth.
            </p>
          </div>
          <Button onClick={() => setConnectDialogOpen(true)} disabled={connecting !== null}>
            <Plus className="h-4 w-4" />
            Conectar calendario
          </Button>
        </CardHeader>
        <CardContent className="p-4 pt-0 sm:p-6 sm:pt-0">
          <div className="rounded-xl bg-muted/35 p-4 text-sm text-muted-foreground">
            Los calendarios personales sincronizan tu agenda individual. Los departamentales solo están disponibles para owner/admin.
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="p-4 sm:p-6"><CardTitle className="text-sm">Conexiones registradas</CardTitle></CardHeader>
        <CardContent className="space-y-4 p-4 pt-0 sm:p-6 sm:pt-0">
          {loading && <LoadingState label="Cargando conexiones…" />}
          {!loading && visibleConnections.length === 0 && <EmptyState title="Sin conexiones" description="Conecta un calendario para ver los eventos unificados." action={<CalendarDays className="h-8 w-8 text-muted-foreground/40" />} />}
          {personalConnections.length > 0 && <section className="space-y-2"><p className="text-xs font-semibold uppercase tracking-[.1em] text-muted-foreground">Calendarios personales</p>{personalConnections.map(renderConnection)}</section>}
          {departmentConnections.length > 0 && <section className="space-y-2"><p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[.1em] text-muted-foreground"><Building2 className="h-3.5 w-3.5" />Calendarios departamentales</p>{departmentConnections.map(renderConnection)}</section>}
        </CardContent>
      </Card>

      <IntegrationConnectDialog
        open={connectDialogOpen}
        type="calendar"
        providers={calendarProviders}
        departments={departments}
        canManageDepartments={canManageDepartments}
        unavailableDepartmentIds={unavailableDepartmentIds}
        connecting={connecting}
        onOpenChange={setConnectDialogOpen}
        onConnect={(provider, ownerType, targetDepartmentId) => connect(provider, ownerType, targetDepartmentId)}
      />
    </div>
  );
}
