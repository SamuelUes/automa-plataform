import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { loadAuthorizedEmailAttachments } from "./email-attachment-authorization.ts";
import { snapshotEmailAttachments } from "./email-attachment-snapshot.ts";

const bytes = new Uint8Array([0, 1, 2, 255]);
const reference = { path: "org/user/batch/file", name: "archivo.pdf", contentType: "application/pdf" };
const payload = { destination: "cliente@example.com", subject: "Asunto", body: "Mensaje", connection_id: "mailbox", format: "text" };

Deno.test("PE07 payload recovers the approved attachment without carrying file data", async () => {
  const [snapshot] = await snapshotEmailAttachments([reference], "org", "user", async () => bytes);
  const delivered = { destination: payload.destination, subject: payload.subject, body: payload.body, cc: "", bcc: "", format: "text" };
  const attachments = await loadAuthorizedEmailAttachments({ ...payload, attachments: [snapshot] }, delivered, "org", "mailbox", true, async () => bytes);
  assertEquals(attachments, [{ name: reference.name, contentType: reference.contentType, bytes }]);
});

Deno.test("changed content, authorization or attachment bytes fail closed", async () => {
  const [snapshot] = await snapshotEmailAttachments([reference], "org", "user", async () => bytes);
  const approved = { ...payload, attachments: [snapshot] };
  await assertRejects(() => loadAuthorizedEmailAttachments(approved, { ...payload, body: "Otro" }, "org", "mailbox", true, async () => bytes), Error, "EMAIL_AUTHORIZED_PAYLOAD_MISMATCH");
  await assertRejects(() => loadAuthorizedEmailAttachments(approved, payload, "org", "mailbox", false, async () => bytes), Error, "EMAIL_ACTION_NOT_AUTHORIZED");
  await assertRejects(() => loadAuthorizedEmailAttachments(approved, payload, "org", "other", true, async () => bytes), Error, "EMAIL_AUTHORIZED_PAYLOAD_MISMATCH");
  await assertRejects(() => loadAuthorizedEmailAttachments(approved, payload, "org", "mailbox", true, async () => new Uint8Array([0, 1, 2, 1])), Error, "EMAIL_ATTACHMENT_CHANGED");
});

Deno.test("ordinary email does not request attachment storage", async () => {
  let downloaded = false;
  const attachments = await loadAuthorizedEmailAttachments(payload, payload, "org", "mailbox", false, async () => { downloaded = true; return bytes; });
  assertEquals(attachments, []);
  assertEquals(downloaded, false);
});

Deno.test("template without attachments still requires authorization and the reviewed body", async () => {
  const approved = { ...payload, email_template: "manisa_v1" };
  await assertRejects(() => loadAuthorizedEmailAttachments(approved, payload, "org", "mailbox", false, async () => bytes), Error, "EMAIL_ACTION_NOT_AUTHORIZED");
  await assertRejects(() => loadAuthorizedEmailAttachments(approved, { ...payload, body: "Otro" }, "org", "mailbox", true, async () => bytes), Error, "EMAIL_AUTHORIZED_PAYLOAD_MISMATCH");
  assertEquals(await loadAuthorizedEmailAttachments(approved, payload, "org", "mailbox", true, async () => bytes), []);
});
