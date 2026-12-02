import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/types/database";
import { clientOrganizationId } from "@/lib/organization-client";

export function createClient() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      global: {
        fetch: (input: RequestInfo | URL, init: RequestInit = {}) => {
          const headers = new Headers(init.headers);
          const organizationId = clientOrganizationId();
          if (organizationId && !headers.has("x-organization-id")) {
            headers.set("x-organization-id", organizationId);
          }
          return fetch(input, { ...init, headers });
        },
      },
    }
  );
}
