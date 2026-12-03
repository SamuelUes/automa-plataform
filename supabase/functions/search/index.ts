declare const Deno: {
  env: {
    get(name: string): string | undefined;
  };
  serve(
    handler: (request: Request) => Response | Promise<Response>
  ): void;
};

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cors } from "../_shared/cors.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: cors(req) });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    const client = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader || "" } } }
    );
    const { data: { user } } = await client.auth.getUser();

    if (!user) {
      return Response.json(
        { error: "No autorizado" },
        { status: 401, headers: cors(req) }
      );
    }

    const body = await req.json().catch(() => ({}));
    const term = typeof body.query === "string" ? body.query.trim() : "";

    if (term.length < 2 || term.length > 120) {
      return Response.json(
        { data: [] },
        { headers: cors(req) }
      );
    }

    const { data: memberships } = await client
      .from("organization_members")
      .select("organization_id,role")
      .eq("user_id", user.id)
      .eq("is_active", true);
    const requestedOrganizationId = typeof body.organization_id === "string" ? body.organization_id : req.headers.get("x-organization-id");
    const membership = (memberships || []).find((item) => item.organization_id === requestedOrganizationId)
      || ((memberships || []).length === 1 ? memberships![0] : null);
    if (!membership) {
      return Response.json({ error: "Membresía de organización no válida" }, { status: 403, headers: cors(req) });
    }
    const organizationId = membership.organization_id;
    const isAgent = membership.role === "agent";
    let assignedCaseIds: string[] | null = null;

    if (isAgent) {
      const { data: assignedCases } = await client
        .from("cases")
        .select("id")
        .eq("organization_id", organizationId)
        .eq("assigned_to", user.id);
      assignedCaseIds = (assignedCases || []).map((item: { id: string }) => item.id);
    }

    const pattern = `%${term}%`;
    const casesQuery = client
      .from("cases")
      .select("id,case_number,title,status,priority,updated_at,contacts(name,company)")
      .eq("organization_id", organizationId)
      .or(`title.ilike.${pattern},source_id.ilike.${pattern}`)
      .limit(8);
    const emailsQuery = client
      .from("emails")
      .select("id,subject,sender,received_at,case_id")
      .eq("organization_id", organizationId)
      .or(`subject.ilike.${pattern},body_text.ilike.${pattern}`)
      .limit(8);
    const actionsQuery = client
      .from("actions")
      .select("id,action_type,status,created_at,case_id")
      .eq("organization_id", organizationId)
      .ilike("action_type", pattern)
      .limit(8);

    if (isAgent) {
      const ids = assignedCaseIds || [];
      if (ids.length) {
        casesQuery.in("id", ids);
        emailsQuery.in("case_id", ids);
        actionsQuery.in("case_id", ids);
      } else {
        const emptyId = "00000000-0000-0000-0000-000000000000";
        casesQuery.eq("id", emptyId);
        emailsQuery.eq("case_id", emptyId);
        actionsQuery.eq("case_id", emptyId);
      }
    }

    const [cases, emails, contacts, actions, users, departments, calendarEvents, conversations, followUps, approvals, documentAnalyses] = await Promise.all([
      casesQuery,
      emailsQuery,
      client.from("contacts").select("id,name,email,phone,company,updated_at").eq("organization_id", organizationId).or(`name.ilike.${pattern},email.ilike.${pattern},company.ilike.${pattern}`).limit(8),
      actionsQuery,
      client.from("organization_members").select("role,department_id,user:users!organization_members_user_id_fkey(id,full_name,email,is_active),department:departments(name)").eq("organization_id", organizationId).eq("is_active", true).limit(100),
      client.from("departments").select("id,name,description").eq("organization_id", organizationId).eq("is_active", true).ilike("name", pattern).limit(8),
      client.from("calendar_events").select("id,title,start_at,end_at,all_day,case_id,calendars(name,calendar_type)").eq("organization_id", organizationId).neq("status", "cancelled").gte("end_at", new Date().toISOString()).ilike("title", pattern).order("start_at", { ascending: true }).limit(8),
      client.from("conversations").select("id,title,conversation_type,case_id,updated_at").eq("organization_id", organizationId).eq("is_show", true).in("conversation_type", ["case", "assistant"]).ilike("title", pattern).order("updated_at", { ascending: false }).limit(8),
      client.from("follow_ups").select("id,case_id,reason,scheduled_for,status,cases(case_number,title)").eq("organization_id", organizationId).eq("status", "pending").ilike("reason", pattern).order("scheduled_for", { ascending: true }).limit(8),
      client.from("approvals").select("id,case_id,comment,decision,cases(case_number,title)").eq("organization_id", organizationId).eq("status", "pending").ilike("comment", pattern).limit(8),
      client.from("document_analyses").select("id,original_name,processing_status,case_id").eq("organization_id", organizationId).ilike("original_name", pattern).limit(8),
    ]);

    const filteredUsers = (users.data || []).filter((membershipRow: Record<string, unknown>) => {
      const memberUser = Array.isArray(membershipRow.user) ? membershipRow.user[0] : membershipRow.user;
      const row = memberUser && typeof memberUser === "object" ? memberUser as Record<string, unknown> : {};
      return `${row.full_name || ""} ${row.email || ""}`.toLowerCase().includes(term.toLowerCase());
    }).map((membershipRow: Record<string, unknown>) => {
      const memberUser = Array.isArray(membershipRow.user) ? membershipRow.user[0] : membershipRow.user;
      const row = memberUser && typeof memberUser === "object" ? memberUser as Record<string, unknown> : {};
      const department = Array.isArray(membershipRow.department) ? membershipRow.department[0] : membershipRow.department;
      return { ...row, role: membershipRow.role, department_id: membershipRow.department_id, departments: department };
    }).slice(0, 8);

    return Response.json(
      {
        data: {
          cases: cases.data || [],
          emails: emails.data || [],
          contacts: contacts.data || [],
          actions: actions.data || [],
          users: filteredUsers,
          departments: departments.data || [],
          calendar_events: calendarEvents.data || [],
          conversations: conversations.data || [],
          follow_ups: followUps.data || [],
          approvals: approvals.data || [],
          document_analyses: documentAnalyses.data || [],
        },
      },
      { headers: cors(req) }
    );
  } catch {
    return Response.json(
      { error: "No se pudo completar la búsqueda" },
      { status: 500, headers: cors(req) }
    );
  }
});
