"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createAction, getOperationError } from "@/lib/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { providerMeta } from "@/lib/calendar";
import { formatRelativeTime } from "@/lib/utils";
import { Building2, AlertCircle, Inbox, Plug, Unplug } from "lucide-react";
import { toast } from "sonner";

export type EmailConnection = {
  id: string;
  owner_type: "personal" | "department";
  user_id: string | null;
  department_id: string | null;
  provider: string;
  provider_account_email: string | null;
  status: string;
  last_synced_at: string | null;
  last_error: unknown;
  created_at: string;
};

type DepartmentOption = { id: string; name: string; email: string | null };

const statusMeta: Record<string, { label: string; variant: "secondary" | "warning" | "destructive" | "outline" }> = {
  pending: { label: "Pendiente", variant: "warning" },
  active: { label: "Activa", variant: "secondary" },
  paused: { label: "Pausada", variant: "outline" },
  error: { label: "Error", variant: "destructive" },
};

const errorMeta: Record<string, string> = {
  provider_access_denied: "Cancelaste la autorización en el proveedor.",
  invalid_state: "La autorización expiró; inténtalo de nuevo.",
  missing_code: "El proveedor no devolvió el código de autorización.",
  no_refresh_token: "El proveedor no entregó permiso de acceso prolongado; revisa que la app pida offline_access.",
  no_account_identity: "El proveedor no devolvió la identidad de la cuenta.",
  account_in_use: "Esa cuenta ya está conectada por otro usuario o departamento de tu organización.",
  provider_invalid_scope: "El proveedor no reconoce los permisos solicitados: agrega los permisos delegados de Microsoft Graph (offline_access, User.Read, Mail.Read, Mail.Read.Shared, Mail.Send) en tu app de Entra y concede consentimiento de administrador.",
};

export function EmailConnectionsPanel({
  connections,
  departments,
  currentUserId,
  role,
  onRefresh,
}: {
  connections: EmailConnection[];
  departments: DepartmentOption[];
  currentUserId: string;
  role: string;
  onRefresh: () => void;
}) {
  const [connecting, setConnecting] = useState<string | null>(null);
  const [disconnecting, setDisconnecting] = useState<string | null>(null);
  const [departmentId, setDepartmentId] = useState("");
  const searchParams = useSearchParams();

  const connectedParam = searchParams.get("email");
  const errorCode = searchParams.get("email_error");

  useEffect(() => {
    if (connectedParam === "connected") toast.success("Buzón conectado correctamente.");
    if (errorCode) toast.error(`No se pudo conectar el buzón (${errorCode}).`);
  }, [connectedParam, errorCode]);

  async function connect(provider: "google" | "microsoft", ownerType: "personal" | "department", departmentId?: string) {
    if (connecting) return;
    const tab = window.open("", "_blank");
    setConnecting(provider);
    try {
      const result = await createAction("connect_mailbox", {
        input_data: {
          provider,
          owner_type: ownerType,
          ...(ownerType === "department" ? { department_id: departmentId } : {}),
        },
        idempotency_key: `connect-mailbox:${provider}:${ownerType}:${departmentId || "self"}:${crypto.randomUUID()}`,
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

  async function disconnect(connection: EmailConnection) {
    if (disconnecting) return;
    setDisconnecting(connection.id);
    try {
      await createAction("disconnect_mailbox", {
        input_data: { connection_id: connection.id },
        idempotency_key: `disconnect-mailbox:${connection.id}:${crypto.randomUUID()}`,
      });
      toast.success("Buzón desconectado. Dejará de sincronizarse.");
      onRefresh();
    } catch (error) {
      toast.error(getOperationError(error));
    } finally {
      setDisconnecting(null);
    }
  }

  const canManageDepartments = role === "owner" || role === "admin";
  const visibleConnections = connections.filter((connection) =>
    connection.owner_type === "department"
      ? canManageDepartments
      : connection.user_id === currentUserId || canManageDepartments
  );
  const personalConnections = visibleConnections.filter((connection) => connection.owner_type === "personal");
  const departmentConnections = visibleConnections.filter((connection) => connection.owner_type === "department");

  return (
    <div className="space-y-5">
      {errorCode && (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            No se pudo conectar el buzón ({errorCode}).
            {errorMeta[errorCode] ? ` ${errorMeta[errorCode]}` : " Revisa la configuración OAuth del proveedor e inténtalo de nuevo."}
          </span>
        </div>
      )}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Conectar un buzón</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Se abrirá una pestaña con la autorización del proveedor; al completarla se cierra
            sola y esta página se actualiza. Tu buzón personal permite leer y enviar; los buzones
            de departamento solo se leen y enlazan a casos.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => void connect("microsoft", "personal")}
              disabled={connecting !== null}
            >
              <Plug className="mr-2 h-4 w-4" />
              {connecting === "microsoft" ? "Redirigiendo…" : "Conectar Microsoft 365"}
            </Button>
            <Button
              variant="outline"
              onClick={() => void connect("google", "personal")}
              disabled={connecting !== null}
            >
              <Plug className="mr-2 h-4 w-4" />
              {connecting === "google" ? "Redirigiendo…" : "Conectar Gmail"}
            </Button>
          </div>
          {canManageDepartments && departments.length > 0 && (
            <div className="rounded-md border bg-muted/20 p-3 space-y-2">
              <p className="text-xs font-semibold flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5" />
                Buzón de departamento (solo lectura)
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Departamento"
                  value={departmentId}
                  onChange={(event) => setDepartmentId(event.target.value)}
                  className="h-9 rounded-md border bg-background px-3 text-sm"
                >
                  <option value="">Selecciona departamento…</option>
                  {departments.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}{department.email ? ` · ${department.email}` : ""}
                    </option>
                  ))}
                </select>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!departmentId || connecting !== null}
                  onClick={() => void connect("microsoft", "department", departmentId)}
                >
                  <Plug className="mr-1.5 h-3.5 w-3.5" />
                  Microsoft 365
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!departmentId || connecting !== null}
                  onClick={() => void connect("google", "department", departmentId)}
                >
                  <Plug className="mr-1.5 h-3.5 w-3.5" />
                  Gmail
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Buzones registrados</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {connections.length === 0 && (
            <EmptyState
              title="Sin buzones conectados"
              description="Conecta tu buzón personal para leer tu bandeja y enviar correo desde la plataforma."
              action={<Inbox className="h-8 w-8 text-muted-foreground/40" />}
            />
          )}
          {[
            { label: "Buzones personales", icon: Inbox, items: personalConnections },
            { label: "Buzones por departamento", icon: Building2, items: departmentConnections },
          ].map(({ label, icon: GroupIcon, items }) => items.length > 0 ? (
            <section key={label} className="space-y-2">
              <div className="flex items-center justify-between border-b pb-2 pt-1">
                <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.1em] text-muted-foreground">
                  <GroupIcon className="h-3.5 w-3.5" />
                  {label}
                </p>
                <span className="font-mono text-[10px] text-muted-foreground">{items.length}</span>
              </div>
              {items.map((connection) => {
            const status = statusMeta[connection.status] || statusMeta.pending;
            const lastError = connection.last_error && typeof connection.last_error === "object"
              ? String((connection.last_error as Record<string, unknown>).message || (connection.last_error as Record<string, unknown>).code || "")
              : "";
            const department = departments.find((item) => item.id === connection.department_id);
            return (
              <div key={connection.id} className="flex flex-wrap items-center gap-3 rounded-md border px-3 py-2.5">
                <span className={`h-2.5 w-2.5 rounded-full ${providerMeta[connection.provider as "google" | "microsoft"]?.dotClass || "bg-muted-foreground"}`} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {connection.provider_account_email || "Cuenta sin identificar"}
                  </p>
                  <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                    {connection.owner_type === "department"
                      ? <><Building2 className="h-3 w-3" /> {department?.name || "Departamento sin asignar"} · solo lectura</>
                      : <><Inbox className="h-3 w-3" /> Personal · cuenta conectada</>}
                    {" · "}
                    {connection.last_synced_at
                      ? `Último sync ${formatRelativeTime(connection.last_synced_at)}`
                      : "Sin sincronizar todavía"}
                    {lastError ? ` · ${lastError}` : ""}
                  </p>
                </div>
                <Badge variant={status.variant}>{status.label}</Badge>
                {(canManageDepartments || (connection.owner_type === "personal" && connection.user_id === currentUserId)) && (
                  connection.status !== "paused" ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={disconnecting === connection.id}
                      onClick={() => void disconnect(connection)}
                    >
                      <Unplug className="mr-1.5 h-3.5 w-3.5" />
                      {disconnecting === connection.id ? "Pausando…" : "Desconectar"}
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={connecting !== null}
                      onClick={() => void connect(connection.provider as "google" | "microsoft", connection.owner_type, connection.department_id || undefined)}
                    >
                      <Plug className="mr-1.5 h-3.5 w-3.5" />
                      {connecting === connection.provider ? "Redirigiendo…" : "Reconectar"}
                    </Button>
                  )
                )}
              </div>
            );
              })}
            </section>
          ) : null)}
        </CardContent>
      </Card>
    </div>
  );
}
