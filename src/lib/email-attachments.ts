import { createClient } from "@/lib/supabase/client";

export const MAX_EMAIL_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const EMAIL_ATTACHMENT_TYPES = [
  "application/pdf", "text/plain", "text/csv", "image/png", "image/jpeg", "image/webp",
  "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
] as const;

export type EmailAttachmentReference = { path: string; name: string; contentType: string };

export function validateEmailFiles(files: File[]): string | null {
  if (files.length > 20) return "Puedes adjuntar hasta 20 archivos.";
  if (files.some((file) => file.size === 0 || !EMAIL_ATTACHMENT_TYPES.includes(file.type as typeof EMAIL_ATTACHMENT_TYPES[number]))) {
    return "Usa archivos PDF, imágenes PNG, JPG o WebP, documentos de Word o Excel, texto o CSV no vacíos.";
  }
  if (files.reduce((sum, file) => sum + file.size, 0) > MAX_EMAIL_ATTACHMENT_BYTES) {
    return "Los adjuntos no pueden superar 10 MB en total.";
  }
  return null;
}

export async function stageEmailAttachments(files: File[]): Promise<EmailAttachmentReference[]> {
  if (!files.length) return [];
  const error = validateEmailFiles(files);
  if (error) throw new Error(error);
  const client = createClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) throw new Error("Inicia sesión para adjuntar archivos.");
  const { data, error: profileError } = await client.from("users").select("organization_id").eq("id", user.id).single();
  const profile = data as { organization_id: string } | null;
  if (profileError || !profile?.organization_id) throw new Error("No se pudo identificar tu organización.");
  const uploaded: EmailAttachmentReference[] = [];
  const batch = crypto.randomUUID();
  try {
    for (const file of files) {
      const path = `${profile.organization_id}/${user.id}/${batch}/${crypto.randomUUID()}`;
      const { error: uploadError } = await client.storage.from("email-send-attachments").upload(path, file, {
        contentType: file.type,
        upsert: false,
      });
      if (uploadError) throw new Error("No se pudo subir un adjunto. Inténtalo de nuevo.");
      uploaded.push({ path, name: file.name, contentType: file.type });
    }
    return uploaded;
  } catch (uploadError) {
    if (uploaded.length) await client.storage.from("email-send-attachments").remove(uploaded.map((item) => item.path));
    throw uploadError;
  }
}
