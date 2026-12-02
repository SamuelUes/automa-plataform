import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/types/database";
import { canAccessPath } from "@/lib/permissions";

const PUBLIC_PATHS = ["/", "/login", "/forgot-password", "/reset-password", "/accept-invite", "/auth/callback", "/privacy", "/terms"];

function isPublicPath(pathname: string) {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"));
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

  // Redirect to login if not authenticated and trying to access protected route
  if (!user && !isPublicPath(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("redirect", `${pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(url);
  }

  // Authenticated users on public paths go to their home; role-restricted paths fall back to it too
  const isLegalPath = pathname === "/privacy" || pathname === "/terms";
  const isAuthFlowPath = pathname === "/auth/callback" || pathname === "/reset-password" || pathname === "/accept-invite";
  const needsHomeRedirect = Boolean(user) && isPublicPath(pathname) && !isLegalPath && !isAuthFlowPath;
  const needsRoleCheck = Boolean(user) && !isPublicPath(pathname);

  if (needsHomeRedirect || needsRoleCheck) {
    const { data: profile } = await supabase
      .from("users")
      .select("role")
      .eq("id", user!.id)
      .maybeSingle();

    const role = (profile as { role?: string } | null)?.role || "viewer";
    const home = canAccessPath(role, "/assistant") ? "/assistant" : canAccessPath(role, "/dashboard") ? "/dashboard" : "/notification-center";

    if (needsHomeRedirect || !canAccessPath(role, pathname)) {
      const url = request.nextUrl.clone();
      url.pathname = home;
      url.searchParams.delete("redirect");
      return NextResponse.redirect(url);
    }
  }

  return supabaseResponse;
}
