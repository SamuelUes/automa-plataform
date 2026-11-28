import { canAccessCaseForDocumentLink, deriveCaseDocumentId, linkCaseDocument, type CaseDocumentLinkStore, type LinkDocumentInput } from "./case-document-link.ts";

declare const Deno: { test(name: string, fn: () => void | Promise<void>): void };

const ORGANIZATION = "00000000-0000-4000-8000-000000000001";
const USER = "00000000-0000-4000-8000-000000000002";
const CONVERSATION = "00000000-0000-4000-8000-000000000003";
const CASE = "00000000-0000-4000-8000-000000000004";
const SOURCE = "00000000-0000-4000-8000-000000000005";
const NOW = "2026-10-06T12:00:00.000Z";

function createStore(source: Record<string, unknown> | null, options: {
  files?: Record<string, Uint8Array>;
  uploadError?: Error;
  insertError?: Error;
  removeError?: Error;
  existing?: Record<string, unknown>;
  raceDocument?: Record<string, unknown>;
} = {}) {
  const documents = new Map<string, Record<string, unknown>>();
  if (options.existing?.id) documents.set(String(options.existing.id), options.existing);
  const files = new Map(Object.entries(options.files || {}));
  const removed: string[] = [];
  const inserted: Record<string, unknown>[] = [];
  const store: CaseDocumentLinkStore = {
    async loadSource() { return source as never; },
    async download(_bucket, path) {
      const bytes = files.get(path);
      return bytes ? new Uint8Array(bytes) : null;
    },
    async findDocument(id) { return (documents.get(id) || null) as never; },
    async upload(_bucket, path, bytes) {
      if (options.uploadError) throw options.uploadError;
      files.set(path, new Uint8Array(bytes));
    },
    async insertDocument(row) {
      if (options.insertError) {
        if (options.raceDocument?.id) documents.set(String(options.raceDocument.id), options.raceDocument);
        throw options.insertError;
      }
      inserted.push(row);
      documents.set(row.id, row);
    },
    async remove(_bucket, path) {
      if (options.removeError) throw options.removeError;
      removed.push(path);
      files.delete(path);
    },
  };
  return { store, documents, files, inserted, removed };
}

function input(sourceType: LinkDocumentInput["sourceType"] = "document_analysis"): LinkDocumentInput {
  return { organizationId: ORGANIZATION, userId: USER, conversationId: CONVERSATION, caseId: CASE, sourceType, sourceId: SOURCE, now: NOW };
}

function attachment(overrides: Record<string, unknown> = {}) {
  return {
    id: SOURCE,
    organization_id: ORGANIZATION,
    uploaded_by: USER,
    conversation_id: CONVERSATION,
    case_id: null,
    original_name: "contrato.pdf",
    mime_type: "application/pdf",
    byte_size: 4,
    checksum: "source-checksum",
    storage_path: `${ORGANIZATION}/${CONVERSATION}/${SOURCE}/contrato.pdf`,
    processing_status: "uploaded",
    expires_at: "2026-11-01T00:00:00.000Z",
    ...overrides,
  };
}

Deno.test("case document linking follows the assistant case visibility policy", () => {
  const assigned = { assigned_to: USER, department_id: null };
  const department = { assigned_to: null, department_id: "department-1" };
  if (!canAccessCaseForDocumentLink({ userId: USER, role: "agent", departmentId: null }, assigned)) throw new Error("assignee should have access");
  if (!canAccessCaseForDocumentLink({ userId: USER, role: "agent", departmentId: "department-1" }, department)) throw new Error("department member should have access");
  if (!canAccessCaseForDocumentLink({ userId: USER, role: "admin", departmentId: null }, { assigned_to: null, department_id: null })) throw new Error("administrator should have access");
  if (canAccessCaseForDocumentLink({ userId: USER, role: "agent", departmentId: null }, { assigned_to: null, department_id: null })) throw new Error("unassigned unrelated user must be denied");
});

Deno.test("links a conversation attachment into the canonical case document bucket", async () => {
  const source = attachment();
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const { store, inserted, files } = createStore(source, { files: { [String(source.storage_path)]: bytes } });
  const result = await linkCaseDocument(input(), store);
  if (result.originalName !== "contrato.pdf" || result.alreadyLinked) throw new Error("attachment result is incorrect");
  if (inserted.length !== 1 || inserted[0].case_id !== CASE || inserted[0].original_name !== "contrato.pdf") throw new Error("canonical document row was not inserted");
  if (inserted[0].id !== result.documentId || !String(inserted[0].storage_path).startsWith(`${ORGANIZATION}/${result.documentId}/`)) throw new Error("document ID or storage path scope is incorrect");
  if (inserted[0].checksum !== "9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a") throw new Error(`unexpected checksum ${String(inserted[0].checksum)}`);
  if (!files.has(String(inserted[0].storage_path))) throw new Error("copied document bytes are missing");
});

Deno.test("links a completed generated file from the creations bucket", async () => {
  const source = {
    id: SOURCE,
    organization_id: ORGANIZATION,
    created_by: USER,
    conversation_id: CONVERSATION,
    case_id: CASE,
    status: "completed",
    title: "Informe.pdf",
    mime_type: "application/pdf",
    byte_size: 4,
    storage_path: `${ORGANIZATION}/${SOURCE}/informe.pdf`,
    output_json: {},
  };
  const { store, inserted, files } = createStore(source, { files: { [String(source.storage_path)]: new Uint8Array([5, 6, 7, 8]) } });
  const result = await linkCaseDocument(input("creation"), store);
  if (result.originalName !== "Informe.pdf" || inserted[0]?.case_id !== CASE) throw new Error("generated file was not linked");
  if (!files.has(String(inserted[0].storage_path))) throw new Error("generated file was not copied");
});

Deno.test("materializes markdown-only creations as downloadable plain text", async () => {
  const source = {
    id: SOURCE,
    organization_id: ORGANIZATION,
    created_by: USER,
    conversation_id: CONVERSATION,
    case_id: CASE,
    status: "completed",
    title: "Informe ejecutivo",
    mime_type: "text/markdown",
    byte_size: null,
    storage_path: null,
    output_json: { kind: "markdown", markdown: "# Informe\n\nResultado" },
  };
  const { store, inserted, files } = createStore(source);
  const result = await linkCaseDocument(input("creation"), store);
  const row = inserted[0];
  if (result.originalName !== "Informe ejecutivo.txt" || row?.mime_type !== "text/plain") throw new Error("markdown creation metadata is incorrect");
  const content = new TextDecoder().decode(files.get(String(row.storage_path)));
  if (content !== "# Informe\n\nResultado") throw new Error("markdown output was not persisted");
});

Deno.test("rejects sources outside the organization or current conversation", async () => {
  for (const source of [
    attachment({ organization_id: "00000000-0000-4000-8000-000000000099" }),
    attachment({ uploaded_by: "00000000-0000-4000-8000-000000000099", conversation_id: "00000000-0000-4000-8000-000000000099" }),
  ]) {
    const { store } = createStore(source);
    try {
      await linkCaseDocument(input(), store);
      throw new Error("unauthorized source should fail");
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "DOCUMENT_SOURCE_NOT_FOUND") throw error;
    }
  }
});

Deno.test("rejects incomplete generated documents and expired or missing attachments", async () => {
  const invalidCreation = {
    id: SOURCE,
    organization_id: ORGANIZATION,
    created_by: USER,
    conversation_id: CONVERSATION,
    case_id: CASE,
    status: "running",
    title: "Informe",
    mime_type: "text/plain",
    byte_size: null,
    storage_path: null,
    output_json: {},
  };
  for (const [source, linkInput] of [
    [invalidCreation, input("creation")],
    [attachment({ expires_at: "2026-10-01T00:00:00.000Z" }), input()],
    [attachment(), input()],
  ] as Array<[Record<string, unknown>, LinkDocumentInput]>) {
    const { store } = createStore(source);
    try {
      await linkCaseDocument(linkInput, store);
      throw new Error("invalid source should fail");
    } catch (error) {
      if (!(error instanceof Error) || !error.message.startsWith("DOCUMENT_")) throw error;
    }
  }
});

Deno.test("repeated source requests reuse one case document", async () => {
  const source = attachment();
  const { store, inserted } = createStore(source, { files: { [String(source.storage_path)]: new Uint8Array([1, 2, 3, 4]) } });
  const first = await linkCaseDocument(input(), store);
  const second = await linkCaseDocument(input(), store);
  if (first.alreadyLinked || first.documentId !== second.documentId || !second.alreadyLinked) throw new Error("repeat did not resolve to the existing document");
  if (inserted.length !== 1) throw new Error("repeat inserted a duplicate document row");
});

Deno.test("cleans up its own upload when a concurrent link wins", async () => {
  const source = attachment();
  const id = await deriveCaseDocumentId("document_analysis", SOURCE, CASE);
  const { store, removed } = createStore(source, {
    files: { [String(source.storage_path)]: new Uint8Array([1, 2, 3, 4]) },
    insertError: new Error("UNIQUE_VIOLATION"),
    raceDocument: { id, case_id: CASE, storage_path: `${ORGANIZATION}/${id}/winner/document.pdf`, original_name: "contrato.pdf" },
  });
  const result = await linkCaseDocument(input(), store);
  if (!result.alreadyLinked || result.documentId !== id || removed.length !== 1) throw new Error("losing link attempt was not cleaned up");
});

Deno.test("returns a matching deterministic document without copying it again", async () => {
  const source = attachment();
  const id = await deriveCaseDocumentId("document_analysis", SOURCE, CASE);
  const result = await linkCaseDocument(input(), createStore(source, {
    existing: { id, case_id: CASE, storage_path: `${ORGANIZATION}/${id}/document`, original_name: "contrato.pdf" },
    files: { [String(source.storage_path)]: new Uint8Array([1, 2, 3, 4]) },
  }).store);
  if (!result.alreadyLinked || result.documentId !== id || result.originalName !== "contrato.pdf") throw new Error("existing document was not detected");
});

Deno.test("cleans up an uploaded object after document insertion fails", async () => {
  const source = attachment();
  const { store, removed } = createStore(source, {
    files: { [String(source.storage_path)]: new Uint8Array([1, 2, 3, 4]) },
    insertError: new Error("INSERT_FAILED"),
  });
  try {
    await linkCaseDocument(input(), store);
    throw new Error("insert failure should be returned");
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "INSERT_FAILED") throw error;
  }
  if (removed.length !== 1) throw new Error("uploaded object was not cleaned up");
});

Deno.test("preserves the insertion error when cleanup also fails", async () => {
  const source = attachment();
  const { store } = createStore(source, {
    files: { [String(source.storage_path)]: new Uint8Array([1, 2, 3, 4]) },
    insertError: new Error("INSERT_FAILED"),
    removeError: new Error("REMOVE_FAILED"),
  });
  try {
    await linkCaseDocument(input(), store);
    throw new Error("insert failure should be returned");
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "INSERT_FAILED") throw error;
  }
});

Deno.test("rejects a storage upload failure without inserting a document", async () => {
  const source = attachment();
  const { store, inserted } = createStore(source, {
    files: { [String(source.storage_path)]: new Uint8Array([1, 2, 3, 4]) },
    uploadError: new Error("UPLOAD_FAILED"),
  });
  try {
    await linkCaseDocument(input(), store);
    throw new Error("upload failure should be returned");
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "UPLOAD_FAILED") throw error;
  }
  if (inserted.length) throw new Error("document row was inserted after upload failure");
});
