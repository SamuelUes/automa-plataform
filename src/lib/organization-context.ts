import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export type ActiveOrganization = {
  id: string;
  slug: string;
  name: string;
};

export type OrganizationMembershipSummary = {
  organizationId: string;
  slug: string;
  name: string;
  role: string;
  departmentId: string | null;
};

export type OrganizationContext = {
  userId: string;
  organization: ActiveOrganization;
  membership: {
    role: string;
    departmentId: string | null;
  };
  memberships: OrganizationMembershipSummary[];
};

export const getOrganizationContext = cache(async (orgSlug: string): Promise<OrganizationContext | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const { data: organization } = await (supabase as any)
    .from("organizations")
    .select("id,slug,name")
    .eq("slug", orgSlug)
    .maybeSingle();

  if (!organization?.id) return null;

  const { data: membership } = await (supabase as any)
    .from("organization_members")
    .select("role,department_id")
    .eq("organization_id", organization.id)
    .eq("user_id", user.id)
    .eq("is_active", true)
    .maybeSingle();

  if (!membership) return null;

  const { data: membershipRows } = await (supabase as any)
    .from("organization_members")
    .select("role,department_id,organization:organizations(id,slug,name)")
    .eq("user_id", user.id)
    .eq("is_active", true);

  const memberships = (membershipRows || [])
    .map((row: any) => ({
      organizationId: row.organization?.id,
      slug: row.organization?.slug,
      name: row.organization?.name,
      role: row.role,
      departmentId: row.department_id,
    }))
    .filter((row: OrganizationMembershipSummary) => row.organizationId && row.slug && row.name);

  return {
    userId: user.id,
    organization: {
      id: organization.id,
      slug: organization.slug,
      name: organization.name,
    },
    membership: {
      role: membership.role || "agent",
      departmentId: membership.department_id || null,
    },
    memberships,
  };
});
