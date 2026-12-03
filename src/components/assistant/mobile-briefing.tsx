"use client";

import { useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { createClient } from "@/lib/supabase/client";
import { useActiveOrganization } from "@/lib/use-active-organization";
import { cn, formatDate, formatRelativeTime, formatTime, getGreeting } from "@/lib/utils";
import { ArrowUpRight, BriefcaseBusiness, CalendarDays } from "lucide-react";

export type BriefingPulse = { narrative: string; chips: { label: string; command: string }[] };

type Summary = { approvals: number | null; followUps: number | null; urgent: number | null; emails: number | null };
type AttentionCase = { id: string; title: string; priority: string | null; updated_at: string };
type AgendaEvent = { id: string; title: string | null; start_at: string };

const priorityWeight: Record<string, number> = { critical: 5, urgent: 4, high: 3, normal: 2, low: 1 };

function upcomingLabel(iso: string) {
  const date = new Date(iso);
  const now = new Date();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (date.toDateString() === now.toDateString()) return formatTime(date);
  if (date.toDateString() === tomorrow.toDateString()) return `mañana ${formatTime(date)}`;
  return `${date.toLocaleDateString("es-ES", { weekday: "short", day: "numeric" }).replace(".", "")} · ${formatTime(date)}`;
}

export function MobileBriefing({ firstName, onChoose, onPending, onPulse }: { firstName: string | null; onChoose: (command: string) => void; onPending?: (count: number) => void; onPulse?: (pulse: BriefingPulse | null) => void }) {
  const activeOrg = useActiveOrganization();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [attention, setAttention] = useState<AttentionCase[]>([]);
  const [agenda, setAgenda] = useState<AgendaEvent[]>([]);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    let active = true;
    async function load() {
      const client = createClient() as any;
      const { data: { user } } = await client.auth.getUser();
      if (!user) return;
      const organizationId = activeOrg.organizationId;
      if (!organizationId) return;
      const individual = activeOrg.role === "agent";
      const dayStart = new Date();
      dayStart.setHours(0, 0, 0, 0);

      let approvalQuery = client.from("approvals").select("id", { count: "exact", head: true }).eq("organization_id", organizationId).eq("status", "pending");
      let caseQuery = client.from("cases").select("id", { count: "exact", head: true }).eq("organization_id", organizationId).not("status", "in", "(resolved,closed,cancelled)").in("priority", ["critical", "urgent"]);
      let attentionQuery = client.from("cases").select("id,title,priority,updated_at").eq("organization_id", organizationId).not("status", "in", "(resolved,closed,cancelled)").order("updated_at", { ascending: false }).limit(15);
      if (individual) {
        approvalQuery = approvalQuery.eq("requested_from", user.id);
        caseQuery = caseQuery.eq("assigned_to", user.id);
        attentionQuery = attentionQuery.eq("assigned_to", user.id);
      }
      const [approvals, cases, attentionCases, emails, assigned, calendars] = await Promise.all([
        approvalQuery,
        caseQuery,
        attentionQuery,
        client.from("emails").select("id", { count: "exact", head: true }).eq("organization_id", organizationId).gte("created_at", dayStart.toISOString()),
        individual ? client.from("cases").select("id").eq("organization_id", organizationId).eq("assigned_to", user.id) : Promise.resolve({ data: null, error: null }),
        client.from("calendars").select("id").eq("organization_id", organizationId).eq("is_active", true).in("calendar_type", ["personal", "department"]),
      ]);
      let followUpQuery = client.from("follow_ups").select("id", { count: "exact", head: true }).eq("organization_id", organizationId).neq("status", "completed").lt("scheduled_for", new Date().toISOString());
      if (individual) {
        const ids = (assigned.data || []).map((item: { id: string }) => item.id);
        followUpQuery = followUpQuery.in("case_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
      }
      const followUps = assigned.error ? { count: null, error: assigned.error } : await followUpQuery;

      const weekEnd = new Date();
      weekEnd.setDate(weekEnd.getDate() + 7);
      const events = calendars.error || !(calendars.data || []).length ? { data: [] } : await client
        .from("calendar_events")
        .select("id,title,start_at")
        .eq("organization_id", organizationId)
        .in("calendar_id", (calendars.data || []).map((calendar: { id: string }) => calendar.id))
        .gte("end_at", new Date().toISOString())
        .lte("start_at", weekEnd.toISOString())
        .neq("status", "cancelled")
        .order("start_at", { ascending: true })
        .limit(3);

      if (active) {
        const next = {
          approvals: approvals.error ? null : approvals.count,
          followUps: followUps.error ? null : followUps.count,
          urgent: cases.error ? null : cases.count,
          emails: emails.error ? null : emails.count,
        };
        setSummary(next);
        setAttention(((attentionCases.data || []) as AttentionCase[])
          .sort((a, b) => (priorityWeight[b.priority || ""] ?? 0) - (priorityWeight[a.priority || ""] ?? 0) || new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
          .slice(0, 3));
        setAgenda((events.data || []) as AgendaEvent[]);
        onPending?.((next.approvals ?? 0) + (next.followUps ?? 0) + (next.urgent ?? 0));
      }
    }
    void load().catch(() => { if (active) setSummary({ approvals: null, followUps: null, urgent: null, emails: null }); });
    return () => { active = false; };
  }, [onPending, activeOrg.organizationId, activeOrg.role]);

  const items = [
    { count: summary?.approvals, label: "Aprobaciones", command: "¿Qué aprobaciones están pendientes?" },
    { count: summary?.followUps, label: "Seguimientos", command: "Muéstrame los seguimientos vencidos" },
    { count: summary?.urgent, label: "Urgentes", command: "Resume los casos urgentes" },
    { count: summary?.emails, label: "Correos hoy", command: "¿Qué correos llegaron hoy?" },
  ];

  const pendingParts = useMemo(() => [
    summary?.approvals ? `**${summary.approvals}** ${summary.approvals === 1 ? "aprobación pendiente" : "aprobaciones pendientes"}` : null,
    summary?.followUps ? `**${summary.followUps}** ${summary.followUps === 1 ? "seguimiento vencido" : "seguimientos vencidos"}` : null,
    summary?.urgent ? `**${summary.urgent}** ${summary.urgent === 1 ? "caso urgente" : "casos urgentes"}` : null,
  ].filter(Boolean) as string[], [summary]);
  const narrative = useMemo(() => (pendingParts.length
    ? `Tienes ${pendingParts.join(", ").replace(/, ([^,]*)$/, " y $1")}.${agenda[0] ? ` Tu próximo compromiso es "${agenda[0].title || "evento"}" **${upcomingLabel(agenda[0].start_at)}**.` : ""} ¿Por dónde empezamos?`
    : agenda[0]
      ? `Todo bajo control. Tu próximo compromiso es "${agenda[0].title || "evento"}" *${upcomingLabel(agenda[0].start_at)}*. ¿Qué necesitas?`
      : "Todo bajo control por ahora. ¿Qué necesitas?"), [pendingParts, agenda]);
  const chips = useMemo(() => ([
    summary?.approvals ? { label: "Ver aprobaciones", command: "¿Qué aprobaciones están pendientes?" } : null,
    summary?.followUps ? { label: "Ver seguimientos", command: "Muéstrame los seguimientos vencidos" } : null,
    summary?.urgent ? { label: "Ver casos urgentes", command: "Resume los casos urgentes" } : null,
    agenda.length ? { label: "Mi agenda", command: "¿Qué tengo programado esta semana?" } : null,
    !pendingParts.length && !agenda.length ? { label: "¿Qué requiere mi atención?", command: "¿Qué requiere mi atención?" } : null,
  ].filter(Boolean) as { label: string; command: string }[]), [summary, agenda, pendingParts]);

  useEffect(() => {
    onPulse?.(summary ? { narrative, chips } : null);
  }, [onPulse, summary, narrative, chips]);

  return <motion.section initial={reducedMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="mx-auto max-w-[650px] rounded-[20px] border bg-card px-4 py-3.5 shadow-sm lg:max-w-none" aria-label="Resumen operativo">
    <p className="font-mono text-[11px] font-bold uppercase tracking-[.13em] text-primary">Tu pulso de hoy</p>
    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
      <h2 className="text-[22px] font-bold tracking-tight">{getGreeting()}{firstName ? `, ${firstName}` : ""}</h2>
    </div>
    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
      <span className="lg:hidden">Tu pulso de hoy. Toca un indicador para consultarlo.</span>
      <span className="hidden lg:inline">Un vistazo a lo que requiere tu atención. Selecciona un indicador para consultarlo.</span>
    </p>
    <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
      {items.map((item) => <button key={item.label} type="button" onClick={() => onChoose(item.command)} className="flex min-w-0 items-baseline gap-1.5 rounded-lg border bg-muted/20 px-2.5 py-3 text-left transition-colors hover:border-primary/50 hover:bg-primary/5">
        <span className="text-base font-bold tabular-nums text-primary">{item.count == null ? "—" : item.count}</span>
        <span className="min-w-0 flex-1 truncate text-[11.5px] leading-tight text-muted-foreground">{item.label}</span>
      </button>)}
    </div>
    {summary && Object.values(summary).some((value) => value === null) && <p className="mt-1.5 text-[11px] text-muted-foreground">Algunos indicadores no están disponibles.</p>}

    {attention.length + agenda.length ? <div className="mt-3 grid gap-x-4 gap-y-3 lg:grid-cols-2">
      {attention.length ? <div className="min-w-0">
        <p className="mb-1 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[.13em] text-muted-foreground">
          <BriefcaseBusiness className="h-3 w-3" />Requiere atención
        </p>
        <div className="space-y-1">
          {attention.map((item) => <button key={item.id} type="button" onClick={() => onChoose(`Resume el caso "${item.title}"`)} className="group flex w-full min-w-0 items-center gap-2 rounded-lg border bg-muted/40 px-2.5 py-1.5 text-left transition-colors hover:border-primary/50 hover:bg-primary/5">
            <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", (priorityWeight[item.priority || ""] ?? 0) >= 4 ? "bg-destructive" : (priorityWeight[item.priority || ""] ?? 0) === 3 ? "bg-warning" : "bg-muted-foreground/40")} />
            <span className="min-w-0 flex-1 truncate text-xs font-medium">{item.title}</span>
            <span className="shrink-0 text-[10px] text-muted-foreground">{formatRelativeTime(item.updated_at)}</span>
            <ArrowUpRight className="h-3 w-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
          </button>)}
        </div>
      </div> : null}

      {agenda.length ? <div className="min-w-0">
        <p className="mb-1 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[.13em] text-muted-foreground"><CalendarDays className="h-3 w-3" />Agenda</p>
        <div className="space-y-1">
          {agenda.map((event) => <button key={event.id} type="button" onClick={() => onChoose(`Muéstrame mi agenda del ${formatDate(event.start_at)}`)} className="group flex w-full min-w-0 items-center gap-2 rounded-lg border bg-muted/40 px-2.5 py-1.5 text-left transition-colors hover:border-primary/50 hover:bg-primary/5">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-info" />
            <span className="min-w-0 flex-1 truncate text-xs font-medium">{event.title || "Evento"}</span>
            <span className="shrink-0 text-[10px] text-muted-foreground">{upcomingLabel(event.start_at)}</span>
            <ArrowUpRight className="h-3 w-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
          </button>)}
        </div>
      </div> : null}
    </div> : null}
  </motion.section>;
}
