"use client";

import { Suspense, type ComponentType } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarClock, FileCheck2, Users, type LucideIcon } from "lucide-react";
import { useCurrentUser } from "@/components/providers/current-user-context";
import { ApprovalsPanel } from "@/components/dashboard/approvals-panel";
import { DelegationsPanel } from "@/components/dashboard/delegations-panel";
import { FollowUpsPanel } from "@/components/dashboard/follow-ups-panel";
import { Card } from "@/components/ui/card";
import { EmptyState, LoadingState } from "@/components/ui/states";
import { hasRole, type Role } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { orgPath } from "@/lib/org-path";

const TABS: { id: string; label: string; requiredRole: Role; icon: LucideIcon; Component: ComponentType }[] = [
  { id: "approvals", label: "Aprobaciones", requiredRole: "agent", icon: FileCheck2, Component: ApprovalsPanel },
  { id: "delegations", label: "Delegaciones", requiredRole: "manager", icon: Users, Component: DelegationsPanel },
  { id: "follow-ups", label: "Seguimientos", requiredRole: "admin", icon: CalendarClock, Component: FollowUpsPanel },
];

function OperationsContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const user = useCurrentUser();
  const visibleTabs = TABS.filter((tab) => hasRole(user?.role ?? "viewer", tab.requiredRole));
  const requested = searchParams.get("tab");
  const active = visibleTabs.find((tab) => tab.id === requested) ?? visibleTabs[0];

  if (visibleTabs.length === 0) {
    return (
      <Card>
        <EmptyState title="Sin secciones disponibles" description="Tu rol no tiene acceso a ninguna sección de operaciones." />
      </Card>
    );
  }

  const ActivePanel = active.Component;

  return (
    <div className="space-y-6">
      <div role="tablist" aria-label="Secciones de operaciones" className="flex gap-1 border-b overflow-x-auto">
        {visibleTabs.map((tab) => {
          const Icon = tab.icon;
          const selected = tab.id === active.id;
          return (
            <button
              key={tab.id}
              role="tab"
              aria-selected={selected}
              onClick={() => router.replace(user ? `${orgPath(user.organizationSlug, "/operations")}?tab=${tab.id}` : `/operations?tab=${tab.id}`)}
              className={cn(
                "-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-4 pb-2.5 text-sm transition-colors",
                selected ? "border-foreground font-medium text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>
      <ActivePanel />
    </div>
  );
}

export default function OperationsPage() {
  return (
    <Suspense fallback={<Card><LoadingState label="Cargando operaciones..." /></Card>}>
      <OperationsContent />
    </Suspense>
  );
}
