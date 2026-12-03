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
import { consumeUserRateLimit } from "../_shared/auth.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

function normalizeWhatsAppPhone(value: unknown) {
  if (typeof value !== "string") return null;
  const compact = value.trim().replace(/[\s()-]/g, "");
  const digits = compact.replace(/^whatsapp:/i, "");
  const normalized = digits.startsWith("+") ? digits : `+${digits}`;
  if (!/^\+[1-9]\d{7,14}$/.test(normalized)) return null;
  return `whatsapp:${normalized}`;
}

function isValidTimeZone(value: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: cors(req) });
  }

  try {
    const authHeader = req.headers.get("Authorization");

    if (!authHeader?.startsWith("Bearer ")) {
      return Response.json(
        { error: "No autorizado" },
        { status: 401, headers: cors(req) }
      );
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    const {
      data: { user },
      error: userError,
    } = await userClient.auth.getUser();

    if (userError || !user) {
      return Response.json(
        { error: "No autorizado" },
        { status: 401, headers: cors(req) }
      );
    }

    let allowed = false;
    try {
      allowed = await consumeUserRateLimit(userClient, user.id, "settings", 30, 60);
    } catch {
      return Response.json(
        { error: "No se pudo validar el límite de solicitudes. Inténtalo de nuevo." },
        { status: 503, headers: cors(req) }
      );
    }
    if (!allowed) {
      return Response.json(
        { error: "Demasiadas solicitudes. Inténtalo de nuevo en un momento." },
        { status: 429, headers: cors(req) }
      );
    }

    const body = await req.json().catch(() => ({}));
    const operation = body.operation || "get";

    const operationLimits: Record<string, { limit: number; windowSeconds: number }> = {
      command_create: { limit: 20, windowSeconds: 3600 },
      create_organization: { limit: 5, windowSeconds: 86400 },
      invite_user: { limit: 15, windowSeconds: 3600 },
      create_user_without_invite: { limit: 5, windowSeconds: 3600 },
      user_delete: { limit: 10, windowSeconds: 3600 },
    };
    const operationLimit = operationLimits[operation];
    if (operationLimit) {
      let operationAllowed = false;
      try {
        operationAllowed = await consumeUserRateLimit(
          userClient,
          user.id,
          `settings:${operation}`,
          operationLimit.limit,
          operationLimit.windowSeconds,
        );
      } catch {
        return Response.json(
          { error: "No se pudo validar el límite de solicitudes. Inténtalo de nuevo." },
          { status: 503, headers: cors(req) }
        );
      }
      if (!operationAllowed) {
        return Response.json(
          { error: "Demasiadas operaciones de este tipo. Inténtalo más tarde." },
          { status: 429, headers: cors(req) }
        );
      }
    }

    const { data: identity } = await userClient
      .from("users")
      .select("id,full_name,email,avatar_url,settings")
      .eq("id", user.id)
      .single();

    if (!identity) {
      return Response.json(
        { error: "Tu cuenta aún no ha sido configurada." },
        { status: 403, headers: cors(req) }
      );
    }

    const { data: memberships } = await userClient
      .from("organization_members")
      .select("organization_id,role,department_id,is_active")
      .eq("user_id", user.id)
      .eq("is_active", true);
    const requestedOrganizationId = typeof body.organization_id === "string" ? body.organization_id : req.headers.get("x-organization-id");
    const membership = (memberships || []).find((item) => item.organization_id === requestedOrganizationId)
      || ((memberships || []).length === 1 ? memberships![0] : null);
    if (!membership) {
      return Response.json(
        { error: "Membresía de organización no válida." },
        { status: 403, headers: cors(req) }
      );
    }

    const organizationId = membership.organization_id;
    const profile = {
      ...identity,
      organization_id: organizationId,
      role: membership.role,
      department_id: membership.department_id,
      is_active: membership.is_active,
    };
    const isOwner = profile.role === "owner";

    if (operation === "get") {
      const [organization, departments, users, conversations, cases, commands, emailConnections] = await Promise.all([
        userClient
          .from("organizations")
          .select("id,name,slug,settings,is_active,created_at,updated_at")
          .eq("id", organizationId)
          .single(),
        userClient
          .from("departments")
          .select("id,name,description,email,is_active,created_at,updated_at")
          .eq("organization_id", organizationId)
          .order("name"),
        userClient
          .from("organization_members")
          .select("role,department_id,is_active,created_at,updated_at,user:users!organization_members_user_id_fkey(id,full_name,email,avatar_url,whatsapp_phone,auth_provider,created_at,updated_at)")
          .eq("organization_id", organizationId)
          .order("created_at"),
        userClient
          .from("conversations")
          .select("id,case_id,title,status,updated_at")
          .eq("organization_id", organizationId)
          .order("updated_at", { ascending: false })
          .limit(100),
        userClient
          .from("cases")
          .select("id,case_number,title,status,updated_at")
          .eq("organization_id", organizationId)
          .order("updated_at", { ascending: false })
          .limit(100),
        userClient
          .from("commands")
          .select("id,workflow_code,command_type,status,payload,idempotency_key,created_at,decision_id")
          .eq("organization_id", organizationId)
          .order("created_at", { ascending: false })
          .limit(100),
        userClient
          .from("email_connections")
          .select("id,owner_type,user_id,department_id,provider,provider_account_email,status,last_synced_at,last_error,created_at")
          .eq("organization_id", organizationId)
          .order("created_at", { ascending: true }),
      ]);

      const orgUsers: Array<Record<string, unknown>> = (users.data || []).map((membershipRow: Record<string, unknown>) => {
        const memberUser = Array.isArray(membershipRow.user) ? membershipRow.user[0] : membershipRow.user;
        return {
          ...(memberUser && typeof memberUser === "object" ? memberUser as Record<string, unknown> : {}),
          role: membershipRow.role,
          department_id: membershipRow.department_id,
          is_active: membershipRow.is_active,
        };
      });

      // Fetch last_sign_in_at from auth.users via RPC to distinguish invited (never signed in) from active users.
      const userIds = orgUsers.map((u) => String(u.id));
      const authMeta: Record<string, string | null> = {};
      if (userIds.length > 0) {
        const { data: signInData } = await adminClient.rpc("get_user_sign_in_times", {
          p_user_ids: userIds,
        });
        for (const row of (signInData as Array<{ id: string; last_sign_in_at: string | null }>) || []) {
          authMeta[row.id] = row.last_sign_in_at;
        }
      }

      const usersWithSignIn = orgUsers.map((u: Record<string, unknown>) => ({
        ...u,
        last_sign_in_at: authMeta[u.id as string] || null,
      }));

      const ownedOrganizations: Array<Record<string, unknown>> = [];
      if (isOwner) {
        const { data: ownedMemberships, error: ownedMembershipsError } = await userClient
          .from("organization_members")
          .select("organization_id")
          .eq("user_id", user.id)
          .eq("is_active", true)
          .eq("role", "owner")
          .neq("organization_id", organizationId);
        if (ownedMembershipsError) throw ownedMembershipsError;

        const ownedOrganizationIds = (ownedMemberships || []).map((row) => row.organization_id).filter(Boolean);
        if (ownedOrganizationIds.length) {
          const [organizationsResult, membershipsResult, departmentsResult] = await Promise.all([
            userClient
              .from("organizations")
              .select("id,name,slug")
              .in("id", ownedOrganizationIds)
              .order("name"),
            userClient
              .from("organization_members")
              .select("organization_id,role,department_id,is_active,created_at,user:users!organization_members_user_id_fkey(id,full_name,email,avatar_url)")
              .in("organization_id", ownedOrganizationIds)
              .order("created_at"),
            userClient
              .from("departments")
              .select("id,name,organization_id")
              .in("organization_id", ownedOrganizationIds),
          ]);
          if (organizationsResult.error) throw organizationsResult.error;
          if (membershipsResult.error) throw membershipsResult.error;
          if (departmentsResult.error) throw departmentsResult.error;

          const departmentNameById = new Map((departmentsResult.data || []).map((department) => [department.id, department.name]));
          const membersByOrganization = new Map<string, Array<Record<string, unknown>>>();
          for (const membershipRow of membershipsResult.data || []) {
            const memberUser = Array.isArray(membershipRow.user) ? membershipRow.user[0] : membershipRow.user;
            const member = {
              ...(memberUser && typeof memberUser === "object" ? memberUser as Record<string, unknown> : {}),
              role: membershipRow.role,
              department_id: membershipRow.department_id,
              department_name: membershipRow.department_id ? departmentNameById.get(membershipRow.department_id) || null : null,
              is_active: membershipRow.is_active,
            };
            membersByOrganization.set(membershipRow.organization_id, [...(membersByOrganization.get(membershipRow.organization_id) || []), member]);
          }

          for (const ownedOrganization of organizationsResult.data || []) {
            ownedOrganizations.push({
              ...ownedOrganization,
              members: membersByOrganization.get(ownedOrganization.id) || [],
            });
          }
        }
      }

      return Response.json(
        {
          profile,
          organization: organization.data,
          departments: departments.data || [],
          users: usersWithSignIn,
          owned_organizations: ownedOrganizations,
          conversations: conversations.data || [],
          cases: cases.data || [],
          commands: commands.data || [],
          email_connections: emailConnections.data || [],
        },
        { headers: cors(req) }
      );
    }

    if (operation === "preferences") {
      if (!body.preferences || typeof body.preferences !== "object") {
        return Response.json(
          { error: "Preferencias no válidas." },
          { status: 422, headers: cors(req) }
        );
      }

      const { data: current } = await userClient
        .from("users")
        .select("settings")
        .eq("id", user.id)
        .single();
      const currentSettings = current?.settings && typeof current.settings === "object" ? current.settings : {};
      const { data, error } = await userClient
        .from("users")
        .update({ settings: { ...currentSettings, notifications: body.preferences } })
        .eq("id", user.id)
        .select("id,settings")
        .single();

      if (error) throw error;
      return Response.json({ settings: data?.settings }, { headers: cors(req) });
    }

    if (operation === "profile") {
      const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
      const timezoneProvided = typeof body.timezone === "string";
      const timezone = timezoneProvided ? body.timezone.trim() : "";

      if (fullName.length < 2 || fullName.length > 200) {
        return Response.json(
          { error: "El nombre debe tener entre 2 y 200 caracteres." },
          { status: 422, headers: cors(req) }
        );
      }

      if (timezoneProvided && timezone && !isValidTimeZone(timezone)) {
        return Response.json(
          { error: "La zona horaria personal no es válida." },
          { status: 422, headers: cors(req) }
        );
      }

      const currentSettings = identity.settings && typeof identity.settings === "object" ? { ...identity.settings } : {};
      if (timezoneProvided) {
        if (timezone) currentSettings.timezone = timezone;
        else delete currentSettings.timezone;
      }

      const { data, error } = await userClient
        .from("users")
        .update({ full_name: fullName, avatar_url: body.avatar_url || null, settings: currentSettings })
        .eq("id", user.id)
        .select("id,full_name,email,avatar_url,role,auth_provider,settings")
        .single();

      if (error) throw error;
      return Response.json({ profile: data }, { headers: cors(req) });
    }

    const adminChangingOwnDepartment = profile.role === "admin"
      && operation === "user_department"
      && body.user_id === user.id;
    if (!isOwner && !adminChangingOwnDepartment) {
      return Response.json(
        { error: "No tienes permisos para administrar esta configuración." },
        { status: 403, headers: cors(req) }
      );
    }

    if (operation === "commands_get") {
      const workflowCode = typeof body.workflow_code === "string" ? body.workflow_code.trim().toUpperCase() : "";
      const status = typeof body.status === "string" ? body.status.trim() : "";
      let query = adminClient
        .from("commands")
        .select("id,organization_id,action_id,decision_id,workflow_code,command_type,payload,status,idempotency_key,created_at")
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false })
        .limit(100);
      if (workflowCode) query = query.eq("workflow_code", workflowCode);
      if (status) query = query.eq("status", status);
      const { data, error } = await query;
      if (error) throw error;
      return Response.json({ commands: data || [] }, { headers: cors(req) });
    }

    if (operation === "command_create") {
      const workflowCode = typeof body.workflow_code === "string" ? body.workflow_code.trim().toUpperCase() : "";
      const commandType = typeof body.command_type === "string" ? body.command_type.trim() : "PREPARE_EMAIL_DRAFT";
      const idempotencyKey = typeof body.idempotency_key === "string" ? body.idempotency_key.trim() : crypto.randomUUID();
      const inputData = body.input_data;
      const conversationId = typeof body.conversation_id === "string" && body.conversation_id ? body.conversation_id : null;
      const caseId = typeof body.case_id === "string" && body.case_id ? body.case_id : null;
      const supportedWorkflow = /^(?:PE(?:0[1-9]|1[0-3])|CREATOR01)$/.test(workflowCode);

      if (!supportedWorkflow || !commandType || typeof inputData !== "object" || inputData === null || Array.isArray(inputData)) {
        return Response.json({ error: "Los datos del comando no son válidos." }, { status: 422, headers: cors(req) });
      }

      const draft = typeof (inputData as Record<string, unknown>).draft === "string"
        ? (inputData as Record<string, unknown>).draft as string
        : "";
      if (workflowCode === "PE03" && !draft.trim()) {
        return Response.json({ error: "PE03 requiere input_data.draft." }, { status: 422, headers: cors(req) });
      }

      if (conversationId) {
        const { data: conversation } = await adminClient
          .from("conversations")
          .select("id")
          .eq("id", conversationId)
          .eq("organization_id", organizationId)
          .maybeSingle();
        if (!conversation) return Response.json({ error: "Conversación no encontrada en tu organización." }, { status: 404, headers: cors(req) });
      }

      if (caseId) {
        const { data: caseRow } = await adminClient
          .from("cases")
          .select("id")
          .eq("id", caseId)
          .eq("organization_id", organizationId)
          .maybeSingle();
        if (!caseRow) return Response.json({ error: "Caso no encontrado en tu organización." }, { status: 404, headers: cors(req) });
      }

      const { data: existing } = await adminClient
        .from("commands")
        .select("id,decision_id,workflow_code,command_type,payload,status,idempotency_key,created_at")
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle();
      if (existing) return Response.json({ command: existing, duplicate: true }, { headers: cors(req) });

      const { data: decision, error: decisionError } = await adminClient
        .from("authority_decisions")
        .insert({
          organization_id: organizationId,
          case_id: caseId,
          conversation_id: conversationId,
          decision: "AUTO_ELIGIBLE",
          action_type: commandType,
          authorized: true,
          requires_approval: false,
          reason: "Comando creado por un administrador desde Settings.",
          evidence: { source: "settings", user_id: user.id, workflow_code: workflowCode },
          idempotency_key: `decision:${idempotencyKey}`,
        })
        .select("id")
        .single();
      if (decisionError) throw decisionError;

      const { data: command, error: commandError } = await adminClient
        .from("commands")
        .insert({
          organization_id: organizationId,
          decision_id: decision.id,
          workflow_code: workflowCode,
          command_type: commandType,
          payload: { conversation_id: conversationId, case_id: caseId, input_data: inputData },
          status: "created",
          idempotency_key: idempotencyKey,
        })
        .select("id,organization_id,decision_id,workflow_code,command_type,payload,status,idempotency_key,created_at")
        .single();
      if (commandError) throw commandError;

      return Response.json({ command, decision_id: decision.id }, { status: 201, headers: cors(req) });
    }

    if (operation === "whatsapp_phone") {
      const userId = typeof body.user_id === "string" ? body.user_id : "";
      const whatsappPhone = body.whatsapp_phone === null || body.whatsapp_phone === ""
        ? null
        : normalizeWhatsAppPhone(body.whatsapp_phone);
      if (!userId || (body.whatsapp_phone && !whatsappPhone)) {
        return Response.json({ error: "El número debe usar el formato whatsapp:+5215555555555." }, { status: 422, headers: cors(req) });
      }
      const { data: target } = await adminClient
        .from("users")
        .select("id,organization_id")
        .eq("id", userId)
        .eq("organization_id", organizationId)
        .maybeSingle();
      if (!target) return Response.json({ error: "Usuario no encontrado en tu organización." }, { status: 404, headers: cors(req) });
      const { data, error } = await adminClient
        .from("users")
        .update({ whatsapp_phone: whatsappPhone })
        .eq("id", userId)
        .eq("organization_id", organizationId)
        .select("id,whatsapp_phone")
        .single();
      if (error) {
        if (error.code === "23505") return Response.json({ error: "Ese número ya está asociado a otro usuario." }, { status: 409, headers: cors(req) });
        throw error;
      }
      return Response.json({ user: data }, { headers: cors(req) });
    }

    if (operation === "finalize_oauth_connection") {
      // Completes the OAuth connection handshake started in the provider
      // callback. Security properties:
      // - the caller must be the same user who initiated the flow
      //   (oauth_initiated_by), so a victim tricked into a flow initiated by
      //   an attacker can never activate it in the attacker's organization;
      // - the one-time finalize token is only present in the post-callback
      //   redirect URL of the completing browser, which the attacker never sees;
      // - on user mismatch the pending connection is deleted, destroying the
      //   victim's tokens instead of leaving them dormant in the attacker's org.
      const connectionType = body.connection_type === "calendar" ? "calendar" : body.connection_type === "email" ? "email" : null;
      const connectionId = typeof body.connection_id === "string" ? body.connection_id : "";
      const token = typeof body.token === "string" ? body.token : "";
      if (!connectionType || !/^[0-9a-f-]{36}$/i.test(connectionId) || token.length < 32 || token.length > 200) {
        return Response.json(
          { error: "Parámetros de finalización inválidos." },
          { status: 422, headers: cors(req) }
        );
      }

      const table = connectionType === "calendar" ? "calendar_connections" : "email_connections";
      const { data: connection, error: connectionError } = await adminClient
        .from(table)
        .select("id,organization_id,status,oauth_initiated_by,oauth_finalize_token_hash,owner_type,department_id,provider_account_email,updated_at")
        .eq("id", connectionId)
        .maybeSingle();
      if (connectionError) throw connectionError;
      if (!connection || connection.organization_id !== organizationId) {
        return Response.json(
          { error: "La conexión no existe o no pertenece a tu organización." },
          { status: 404, headers: cors(req) }
        );
      }

      if (connection.status === "active" && !connection.oauth_finalize_token_hash) {
        return Response.json({ finalized: true, already_finalized: true }, { headers: cors(req) });
      }
      if (connection.status !== "pending" || !connection.oauth_finalize_token_hash) {
        return Response.json(
          { error: "La conexión no está pendiente de confirmación." },
          { status: 409, headers: cors(req) }
        );
      }

      // Finalization window: one hour after the callback wrote the row.
      const updatedAt = Date.parse(connection.updated_at || "");
      if (Number.isFinite(updatedAt) && Date.now() - updatedAt > 60 * 60 * 1000) {
        return Response.json(
          { error: "La confirmación expiró. Vuelve a conectar la cuenta." },
          { status: 410, headers: cors(req) }
        );
      }

      if (connection.oauth_initiated_by !== user.id) {
        // User mismatch: burn the connection so the tokens can never be used.
        await adminClient.from(table).delete().eq("id", connectionId);
        return Response.json(
          { error: "Esta conexión fue iniciada por otra cuenta y no puede activarse. Se descartó por seguridad." },
          { status: 403, headers: cors(req) }
        );
      }

      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
      const tokenHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      if (tokenHash !== connection.oauth_finalize_token_hash) {
        return Response.json(
          { error: "El token de confirmación no es válido." },
          { status: 403, headers: cors(req) }
        );
      }

      const { error: activateError } = await adminClient
        .from(table)
        .update({ status: "active", oauth_finalize_token_hash: null, last_error: null })
        .eq("id", connectionId)
        .eq("status", "pending");
      if (activateError) throw activateError;

      if (connectionType === "email" && connection.owner_type === "department" && connection.department_id && connection.provider_account_email) {
        await adminClient.from("departments")
          .update({ email: connection.provider_account_email })
          .eq("id", connection.department_id)
          .eq("organization_id", organizationId);
      }

      return Response.json({ finalized: true }, { headers: cors(req) });
    }

    if (operation === "create_organization") {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const slug = typeof body.slug === "string" ? body.slug.trim().toLowerCase() : "";
      const timezone = typeof body.timezone === "string" && body.timezone.trim() ? body.timezone.trim() : null;
      const initialDepartment = typeof body.initial_department_name === "string" && body.initial_department_name.trim() ? body.initial_department_name.trim() : "General";
      if (name.length < 2 || name.length > 120 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
        return Response.json({ error: "Nombre o slug de organización no válido." }, { status: 422, headers: cors(req) });
      }
      const { data: newOrganizationId, error: provisionError } = await userClient.rpc("provision_organization", {
        p_name: name,
        p_slug: slug,
        p_timezone: timezone,
        p_initial_department_name: initialDepartment,
      });
      if (provisionError) {
        const message = String(provisionError.message || "");
        if (message.includes("OWNER_REQUIRED")) return Response.json({ error: "Solo un owner puede crear organizaciones." }, { status: 403, headers: cors(req) });
        if (message.includes("duplicate") || message.includes("unique")) return Response.json({ error: "Ese slug ya está en uso." }, { status: 409, headers: cors(req) });
        throw provisionError;
      }
      const { data: organization } = await adminClient.from("organizations").select("id,name,slug").eq("id", newOrganizationId).single();
      return Response.json({ organization }, { status: 201, headers: cors(req) });
    }

    if (operation === "invite_user" || operation === "create_user_without_invite") {
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
      const authProvider = typeof body.auth_provider === "string" ? body.auth_provider.trim().toLowerCase() : "email";

      if (!email || !/^\S+@\S+\.\S+$/.test(email)) {
        return Response.json(
          { error: "El correo de invitación no es válido." },
          { status: 422, headers: cors(req) }
        );
      }

      if (fullName.length > 0 && (fullName.length < 2 || fullName.length > 200)) {
        return Response.json(
          { error: "El nombre debe tener entre 2 y 200 caracteres." },
          { status: 422, headers: cors(req) }
        );
      }

      const { data: existingIdentity } = await adminClient
        .from("users")
        .select("id")
        .eq("email", email)
        .maybeSingle();

      if (existingIdentity?.id) {
        const { data: existingMembership } = await adminClient
          .from("organization_members")
          .select("organization_id")
          .eq("organization_id", organizationId)
          .eq("user_id", existingIdentity.id)
          .eq("is_active", true)
          .maybeSingle();
        if (existingMembership) {
          return Response.json(
            { error: "Ese correo ya pertenece a un usuario de tu organización." },
            { status: 409, headers: cors(req) }
          );
        }
        const { error: invitationError } = await adminClient
          .from("organization_invitations")
          .insert({
            organization_id: organizationId,
            email,
            role: "agent",
            invited_by: user.id,
          });
        if (invitationError) {
          if (invitationError.code === "23505") return Response.json({ error: "Ya existe una invitación pendiente para ese correo." }, { status: 409, headers: cors(req) });
          throw invitationError;
        }
        return Response.json({ invited: true, existing_user: true, user_id: existingIdentity.id, full_name: fullName || null }, { status: 201, headers: cors(req) });
      }

      const metadata = {
        ...(fullName ? { full_name: fullName } : {}),
      };

      let data: { user: { id: string } | null } | null = null;
      let error: { message?: string } | null = null;

      let manualInviteLink: string | null = null;

      if (operation === "create_user_without_invite") {
        // Fallback for email delivery limits: create the Auth/public user and
        // hand the administrator a signed one-time recovery link they can share
        // through another channel. The link authenticates the invitee, who can
        // then set their own password — there is no unauthenticated password
        // reset path.
        const result = await adminClient.auth.admin.createUser({
          email,
          email_confirm: true,
          user_metadata: metadata,
        });
        data = result.data;
        error = result.error;

        if (!error && data?.user?.id) {
          const configuredAppUrl = Deno.env.get("APP_URL")?.trim();
          const appOrigin = configuredAppUrl || "https://manisa.impulsatec.digital";
          const redirectTo = `${appOrigin.replace(/\/$/, "")}/auth/callback?next=/accept-invite`;
          const linkResult = await adminClient.auth.admin.generateLink({
            type: "recovery",
            email,
            options: { redirectTo },
          });
          if (!linkResult.error) {
            manualInviteLink = linkResult.data?.properties?.action_link || null;
          }
        }
      } else {
        // Invitation links must always land on the production app, not on the
        // origin of the administrator's browser (which may be localhost).
        const configuredAppUrl = Deno.env.get("APP_URL")?.trim();
        const appOrigin = configuredAppUrl || "https://manisa.impulsatec.digital";
        const redirectTo = `${appOrigin.replace(/\/$/, "")}/auth/callback?next=/accept-invite`;
        const result = await adminClient.auth.admin.inviteUserByEmail(email, {
          redirectTo,
          data: metadata,
        });
        data = result.data;
        error = result.error;
      }

      if (error) {
        const message = error.message || "";
        if (message.includes("already") || message.includes("registered") || message.includes("exists") || message.includes("duplicate")) {
          return Response.json(
            { error: "Ya existe un usuario con ese correo." },
            { status: 409, headers: cors(req) }
          );
        }
        throw error;
      }

      if (!data?.user?.id) {
        throw new Error("No se pudo crear el usuario.");
      }

      const { error: invitationInsertError } = await adminClient
        .from("organization_invitations")
        .insert({
          organization_id: organizationId,
          email,
          role: "agent",
          invited_by: user.id,
        });
      if (invitationInsertError && invitationInsertError.code !== "23505") throw invitationInsertError;

      // The handle_new_user trigger creates the public.users row as a global identity.
      // Update auth_provider explicitly since the trigger doesn't set it.
      if (fullName || authProvider !== "email") {
        await adminClient
          .from("users")
          .update({ ...(fullName ? { full_name: fullName } : {}), auth_provider: authProvider })
          .eq("id", data.user.id);
      }

      return Response.json(
        {
          invited: operation === "invite_user",
          created_without_invite: operation === "create_user_without_invite",
          user_id: data.user.id,
          full_name: fullName || null,
          auth_provider: authProvider,
          manual_invite_link: manualInviteLink,
        },
        { status: 201, headers: cors(req) }
      );
    }

    if (operation === "organization") {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const slug = typeof body.slug === "string" ? body.slug.trim().toLowerCase() : "";

      if (name.length < 2 || name.length > 200 || !/^[a-z0-9-]+$/.test(slug)) {
        return Response.json(
          { error: "Los datos de organización no son válidos." },
          { status: 422, headers: cors(req) }
        );
      }

      const nextSettings = body.settings && typeof body.settings === "object" ? body.settings : {};
      const organizationTimezone = typeof nextSettings.timezone === "string" ? nextSettings.timezone.trim() : null;
      if (organizationTimezone && !isValidTimeZone(organizationTimezone)) {
        return Response.json(
          { error: "La zona horaria de la organización no es válida." },
          { status: 422, headers: cors(req) }
        );
      }

      const { data, error } = await adminClient
        .from("organizations")
        .update({ name, slug, settings: nextSettings })
        .eq("id", organizationId)
        .select("id,name,slug,settings,is_active")
        .single();

      if (error) throw error;
      return Response.json({ organization: data }, { headers: cors(req) });
    }

    if (operation === "department") {
      const name = typeof body.name === "string" ? body.name.trim() : "";

      if (name.length < 2 || name.length > 120) {
        return Response.json(
          { error: "El departamento debe tener entre 2 y 120 caracteres." },
          { status: 422, headers: cors(req) }
        );
      }

      const email =
        body.email === null || body.email === ""
          ? null
          : typeof body.email === "string" && /^\S+@\S+\.\S+$/.test(body.email.trim())
            ? body.email.trim().toLowerCase()
            : undefined;
      if (email === undefined) {
        return Response.json(
          { error: "El correo del departamento no es válido." },
          { status: 422, headers: cors(req) }
        );
      }

      if (email) {
        const { data: emailOwner } = await adminClient
          .from("departments")
          .select("id")
          .eq("organization_id", organizationId)
          .eq("email", email)
          .neq("id", body.id || "")
          .maybeSingle();
        if (emailOwner) {
          return Response.json(
            { error: "Ese correo ya está asignado a otro departamento." },
            { status: 409, headers: cors(req) }
          );
        }
      }

      const payload = {
        name,
        description: typeof body.description === "string" ? body.description.trim() : null,
        email,
        organization_id: organizationId,
      };
      const query = body.id
        ? adminClient.from("departments").update(payload).eq("id", body.id).eq("organization_id", organizationId)
        : adminClient.from("departments").insert(payload);
      const { data, error } = await query.select("id,name,description,email,is_active,created_at,updated_at").single();

      if (error) throw error;
      return Response.json({ department: data }, { headers: cors(req) });
    }

    if (operation === "user_role") {
      if (!body.user_id || !["owner", "admin", "manager", "agent", "viewer"].includes(body.role)) {
        return Response.json(
          { error: "Usuario o rol no válido." },
          { status: 422, headers: cors(req) }
        );
      }

      const { data, error } = await adminClient
        .from("users")
        .update({ role: body.role, is_active: body.is_active !== false })
        .eq("id", body.user_id)
        .eq("organization_id", organizationId)
        .select("id,full_name,email,role,is_active")
        .single();

      if (error) throw error;
      return Response.json({ user: data }, { headers: cors(req) });
    }

    if (operation === "user_delete") {
      const userId = typeof body.user_id === "string" ? body.user_id : "";

      if (!userId) {
        return Response.json(
          { error: "Usuario no válido." },
          { status: 422, headers: cors(req) }
        );
      }

      // Prevent self-deletion
      if (userId === user.id) {
        return Response.json(
          { error: "No puedes eliminar tu propia cuenta." },
          { status: 422, headers: cors(req) }
        );
      }

      // Verify the target belongs to the caller's organization
      const { data: target } = await adminClient
        .from("users")
        .select("id,organization_id,role")
        .eq("id", userId)
        .eq("organization_id", organizationId)
        .maybeSingle();

      if (!target) {
        return Response.json(
          { error: "Usuario no encontrado en tu organización." },
          { status: 404, headers: cors(req) }
        );
      }

      // Delete from auth.users — ON DELETE CASCADE removes the public.users row automatically.
      const { error: deleteError } = await adminClient.auth.admin.deleteUser(userId);

      if (deleteError) throw deleteError;

      return Response.json({ deleted: true, user_id: userId }, { headers: cors(req) });
    }

    if (operation === "user_department") {
      const userId = typeof body.user_id === "string" ? body.user_id : "";
      const departmentId =
        typeof body.department_id === "string" && body.department_id
          ? body.department_id
          : null;

      if (!userId) {
        return Response.json(
          { error: "Usuario no válido." },
          { status: 422, headers: cors(req) }
        );
      }

      const { data: target } = await adminClient
        .from("users")
        .select("id,organization_id")
        .eq("id", userId)
        .eq("organization_id", organizationId)
        .maybeSingle();
      if (!target) {
        return Response.json(
          { error: "Usuario no encontrado en tu organización." },
          { status: 404, headers: cors(req) }
        );
      }

      if (userId === user.id && profile.role !== "owner" && profile.role !== "admin") {
        return Response.json(
          { error: "Solo un owner o admin puede cambiar su propio departamento." },
          { status: 403, headers: cors(req) }
        );
      }

      if (departmentId) {
        const { data: department } = await adminClient
          .from("departments")
          .select("id")
          .eq("id", departmentId)
          .eq("organization_id", organizationId)
          .maybeSingle();
        if (!department) {
          return Response.json(
            { error: "Departamento no encontrado en tu organización." },
            { status: 404, headers: cors(req) }
          );
        }
      }

      const { data, error } = await adminClient
        .from("users")
        .update({ department_id: departmentId })
        .eq("id", userId)
        .eq("organization_id", organizationId)
        .select("id,department_id")
        .single();

      if (error) throw error;
      return Response.json({ user: data }, { headers: cors(req) });
    }

    return Response.json(
      { error: "Operación no soportada" },
      { status: 422, headers: cors(req) }
    );
  } catch (error) {
    console.error("settings edge function error:", error);
    const message = error instanceof Error ? error.message : "No se pudo guardar la configuración.";
    return Response.json(
      { error: message },
      { status: 500, headers: cors(req) }
    );
  }
});
