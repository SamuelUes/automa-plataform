"use client";

import { Loader2, ShieldCheck, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export type ComposerMenuRow = {
  key: string;
  icon: LucideIcon;
  iconClass?: string;
  title: ReactNode;
  subtitle?: string;
  trailing?: ReactNode;
};

export type ComposerMenuSection = {
  key: string;
  label: string;
  rows: ComposerMenuRow[];
};

export function ComposerMenu({ heading, footer, sections, activeIndex, loading, error, onSelect }: {
  heading: ReactNode;
  footer?: ReactNode;
  sections: ComposerMenuSection[];
  activeIndex: number;
  loading?: boolean;
  error?: boolean;
  onSelect: (flatIndex: number) => void;
}) {
  const total = sections.reduce((sum, section) => sum + section.rows.length, 0);
  const offsets = sections.map((section, index) => sections.slice(0, index).reduce((sum, item) => sum + item.rows.length, 0));
  return (
    <div className="absolute bottom-full left-0 z-50 mb-2 flex max-h-[min(430px,56vh)] w-[min(470px,96%)] flex-col overflow-hidden rounded-[14px] border bg-popover shadow-xl" role="listbox" aria-label="Sugerencias del composer">
      <div className="flex shrink-0 items-center gap-2 border-b px-3.5 py-2.5 text-[11px] text-muted-foreground">{heading}</div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5 scrollbar-thin">
        {loading ? (
          <p className="flex items-center gap-2 px-3 py-4 text-[11px] text-muted-foreground" role="status"><Loader2 className="h-3.5 w-3.5 animate-spin" />Buscando…</p>
        ) : null}
        {error ? (
          <p className="px-3 pb-1 pt-2 text-[10px] text-muted-foreground" role="status">No se pudo completar la búsqueda — mostrando elementos recientes.</p>
        ) : null}
        {!loading && total === 0 ? (
          <p className="px-3 py-6 text-center text-[11px] text-muted-foreground">Sin resultados.</p>
        ) : null}
        {sections.map((section, sectionIndex) => section.rows.length ? (
          <section key={section.key}>
            <p className="px-1.5 pb-1 pt-2 text-[9px] font-bold uppercase tracking-[.14em] text-muted-foreground">{section.label}</p>
            <div className="grid gap-0.5">
              {section.rows.map((row, rowIndex) => {
                const index = (offsets[sectionIndex] || 0) + rowIndex;
                const active = index === activeIndex;
                const Icon = row.icon;
                return (
                  <button
                    key={row.key}
                    id={`composer-opt-${index}`}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => onSelect(index)}
                    className={`flex min-w-0 items-center gap-2.5 rounded-[9px] px-2 py-[9px] text-left transition-colors ${active ? "bg-muted" : "hover:bg-muted/60"}`}
                  >
                    <span className={`flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[8px] ${row.iconClass || "bg-muted text-muted-foreground"}`}><Icon className="h-3.5 w-3.5" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11.5px] font-semibold">{row.title}</span>
                      {row.subtitle ? <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">{row.subtitle}</span> : null}
                    </span>
                    {row.trailing}
                  </button>
                );
              })}
            </div>
          </section>
        ) : null)}
      </div>
      <div className="flex shrink-0 items-center gap-3.5 border-t px-3.5 py-2 text-[9.5px] text-muted-foreground">
        {footer || <span className="flex items-center gap-1"><ShieldCheck className="h-3 w-3" />↑↓ Seleccionar · Enter Insertar · Esc Cerrar</span>}
      </div>
    </div>
  );
}
