import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/types/database";
import { canAccessPath } from "@/lib/permissions";
import { homePathForRole, isLegacyAppPath, orgPath } from "@/lib/org-path";

const PUBLIC_PATHS = ["/", "/login", "/forgot-password", "/reset-password", "/accept-invite", "/auth/callback", "/privacy", "/terms", "/pending-organization"];

function isPublicPath(pathname: string) {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

type ProxyMembership = {
  slug: string;
  role: string;
};

async function activeMemberships(supabase: any, userId: string): Promise<ProxyMembership[]> {
  const { data } = await supabase
    .from("organization_members")
    .select("role,organization:organizations(slug)")
    .eq("user_id", userId)
    .eq("is_active", true);

  return (data || [])
    .map((row: any) => ({
      slug: row.organization?.slug,
      role: row.role || "agent",
    }))
    .filter((row: any) => typeof row.slug === "string" && row.slug.length > 0);
}

function chooseDefaultMembership(memberships: ProxyMembership[], preferredSlug?: string) {
  return memberships.find((membership) => membership.slug === preferredSlug) || memberships[0] || null;
}

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: Array<{ name: string; value: string; options?: any }>) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;

  if (!user && !isPublicPath(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("redirect", `${pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(url);
  }

  const memberships = user ? await activeMemberships(supabase, user.id) : [];
  const preferredSlug = request.cookies.get("last_org_slug")?.value;
  const defaultMembership = chooseDefaultMembership(memberships, preferredSlug);

  // Old flat application URLs remain compatible and preserve their section,
  // detail id and query string.
  if (user && isLegacyAppPath(pathname)) {
    const url = request.nextUrl.clone();
    if (!defaultMembership) {
      url.pathname = "/pending-organization";
      url.search = "";
      return NextResponse.redirect(url);
    }
    url.pathname = orgPath(defaultMembership.slug, pathname);
    return NextResponse.redirect(url);
  }

  const isLegalPath = pathname === "/privacy" || pathname === "/terms";
  const isAuthFlowPath = pathname === "/auth/callback" || pathname === "/reset-password" || pathname === "/accept-invite";
  const needsHomeRedirect = Boolean(user) && isPublicPath(pathname) && !isLegalPath && !isAuthFlowPath && pathname !== "/pending-organization";

  if (needsHomeRedirect) {
    const url = request.nextUrl.clone();
    if (!defaultMembership) {
      url.pathname = "/pending-organization";
      url.search = "";
      return NextResponse.redirect(url);
    }
    url.pathname = orgPath(defaultMembership.slug, homePathForRole(defaultMembership.role));
    url.searchParams.delete("redirect");
    return NextResponse.redirect(url);
  }

  const segments = pathname.split("/").filter(Boolean);
  const firstSegment = segments[0];
  const activeMembership = memberships.find((membership) => membership.slug === firstSegment) || null;

  if (user && activeMembership) {
    supabaseResponse.cookies.set("last_org_slug", activeMembership.slug, {
      path: "/",
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 180,
    });
  }

  const needsRoleCheck = Boolean(user) && !isPublicPath(pathname) && activeMembership;
  if (needsRoleCheck) {
    const logicalPath = segments.length > 1 ? `/${segments[1]}` : "/dashboard";
    if (!canAccessPath(activeMembership.role, logicalPath)) {
      const url = request.nextUrl.clone();
      url.pathname = orgPath(activeMembership.slug, homePathForRole(activeMembership.role));
      url.searchParams.delete("redirect");
      return NextResponse.redirect(url);
    }
  }

  return supabaseResponse;
}
