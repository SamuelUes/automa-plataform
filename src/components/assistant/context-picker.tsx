"use client";

import Link from "next/link";
import { Briefcase, Building2, CalendarDays, Check, Clock3, FileCheck2, FileText, Loader2, Mail, MessagesSquare, Plus, Search, ShieldCheck, UserRound, Users, X, type LucideIcon } from "lucide-react";
import type { AssistantContextRef } from "@/lib/assistant-demo-data";
import { useState } from "react";
import { CONTEXT_TARGET_LABELS, contextTargetKey, type ContextTarget, type ContextTargetGroups, type ContextTargetKind } from "@/lib/context-targets";

const KIND_ORDER: ContextTargetKind[] = ["case", "event", "follow_up", "approval", "conversation", "contact", "user", "department", "email", "document"];

export const CONTEXT_REF_ICONS: Record<string, LucideIcon> = {
  case: Briefcase,
  follow_up: Clock3,
  approval: FileCheck2,
  conversation: MessagesSquare,
  chat: MessagesSquare,
  contact: UserRound,
  user: Users,
  department: Building2,
  email: Mail,
  document: FileText,
  document_analysis: FileText,
  event: CalendarDays,
  calendar_event: CalendarDays,
};

const EXTRA_REF_LABELS: Record<string, string> = {
  chat: "Chat",
  contact: "Contacto",
  email: "Correo",
  document: "Documento",
  document_analysis: "Análisis de documento",
  calendar_event: "Evento",
};

export function contextRefLabel(type: string) {
  const label = CONTEXT_TARGET_LABELS[type as ContextTargetKind] || EXTRA_REF_LABELS[type] || type.replace(/_/g, " ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** Chip shown above the composer for each item attached as context. */
export function ContextRefChip({ target, onRemove }: { target: ContextTarget; onRemove?: () => void }) {
  const Icon = CONTEXT_REF_ICONS[target.kind] || Briefcase;
  return (
    <span className="group inline-flex h-8 max-w-[220px] min-w-0 shrink-0 items-center gap-1.5 rounded-[9px] border border-primary/30 bg-primary/[0.06] pl-1.5 pr-1 text-[11px] font-semibold">
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"><Icon className="h-3 w-3" /></span>
      <span className="truncate">{target.title}</span>
      {onRemove ? <button type="button" aria-label={`Quitar contexto ${target.title}`} className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-destructive" onClick={onRemove}><X className="h-3 w-3" /></button> : null}
    </span>
  );
}

/** Card rendered inside messages for references emitted by the assistant or attached to a user turn. */
export function ContextRefCard({ contextRef, onUseAsContext, onOpen, tone = "default" }: { contextRef: AssistantContextRef; onUseAsContext?: (contextRef: AssistantContextRef) => void; onOpen?: (contextRef: AssistantContextRef) => void; tone?: "default" | "onAccent" }) {
  const Icon = CONTEXT_REF_ICONS[contextRef.type] || Briefcase;
  const label = contextRefLabel(contextRef.type);
  const onAccent = tone === "onAccent";
  const opensInViewer = onOpen && ["document", "document_analysis"].includes(contextRef.type);
  return (
    <div className={`flex min-w-0 items-center gap-[9px] rounded-[11px] border px-[9px] py-2 text-xs ${onAccent ? "border-primary-foreground/25 bg-primary-foreground/10 text-primary-foreground" : "border-border/60 bg-background"}`}>
      <span className={`flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-lg ${onAccent ? "bg-primary-foreground/15 text-primary-foreground" : "bg-primary/10 text-primary"}`}><Icon className="h-3.5 w-3.5" /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-semibold">{contextRef.label || label}</span>
        <span className={`block truncate text-[10px] ${onAccent ? "text-primary-foreground/70" : "text-muted-foreground"}`}>{contextRef.detail || label}</span>
      </span>
      {onAccent ? (opensInViewer
        ? <button type="button" className="h-8 shrink-0 rounded-lg border border-primary-foreground/30 px-2.5 text-[11px] font-semibold text-primary-foreground transition-colors hover:bg-primary-foreground/15" onClick={() => onOpen!(contextRef)}>Abrir</button>
        : <span className="shrink-0 rounded-lg border border-primary-foreground/30 px-2.5 py-1 text-[11px] font-semibold">Adjunto</span>
      ) : (
        <span className="flex shrink-0 items-center gap-1">
          {opensInViewer ? <button type="button" className="h-8 rounded-lg border border-border px-2.5 text-[11px] font-semibold transition-colors hover:bg-muted" onClick={() => onOpen!(contextRef)}>Abrir</button>
            : contextRef.href ? <Link href={contextRef.href} className="inline-flex h-8 items-center rounded-lg border border-border px-2.5 text-[11px] font-semibold transition-colors hover:bg-muted">Abrir</Link> : null}
          {onUseAsContext ? <button type="button" aria-label={`Usar ${contextRef.label || label} como contexto`} title="Usar como contexto" className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground" onClick={() => onUseAsContext(contextRef)}><Plus className="h-4 w-4" /></button> : null}
        </span>
      )}
    </div>
  );
}

/** Grouped picker listing selectable cases, follow-ups, approvals and chats. */
export function ContextPickerPanel({ groups, loading, selectedKeys, onSelect, compact = false }: {
  groups: ContextTargetGroups | null;
  loading?: boolean;
  selectedKeys?: Set<string>;
  onSelect: (target: ContextTarget) => void;
  compact?: boolean;
}) {
  const [search, setSearch] = useState("");
  if (loading && !groups) {
    return <div className="flex items-center justify-center gap-2 p-6 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />Cargando contexto…</div>;
  }
  const hasItems = groups && KIND_ORDER.some((kind) => groups[kind].length > 0);
  if (!hasItems) {
    return <p className="p-4 text-xs text-muted-foreground">No hay casos, eventos, seguimientos, aprobaciones, chats, contactos, usuarios, departamentos, correos ni documentos disponibles.</p>;
  }
  return (
    <div className={`flex min-h-0 flex-col ${compact ? "max-h-[55vh]" : "max-h-[62dvh]"}`}>
      <div className={`mb-2.5 flex shrink-0 items-center gap-2 border px-3 ${compact ? "h-[35px] rounded-[9px] border-border bg-card" : "h-[40px] rounded-[10px] border-border bg-card"}`}>
        <Search className={`shrink-0 text-muted-foreground ${compact ? "h-3.5 w-3.5" : "h-4 w-4"}`} />
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar caso, evento, seguimiento…" aria-label="Buscar contexto" className={`min-w-0 flex-1 border-0 bg-transparent outline-none placeholder:text-muted-foreground ${compact ? "text-[11px]" : "text-xs"}`} />
      </div>
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto scrollbar-thin">
      {KIND_ORDER.map((kind) => {
        const items = (groups?.[kind] || []).filter((target) => `${target.title} ${target.detail || ""}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
        if (!items.length) return null;
        const Icon = CONTEXT_REF_ICONS[kind] || Briefcase;
        return (
          <section key={kind}>
            <p className={`px-1 font-bold uppercase tracking-[.14em] text-muted-foreground ${compact ? "pb-1 pt-2 text-[9px]" : "pb-1 pt-2.5 text-[9px]"}`}>{contextRefLabel(kind)}s</p>
            <div className="grid gap-0.5">
              {items.map((target) => {
                const selected = selectedKeys?.has(contextTargetKey(target));
                return (
                  <button key={target.id} type="button" disabled={selected} onClick={() => onSelect(target)} className={`flex min-w-0 items-center text-left transition-colors hover:bg-muted/60 disabled:opacity-60 ${compact ? "gap-2.5 rounded-[9px] px-2 py-[9px]" : "gap-2.5 rounded-[10px] px-2 py-2"}`}>
                    <span className={`flex shrink-0 items-center justify-center ${compact ? "h-[30px] w-[30px] rounded-[8px]" : "h-9 w-9 rounded-[9px]"} ${selected ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}><Icon className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} /></span>
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate font-semibold ${compact ? "text-[11px]" : "text-xs"}`}>{target.title}</span>
                      {target.detail ? <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">{target.detail}</span> : null}
                    </span>
                    {selected ? <Check className={`shrink-0 text-success ${compact ? "h-3.5 w-3.5" : "h-4 w-4"}`} /> : <Plus className={`shrink-0 text-muted-foreground ${compact ? "h-3.5 w-3.5" : "h-4 w-4"}`} />}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
      </div>
      <p className={`mt-2 flex shrink-0 items-center gap-1.5 border-t text-muted-foreground ${compact ? "pt-2 text-[9.5px]" : "pt-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-[10.5px]"}`}>
        <ShieldCheck className="h-3 w-3 shrink-0" />
        Pulso usará lo que adjuntes para responder con datos reales
      </p>
    </div>
  );
}
