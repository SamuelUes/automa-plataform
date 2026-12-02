import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import type { Database } from "@/types/database";

// Authenticated proxy for the now-private `avatars` storage bucket.
// The browser sends the session cookies same-origin; we validate the user,
// require the object path to live inside their organization folder, and
// stream the object using the user's own client (storage RLS re-checks org
// membership server-side).

const PATH_PATTERN = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[A-Za-z0-9._-]+$/;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path } = await params;
  const objectPath = (path || []).join("/");
  if (!PATH_PATTERN.test(objectPath)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll() {
          // Read-only proxy: session refresh is handled by the middleware.
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const { data: profile } = await supabase
    .from("users")
    .select("organization_id")
    .eq("id", user.id)
    .maybeSingle();

  const orgId = (profile as { organization_id?: string } | null)?.organization_id;
  const orgFolder = objectPath.split("/")[0];
  if (!orgId || orgId !== orgFolder) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const { data, error } = await supabase.storage.from("avatars").download(objectPath);
  if (error || !data) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return new NextResponse(data.stream(), {
    headers: {
      "content-type": data.type || "image/jpeg",
      "cache-control": "private, max-age=300",
      "x-content-type-options": "nosniff",
      "content-disposition": "inline",
    },
  });
}
