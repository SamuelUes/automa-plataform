import { assertEquals, assertRejects, assertStringIncludes, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildGmailRawMessage, graphInlineAttachment, MAX_EMAIL_ATTACHMENTS_BYTES, sendGraphMail, sendGraphWithAttachments, validateEmailAttachments, type OutboundEmail } from "./email-attachment-delivery.ts";

const email: OutboundEmail = {
  to: ["cliente@example.com"],
  cc: [],
  bcc: [],
  subject: "Inspección",
  body: "Hola, aquí está el documento.",
  format: "text",
};

Deno.test("Gmail MIME retains UTF-8 and binary attachment data", () => {
  const raw = buildGmailRawMessage(email, [{ name: "revisión.pdf", contentType: "application/pdf", bytes: new Uint8Array([0, 1, 254, 255]) }], "test-boundary");
  const decoded = new TextDecoder().decode(Uint8Array.from(atob(raw.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - raw.length % 4) % 4)), (char) => char.charCodeAt(0)));
  assertEquals(decoded.includes("filename*=UTF-8''revisi%C3%B3n.pdf"), true);
  assertEquals(decoded.includes("AAH+/w=="), true);
  assertEquals(decoded.includes("Subject: =?UTF-8?B?SW5zcGVjY2nDs24=?="), true);
  assertEquals(decoded.endsWith("--test-boundary--\r\n"), true);
});

Deno.test("Gmail MIME includes the inline logo and preserves normal attachments", () => {
  const inline = { name: "manisa-logo.png", contentType: "image/png", contentId: "logo@manisa", bytes: new Uint8Array([1, 2]) };
  const raw = buildGmailRawMessage({ ...email, format: "html", body: '<img src="cid:logo@manisa">', textBody: "Hola" }, [{ name: "file.pdf", contentType: "application/pdf", bytes: new Uint8Array([3, 4]) }], "mixed", inline);
  const decoded = new TextDecoder().decode(Uint8Array.from(atob(raw.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - raw.length % 4) % 4)), (char) => char.charCodeAt(0)));
  assertStringIncludes(decoded, 'Content-Type: multipart/related; boundary="mixed_related"');
  assertStringIncludes(decoded, 'Content-Type: multipart/alternative; boundary="mixed_alternative"');
  assertStringIncludes(decoded, "Content-Type: text/plain; charset=UTF-8");
  assertStringIncludes(decoded, "SG9sYQ==");
  assertStringIncludes(decoded, "Content-ID: <logo@manisa>");
  assertStringIncludes(decoded, 'Content-Disposition: inline; filename="manisa-logo.png"');
  assertStringIncludes(decoded, "Content-Disposition: attachment; filename=\"file.pdf\"");
  assertStringIncludes(decoded, "--mixed_related--");
  assertStringIncludes(decoded, "--mixed_alternative--");
});

Deno.test("Graph inline logo uses CID and includes the image bytes", () => {
  assertEquals(graphInlineAttachment({ name: "manisa-logo.png", contentType: "image/png", contentId: "logo@manisa", bytes: new Uint8Array([1, 2]) }), {
    "@odata.type": "#microsoft.graph.fileAttachment",
    name: "manisa-logo.png",
    contentType: "image/png",
    isInline: true,
    contentId: "logo@manisa",
    contentBytes: "AQI=",
  });
});

Deno.test("Graph sends a templated email with inline logo without a draft", async () => {
  const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fetcher = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    requests.push({ url: String(input), body: JSON.parse(String(init?.body)) });
    return new Response(null, { status: 202 });
  };
  const logo = { name: "logo.png", contentType: "image/png", contentId: "logo@manisa", bytes: new Uint8Array([1]) };
  assertEquals(await sendGraphMail(fetcher, "token", { ...email, format: "html", body: '<img src="cid:logo@manisa">' }, logo), "graph:sendMail");
  assertEquals(requests.length, 1);
  assertEquals(requests[0].url, "https://graph.microsoft.com/v1.0/me/sendMail");
  const message = requests[0].body.message as Record<string, unknown>;
  assertEquals((message.attachments as Array<Record<string, unknown>>)[0].contentId, "logo@manisa");
  assertEquals((message.body as Record<string, unknown>).content, '<img src="cid:logo@manisa">');
});

Deno.test("Graph provider failure is not reported as a successful send", async () => {
  const fetcher = async (): Promise<Response> => new Response("denied", { status: 403 });
  await assertRejects(() => sendGraphMail(fetcher, "token", email), Error, "GRAPH_SEND_FAILED:403");
});

Deno.test("Graph uploads inline logo and attachment before sending", async () => {
  const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fetcher = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    requests.push({ url, body });
    if (url.endsWith("/me/messages")) return Response.json({ id: "draft" }, { status: 201 });
    if (url.endsWith("/attachments")) return Response.json({ id: "attachment" }, { status: 201 });
    if (url.endsWith("/send")) return new Response(null, { status: 202 });
    throw new Error("Unexpected request");
  };
  await sendGraphWithAttachments(fetcher, "token", { ...email, format: "html" }, [{ name: "file.pdf", contentType: "application/pdf", bytes: new Uint8Array([3]) }], { name: "logo.png", contentType: "image/png", contentId: "logo@manisa", bytes: new Uint8Array([1]) });
  assertEquals(requests[1].body.isInline, true);
  assertEquals(requests[2].body.name, "file.pdf");
  assertEquals(requests[3].url.endsWith("/send"), true);
});

Deno.test("attachment validation rejects oversized and unsafe headers", () => {
  assertThrows(() => validateEmailAttachments([{ name: "x.txt\r\nBcc: a", contentType: "text/plain", bytes: new Uint8Array([1]) }]));
  assertThrows(() => validateEmailAttachments([{ name: "x", contentType: "text/plain", bytes: new Uint8Array(MAX_EMAIL_ATTACHMENTS_BYTES + 1) }]));
});

Deno.test("Gmail folds long Unicode subjects into valid encoded words", () => {
  const subject = "Inspección prioritaria ".repeat(12);
  const raw = buildGmailRawMessage({ ...email, subject }, [], "test-boundary");
  const decoded = new TextDecoder().decode(Uint8Array.from(atob(raw.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - raw.length % 4) % 4)), (char) => char.charCodeAt(0)));
  const words = decoded.match(/=\?UTF-8\?B\?[^?]+\?=/g) || [];
  assertEquals(words.every((word) => word.length <= 75), true);
  const reconstructed = words.map((word) => new TextDecoder().decode(Uint8Array.from(atob(word.slice(10, -2)), (char) => char.charCodeAt(0)))).join("");
  assertEquals(reconstructed, subject);
});

Deno.test("Graph uploads large attachment in ordered chunks before sending", async () => {
  const calls: Array<{ url: string; method: string; range: string | null; authorization: string | null }> = [];
  const fetcher = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({ url, method: init?.method || "GET", range: headers.get("content-range"), authorization: headers.get("authorization") });
    if (url.endsWith("/me/messages")) return Response.json({ id: "draft/id" }, { status: 201 });
    if (url.endsWith("/createUploadSession")) return Response.json({ uploadUrl: "https://upload.example.test/session" }, { status: 201 });
    if (url.includes("upload.example.test")) return new Response(null, { status: calls.filter((call) => call.url.includes("upload.example.test")).length === 3 ? 201 : 202 });
    if (url.endsWith("/send")) return new Response(null, { status: 202 });
    throw new Error("Unexpected request");
  };
  const size = 8 * 1024 * 1024;
  const id = await sendGraphWithAttachments(fetcher, "token", email, [{ name: "manual.pdf", contentType: "application/pdf", bytes: new Uint8Array(size) }]);
  assertEquals(id, "draft/id");
  assertEquals(calls[2].range, `bytes 0-3276799/${size}`);
  assertEquals(calls[3].range, `bytes 3276800-6553599/${size}`);
  assertEquals(calls[4].range, `bytes 6553600-${size - 1}/${size}`);
  assertEquals(calls[2].authorization, null);
  assertEquals(calls[5].url.endsWith("/draft%2Fid/send"), true);
});

Deno.test("Graph does not send if attachment upload fails", async () => {
  let sent = false;
  const fetcher = async (input: string | URL | Request): Promise<Response> => {
    const url = String(input);
    if (url.endsWith("/me/messages")) return Response.json({ id: "draft" }, { status: 201 });
    if (url.endsWith("/attachments")) return new Response(null, { status: 500 });
    if (url.endsWith("/send")) sent = true;
    return new Response(null, { status: 500 });
  };
  await assertRejects(() => sendGraphWithAttachments(fetcher, "token", email, [{ name: "x.txt", contentType: "text/plain", bytes: new Uint8Array([1]) }]));
  assertEquals(sent, false);
});

Deno.test("Graph does not send if the last chunk remains incomplete", async () => {
  let sent = false;
  const fetcher = async (input: string | URL | Request): Promise<Response> => {
    const url = String(input);
    if (url.endsWith("/me/messages")) return Response.json({ id: "draft" }, { status: 201 });
    if (url.endsWith("/createUploadSession")) return Response.json({ uploadUrl: "https://upload.example.test/session" }, { status: 201 });
    if (url.endsWith("/send")) sent = true;
    return new Response(null, { status: 202 });
  };
  await assertRejects(() => sendGraphWithAttachments(fetcher, "token", email, [{ name: "x.pdf", contentType: "application/pdf", bytes: new Uint8Array(3 * 1024 * 1024) }]));
  assertEquals(sent, false);
});
