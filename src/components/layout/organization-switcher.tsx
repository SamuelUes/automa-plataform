"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Building2, Check, ChevronsUpDown, Plus } from "lucide-react";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { organizationSwitchPath, orgPath } from "@/lib/org-path";
import { cn } from "@/lib/utils";
import type { OrganizationMembershipSummary } from "@/lib/organization-context";

function writeLastOrganizationCookie(slug: string) {
  document.cookie = `last_org_slug=${slug}; path=/; max-age=${60 * 60 * 24 * 180}; samesite=lax`;
}

export function OrganizationSwitcher({
  activeSlug,
  activeName,
  organizations,
  collapsed = false,
  mobile = false,
}: {
  activeSlug: string;
  activeName: string;
  organizations: OrganizationMembershipSummary[];
  collapsed?: boolean;
  mobile?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const activeMembership = organizations.find((membership) => membership.slug === activeSlug);
  const canCreateOrganization = activeMembership?.role === "owner";

  function selectOrganization(slug: string, role: string) {
    writeLastOrganizationCookie(slug);
    setOpen(false);
    router.push(organizationSwitchPath(slug, pathname, role));
    router.refresh();
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          type="button"
          className={cn(
            "flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-xs transition-colors",
            mobile
              ? "text-foreground/75 hover:bg-muted hover:text-foreground"
              : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground",
            collapsed && "justify-center px-0"
          )}
          aria-label="Cambiar organización"
          title={collapsed ? activeName : undefined}
        >
          <Building2 className="h-4 w-4 shrink-0 text-primary" />
          {!collapsed && (
            <>
              <span className="min-w-0 flex-1 truncate font-medium">{activeName}</span>
              <ChevronsUpDown className={cn("h-3.5 w-3.5", mobile ? "text-muted-foreground" : "text-sidebar-foreground/50")} />
            </>
          )}
        </button>
      </SheetTrigger>
      <SheetContent side="right" className="w-full max-w-sm">
        <SheetTitle>Organizaciones</SheetTitle>
        <div className="mt-6 space-y-2">
          {organizations.map((membership) => {
            const active = membership.slug === activeSlug;
            return (
              <button
                key={membership.organizationId}
                type="button"
                onClick={() => selectOrganization(membership.slug, membership.role)}
                className="flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors hover:bg-muted"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10">
                  <Building2 className="h-4 w-4 text-primary" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{membership.name}</div>
                  <div className="text-xs text-muted-foreground">/{membership.slug}</div>
                </div>
                {active && <Check className="h-4 w-4 text-primary" />}
              </button>
            );
          })}
        </div>
        {canCreateOrganization && (
          <Button
            variant="outline"
            className="mt-6 w-full"
            onClick={() => {
              setOpen(false);
              router.push(orgPath(activeSlug, "/settings") + "?section=organization&create=1");
            }}
          >
            <Plus className="h-4 w-4" />
            Crear organización
          </Button>
        )}
      </SheetContent>
    </Sheet>
  );
}
