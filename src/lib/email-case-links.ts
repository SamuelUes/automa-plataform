import { createClient } from "@/lib/supabase/client";

type EmailCaseLink = { email_id: string; case_id: string | null };

export async function setEmailCaseLinks(emailIds: string[], caseId: string | null) {
  const ids = [...new Set(emailIds)];
  if (!ids.length || ids.length > 50) throw new Error("Selecciona entre 1 y 50 correos.");
  const { data, error } = await (createClient() as any).rpc("set_email_case_links", {
    p_email_ids: ids,
    p_case_id: caseId,
  });
  if (error) throw error;
  const links = (data ?? []) as EmailCaseLink[];
  if (links.length !== ids.length) throw new Error("No se pudieron guardar todos los enlaces de correo.");
  return links;
}
