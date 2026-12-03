"use client";

import type { LucideIcon } from "lucide-react";
import { Building2, ChevronRight, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { roleLabel } from "@/lib/permissions";

export type SettingsSectionMeta = {
  id: string;
  label: string;
  description: string;
  icon: LucideIcon;
  group: "personal" | "organization" | "integrations" | "operations";
};

const groupLabels: Record<SettingsSectionMeta["group"], string> = {
  personal: "Personal",
  organization: "Organización activa",
  integrations: "Integraciones",
  operations: "Operación avanzada",
};

const groupOrder: SettingsSectionMeta["group"][] = ["personal", "organization", "integrations", "operations"];

function groupedSections(sections: SettingsSectionMeta[]) {
  return groupOrder
    .map((group) => ({ group, items: sections.filter((section) => section.group === group) }))
    .filter(({ items }) => items.length > 0);
}

export function OrgContextBar({
  organizationName,
  organizationSlug,
  role,
  additionalOrganizations,
}: {
  organizationName: string;
  organizationSlug: string;
  role: string;
  additionalOrganizations: number;
}) {
  const initials = organizationName
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || "OR";

  return (
    <section className="rounded-2xl border bg-card p-4 shadow-sm" aria-label="Contexto de organización">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-sm font-bold text-primary">
            {initials}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{organizationName || "Organización"}</p>
            <p className="truncate font-mono text-xs text-muted-foreground">/{organizationSlug}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          <Badge variant="info">{roleLabel(role)}</Badge>
          {additionalOrganizations > 0 && (
            <Badge variant="secondary">+{additionalOrganizations} organizaciones</Badge>
          )}
          <div className="flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5 text-success" />
            Aislamiento por RLS
          </div>
        </div>
      </div>
    </section>
  );
}

export function SettingsNavigation({
  sections,
  activeSection,
  onSelect,
}: {
  sections: SettingsSectionMeta[];
  activeSection: string;
  onSelect: (section: string) => void;
}) {
  return (
    <nav className="sticky top-24 space-y-5" aria-label="Secciones de configuración">
      {groupedSections(sections).map(({ group, items }) => (
        <div key={group}>
          <p className="mb-2 px-3 font-mono text-[10px] uppercase tracking-[.16em] text-muted-foreground">
            {groupLabels[group]}
          </p>
          <div className="space-y-1">
            {items.map(({ id, label, description, icon: Icon }) => {
              const active = activeSection === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelect(id)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "border-primary/25 bg-primary/10 text-foreground shadow-sm"
                      : "border-transparent text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                  )}
                >
                  <span className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                    active ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"
                  )}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{label}</span>
                    <span className="block truncate text-xs text-muted-foreground">{description}</span>
                  </span>
                  {active && <ChevronRight className="h-4 w-4 shrink-0 text-primary" />}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

export function MobileSettingsIndex({
  sections,
  organizationName,
  onSelect,
}: {
  sections: SettingsSectionMeta[];
  organizationName: string;
  onSelect: (section: string) => void;
}) {
  return (
    <div className="space-y-5 lg:hidden">
      <div className="flex items-center gap-2 rounded-xl border bg-muted/35 px-3 py-2 text-xs text-muted-foreground">
        <Building2 className="h-4 w-4 text-primary" />
        <span className="truncate">Configurando {organizationName}</span>
      </div>
      {groupedSections(sections).map(({ group, items }) => (
        <section key={group} aria-label={groupLabels[group]}>
          <p className="mb-2 px-1 font-mono text-[10px] uppercase tracking-[.16em] text-muted-foreground">
            {groupLabels[group]}
          </p>
          <div className="overflow-hidden rounded-2xl border bg-card shadow-sm">
            {items.map(({ id, label, description, icon: Icon }, index) => (
              <button
                key={id}
                type="button"
                onClick={() => onSelect(id)}
                className={cn(
                  "flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left transition-colors active:bg-muted",
                  index > 0 && "border-t"
                )}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{label}</span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">{description}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}


export function SettingsToggle({
  checked,
  onCheckedChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "relative h-7 w-12 shrink-0 rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
        checked ? "border-primary bg-primary" : "border-border bg-muted"
      )}
    >
      <span
        className={cn(
          "absolute left-1 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full bg-white shadow-sm ring-1 ring-black/5 transition-transform duration-200 ease-out",
          checked ? "translate-x-5" : "translate-x-0"
        )}
      />
    </button>
  );
}

export function StickySaveBar({
  label,
  saving,
  onDiscard,
  onSave,
}: {
  label: string;
  saving: boolean;
  onDiscard: () => void;
  onSave: () => void;
}) {
  return (
    <div className="sticky bottom-4 z-20 mt-6 flex flex-col gap-3 rounded-2xl border bg-popover/95 p-3 shadow-xl backdrop-blur sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-center gap-2 px-1">
        <span className="h-2 w-2 shrink-0 rounded-full bg-warning" />
        <p className="truncate text-sm">{label}</p>
      </div>
      <div className="flex gap-2">
        <Button type="button" variant="ghost" onClick={onDiscard} disabled={saving} className="flex-1 sm:flex-none">
          Descartar
        </Button>
        <Button type="button" onClick={onSave} disabled={saving} className="flex-1 sm:flex-none">
          Guardar cambios
        </Button>
      </div>
    </div>
  );
}
