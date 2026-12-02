import Link from "next/link";
import { cookies } from "next/headers";
import { ArrowUpRight, CalendarDays, ChevronRight, Clock3, FileCheck2, Inbox, MapPin, OctagonAlert, Sparkles, Workflow } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getOrganizationContext } from "@/lib/organization-context";
import { orgPath } from "@/lib/org-path";
import { type DemoCase } from "@/lib/demo-data";
import { decodeTimeZoneParam, resolveTimeZone, startOfDayInTimeZone } from "@/lib/timezone";
import { formatDate, formatRelativeTime, formatTime, getGreeting } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PriorityBadge, CaseStatusBadge } from "@/components/cases/status-badge";
import { EmptyState } from "@/components/ui/states";
import { RefreshDashboardButton } from "@/components/dashboard/refresh-dashboard-button";

type DashboardContext = {
  userId: string;
  organizationId: string;
  role: string;
  userName: string;
  timeZone: string;
  organizationSlug: string;
};

type WorkflowSummary = { id: string; code: string; name: string; is_active: boolean };
type RecentActivity = {
  id: string;
  time: string;
  title: string;
  detail: string;
  tone: "warning" | "info" | "danger" | "muted";
};

async function getDashboardContext(orgSlug: string): Promise<DashboardContext | null> {
  const organizationContext = await getOrganizationContext(orgSlug);
  if (!organizationContext) return null;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const { data: profile } = await (supabase as any)
    .from("users")
    .select("full_name,settings")
    .eq("id", user.id)
    .maybeSingle();

  const [cookieStore, { data: organization }] = await Promise.all([
    cookies(),
    (supabase as any)
      .from("organizations")
      .select("settings")
      .eq("id", organizationContext.organization.id)
      .maybeSingle(),
  ]);

  const userSettings = profile?.settings && typeof profile.settings === "object" ? profile.settings as Record<string, unknown> : {};
  const orgSettings = organization?.settings && typeof organization.settings === "object" ? organization.settings as Record<string, unknown> : {};

  return {
    userId: user.id,
    organizationId: organizationContext.organization.id,
    organizationSlug: organizationContext.organization.slug,
    role: organizationContext.membership.role || "viewer",
    userName: profile?.full_name || user.user_metadata?.full_name || user.email?.split("@")[0] || "Usuario",
    timeZone: resolveTimeZone(userSettings.timezone, decodeTimeZoneParam(cookieStore.get("tz")?.value), orgSettings.timezone),
  };
}

function isIndividualRole(role: string) {
  return role === "agent";
}

async function getCases(context: DashboardContext): Promise<DemoCase[]> {
  const supabase = await createClient();
  let query = supabase
    .from("cases")
    .select("id,case_number,title,description,status,priority,updated_at,created_at,requires_approval,requires_human,contacts(name,company),departments(name)")
    .eq("organization_id", context.organizationId)
    .order("updated_at", { ascending: false });

  if (isIndividualRole(context.role)) query = query.eq("assigned_to", context.userId);

  const { data } = await query;
  return (data ?? []) as unknown as DemoCase[];
}

async function getDashboardSummary(context: DashboardContext) {
  const supabase = await createClient();
  const todayIso = startOfDayInTimeZone(context.timeZone).toISOString();
  const scope = isIndividualRole(context.role) ? { userId: context.userId } : null;

  const [emails, activeCases, approvals, assignedCases] = await Promise.all([
    supabase
      .from("emails")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", context.organizationId)
      .gte("created_at", todayIso),
    (() => {
      let query = supabase
        .from("cases")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", context.organizationId)
        .not("status", "in", "(resolved,closed,cancelled)");
      if (scope) query = query.eq("assigned_to", scope.userId);
      return query;
    })(),
    (() => {
      let query = supabase
        .from("approvals")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", context.organizationId)
        .eq("status", "pending");
      if (scope) query = query.eq("requested_from", scope.userId);
      return query;
    })(),
    scope
      ? supabase.from("cases").select("id").eq("organization_id", context.organizationId).eq("assigned_to", scope.userId)
      : Promise.resolve({ data: null }),
  ]);

  let followUpQuery = supabase
    .from("follow_ups")
    .select("id,case_id,scheduled_for")
    .eq("organization_id", context.organizationId)
    .neq("status", "completed");
  if (scope) {
    const ids = (assignedCases.data || []).map((item: { id: string }) => item.id);
    followUpQuery = ids.length ? followUpQuery.in("case_id", ids) : followUpQuery.eq("case_id", "00000000-0000-0000-0000-000000000000");
  }
  const followUps = await followUpQuery;

  const openFollowUps = (followUps.data ?? []) as Array<{ id: string; case_id: string | null; scheduled_for: string | null }>;
  const now = Date.now();
  const overdueByCaseId = new Map<string, string>();
  let overdueFollowUps = 0;
  for (const followUp of openFollowUps) {
    if (!followUp.scheduled_for || new Date(followUp.scheduled_for).getTime() >= now) continue;
    overdueFollowUps += 1;
    if (followUp.case_id) {
      const current = overdueByCaseId.get(followUp.case_id);
      if (!current || followUp.scheduled_for < current) overdueByCaseId.set(followUp.case_id, followUp.scheduled_for);
    }
  }

  return {
    emailsProcessed: emails.count ?? 0,
    activeCases: activeCases.count ?? 0,
    pendingApprovals: approvals.count ?? 0,
    openFollowUps: openFollowUps.length,
    overdueFollowUps,
    overdueByCaseId,
  };
}

type UpcomingCalendarEvent = {
  id: string;
  calendar_id: string;
  title: string | null;
  start_at: string;
  end_at: string;
  all_day: boolean;
  location: string | null;
  status: "confirmed" | "tentative" | "cancelled";
  calendarType: "personal" | "department";
};

async function getUpcomingCalendarEvents(context: DashboardContext): Promise<UpcomingCalendarEvent[]> {
  const supabase = (await createClient()) as any;
  const now = new Date();
  const weekEnd = new Date(now);
  weekEnd.setDate(weekEnd.getDate() + 7);
  const { data: calendars, error: calendarsError } = await supabase
    .from("calendars")
    .select("id,calendar_type")
    .eq("organization_id", context.organizationId)
    .eq("is_active", true)
    .in("calendar_type", ["personal", "department"]);

  if (calendarsError) throw calendarsError;
  const visibleCalendars = (calendars || []) as Array<{ id: string; calendar_type: "personal" | "department" }>;
  if (!visibleCalendars.length) return [];

  const calendarTypes = new Map(visibleCalendars.map((calendar) => [calendar.id, calendar.calendar_type]));
  const { data: events, error: eventsError } = await supabase
    .from("calendar_events")
    .select("id,calendar_id,title,start_at,end_at,all_day,location,status")
    .eq("organization_id", context.organizationId)
    .in("calendar_id", visibleCalendars.map((calendar) => calendar.id))
    .gte("end_at", now.toISOString())
    .lte("start_at", weekEnd.toISOString())
    .neq("status", "cancelled")
    .order("start_at", { ascending: true })
    .limit(3);

  if (eventsError) throw eventsError;

  const visibleEvents = (events || []) as Array<Omit<UpcomingCalendarEvent, "calendarType">>;
  return visibleEvents.map((event) => ({
    ...event,
    calendarType: calendarTypes.get(event.calendar_id) === "department" ? "department" : "personal",
  }));
}

async function getWorkflowSummaries(context: DashboardContext): Promise<{ workflows: WorkflowSummary[]; total: number }> {
  const supabase = await createClient();
  const { data, count } = await supabase
    .from("workflow_definitions")
    .select("id,code,name,is_active", { count: "exact" })
    .eq("organization_id", context.organizationId)
    .order("code");
  return {
    workflows: (data ?? []) as unknown as WorkflowSummary[],
    total: count ?? data?.length ?? 0,
  };
}

async function getRecentActivity(context: DashboardContext): Promise<RecentActivity[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("audit_logs")
    .select("id,event_type,entity_type,created_at,case_id,metadata")
    .eq("organization_id", context.organizationId)
    .order("created_at", { ascending: false })
    .limit(4);

  return (data || []).map((event: { id: string; event_type: string; entity_type: string | null; created_at: string; case_id: string | null }) => ({
    id: event.id,
    time: new Date(event.created_at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", timeZone: context.timeZone }),
    title: event.event_type.replaceAll("_", " "),
    detail: event.case_id ? `Caso asociado` : event.entity_type || "Actividad operativa",
    tone: event.event_type.includes("approval") ? "warning" : event.event_type.includes("error") ? "danger" : "info",
  }));
}

export default async function DashboardPage({
  params,
}: {
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await params;
  const context = await getDashboardContext(orgSlug);

  if (!context) {
    return null;
  }

  const [cases, summary, workflowSummary, recentActivity, upcomingCalendarEvents] = await Promise.all([
    getCases(context),
    getDashboardSummary(context),
    context.role === "owner"
      ? getWorkflowSummaries(context)
      : Promise.resolve({ workflows: [] as WorkflowSummary[], total: 0 }),
    context.role === "owner"
      ? getRecentActivity(context)
      : Promise.resolve([] as RecentActivity[]),
    getUpcomingCalendarEvents(context),
  ]);
  const { userName, timeZone } = context;
  const appHref = (path: string) => orgPath(context.organizationSlug, path);
  const workflowSummaries = workflowSummary.workflows;
  const priorityOrder = { critical: 5, urgent: 4, high: 3, normal: 2, low: 1 } as const;
  const attention = cases
    .filter((item) => !["resolved", "closed", "cancelled"].includes(item.status))
    .sort((a, b) => {
      const overdueDifference = Number(summary.overdueByCaseId.has(b.id)) - Number(summary.overdueByCaseId.has(a.id));
      if (overdueDifference) return overdueDifference;
      const priorityDifference = (priorityOrder[b.priority as keyof typeof priorityOrder] ?? 0) - (priorityOrder[a.priority as keyof typeof priorityOrder] ?? 0);
      return priorityDifference || new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
    });
  const priorityCases = attention.slice(0, 6);
  return (
  <div className="min-w-0 space-y-8">
    <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="font-mono text-[11px] uppercase tracking-[.18em] text-muted-foreground mb-3">
          {new Date().toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone })}
        </p>
        <h1 className="text-3xl sm:text-[34px] font-semibold tracking-[-.04em]">{getGreeting(timeZone)}, {userName}</h1>
        <p className="mt-1.5 text-muted-foreground">Esto es lo que requiere tu atención.</p>
      </div>
      <RefreshDashboardButton />
    </div>

    <nav aria-label="Accesos rápidos" className="flex flex-wrap gap-2">
      <Button asChild variant="outline" size="sm">
        <Link href={appHref("/approvals")}>
          <FileCheck2 />Aprobaciones <Badge variant="secondary" className="ml-1 tabular-nums">{summary.pendingApprovals}</Badge>
        </Link>
      </Button>
      <Button asChild variant="outline" size="sm">
        <Link href={appHref("/follow-ups")}>
          <Clock3 />Seguimientos <Badge variant={summary.overdueFollowUps > 0 ? "danger" : "secondary"} className="ml-1 tabular-nums">{summary.openFollowUps}</Badge>
        </Link>
      </Button>
      <Button asChild variant="outline" size="sm">
        <Link href={appHref("/emails")}><Inbox />Bandeja de correos</Link>
      </Button>
    </nav>

    <section>
      <div className="mb-4 flex items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-[13px] font-semibold tracking-wide uppercase">Casos que requieren atención</h2>
            <Badge variant="secondary" className="tabular-nums">{attention.length}</Badge>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Casos activos, ordenados por prioridad y actividad reciente.</p>
        </div>
        <Link href={appHref("/cases")} className="flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
          Ver todos <ArrowUpRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {priorityCases.map((item) => {
          const overdueFollowUp = summary.overdueByCaseId.get(item.id);
          return (
          <Card key={item.id} className={`group transition-colors hover:border-foreground/25${overdueFollowUp ? " border-destructive/40" : ""}`}>
            <CardContent className="p-4">
              <div className="flex items-start justify-between gap-3">
                <PriorityBadge priority={item.priority as any} />
                {overdueFollowUp ? (
                  <Badge variant="danger" className="shrink-0">
                    <Clock3 className="h-3 w-3 mr-1" />
                    Vencido {formatRelativeTime(overdueFollowUp, timeZone)}
                  </Badge>
                ) : null}
              </div>
              <Link href={appHref(`/cases/${item.id}`)} className="block mt-4">
                <h3 className="font-medium text-sm leading-snug group-hover:underline underline-offset-4">{item.title}</h3>
                <p className="text-xs text-muted-foreground mt-1.5 truncate">
                  {(item as any).contacts?.company || (item as any).company || "Cliente empresarial"}
                </p>
              </Link>
              <p className="text-xs text-muted-foreground/80 mt-4 line-clamp-2 leading-relaxed">{item.description}</p>
              <div className="mt-4 pt-3 border-t flex items-center justify-between">
                <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                  <Clock3 className="h-3 w-3" />
                  {formatRelativeTime(item.updated_at, timeZone)}
                </span>
                <CaseStatusBadge status={item.status as any} />
              </div>
            </CardContent>
          </Card>
          );
        })}
        {attention.length === 0 ? <Card className="sm:col-span-2 xl:col-span-3"><EmptyState compact title="No hay casos pendientes de atención" description="Los casos activos aparecerán aquí cuando los haya." /></Card> : null}
      </div>
    </section>

    <div className={context.role === "owner" ? "grid gap-6 xl:grid-cols-[1.1fr_.9fr]" : "grid gap-6"}>
      <Card>
        <CardHeader className="flex-row items-center justify-between pb-4">
          <div>
            <CardTitle className="text-[13px] uppercase tracking-wide">Resumen del día</CardTitle>
            <p className="text-xs text-muted-foreground mt-1">Estado operativo en tiempo real.</p>
          </div>
          <Sparkles className="h-4 w-4 text-muted-foreground" />
        </CardHeader>

        <CardContent className="grid grid-cols-2 gap-y-5 sm:grid-cols-4 sm:gap-y-0">
          <Link href={appHref("/emails")} aria-label={`Ver correos registrados hoy: ${summary.emailsProcessed}`} className="group min-w-0 rounded-lg border-b border-r pb-4 pr-4 transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:border-b-0 sm:pb-0">
            <Inbox className="mb-3 h-4 w-4 text-muted-foreground transition-colors group-hover:text-primary" />
            <p className="text-2xl font-semibold tracking-tight tabular-nums">{summary.emailsProcessed.toLocaleString("es-ES")}</p>
            <p className="mt-1 text-xs text-muted-foreground">Correos registrados hoy</p>
          </Link>
          <Link href={appHref("/cases")} aria-label={`Ver casos activos: ${summary.activeCases}`} className="group min-w-0 rounded-lg border-b pb-4 pl-4 transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:border-b-0 sm:border-r sm:pb-0">
            <FileCheck2 className="mb-3 h-4 w-4 text-muted-foreground transition-colors group-hover:text-primary" />
            <p className="text-2xl font-semibold tracking-tight tabular-nums">{summary.activeCases.toLocaleString("es-ES")}</p>
            <p className="mt-1 text-xs text-muted-foreground">Casos activos</p>
          </Link>
          <Link href={appHref("/approvals")} aria-label={`Ver aprobaciones pendientes: ${summary.pendingApprovals}`} className="group min-w-0 rounded-lg border-r pr-4 transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-4">
            <OctagonAlert className="mb-3 h-4 w-4 text-warning" />
            <p className="text-2xl font-semibold tracking-tight tabular-nums">{summary.pendingApprovals.toLocaleString("es-ES")}</p>
            <p className="mt-1 text-xs text-muted-foreground">Aprobaciones pendientes</p>
          </Link>
          <Link href={appHref("/follow-ups")} aria-label={`Ver seguimientos abiertos: ${summary.openFollowUps}`} className="group min-w-0 rounded-lg pl-4 transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Clock3 className={`mb-3 h-4 w-4 transition-colors group-hover:text-primary ${summary.overdueFollowUps > 0 ? "text-destructive" : "text-muted-foreground"}`} />
            <p className="text-2xl font-semibold tracking-tight tabular-nums">{summary.openFollowUps.toLocaleString("es-ES")}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Seguimientos
              {summary.overdueFollowUps > 0 ? <span className="text-destructive font-medium"> · {summary.overdueFollowUps} {summary.overdueFollowUps === 1 ? "vencido" : "vencidos"}</span> : null}
            </p>
          </Link>
        </CardContent>
      </Card>

      {context.role === "owner" ? (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-[13px] uppercase tracking-wide">Actividad reciente</CardTitle>
          </CardHeader>

          <CardContent>
            <div className="space-y-4">
              {recentActivity.map((activity) => (
                <div key={activity.id} className="flex gap-3">
                  <span className="font-mono text-[10px] text-muted-foreground pt-0.5 w-9">{activity.time}</span>
                  <span
                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                      activity.tone === "warning" ? "bg-warning" : activity.tone === "info" ? "bg-info" : activity.tone === "danger" ? "bg-destructive" : "bg-muted-foreground/40"
                    }`}
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-medium capitalize">{activity.title}</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5 break-words">{activity.detail}</p>
                  </div>
                </div>
              ))}
              {recentActivity.length === 0 ? (
                <p className="text-xs text-muted-foreground">No hay actividad reciente en tu organización.</p>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>

    <Card className="overflow-hidden">
      <CardHeader className="flex-row items-center justify-between gap-3 pb-4">
        <div>
          <CardTitle className="text-[13px] uppercase tracking-wide">Próximos eventos</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">Agenda personal y del departamento, próximos 7 días.</p>
        </div>
        <Button asChild variant="ghost" size="sm" className="shrink-0">
          <Link href={appHref("/calendar")}>Ver calendario <ChevronRight /></Link>
        </Button>
      </CardHeader>
      <CardContent className="p-0">
        {upcomingCalendarEvents.length ? (
          <div className="divide-y">
            {upcomingCalendarEvents.map((event) => (
              <Link
                key={event.id}
                href={appHref(`/calendar?eventId=${encodeURIComponent(event.id)}`)}
                className="group flex min-w-0 items-center gap-3 px-4 py-3.5 transition-colors hover:bg-muted/30 focus-visible:relative focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-6"
              >
                <div className="w-28 shrink-0">
                  <p className="text-xs font-medium capitalize">{formatDate(event.start_at, timeZone)}</p>
                  <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                    {event.all_day ? "Todo el día" : `${formatTime(event.start_at, timeZone)}–${formatTime(event.end_at, timeZone)}`}
                  </p>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <p className="truncate text-sm font-medium group-hover:text-primary">{event.title || "Sin título"}</p>
                    {event.status === "tentative" && <Badge variant="warning">Tentativo</Badge>}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                    {event.location && (
                      <span className="inline-flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                        <MapPin className="h-3 w-3 shrink-0" />
                        <span className="truncate">{event.location}</span>
                      </span>
                    )}
                    <Badge variant={event.calendarType === "department" ? "secondary" : "outline"}>
                      {event.calendarType === "department" ? "Departamento" : "Personal"}
                    </Badge>
                  </div>
                </div>
                <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-primary" />
              </Link>
            ))}
          </div>
        ) : (
          <EmptyState
            compact
            title="Agenda despejada"
            description="No hay eventos personales o del departamento en los próximos 7 días."
            action={
              <Button asChild variant="outline" size="sm">
                <Link href={appHref("/calendar")}><CalendarDays />Abrir calendario</Link>
              </Button>
            }
          />
        )}
      </CardContent>
    </Card>

    {context.role === "owner" ? (
      <Card>
        <CardHeader className="flex-row items-center justify-between pb-4">
          <div>
            <CardTitle className="text-[13px] uppercase tracking-wide">
              Estado de automatizaciones
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-1">{workflowSummary.total} {workflowSummary.total === 1 ? "workflow configurado" : "workflows configurados"} en tu operación.</p>
          </div>
          <Link href={appHref("/automations")} className="text-xs text-muted-foreground hover:text-foreground flex gap-1 items-center">
            Ver automatizaciones <ChevronRight className="h-3.5 w-3.5" />
          </Link>
        </CardHeader>
        <CardContent>
          <div className="grid gap-x-8 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
            {workflowSummaries.map((workflow) => (
              <div key={workflow.id} className="flex items-center gap-3 py-2.5 border-b last:border-0">
                <span className="font-mono text-[10px] text-muted-foreground w-8">{workflow.code}</span>
                <Workflow className="h-3.5 w-3.5 text-muted-foreground" />
                <span className="text-xs font-medium flex-1 truncate">{workflow.name}</span>
                <Badge variant={workflow.is_active ? "success" : "secondary"}>{workflow.is_active ? "Activo" : "Pausado"}</Badge>
              </div>
            ))}
            {workflowSummaries.length === 0 ? <EmptyState compact title="Sin automatizaciones" description="No hay workflows configurados para esta organización." /> : null}
          </div>
        </CardContent>
      </Card>
    ) : null}
    
  </div>
  );
}
