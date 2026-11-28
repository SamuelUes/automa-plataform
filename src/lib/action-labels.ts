export const ACTION_LABELS: Record<string, string> = {
  approve_email: "Correo aprobado",
  reject_approval: "Aprobación rechazada",
  delegate_case: "Delegación del caso",
  send_email: "Correo enviado",
  create_email_draft: "Borrador de correo generado",
  create_case: "Caso creado",
  link_emails_to_case: "Correos vinculados al caso",
  create_artifact: "Documento generado",
  cancel_artifact: "Documento cancelado",
  discard_email_draft: "Borrador descartado",
  schedule_follow_up: "Seguimiento programado",
  resolve_case: "Resolución del caso",
  verify_case: "Verificación del caso",
  close_case: "Cierre del caso",
  analyze_case: "Análisis del caso",
  execute_workflow: "Ejecución de flujo",
};

export function humanize(value: string) {
  const text = value.replace(/[._:/-]+/g, " ").trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "Evento";
}
