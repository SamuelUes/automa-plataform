import { AppShell } from "@/components/layout/app-shell";
import { RealtimeBridge } from "@/components/providers/realtime-bridge";
import { TimezoneSync } from "@/components/providers/timezone-sync";
import { createClient } from "@/lib/supabase/server";
import { Building2 } from "lucide-react";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { getOrganizationContext } from "@/lib/organization-context";

export default async function DashboardLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await params;
  const context = await getOrganizationContext(orgSlug);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { data: profile } = user
    ? await (supabase as any)
        .from("users")
        .select("id,full_name,email,avatar_url,is_active,settings")
        .eq("id", user.id)
        .maybeSingle()
    : { data: null };

  if (!user || !profile?.is_active || !context) {
    return (
      <main className="min-h-screen bg-background flex items-center justify-center px-6">
        <div className="max-w-md text-center">
          <div className="mx-auto h-12 w-12 rounded-xl bg-muted flex items-center justify-center">
            <Building2 className="h-6 w-6 text-muted-foreground" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight mt-5">
            {context ? "Cuenta pendiente de configuración" : "Sin acceso a esta organización"}
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed mt-3">
            {context
              ? "Tu cuenta aún no ha sido configurada para una organización. Contacta a un administrador para solicitar acceso."
              : "Tu cuenta no tiene una membresía activa para este espacio de trabajo."}
          </p>
          <div className="mt-6">
            <SignOutButton />
          </div>
        </div>
      </main>
    );
  }

  const navBadges: { cases?: string; approvals?: string } = {};
  const [activeCases, pendingApprovals] = await Promise.all([
    (supabase as any)
      .from("cases")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", context.organization.id)
      .not("status", "in", '("resolved","closed","cancelled")'),
    (supabase as any)
      .from("approvals")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", context.organization.id)
      .eq("status", "pending"),
  ]);
  if (activeCases.count) navBadges.cases = String(activeCases.count);
  if (pendingApprovals.count) navBadges.approvals = String(pendingApprovals.count);

  const fullName =
    profile.full_name ||
    user.user_metadata?.full_name ||
    user.email?.split("@")[0] ||
    "Usuario";

  return (
    <AppShell
      currentUser={{
        fullName,
        email: profile.email || user.email || "",
        role: context.membership.role,
        avatarUrl: profile.avatar_url,
        organizationId: context.organization.id,
        organizationSlug: context.organization.slug,
        organizationName: context.organization.name,
        departmentId: context.membership.departmentId,
      }}
      organizations={context.memberships}
      navBadges={navBadges}
    >
      <RealtimeBridge />
      <TimezoneSync />
      {children}
    </AppShell>
  );
}
