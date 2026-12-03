"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { cn, getInitials } from "@/lib/utils";
import { NotificationBell } from "@/components/layout/notification-bell";
import { GlobalSearch } from "@/components/layout/global-search";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { CurrentUserProvider, useCurrentUser, type CurrentUserValue } from "@/components/providers/current-user-context";
import { AssistantNavProvider } from "@/components/providers/assistant-nav-context";
import { PulsoNav } from "@/components/assistant/pulso-nav";
import { Logo } from "@/components/brand/logo";
import { canAccessPath, roleLabel } from "@/lib/permissions";
import { logicalPathFromOrgPathname, orgPath } from "@/lib/org-path";
import { OrganizationSwitcher } from "@/components/layout/organization-switcher";
import type { OrganizationMembershipSummary } from "@/lib/organization-context";
import { BellRing, Bot, BriefcaseBusiness, CalendarDays, ChevronRight, CircleHelp, Inbox, Layers, LayoutDashboard, LogOut, Mail, Menu, Moon, PanelLeft, Phone, Settings, Sun, UserRound, Workflow } from "lucide-react";
import { useTheme } from "next-themes";

const mainNav = [
  { href: "/dashboard", label: "Resumen", icon: LayoutDashboard },
  { href: "/cases", label: "Casos", icon: BriefcaseBusiness },
  { href: "/contacts", label: "Clientes", icon: UserRound },
  { href: "/emails", label: "Correos", icon: Inbox },
  { href: "/calendar", label: "Calendario", icon: CalendarDays },
];
const operationsNav = [
  { href: "/operations", label: "Operaciones", icon: Layers },
  { href: "/automations", label: "Automatizaciones", icon: Workflow },
];
const systemNav = [
  { href: "/notification-center", label: "Notificaciones", icon: BellRing },
  { href: "/activity", label: "Actividad", icon: PanelLeft },
  { href: "/settings", label: "Configuración", icon: Settings }
];
const MobileNavigationContext = createContext<() => void>(() => {});
export function useMobileNavigation() {
  return useContext(MobileNavigationContext);
}
const sectionLabels: Record<string, string> = {
  dashboard: "Resumen",
  cases: "Casos",
  contacts: "Clientes",
  emails: "Correos",
  calendar: "Calendario",
  operations: "Operaciones",
  assistant: "Pulso",
  automations: "Automatizaciones",
  "notification-center": "Notificaciones",
  activity: "Actividad",
  settings: "Configuración",
};

function NavContent({ collapsed, onNavigate, badges, role, showLogo = true, mobile = false }: { collapsed: boolean; onNavigate?: () => void; badges?: { cases?: string; approvals?: string }; role: string; showLogo?: boolean; mobile?: boolean }) {
  const pathname = usePathname();
  const currentUser = useCurrentUser();
  const orgSlug = currentUser?.organizationSlug;
  const logicalPathname = logicalPathFromOrgPathname(pathname);
  const navGroup = (items: typeof mainNav, title: string) => {
    const visible = items.filter((item) => canAccessPath(role, item.href));
    if (!visible.length) return null;

  return <div className="mb-6">
    <p className={cn("mb-2 px-3 font-mono text-[10px] uppercase tracking-[.16em]", mobile ? "text-muted-foreground" : "text-sidebar-foreground/45", collapsed && "sr-only")}>{title}</p>
    {visible.map(({ href, label, icon: Icon }) => {
      const badge = badges && href === "/cases" ? badges.cases : badges && href === "/operations" ? badges.approvals : undefined;
      const active = logicalPathname === href || logicalPathname.startsWith(href + "/");
      const targetHref = orgSlug ? orgPath(orgSlug, href) : href;

      return (
        <Link key={href} href={targetHref} onClick={onNavigate} title={collapsed ? label : undefined} aria-current={active ? "page" : undefined} className={cn("group flex items-center gap-3 rounded-md px-3 text-[13px] transition-colors", mobile ? "min-h-12" : "h-10", mobile ? (active ? "bg-primary/10 font-semibold text-primary" : "text-foreground hover:bg-muted") : (active ? "bg-sidebar-accent font-medium text-sidebar-foreground shadow-[inset_3px_0_0_0_var(--primary)]" : "text-sidebar-foreground/65 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"), collapsed && "justify-center px-0")}>
          <Icon className={cn("h-4 w-4 shrink-0", active ? "text-primary" : mobile ? "text-muted-foreground" : "text-sidebar-foreground/55")} />
          {!collapsed && <span className="flex min-w-0 flex-1 items-center justify-between gap-2 truncate">
            <span className="truncate">{label}</span>
            {badge && <span className={cn("flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 font-mono text-[10px]", mobile ? "bg-muted text-muted-foreground" : "bg-sidebar-foreground/10 text-sidebar-foreground/70")}>{badge}</span>}
          </span>}
        </Link>
      );
    })}
  </div>;
  };

  return <>
  {showLogo && <div className={cn("flex items-center h-12 mb-8 px-2", collapsed ? "justify-center" : "")}>
    {collapsed ? (
      <Logo className="h-9 w-9" />
    ) : (
      <Image src="/manisa-logo.png" alt="MANISA" width={76} height={88} className="h-11 w-auto object-contain object-left" />
    )}
  </div>}
  {canAccessPath(role, "/assistant") && <div className={cn("mb-4", collapsed && "mb-6")}>
    <Link href={orgSlug ? orgPath(orgSlug, "/assistant") : "/assistant"} onClick={onNavigate} title={collapsed ? "Pulso" : undefined} className={cn("group flex items-center gap-3 rounded-md text-[13px] font-semibold transition-colors", mobile ? "min-h-12 px-3" : "h-10 px-3", "bg-primary/10 hover:bg-primary/15", mobile ? "text-foreground" : "text-sidebar-foreground", collapsed && "justify-center px-0")}>
      <Bot className="h-4 w-4 shrink-0 text-primary" />
      {!collapsed && <span className="flex min-w-0 flex-1 items-center justify-between gap-2 truncate">
        <span className="truncate">Pulso</span>
        <span className={cn("font-mono text-[9px] uppercase tracking-[.14em]", mobile ? "text-muted-foreground" : "text-sidebar-foreground/45")}>inicio</span>
      </span>}
    </Link>
  </div>}
  {navGroup(mainNav, "Centro de control")}
  {navGroup(operationsNav, "Operaciones")}
  {navGroup(systemNav, "Sistema")}
  </>;
}

function Sidebar({
  collapsed,
  setCollapsed,
  currentUser,
  badges,
  pulsoMode,
  organizations,
}: {
  collapsed: boolean;
  setCollapsed: (value: boolean) => void;
  currentUser: CurrentUserValue;
  badges?: { cases?: string; approvals?: string };
  pulsoMode: boolean;
  organizations: OrganizationMembershipSummary[];
}) {
  const router = useRouter();
  async function signOut() { 
    await createClient().auth.signOut(); 
    router.push("/login"); 
    router.refresh(); 
  }
    
  return (
  <aside className={cn("sticky top-0 hidden h-dvh shrink-0 flex-col overflow-y-auto border-r border-sidebar-border bg-sidebar text-sidebar-foreground p-3 transition-[width] duration-200 lg:flex", collapsed ? "w-18" : "w-61")}>
    <div className={cn("mb-3 flex shrink-0 items-center", collapsed ? "flex-col gap-2" : "h-12 justify-between px-1")}>
      {collapsed ? <Logo className="h-9 w-9" /> : <Image src="/manisa-logo.png" alt="MANISA" width={76} height={88} className="h-11 w-auto object-contain object-left" />}
      <button type="button" aria-label={collapsed ? "Expandir menú lateral" : "Minimizar menú lateral"} title={collapsed ? "Expandir menú lateral" : "Minimizar menú lateral"} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sidebar-foreground/65 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <PanelLeft className="h-4 w-4" />
      </button>
    </div>
    {pulsoMode
      ? <PulsoNav collapsed={collapsed} badges={badges} role={currentUser.role} showLogo={false} />
      : <NavContent collapsed={collapsed} badges={badges} role={currentUser.role} showLogo={false} />}
    <div className="mt-auto">
      <div className={cn("border-t border-sidebar-border pt-3", collapsed && "flex flex-col items-center")}>
        <OrganizationSwitcher
          activeSlug={currentUser.organizationSlug}
          activeName={currentUser.organizationName}
          organizations={organizations}
          collapsed={collapsed}
        />
        <button className={cn("w-full flex items-center gap-3 rounded-md px-2 py-2.5 text-left hover:bg-sidebar-accent transition-colors", collapsed && "justify-center")}>
          <Avatar className="h-8 w-8">
            {currentUser.avatarUrl && <AvatarImage src={currentUser.avatarUrl} alt={currentUser.fullName} />}
            <AvatarFallback className="bg-primary/20 text-primary text-xs font-semibold">{getInitials(currentUser.fullName)}</AvatarFallback>
          </Avatar>
          {!collapsed && <div className="min-w-0"><div className="text-xs font-medium truncate">{currentUser.fullName}</div><div className="text-[11px] text-sidebar-foreground/55 truncate">{roleLabel(currentUser.role)}</div></div>}
        </button>
        {!collapsed && !pulsoMode && <div className="flex items-center gap-2 px-3 mt-3 text-[11px] text-sidebar-foreground/55">
          <span className="h-1.5 w-1.5 rounded-full bg-success" /> Conectado <span className="ml-auto font-mono text-[10px]">v0.1</span>
        </div>}
        <button onClick={signOut} title="Cerrar sesión" className={cn("mt-2 flex items-center gap-2 text-xs text-sidebar-foreground/55 hover:text-sidebar-foreground px-2 py-2", collapsed && "justify-center")}>
          <LogOut className="h-4 w-4" />
          {!collapsed && "Cerrar sesión"}
        </button>
      </div>
    </div>
  </aside>
  );
}

export function AppShell({
  children,
  currentUser,
  organizations,
  navBadges,
}: {
  children: React.ReactNode;
  currentUser: CurrentUserValue;
  organizations: OrganizationMembershipSummary[];
  navBadges?: { cases?: string; approvals?: string };
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [activePopover, setActivePopover] = useState<"search" | "notifications" | null>(null);
  const pathname = usePathname();
  const router = useRouter();
  const currentSection = pathname.split("/").filter(Boolean)[1] || "dashboard";
  const isAssistant = currentSection === "assistant";
  const currentSectionLabel = sectionLabels[currentSection] ?? currentSection;
  const { theme, setTheme } = useTheme();
  const handleSearchOpenChange = useCallback((open: boolean) => {
    setActivePopover((current) => open ? "search" : current === "search" ? null : current);
  }, []);
  const handleNotificationsOpenChange = useCallback((open: boolean) => {
    setActivePopover((current) => open ? "notifications" : current === "notifications" ? null : current);
  }, []);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    document.cookie = `last_org_id=${currentUser.organizationId}; path=/; max-age=${60 * 60 * 24 * 180}; samesite=lax`;
  }, [currentUser.organizationId]);

  return (
  <CurrentUserProvider value={currentUser}>
  <AssistantNavProvider>
  <MobileNavigationContext.Provider value={() => setMobileOpen(true)}>
  <div className={cn("flex min-h-dvh min-w-0 bg-background", isAssistant && "h-dvh min-h-0 overflow-hidden")}>
    <div className="relative">
      <Sidebar
        collapsed={collapsed}
        setCollapsed={setCollapsed}
        currentUser={currentUser}
        badges={navBadges}
        pulsoMode={isAssistant}
        organizations={organizations}
      />
    </div>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <div className={cn("flex min-w-0 flex-1 flex-col", isAssistant && "h-full min-h-0 overflow-hidden")}>
          <header className={cn("sticky top-0 z-20 flex min-h-16 items-center gap-2 border-b border-t-[3px] border-t-primary bg-background/90 px-3 backdrop-blur sm:gap-3 sm:px-7", isAssistant && "hidden")}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="shrink-0 lg:hidden" aria-label="Abrir menú"><Menu /></Button>
            </SheetTrigger>
            <div className="min-w-0 flex-1 sm:flex-none">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                {canAccessPath(currentUser.role, "/assistant") ? (
                  <Link href={orgPath(currentUser.organizationSlug, "/assistant")} className="truncate font-medium text-foreground transition-colors hover:text-primary">Pulso</Link>
                ) : (
                  <span className="truncate font-medium text-foreground">Centro de control</span>
                )}
                <ChevronRight className="hidden h-3 w-3 shrink-0 sm:block" />
                <span className="hidden sm:block">{currentSectionLabel}</span>
              </div>
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-1.5">
              <div className="mr-2 hidden items-center gap-4 border-r border-border pr-4 font-mono text-[10px] text-muted-foreground xl:flex">
                <span className="flex items-center gap-1.5"><Phone className="h-3 w-3 text-primary" /> +505 7825-5836</span>
                <span className="flex items-center gap-1.5"><Mail className="h-3 w-3 text-primary" /> servicioalcliente@manisa.cc</span>
              </div>
              <GlobalSearch open={activePopover === "search"} onOpenChange={handleSearchOpenChange} />
              <Button variant="ghost" size="icon" aria-label="Ayuda">
                <CircleHelp />
              </Button>
              <NotificationBell open={activePopover === "notifications"} onOpenChange={handleNotificationsOpenChange} />
              <Button variant="ghost" size="icon" aria-label="Cambiar tema" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
                {mounted ? (theme === "dark" ? <Sun /> : <Moon />) : <Sun className="opacity-0" />}
              </Button>
              <div className="hidden h-7 w-px bg-border sm:ml-1 sm:block" />
              <Avatar className="h-8 w-8 sm:hidden">
                {currentUser.avatarUrl && <AvatarImage src={currentUser.avatarUrl} alt={currentUser.fullName} />}
                <AvatarFallback className="bg-primary/20 text-primary text-xs">{getInitials(currentUser.fullName)}</AvatarFallback>
              </Avatar>
            </div>
          </header>

          <main className={cn("min-w-0 flex-1", isAssistant && "h-full min-h-0 overflow-hidden")}>
            <div className={cn("mx-auto flex min-h-full max-w-360 flex-col px-3 py-5 sm:px-7 sm:py-7 lg:px-10", isAssistant && "h-full min-h-0 max-w-none p-0 sm:p-0 lg:p-0")}>
              <div className={cn("min-w-0 flex-1", isAssistant && "min-h-0")}>{children}</div>
              <footer className={cn("mt-12 border-t border-border/70 pt-5 pb-1", isAssistant && "hidden")}>
                <div className="flex flex-col gap-3 text-[11px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-foreground/75">Pulso</span>
                    <span aria-hidden="true" className="text-border">·</span>
                    <span>Operado por ImpulsaTEC</span>
                    <span className="hidden font-mono text-[10px] text-muted-foreground/65 sm:inline">v0.1</span>
                  </div>
                  <nav aria-label="Enlaces legales" className="flex items-center gap-4">
                    <Link href="/privacy" className="transition-colors hover:text-foreground">Privacidad</Link>
                    <Link href="/terms" className="transition-colors hover:text-foreground">Condiciones de servicio</Link>
                  </nav>
                </div>
              </footer>
            </div>
          </main>
        </div>
        <SheetContent side="bottom" className="flex max-h-[85dvh] flex-col overflow-hidden rounded-t-3xl p-0">
          <div className="mx-auto mt-3 h-1.5 w-10 rounded-full bg-border" aria-hidden="true" />
          <SheetTitle className="px-5">{isAssistant ? "Pulso" : "Plataforma"}</SheetTitle>
          <div className="min-h-0 overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            <div className="mb-4 flex items-center gap-3 border-b pb-4">
              <Avatar className="h-10 w-10">
                {currentUser.avatarUrl && <AvatarImage src={currentUser.avatarUrl} alt={currentUser.fullName} />}
                <AvatarFallback className="bg-primary/20 text-primary">{getInitials(currentUser.fullName)}</AvatarFallback>
              </Avatar>
              <div className="min-w-0"><p className="truncate text-sm font-semibold">{currentUser.fullName}</p><p className="text-xs text-muted-foreground">{roleLabel(currentUser.role)}</p></div>
            </div>
            <div className="mb-5">
              <OrganizationSwitcher
                activeSlug={currentUser.organizationSlug}
                activeName={currentUser.organizationName}
                organizations={organizations}
                mobile
              />
            </div>
            {isAssistant
              ? <PulsoNav mobile onNavigate={() => setMobileOpen(false)} badges={navBadges} role={currentUser.role} showLogo={false} />
              : <NavContent collapsed={false} onNavigate={() => setMobileOpen(false)} badges={navBadges} role={currentUser.role} showLogo={false} mobile />}
            <button type="button" className="flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left text-sm text-muted-foreground hover:bg-muted hover:text-foreground" onClick={async () => { await createClient().auth.signOut(); setMobileOpen(false); router.push("/login"); router.refresh(); }}>
              <LogOut className="h-4 w-4" />Cerrar sesión
            </button>
          </div>
        </SheetContent>
      </Sheet>
  </div>
  </MobileNavigationContext.Provider>
  </AssistantNavProvider>
  </CurrentUserProvider>
  );
}
