"use client";

import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { createClient } from "@/lib/supabase/client";
import { cn, formatDate, formatRelativeTime, formatTime, getGreeting } from "@/lib/utils";
import { ArrowUpRight, Bot, BriefcaseBusiness, CalendarDays } from "lucide-react";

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

export function MobileBriefing({ firstName, onChoose, onPending }: { firstName: string | null; onChoose: (command: string) => void; onPending?: (count: number) => void }) {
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
      const { data: profile } = await client.from("users").select("organization_id,role").eq("id", user.id).maybeSingle();
      if (!profile?.organization_id) return;
      const organizationId = profile.organization_id;
      const individual = profile.role === "agent";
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
  }, [onPending]);

  const items = [
    { count: summary?.approvals, label: "Aprobaciones pendientes", command: "¿Qué aprobaciones están pendientes?" },
    { count: summary?.followUps, label: "Seguimientos vencidos", command: "Muéstrame los seguimientos vencidos" },
    { count: summary?.urgent, label: "Casos urgentes", command: "Resume los casos urgentes" },
    { count: summary?.emails, label: "Correos hoy", command: "¿Qué correos llegaron hoy?" },
  ];

  const pendingParts = [
    summary?.approvals ? `${summary.approvals} ${summary.approvals === 1 ? "aprobación pendiente" : "aprobaciones pendientes"}` : null,
    summary?.followUps ? `${summary.followUps} ${summary.followUps === 1 ? "seguimiento vencido" : "seguimientos vencidos"}` : null,
    summary?.urgent ? `${summary.urgent} ${summary.urgent === 1 ? "caso urgente" : "casos urgentes"}` : null,
  ].filter(Boolean);
  const narrative = pendingParts.length
    ? `Tienes ${pendingParts.join(", ").replace(/, ([^,]*)$/, " y $1")}.${agenda[0] ? ` Tu próximo compromiso es "${agenda[0].title || "evento"}" ${upcomingLabel(agenda[0].start_at)}.` : ""} ¿Por dónde empezamos?`
    : agenda[0]
      ? `Todo bajo control. Tu próximo compromiso es "${agenda[0].title || "evento"}" ${upcomingLabel(agenda[0].start_at)}. ¿Qué necesitas?`
      : "Todo bajo control por ahora. ¿Qué necesitas?";
  const chips = [
    summary?.approvals ? { label: "Ver aprobaciones", command: "¿Qué aprobaciones están pendientes?" } : null,
    summary?.followUps ? { label: "Ver seguimientos", command: "Muéstrame los seguimientos vencidos" } : null,
    summary?.urgent ? { label: "Ver casos urgentes", command: "Resume los casos urgentes" } : null,
    agenda.length ? { label: "Mi agenda", command: "¿Qué tengo programado esta semana?" } : null,
    !pendingParts.length && !agenda.length ? { label: "¿Qué requiere mi atención?", command: "¿Qué requiere mi atención?" } : null,
  ].filter(Boolean) as { label: string; command: string }[];

  return <motion.section initial={reducedMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="mx-auto max-w-[650px] rounded-[20px] border bg-card p-4 shadow-sm lg:max-w-none lg:p-5" aria-label="Resumen operativo">
    <p className="mb-2 hidden font-mono text-[10px] font-bold uppercase tracking-[.13em] text-primary lg:block">Tu pulso de hoy</p>
    <h2 className="text-base font-bold tracking-tight lg:text-[22px]">{getGreeting()}{firstName ? `, ${firstName}` : ""}</h2>
    <p className="mt-1 text-xs leading-relaxed text-muted-foreground"><span className="lg:hidden">Tu pulso de hoy. Toca un indicador para consultarlo.</span><span className="hidden lg:inline">Un vistazo a lo que requiere tu atención. Selecciona un indicador para consultarlo.</span></p>
    <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:mt-5 lg:gap-2.5">
      {items.map((item) => <button key={item.label} type="button" onClick={() => onChoose(item.command)} className="min-h-20 min-w-0 rounded-xl border bg-muted/20 p-2.5 text-left transition-colors hover:border-primary/50 hover:bg-primary/5 lg:min-h-[78px] lg:bg-card lg:p-[13px_15px] lg:shadow-sm">
        <span className="block text-xl font-bold tabular-nums text-primary">{item.count == null ? "—" : item.count}</span>
        <span className="mt-1 block text-[11px] leading-tight text-muted-foreground">{item.label}</span>
      </button>)}
    </div>
    {summary && Object.values(summary).some((value) => value === null) && <p className="mt-2 text-[11px] text-muted-foreground">Algunos indicadores no están disponibles.</p>}

    {attention.length ? <div className="mt-4">
      <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.13em] text-muted-foreground"><BriefcaseBusiness className="h-3 w-3" />Requiere atención</p>
      <div className="space-y-1.5">
        {attention.map((item) => <button key={item.id} type="button" onClick={() => onChoose(`Resume el caso "${item.title}"`)} className="group flex w-full min-w-0 items-center gap-2.5 rounded-xl border bg-muted/40 px-3 py-2.5 text-left transition-colors hover:border-primary/50 hover:bg-primary/5">
          <span className={cn("h-2 w-2 shrink-0 rounded-full", (priorityWeight[item.priority || ""] ?? 0) >= 4 ? "bg-destructive" : (priorityWeight[item.priority || ""] ?? 0) === 3 ? "bg-warning" : "bg-muted-foreground/40")} />
          <span className="min-w-0 flex-1 truncate text-xs font-medium">{item.title}</span>
          <span className="shrink-0 text-[10px] text-muted-foreground">{formatRelativeTime(item.updated_at)}</span>
          <ArrowUpRight className="h-3 w-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
        </button>)}
      </div>
    </div> : null}

    {agenda.length ? <div className="mt-4">
      <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.13em] text-muted-foreground"><CalendarDays className="h-3 w-3" />Agenda</p>
      <div className="space-y-1.5">
        {agenda.map((event) => <button key={event.id} type="button" onClick={() => onChoose(`Muéstrame mi agenda del ${formatDate(event.start_at)}`)} className="group flex w-full min-w-0 items-center gap-2.5 rounded-xl border bg-muted/40 px-3 py-2.5 text-left transition-colors hover:border-primary/50 hover:bg-primary/5">
          <span className="h-2 w-2 shrink-0 rounded-full bg-info" />
          <span className="min-w-0 flex-1 truncate text-xs font-medium">{event.title || "Evento"}</span>
          <span className="shrink-0 text-[10px] text-muted-foreground">{upcomingLabel(event.start_at)}</span>
          <ArrowUpRight className="h-3 w-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
        </button>)}
      </div>
    </div> : null}

    {summary ? <div className="mt-4 flex gap-3 border-t pt-4">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Bot className="h-3.5 w-3.5" /></span>
      <div className="min-w-0">
        <p className="text-xs leading-relaxed text-muted-foreground"><span className="font-semibold text-foreground">Pulso · </span>{narrative}</p>
        {chips.length ? <div className="mt-2.5 flex flex-wrap gap-1.5">
          {chips.map((chip) => <button key={chip.label} type="button" onClick={() => onChoose(chip.command)} className="rounded-full border bg-muted/40 px-3 py-1.5 text-[11px] font-medium transition-colors hover:border-primary/50 hover:bg-primary/5 hover:text-primary">{chip.label}</button>)}
        </div> : null}
      </div>
    </div> : null}
  </motion.section>;
}
