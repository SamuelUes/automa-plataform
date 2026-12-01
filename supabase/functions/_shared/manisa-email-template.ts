export const MANISA_EMAIL_TEMPLATE = "manisa_v1";
export const MANISA_LOGO_CONTENT_ID = "manisa-logo@pulso";

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function renderManisaEmail(body: string, format: "text" | "html", logoUrl: string): string {
  const content = format === "html" ? body : escapeHtml(body).replace(/\r\n|\r|\n/g, "<br>");
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0;background-color:#f3f0eb;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color:#f3f0eb;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:600px;background-color:#ffffff;border-top:4px solid #d86600;">
<tr><td style="padding:28px 32px 20px;font-family:Arial,sans-serif;font-size:12px;color:#77716b;">
<img src="${escapeHtml(logoUrl)}" alt="Manisa" width="68" style="display:block;width:68px;height:auto;border:0;margin-bottom:12px;">Correspondencia para el cliente
</td></tr>
<tr><td style="padding:12px 32px 32px;font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#25221f;overflow-wrap:anywhere;${format === "text" ? "white-space:pre-wrap;" : ""}">${content}</td></tr>
<tr><td style="padding:18px 32px;border-top:1px solid #e9e4de;font-family:Arial,sans-serif;font-size:12px;color:#77716b;">Manisa &middot; Atenci&oacute;n al cliente</td></tr>
</table></td></tr></table></body></html>`;
}
