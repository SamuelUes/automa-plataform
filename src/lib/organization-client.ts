"use client";

export function clientOrganizationId() {
  if (typeof document === "undefined") return null;
  return document.cookie
    .split("; ")
    .find((item) => item.startsWith("last_org_id="))
    ?.split("=")[1] || null;
}

export function withOrganizationBody<T extends Record<string, unknown>>(body: T): T {
  const organizationId = clientOrganizationId();
  return organizationId && body.organization_id == null
    ? { ...body, organization_id: organizationId }
    : body;
}
