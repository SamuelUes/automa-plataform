import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { sameAttachmentSnapshots, sameEmailSendInput, snapshotEmailAttachments, verifyEmailAttachmentSnapshot } from "./email-attachment-snapshot.ts";

const reference = { path: "org/user/batch/file", name: "manual.pdf", contentType: "application/pdf" };

Deno.test("attachment snapshot binds server-read bytes and detects replacement", async () => {
  const bytes = new Uint8Array([1, 2, 3]);
  const [snapshot] = await snapshotEmailAttachments([reference], "org", "user", async () => bytes);
  assertEquals(snapshot.size, 3);
  assertEquals(sameAttachmentSnapshots([snapshot], [{ sha256: snapshot.sha256, size: snapshot.size, contentType: snapshot.contentType, name: snapshot.name, path: snapshot.path }]), true);
  await verifyEmailAttachmentSnapshot(snapshot, bytes);
  await assertRejects(() => verifyEmailAttachmentSnapshot(snapshot, new Uint8Array([1, 2, 4])), Error, "EMAIL_ATTACHMENT_CHANGED");
});

Deno.test("attachment snapshot rejects other users and duplicate paths before download", async () => {
  let calls = 0;
  const download = async () => { calls += 1; return new Uint8Array([1]); };
  await assertRejects(() => snapshotEmailAttachments([reference], "org", "other", download));
  assertEquals(calls, 0);
  await assertRejects(() => snapshotEmailAttachments([reference, reference], "org", "user", download));
});

Deno.test("approval and retries bind recipients, content and attachment snapshots", async () => {
  const [snapshot] = await snapshotEmailAttachments([reference], "org", "user", async () => new Uint8Array([1]));
  const approved = { to: "cliente@example.com", subject: "Asunto", body: "Mensaje", connection_id: "mailbox", email_template: "manisa_v1", attachments: [snapshot] };
  assertEquals(sameEmailSendInput(approved, { ...approved }), true);
  assertEquals(sameEmailSendInput(approved, { ...approved, to: "other@example.com" }), false);
  assertEquals(sameEmailSendInput(approved, { ...approved, attachments: [] }), false);
  assertEquals(sameEmailSendInput(approved, { ...approved, body: "Otro mensaje" }), false);
  assertEquals(sameEmailSendInput(approved, { ...approved, email_template: undefined }), false);
});
