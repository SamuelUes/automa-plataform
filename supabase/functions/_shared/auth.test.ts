import { consumeUserRateLimit } from "./auth.ts";

declare const Deno: { test(name: string, fn: () => void | Promise<void>): void };

Deno.test("consumeUserRateLimit uses a user-scoped fixed-window key", async () => {
  let observedName = "";
  let observedArgs: Record<string, unknown> = {};
  const client = {
    rpc: (name: string, args: Record<string, unknown>) => {
      observedName = name;
      observedArgs = args;
      return Promise.resolve({ data: true, error: null });
    },
  };

  const allowed = await consumeUserRateLimit(client, "user-1", "settings", 30, 60);
  if (!allowed) throw new Error("expected the limiter to allow the request");
  if (observedName !== "check_rate_limit") throw new Error("unexpected RPC name");
  if (observedArgs.p_key !== "settings:user-1") throw new Error("unexpected rate-limit key");
  if (observedArgs.p_limit !== 30 || observedArgs.p_window_seconds !== 60) {
    throw new Error("unexpected rate-limit window");
  }
});

Deno.test("consumeUserRateLimit fails closed when the RPC errors", async () => {
  const client = {
    rpc: () => Promise.resolve({ data: null, error: new Error("database unavailable") }),
  };
  let failed = false;
  try {
    await consumeUserRateLimit(client, "user-1", "settings", 30, 60);
  } catch {
    failed = true;
  }
  if (!failed) throw new Error("expected RPC errors to propagate");
});
