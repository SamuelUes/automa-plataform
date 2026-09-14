import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import { jsPDF } from "jspdf";
import * as XLSX from "xlsx";
import { createClient } from "@/lib/supabase/client";

function safeFilename(value: string, extension: string) {
  const base = value.trim().replace(/[^a-z0-9áéíóúñü_-]+/gi, "-").replace(/^-+|-+$/g, "") || "documento";
  return `${base}.${extension}`;
}

function markdownLines(markdown: string) {
  return markdown.split(/\r?\n/).map((line) => line.trimEnd());
}

export async function downloadMarkdownAsDocx(markdown: string, title: string) {
  const children = markdownLines(markdown).map((line) => {
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = Math.min(heading[1].length, 3);
      return new Paragraph({ text: heading[2], heading: level === 1 ? HeadingLevel.HEADING_1 : level === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3 });
    }
    if (/^\s*[-*+]\s+/.test(line)) return new Paragraph({ text: line.replace(/^\s*[-*+]\s+/, ""), bullet: { level: 0 } });
    if (/^\s*\d+\.\s+/.test(line)) return new Paragraph({ text: line.replace(/^\s*\d+\.\s+/, ""), numbering: { reference: "ordered-list", level: 0 } });
    if (line.startsWith("> ")) return new Paragraph({ children: [new TextRun({ text: line.slice(2), italics: true })] });
    return new Paragraph({ text: line.replace(/[`*_]/g, "") });
  });
  const blob = await Packer.toBlob(new Document({ sections: [{ properties: {}, children }] }));
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = safeFilename(title, "docx");
  anchor.click();
  URL.revokeObjectURL(url);
}

export function downloadMarkdownAsPdf(markdown: string, title: string) {
  const pdf = new jsPDF({ unit: "pt", format: "a4" });
  const margin = 48;
  const width = pdf.internal.pageSize.getWidth() - margin * 2;
  let y = 56;
  for (const line of markdownLines(markdown)) {
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    const fontSize = heading ? Math.max(12, 20 - heading[1].length * 2) : 10;
    const text = heading ? heading[2] : line.replace(/^\s*[-*+]\s+/, "• ").replace(/[`*_]/g, "");
    pdf.setFont("helvetica", heading ? "bold" : "normal");
    pdf.setFontSize(fontSize);
    const lines = pdf.splitTextToSize(text || " ", width) as string[];
    for (const wrapped of lines) {
      if (y > pdf.internal.pageSize.getHeight() - margin) { pdf.addPage(); y = margin; }
      pdf.text(wrapped, margin, y);
      y += heading ? 22 : 15;
    }
    y += heading ? 6 : 2;
  }
  pdf.save(safeFilename(title, "pdf"));
}

export function downloadSpreadsheetAsXlsx(sheets: Array<{ name: string; rows?: Array<Record<string, unknown>> }>, title: string) {
  const workbook = XLSX.utils.book_new();
  for (const sheet of sheets.length ? sheets : [{ name: "Sheet1", rows: [] }]) {
    const worksheet = XLSX.utils.json_to_sheet(sheet.rows || []);
    XLSX.utils.book_append_sheet(workbook, worksheet, (sheet.name || "Sheet1").slice(0, 31));
  }
  const bytes = XLSX.write(workbook, { bookType: "xlsx", type: "array" });
  const blob = new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = safeFilename(title, "xlsx");
  anchor.click();
  URL.revokeObjectURL(url);
}

export async function downloadCreationFile(storagePath: string, title: string, extension: string) {
  const { data, error } = await createClient().storage.from("creations").createSignedUrl(storagePath, 60);
  if (error || !data?.signedUrl) throw error || new Error("SIGNED_URL_NOT_CREATED");
  const response = await fetch(data.signedUrl);
  if (!response.ok) throw new Error(`DOWNLOAD_HTTP_${response.status}`);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = safeFilename(title, extension);
  anchor.click();
  URL.revokeObjectURL(url);
}
