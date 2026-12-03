"use client";

import { useEffect, useRef, useState } from "react";
import { Building2, CalendarDays, Check, Inbox, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Provider = "google" | "microsoft";
type OwnerType = "personal" | "department";

export type IntegrationProviderOption = {
  id: Provider;
  label: string;
  description: string;
  badge: string;
};

export function IntegrationConnectDialog({
  open,
  type,
  providers,
  departments,
  canManageDepartments,
  unavailableDepartmentIds = [],
  connecting,
  onOpenChange,
  onConnect,
}: {
  open: boolean;
  type: "email" | "calendar";
  providers: IntegrationProviderOption[];
  departments: Array<{ id: string; name: string; email?: string | null }>;
  canManageDepartments: boolean;
  unavailableDepartmentIds?: string[];
  connecting: string | null;
  onOpenChange: (open: boolean) => void;
  onConnect: (provider: Provider, ownerType: OwnerType, departmentId?: string) => void | Promise<void>;
}) {
  const [selectedProvider, setSelectedProvider] = useState<Provider>(providers[0]?.id || "microsoft");
  const [ownerType, setOwnerType] = useState<OwnerType>("personal");
  const [departmentId, setDepartmentId] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedProvider(providers[0]?.id || "microsoft");
    setOwnerType("personal");
    setDepartmentId("");
  }, [open, providers]);

  useEffect(() => {
    if (!open) return;
    dialogRef.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onOpenChange(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  if (!open) return null;

  const isEmail = type === "email";
  const TypeIcon = isEmail ? Inbox : CalendarDays;
  const provider = providers.find((item) => item.id === selectedProvider) || providers[0];
  const selectedDepartmentUnavailable = Boolean(departmentId) && unavailableDepartmentIds.includes(departmentId);
  const canContinue = Boolean(provider) && !connecting && (
    ownerType === "personal" || (Boolean(departmentId) && !selectedDepartmentUnavailable)
  );

  function close() {
    onOpenChange(false);
  }

  function handleContinue() {
    if (!provider || !canContinue) return;
    close();
    void onConnect(provider.id, ownerType, ownerType === "department" ? departmentId : undefined);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-6"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="integration-connect-title"
        className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border bg-popover text-popover-foreground shadow-2xl focus-visible:outline-none sm:rounded-2xl"
        ref={dialogRef}
        tabIndex={-1}
      >
        <div className="flex items-start gap-3 border-b px-5 py-4 sm:px-6">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-info/10 text-info">
            <TypeIcon className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="integration-connect-title" className="text-base font-semibold tracking-tight">
              {isEmail ? "Conectar correo" : "Conectar calendario"}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {isEmail
                ? "Elige el proveedor y revisa los permisos antes de iniciar OAuth."
                : "Selecciona la agenda que Pulso podrá leer y sincronizar con aprobación."}
            </p>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={close} aria-label="Cerrar">
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="min-h-0 overflow-y-auto px-5 py-4 sm:px-6">
          <div className="space-y-2">
            {providers.map((item) => {
              const selected = item.id === selectedProvider;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedProvider(item.id)}
                  className={cn(
                    "flex min-h-16 w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    selected ? "border-primary/50 bg-primary/10" : "bg-background hover:bg-muted/60"
                  )}
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-info/10 text-[10px] font-bold text-info">
                    {item.badge}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{item.label}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{item.description}</span>
                  </span>
                  <span className={cn(
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border",
                    selected ? "border-primary bg-primary text-primary-foreground" : "border-input text-transparent"
                  )}>
                    <Check className="h-3 w-3" />
                  </span>
                </button>
              );
            })}
          </div>

          {canManageDepartments && departments.length > 0 && (
            <div className="mt-5 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-[.12em] text-muted-foreground">Alcance</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setOwnerType("personal")}
                  className={cn(
                    "rounded-xl border p-3 text-left transition-colors",
                    ownerType === "personal" ? "border-primary/50 bg-primary/10" : "hover:bg-muted/60"
                  )}
                >
                  <Inbox className="h-4 w-4 text-info" />
                  <span className="mt-2 block text-sm font-medium">Personal</span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {isEmail ? "Leer y enviar desde tu cuenta." : "Sincronizar tu agenda individual."}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setOwnerType("department")}
                  className={cn(
                    "rounded-xl border p-3 text-left transition-colors",
                    ownerType === "department" ? "border-primary/50 bg-primary/10" : "hover:bg-muted/60"
                  )}
                >
                  <Building2 className="h-4 w-4 text-info" />
                  <span className="mt-2 block text-sm font-medium">Departamento</span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {isEmail ? "Buzón compartido de solo lectura." : "Agenda operativa del equipo."}
                  </span>
                </button>
              </div>
              {ownerType === "department" && (
                <select
                  aria-label="Departamento"
                  value={departmentId}
                  onChange={(event) => setDepartmentId(event.target.value)}
                  className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                >
                  <option value="">Selecciona departamento…</option>
                  {departments.map((department) => {
                    const unavailable = unavailableDepartmentIds.includes(department.id);
                    return (
                      <option key={department.id} value={department.id} disabled={unavailable}>
                        {department.name}{department.email ? ` · ${department.email}` : ""}{unavailable ? " · ya conectado" : ""}
                      </option>
                    );
                  })}
                </select>
              )}
            </div>
          )}

          <div className="mt-5 rounded-xl bg-info/10 p-3 text-sm leading-relaxed text-info">
            <p className="font-medium">Antes de autorizar</p>
            <p className="mt-1 text-xs">
              La conexión queda pendiente y solo se activa al finalizar OAuth desde la misma sesión del usuario que la inició.
            </p>
          </div>
        </div>

        <div className="flex flex-col-reverse gap-2 border-t px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end sm:px-6">
          <Button type="button" variant="ghost" onClick={close}>Cancelar</Button>
          <Button type="button" onClick={handleContinue} disabled={!canContinue}>
            {connecting ? <Loader2 className="animate-spin" /> : null}
            Continuar con {provider?.label || "proveedor"}
          </Button>
        </div>
      </div>
    </div>
  );
}
