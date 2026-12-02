import { canAccessPath } from "@/lib/permissions";

export const APP_SECTIONS = [
  "/dashboard",
  "/cases",
  "/contacts",
  "/emails",
  "/calendar",
  "/operations",
  "/automations",
  "/notification-center",
  "/activity",
  "/settings",
  "/assistant",
  "/approvals",
  "/delegations",
  "/follow-ups",
] as const;

const SECTION_SET = new Set<string>(APP_SECTIONS);

export function orgPath(orgSlug: string, section = "/dashboard") {
  const normalizedSection = section.startsWith("/") ? section : `/${section}`;
  return `/${orgSlug}${normalizedSection === "/" ? "" : normalizedSection}`;
}

export function isLegacyAppPath(pathname: string) {
  const first = `/${pathname.split("/").filter(Boolean)[0] || ""}`;
  return SECTION_SET.has(first);
}

export function sectionFromOrgPathname(pathname: string) {
  const segments = pathname.split("/").filter(Boolean);
  const section = segments[1] ? `/${segments[1]}` : "/dashboard";
  return SECTION_SET.has(section) ? section : "/dashboard";
}

export function logicalPathFromOrgPathname(pathname: string) {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length <= 1) return "/dashboard";
  return `/${segments.slice(1).join("/")}`;
}

export function homePathForRole(role: string) {
  if (canAccessPath(role, "/assistant")) return "/assistant";
  if (canAccessPath(role, "/dashboard")) return "/dashboard";
  return "/notification-center";
}

export function organizationSwitchPath(orgSlug: string, pathname: string, role: string) {
  const section = sectionFromOrgPathname(pathname);
  const targetSection = canAccessPath(role, section) ? section : homePathForRole(role);
  return orgPath(orgSlug, targetSection);
}
