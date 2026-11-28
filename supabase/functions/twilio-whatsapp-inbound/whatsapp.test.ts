import { authenticatedCreationUrl, parseTwilioInboundMessage, readTwilioMedia, whatsappConfirmationSubmission, whatsappDeliveryMode, whatsappTemplateSummary, WHATSAPP_MEDIA_MAX_BYTES } from "./whatsapp.ts";

const ACCOUNT = `AC${"0123456789abcdef".repeat(2)}`;
const MESSAGE = "SM0123456789abcdef0123456789abcdef";
const MEDIA = "ME0123456789abcdef0123456789abcdef";
const mediaUrl = `https://api.twilio.com/2010-04-01/Accounts/${ACCOUNT}/Messages/${MESSAGE}/Media/${MEDIA}`;

Deno.test("parses text and Twilio interactive replies as assistant input", () => {
  const text = parseTwilioInboundMessage({ From: "whatsapp:+14155552671", MessageSid: MESSAGE, Body: "  Hola  " });
  if (text.body !== "Hola" || text.interactive_response !== null) throw new Error("text message was not normalized");

  const reply = parseTwilioInboundMessage({ From: "whatsapp:+14155552671", MessageSid: MESSAGE, ButtonText: "Confirmar", ButtonPayload: "assistant:confirm:task-1" });
  if (reply.body !== "assistant:confirm:task-1" || reply.interactive_response?.button_text !== "Confirmar") throw new Error("interactive response was not preserved");
});

Deno.test("accepts media-only messages and validates the Twilio media URL and MIME type", () => {
  const message = parseTwilioInboundMessage({
    From: "whatsapp:+14155552671",
    MessageSid: MESSAGE,
    NumMedia: "1",
    MediaContentType0: "application/pdf",
    MediaUrl0: mediaUrl,
  }, ACCOUNT);
  if (message.body !== "" || message.media[0]?.media_sid !== MEDIA || message.media[0]?.original_name !== `whatsapp-${MEDIA}.pdf`) {
    throw new Error("media-only inbound message was not parsed");
  }
});

Deno.test("rejects missing content, media beyond limits, and untrusted media URLs", () => {
  const expectError = (operation: () => unknown, expected: string) => {
    try { operation(); } catch (error) {
      if (error instanceof Error && error.message === expected) return;
      throw error;
    }
    throw new Error(`expected ${expected}`);
  };
  expectError(() => parseTwilioInboundMessage({ From: "whatsapp:+14155552671", MessageSid: MESSAGE }), "EMPTY_TWILIO_MESSAGE");
  expectError(() => parseTwilioInboundMessage({ From: "whatsapp:+14155552671", MessageSid: MESSAGE, Body: "x", NumMedia: "6" }), "INVALID_TWILIO_MESSAGE");
  expectError(() => parseTwilioInboundMessage({ From: "whatsapp:+14155552671", MessageSid: MESSAGE, NumMedia: "1", MediaContentType0: "application/pdf", MediaUrl0: "https://evil.example/file.pdf" }, ACCOUNT), "INVALID_TWILIO_MEDIA_URL");
  expectError(() => parseTwilioInboundMessage({ From: "whatsapp:+14155552671", MessageSid: MESSAGE, NumMedia: "1", MediaContentType0: "application/x-msdownload", MediaUrl0: mediaUrl }, ACCOUNT), "UNSUPPORTED_WHATSAPP_MEDIA_TYPE");
});

Deno.test("reads only media whose HTTP content type matches and caps streamed bytes", async () => {
  const bytes = await readTwilioMedia(new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "application/pdf" } }), "application/pdf");
  if (bytes.length !== 3) throw new Error("media bytes were not read");

  try {
    await readTwilioMedia(new Response("not a PDF", { headers: { "content-type": "text/plain" } }), "application/pdf");
    throw new Error("content-type mismatch was accepted");
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "TWILIO_MEDIA_CONTENT_TYPE_MISMATCH") throw error;
  }

  try {
    await readTwilioMedia(new Response(new Uint8Array(WHATSAPP_MEDIA_MAX_BYTES + 1), { headers: { "content-type": "application/pdf" } }), "application/pdf");
    throw new Error("oversized media was accepted");
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "WHATSAPP_MEDIA_TOO_LARGE") throw error;
  }
});

Deno.test("maps explicit WhatsApp confirmation replies only to one active server-owned challenge", () => {
  const tasks = [{
    plan_id: "assistant:123e4567-e89b-42d3-a456-426614174000",
    task_id: "send-email",
    action_type: "send_email",
    confirmation_challenge: "challenge",
    confirmation_expires_at: "2026-10-04T13:00:00.000Z",
  }];
  const submission = whatsappConfirmationSubmission("Confirmar", tasks, Date.parse("2026-10-04T12:00:00.000Z"));
  if (submission?.decision !== "confirm" || submission.input_data.confirmation_challenge !== "challenge") throw new Error("confirmation reply was not bound to the pending task");
  if (whatsappConfirmationSubmission("Rechazar", [...tasks, { ...tasks[0], task_id: "second" }], Date.parse("2026-10-04T12:00:00.000Z"))) throw new Error("ambiguous confirmation was accepted");
  if (whatsappConfirmationSubmission("Confirmar", [{ ...tasks[0], confirmation_expires_at: "2026-10-04T11:00:00.000Z" }], Date.parse("2026-10-04T12:00:00.000Z"))) throw new Error("expired confirmation was accepted");
});

Deno.test("selects WhatsApp delivery by the 24-hour window and builds only authenticated creation URLs", () => {
  const now = Date.parse("2026-10-04T12:00:00.000Z");
  if (whatsappDeliveryMode("whatsapp", "2026-10-04T11:00:00.000Z", now) !== "session") throw new Error("active session was not detected");
  if (whatsappDeliveryMode("whatsapp", "2026-10-03T11:00:00.000Z", now) !== "template") throw new Error("expired session was not detected");
  if (whatsappDeliveryMode("dashboard", null, now) !== "none") throw new Error("non-WhatsApp turn was marked for delivery");
  const url = authenticatedCreationUrl("http://localhost:3000, https://app.example.com/base/", "123e4567-e89b-42d3-a456-426614174000", "223e4567-e89b-42d3-a456-426614174000");
  if (url !== "https://app.example.com/base/assistant/123e4567-e89b-42d3-a456-426614174000?creation=223e4567-e89b-42d3-a456-426614174000") throw new Error("creation URL was not built correctly");
  if (authenticatedCreationUrl("http://app.example.com", "123e4567-e89b-42d3-a456-426614174000", "223e4567-e89b-42d3-a456-426614174000")) throw new Error("insecure creation URL was accepted");
});

Deno.test("normalizes WhatsApp template variables into a bounded one-line summary", () => {
  const summary = whatsappTemplateSummary("Resultado listo.\n\nAbrir el documento en la plataforma: https://app.example.com/assistant/123?creation=456");
  if (summary !== "Resultado listo.") throw new Error("template summary kept a newline or duplicate link");
  if (whatsappTemplateSummary("\n\n") !== "Tu solicitud terminó.") throw new Error("empty template summary has no fallback");
  if (whatsappTemplateSummary("x".repeat(300)).length !== 240) throw new Error("template summary exceeds its character bound");
});
