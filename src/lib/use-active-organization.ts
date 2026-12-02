"use client";

import { useCurrentUser } from "@/components/providers/current-user-context";
import { orgPath } from "@/lib/org-path";

export function useActiveOrganization() {
  const user = useCurrentUser();
  return {
    user,
    organizationId: user?.organizationId || null,
    organizationSlug: user?.organizationSlug || null,
    role: user?.role || "viewer",
    departmentId: user?.departmentId || null,
    path: (section: string) => user ? orgPath(user.organizationSlug, section) : section,
  };
}
