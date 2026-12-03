"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { cn } from "@/lib/utils";
import { useAssistantNav, type ConversationSummary } from "@/components/providers/assistant-nav-context";
import { useCurrentUser } from "@/components/providers/current-user-context";
import { orgPath } from "@/lib/org-path";
import { CONTEXT_REF_ICONS } from "@/components/assistant/context-picker";
import { type ContextTargetKind } from "@/lib/context-targets";
import { canAccessPath } from "@/lib/permissions";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { ArrowUpRight, BriefcaseBusiness, CalendarDays, ChevronDown, FileCheck2, Inbox, Layers, LayoutDashboard, Plus, Search, Sparkles, UserRound, Workflow, X } from "lucide-react";

function conversationGroup(iso: string): "Hoy" | "Esta semana" | "Anteriores" {
  const date = new Date(iso);
  const now = new Date();
  const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((dayStart(now) - dayStart(date)) / 86400000);
  if (diff <= 0) return "Hoy";
  if (diff < 7) return "Esta semana";
  return "Anteriores";
}

function conversationTimeLabel(iso: string) {
  const date = new Date(iso);
  const now = new Date();
  const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((dayStart(now) - dayStart(date)) / 86400000);
  if (diff <= 0) return date.toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" });
  if (diff === 1) return "Ayer";
  if (diff < 7) return date.toLocaleDateString("es-MX", { weekday: "short" }).replace(".", "");
  return date.toLocaleDateString("es-MX", { day: "numeric", month: "short" });
}

function ConversationRow({ conversation, active, onOpen, onDelete, mobile }: { conversation: ConversationSummary; active: boolean; onOpen: (conversation: ConversationSummary) => void; onDelete: (conversation: ConversationSummary) => void; mobile?: boolean }) {
  return (
    <div className="group flex items-center gap-1">
      <button type="button" onClick={() => onOpen(conversation)} aria-current={active ? "page" : undefined} title={conversation.title || "Conversación sin título"} className={cn("flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 text-left transition-colors", mobile ? "min-h-11 hover:bg-muted" : "h-9 hover:bg-sidebar-accent/70", active && (mobile ? "bg-primary/10" : "bg-sidebar-accent"))}>
        <span className={cn("min-w-0 flex-1 truncate", mobile ? "text-[13px]" : "text-xs", active && "font-semibold")}>{conversation.title || "Conversación sin título"}</span>
        <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">{conversationTimeLabel(conversation.updated_at)}</span>
      </button>
      <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-muted-foreground/70 hover:text-destructive lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100" aria-label={`Borrar ${conversation.title || "conversación sin título"}`} onClick={() => onDelete(conversation)}>
        <X className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}

const moduleRail = [
  { href: "/dashboard", label: "Resumen", icon: LayoutDashboard },
  { href: "/cases", label: "Casos", icon: BriefcaseBusiness },
  { href: "/contacts", label: "Clientes", icon: UserRound },
  { href: "/emails", label: "Correos", icon: Inbox },
  { href: "/calendar", label: "Calendario", icon: CalendarDays },
  { href: "/operations", label: "Operaciones", icon: Layers },
  { href: "/automations", label: "Automatizaciones", icon: Workflow },
];

const quickAccess = [
  { kind: "case" as ContextTargetKind, label: "Casos", href: "/cases" },
  { kind: "approval" as ContextTargetKind, label: "Aprobaciones", href: "/approvals" },
  { kind: "follow_up" as ContextTargetKind, label: "Seguimientos", href: "/follow-ups" },
];

export function PulsoNav({ collapsed = false, mobile = false, onNavigate, role, badges, showLogo = true }: { collapsed?: boolean; mobile?: boolean; onNavigate?: () => void; role: string; badges?: { cases?: string; approvals?: string }; showLogo?: boolean }) {
  const nav = useAssistantNav();
  const currentUser = useCurrentUser();
  const orgSlug = currentUser?.organizationSlug;
  const modulePath = (href: string) => orgSlug ? orgPath(orgSlug, href) : href;
  const [search, setSearch] = useState("");
  const [quickAccessOpen, setQuickAccessOpen] = useState<ContextTargetKind | null>(null);
  const [navigationOpen, setNavigationOpen] = useState(false);

  const modules = moduleRail.filter((item) => canAccessPath(role, item.href));
  const visibleQuickAccess = quickAccess.filter((item) => canAccessPath(role, item.href));

  const groups = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const filtered = nav.conversations.filter((conversation) => (conversation.title || "Conversación sin título").toLocaleLowerCase().includes(query));
    return (["Hoy", "Esta semana", "Anteriores"] as const)
      .map((name) => ({ name, items: filtered.filter((conversation) => conversationGroup(conversation.updated_at) === name) }))
      .filter((group) => group.items.length > 0);
  }, [search, nav.conversations]);

  function openConversation(conversation: ConversationSummary) {
    nav.openConversation(conversation.id);
    onNavigate?.();
  }

  function attachTarget(target: Parameters<typeof nav.addContextTarget>[0]) {
    nav.addContextTarget(target);
    nav.requestComposerFocus();
    nav.setNotice(`"${target.title}" se usará como contexto del próximo mensaje.`);
    onNavigate?.();
  }

  const logoBlock = showLogo ? (
    <div className={cn("flex h-12 items-center px-2", collapsed ? "mb-4 justify-center" : "mb-3")}>
      {collapsed ? <Logo className="h-9 w-9" /> : <Image src="/manisa-logo.png" alt="MANISA" width={76} height={88} className="h-11 w-auto object-contain object-left" />}
    </div>
  ) : null;

  if (collapsed) {
    return (
      <>
        {logoBlock}
        <button type="button" title="Nueva conversación" aria-label="Nueva conversación" onClick={() => { nav.requestNewConversation(); onNavigate?.(); }} className="mb-4 flex h-10 w-10 items-center justify-center self-center rounded-[10px] bg-primary text-primary-foreground shadow-sm transition-colors hover:brightness-95">
          <Plus className="h-4 w-4" />
        </button>
        <div className="flex flex-col items-center gap-1">
          {modules.map(({ href, label, icon: Icon }) => {
            const badge = href === "/cases" ? badges?.cases : href === "/operations" ? badges?.approvals : undefined;
            return (
              <Link key={href} href={modulePath(href)} title={label} aria-label={label} onClick={onNavigate} className="relative flex h-10 w-10 items-center justify-center rounded-[10px] text-sidebar-foreground/60 transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-foreground">
                <Icon className="h-4 w-4" />
                {badge && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />}
              </Link>
            );
          })}
        </div>
      </>
    );
  }

  return (
    <div className={cn("flex flex-col", mobile ? "gap-1" : "min-h-0 flex-1")}
      style={mobile ? { "--sidebar-foreground": "var(--foreground)", "--sidebar-border": "var(--border)", "--sidebar-accent": "var(--muted)" } as React.CSSProperties : undefined}>
      {logoBlock}
      <button type="button" onClick={() => { nav.requestNewConversation(); onNavigate?.(); }} className={cn("flex items-center justify-center gap-2 rounded-[10px] bg-primary font-semibold text-primary-foreground shadow-sm transition-colors hover:brightness-95", mobile ? "mb-2 min-h-12 text-sm" : "mb-2.5 h-9 text-[11px]")}>
        <Plus className={mobile ? "h-4 w-4" : "h-3.5 w-3.5"} />
        Nueva conversación
      </button>
      <div className="relative">
        <Search className={cn("pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground", mobile ? "h-4 w-4" : "h-3.5 w-3.5")} />
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar conversación..." aria-label="Buscar conversación" className={cn("w-full rounded-[9px] border bg-sidebar-foreground/[0.04] pl-9 pr-3 text-sidebar-foreground outline-none placeholder:text-sidebar-foreground/40 focus:ring-2 focus:ring-ring", mobile ? "h-11 text-base" : "h-[35px] text-[11px]")} />
      </div>

      <div className="mt-4 flex items-center justify-between px-1">
        <span className="text-[14px] font-bold text-sidebar-foreground/70">Conversaciones</span>
      </div>
      <div className={cn("mt-2 flex flex-col gap-3 overflow-y-auto scrollbar-thin", mobile ? "max-h-[45dvh]" : "min-h-0 flex-1")}>
        {groups.length ? groups.map((group) => (
          <section key={group.name}>
            <p className={cn("mb-1 px-1 uppercase text-muted-foreground", mobile ? "text-[12px] tracking-[.15em]" : "text-[11px] font-bold tracking-[.13em]")}>{group.name}</p>
            <div className="space-y-0.5">
              {group.items.map((conversation) => (
                <ConversationRow key={conversation.id} conversation={conversation} active={conversation.id === nav.activeConversationId} mobile={mobile} onOpen={openConversation} onDelete={(target) => void nav.deleteConversation(target)} />
              ))}
            </div>
          </section>
        )) : <p className="rounded-lg border border-dashed border-sidebar-border p-3 text-[11px] text-sidebar-foreground/50">{search ? "No hay conversaciones que coincidan." : "Tus conversaciones aparecerán aquí."}</p>}
      </div>

      <div className="mt-3 border-t border-sidebar-border pt-1">
        <button type="button" aria-expanded={navigationOpen} onClick={() => setNavigationOpen(!navigationOpen)} className={cn("flex w-full items-center justify-between rounded-lg px-1 py-2.5 text-left text-xs font-semibold text-sidebar-foreground/75 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground", mobile && "min-h-11")}>
          Explorar plataforma
          <ChevronDown className={cn("h-4 w-4 transition-transform", navigationOpen && "rotate-180")} />
        </button>
        {navigationOpen && <div className={cn("overflow-y-auto", mobile ? "max-h-[40dvh]" : "max-h-[30dvh]")}>
        <p className={cn("mb-1 mt-2 px-1 uppercase text-muted-foreground", mobile ? "text-[10px] tracking-[.15em]" : "text-[9px] font-bold tracking-[.13em]")}>Accesos rápidos</p>
        <div>
          {visibleQuickAccess.map(({ kind, label, href }) => {
            const Icon = CONTEXT_REF_ICONS[kind] || FileCheck2;
            const items = nav.contextGroups?.[kind] || [];
            const open = quickAccessOpen === kind;
            return (
              <div key={kind} className="border-b border-sidebar-border/60 last:border-0">
                <div className="flex items-center gap-0.5">
                  <button type="button" className={cn("flex min-w-0 flex-1 items-center gap-2 rounded-md py-[11px] pr-1 text-left transition-colors", mobile && "min-h-12")} aria-expanded={open} onClick={() => { setQuickAccessOpen(open ? null : kind); if (!nav.contextGroups) void nav.loadTargets(nav.activeConversationId); }}>
                    <Icon className="h-3.5 w-3.5 shrink-0 text-sidebar-foreground/60" />
                    <span className={cn("truncate font-semibold", mobile ? "text-[13px]" : "text-[11px]")}>{label}</span>
                    <span className="ml-auto flex shrink-0 items-center gap-1.5 text-[10px] tabular-nums text-sidebar-foreground/50">
                      {items.length > 0 && items.length}
                      <ChevronDown className={`h-3 w-3 transition-transform ${open ? "rotate-180" : ""}`} />
                    </span>
                  </button>
                  <Link href={modulePath(href)} aria-label={`Abrir ${label}`} onClick={onNavigate} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-sidebar-foreground/50 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"><ArrowUpRight className="h-3 w-3" /></Link>
                </div>
                {open && <div className="pb-1.5 pl-5">
                  {nav.contextLoading && !nav.contextGroups ? <p className="px-1.5 py-2 text-[10px] text-sidebar-foreground/50">Cargando…</p> :
                    items.length ? items.slice(0, 5).map((target) => (
                      <button key={target.id} type="button" title="Adjuntar como contexto del próximo mensaje" className="group flex w-full min-w-0 items-center gap-2 rounded-[7px] px-1.5 py-[7px] text-left transition-colors hover:bg-sidebar-accent/70" onClick={() => attachTarget(target)}>
                        <span className="min-w-0 flex-1">
                          <span className={cn("block truncate font-medium", mobile ? "text-[12px]" : "text-[11px]")}>{target.title}</span>
                          {target.detail ? <span className="block truncate text-[10px] text-sidebar-foreground/50">{target.detail}</span> : null}
                        </span>
                        <Plus className="h-3 w-3 shrink-0 text-sidebar-foreground/50 opacity-0 transition-opacity group-hover:opacity-100" />
                      </button>
                    )) : <p className="px-1.5 py-2 text-[10px] text-sidebar-foreground/50">Nada pendiente ahora mismo.</p>}
                </div>}
              </div>
            );
          })}
          {canAccessPath(role, "/automations") && (
            <Link href={modulePath("/automations")} onClick={onNavigate} className={cn("flex items-center gap-2 py-[11px] font-semibold text-sidebar-foreground/70 transition-colors hover:text-sidebar-foreground", mobile ? "min-h-12 text-[13px]" : "text-[11px]")}>
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              Automatizaciones
              <ArrowUpRight className="ml-auto h-3 w-3 shrink-0" />
            </Link>
          )}
        </div>
      <div className={cn("border-t border-sidebar-border pt-2", mobile ? "mt-3" : "mt-2")}>
        <p className={cn("mb-1.5 px-1 uppercase text-muted-foreground", mobile ? "text-[10px] tracking-[.15em]" : "text-[9px] font-bold tracking-[.13em]")}>Módulos</p>
        <div className="grid grid-cols-2 gap-1.5">
          {modules.map(({ href, label, icon: Icon }) => {
            const badge = href === "/cases" ? badges?.cases : href === "/operations" ? badges?.approvals : undefined;
            return (
              <Link key={href} href={modulePath(href)} title={label} aria-label={label} onClick={onNavigate} className={cn(
                "flex items-center gap-2 rounded-[9px] border transition-colors",
                mobile
                  ? "border-border bg-muted/45 text-foreground/75 hover:bg-muted hover:text-foreground"
                  : "border-sidebar-border/70 bg-sidebar-foreground/[0.03] text-sidebar-foreground/60 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground",
                mobile ? "min-h-11 px-3" : "h-9 px-2.5"
              )}>
                <Icon className={cn("shrink-0", mobile ? "h-4 w-4" : "h-3.5 w-3.5")} />
                <span className={cn("min-w-0 flex-1 truncate font-medium", mobile ? "text-[12px]" : "text-[10px]")}>{label}</span>
                {badge && <span className={cn("flex shrink-0 items-center justify-center rounded-full bg-primary font-mono font-bold text-primary-foreground", mobile ? "h-4.5 min-w-4.5 px-1 text-[10px]" : "h-4 min-w-4 px-1 text-[9px]")} aria-hidden="true">{badge}</span>}
              </Link>
            );
          })}
        </div>
      </div>
        </div>}
      </div>
    </div>
  );
}
