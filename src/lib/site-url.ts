const DEFAULT_SITE_URL = "https://manisa.impulsatec.digital";

function normalizeSiteUrl(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

export function getSiteUrl(): string {
  const configuredUrl = process.env.NEXT_PUBLIC_SITE_URL;
  if (configuredUrl?.trim()) return normalizeSiteUrl(configuredUrl);
  if (typeof window !== "undefined" && window.location.origin) return window.location.origin;
  return DEFAULT_SITE_URL;
}

export function getAuthCallbackUrl(next = "/dashboard"): string {
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
  const url = new URL("/auth/callback", `${getSiteUrl()}/`);
  url.searchParams.set("next", safeNext);
  return url.toString();
}
