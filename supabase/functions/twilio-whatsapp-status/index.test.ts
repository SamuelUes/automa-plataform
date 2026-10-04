import { computeTwilioSignature, deliveryUpdate, expectedCallbackUrl, isValidTwilioSignature } from "./status.ts";

declare const Deno: { test(name: string, fn: () => void | Promise<void>): void };

Deno.test("Twilio status signature validates the complete callback URL and all form parameters", async () => {
  const params = { MessageSid: "SM123", MessageStatus: "delivered", AccountSid: "AC123" };
  const url = "https://example.supabase.co/functions/v1/twilio-whatsapp-status?batch_id=123e4567-e89b-42d3-a456-426614174000";
  const signature = await computeTwilioSignature("test-token", url, params);
  if (!await isValidTwilioSignature("test-token", signature, url, params)) throw new Error("valid signature was rejected");
  if (await isValidTwilioSignature("test-token", signature, url, { ...params, MessageStatus: "failed" })) throw new Error("modified params were accepted");
  if (await isValidTwilioSignature("other-token", signature, url, params)) throw new Error("wrong token was accepted");
});

Deno.test("expected callback URL only accepts the configured HTTPS endpoint and one valid batch id", () => {
  const base = "https://example.supabase.co/functions/v1/twilio-whatsapp-status";
  const batch = "123e4567-e89b-42d3-a456-426614174000";
  if (expectedCallbackUrl(base, `${base}?batch_id=${batch}`) !== `${base}?batch_id=${batch}`) throw new Error("configured callback URL was not accepted");
  if (expectedCallbackUrl(base, `${base}?batch_id=${batch}&extra=1`)) throw new Error("unexpected query parameter was accepted");
  const proxiedRequest = expectedCallbackUrl(base, `http://edge-runtime:8000/functions/v1/twilio-whatsapp-status?batch_id=${batch}`);
  if (proxiedRequest !== `${base}?batch_id=${batch}`) throw new Error("proxy URL changed the signed callback URL");
  if (expectedCallbackUrl("http://example.supabase.co/functions/v1/twilio-whatsapp-status", `${base}?batch_id=${batch}`)) throw new Error("non-HTTPS callback URL was accepted");
});

Deno.test("delivery is confirmed only by delivered, read, or WhatsApp READ events", () => {
  const delivered = deliveryUpdate({ MessageSid: "SM1", MessageStatus: "delivered" });
  if (!delivered?.delivered) throw new Error("delivered status was not confirmed");
  if (deliveryUpdate({ MessageSid: "SM2", MessageStatus: "sent" })?.delivered) throw new Error("sent status was treated as delivery");
  if (!deliveryUpdate({ MessageSid: "SM3", MessageStatus: "delivered", EventType: "READ" })?.delivered) throw new Error("read receipt did not confirm delivery");
  if (deliveryUpdate({ MessageStatus: "delivered" })) throw new Error("callback without a SID was accepted");
});
