declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { deliveryUpdate, expectedCallbackUrl, isValidTwilioSignature } from "./status.ts";

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  try {
    const authToken = Deno.env.get("TWILIO_AUTH_TOKEN");
    const webhookUrl = Deno.env.get("TWILIO_WHATSAPP_STATUS_WEBHOOK_URL");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const callbackUrl = webhookUrl ? expectedCallbackUrl(webhookUrl, req.url) : null;
    if (!authToken || !callbackUrl || !supabaseUrl || !serviceKey) {
      return new Response("Webhook not configured", { status: 503 });
    }

    const form = await req.formData();
    const params = Object.fromEntries([...form.entries()].map(([key, value]) => [key, String(value)]));
    const signature = req.headers.get("x-twilio-signature") || "";
    if (!await isValidTwilioSignature(authToken, signature, callbackUrl, params)) {
      return new Response("Unauthorized", { status: 401 });
    }

    const update = deliveryUpdate(params);
    const batchId = new URL(req.url).searchParams.get("batch_id");
    if (!update || !batchId) return new Response("Invalid callback", { status: 422 });

    const admin = createClient(supabaseUrl, serviceKey);
    let query = admin.from("notifications").update({
      whatsapp_message_sid: update.messageSid,
      whatsapp_status: update.status,
      ...(update.delivered ? { whatsapp_delivered: true } : {}),
    }).eq("whatsapp_batch_id", batchId);
    if (!update.delivered) query = query.eq("whatsapp_delivered", false);
    const { error } = await query;
    if (error) throw error;
    return new Response("OK", { status: 200 });
  } catch (error) {
    console.error("twilio whatsapp status callback failed", error instanceof Error ? error.message : error);
    return new Response("Callback failed", { status: 500 });
  }
});
