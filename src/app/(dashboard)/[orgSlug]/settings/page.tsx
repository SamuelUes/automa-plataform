"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableCombobox } from "@/components/dashboard/searchable-combobox";
import { CalendarConnectionsPanel } from "@/components/dashboard/calendar-connections-panel";
import { EmailConnectionsPanel } from "@/components/dashboard/email-connections-panel";
import { OAuthReturnHandler } from "@/components/dashboard/oauth-return-handler";
import { OAUTH_RESULT_MESSAGE_TYPE } from "@/lib/oauth-popup";
import { canAccessSettingsSection, roleLabel } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import {
  MobileSettingsIndex,
  OrgContextBar,
  SettingsNavigation,
  SettingsToggle,
  StickySaveBar,
  type SettingsSectionMeta,
} from "@/components/settings/settings-shell";
import { useActiveOrganization } from "@/lib/use-active-organization";
import { FunctionsHttpError } from "@supabase/supabase-js";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  CircleUserRound,
  Cpu,
  Database,
  Inbox,
  KeyRound,
  Loader2,
  Mail,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  TerminalSquare,
  Trash2,
  Upload,
  Users,
  Workflow,
} from "lucide-react";

type NotificationPreferences = Record<string, boolean>;

async function extractEdgeFunctionError(error: unknown, fallback: string): Promise<string> {
  if (error instanceof FunctionsHttpError) {
    try {
      const body = await error.context.json();
      if (body?.error) return body.error;
    } catch {}
  }
  return fallback;
}

type Section =
  | "profile"
  | "organization"
  | "users"
  | "departments"
  | "correos"
  | "notifications"
  | "calendars"
  | "ai"
  | "automation"
  | "commands"
  | "security";

type SettingsData = {
  profile: {
    id: string;
    full_name: string | null;
    email: string | null;
    avatar_url: string | null;
    role: string;
    settings: Record<string, unknown>;
  };
  organization: {
    id: string;
    name: string;
    slug: string;
    settings: Record<string, unknown>;
  } | null;
  departments: Array<{
    id: string;
    name: string;
    description: string | null;
    email: string | null;
    is_active: boolean;
  }>;
  users: Array<{
    id: string;
    full_name: string | null;
    email: string | null;
    avatar_url: string | null;
    role: string;
    is_active: boolean;
    whatsapp_phone: string | null;
    auth_provider: string;
    department_id: string | null;
    last_sign_in_at: string | null;
  }>;
  owned_organizations: Array<{
    id: string;
    name: string;
    slug: string;
    members: Array<{
      id: string;
      full_name: string | null;
      email: string | null;
      avatar_url: string | null;
      role: string;
      is_active: boolean;
      department_id: string | null;
      department_name: string | null;
    }>;
  }>;
  conversations: Array<{ id: string; case_id: string | null; title: string | null; status: string; updated_at: string }>;
  cases: Array<{ id: string; case_number: number; title: string; status: string; updated_at: string }>;
  commands: Array<{ id: string; workflow_code: string; command_type: string; status: string; payload: Record<string, unknown>; idempotency_key: string; created_at: string; decision_id: string }>;
  email_connections: Array<{
    id: string;
    owner_type: "personal" | "department";
    user_id: string | null;
    department_id: string | null;
    provider: string;
    provider_account_email: string | null;
    status: string;
    last_synced_at: string | null;
    last_error: unknown;
    created_at: string;
  }>;
};

const fallbackData: SettingsData = {
  profile: {
    id: "",
    full_name: null,
    email: null,
    avatar_url: null,
    role: "agent",
    settings: {},
  },
  organization: {
    id: "",
    name: "",
    slug: "",
    settings: {},
  },
  departments: [],
  users: [],
  owned_organizations: [],
  conversations: [],
  cases: [],
  commands: [],
  email_connections: [],
};


const defaultNotificationPreferences: NotificationPreferences = {
  approval_required: true,
  urgent_case: true,
  workflow_failed: true,
  follow_up_due: true,
};

const sections: Array<Omit<SettingsSectionMeta, "id"> & { id: Section }> = [
  { id: "profile", label: "Perfil", description: "Identidad visible para tu equipo", icon: CircleUserRound, group: "personal" },
  { id: "notifications", label: "Notificaciones", description: "Eventos que requieren tu atención", icon: Mail, group: "personal" },
  { id: "security", label: "Seguridad", description: "Contraseña, sesiones y acceso", icon: ShieldCheck, group: "personal" },
  { id: "organization", label: "Espacio de trabajo", description: "Identidad y configuración del tenant", icon: Database, group: "organization" },
  { id: "users", label: "Usuarios y roles", description: "Miembros, invitaciones y permisos", icon: Users, group: "organization" },
  { id: "departments", label: "Departamentos", description: "Equipos que reciben casos y correo", icon: SlidersHorizontal, group: "organization" },
  { id: "correos", label: "Correos conectados", description: "Buzones personales y departamentales", icon: Inbox, group: "integrations" },
  { id: "calendars", label: "Calendarios", description: "Disponibilidad y agenda unificada", icon: CalendarDays, group: "integrations" },
  { id: "automation", label: "Automatización", description: "Ejecución entre Supabase y n8n", icon: Workflow, group: "integrations" },
  { id: "commands", label: "Comandos", description: "Órdenes autorizadas hacia workflows", icon: TerminalSquare, group: "operations" },
];

export default function SettingsPage() {
  const activeOrg = useActiveOrganization();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [section, setSection] = useState<Section>("profile");
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [calendarRefreshKey, setCalendarRefreshKey] = useState(0);
  const [data, setData] = useState<SettingsData>(fallbackData);
  const [profileName, setProfileName] = useState(
    fallbackData.profile.full_name || ""
  );
  const [profileTimezone, setProfileTimezone] = useState("");
  const [orgName, setOrgName] = useState(
    fallbackData.organization?.name || ""
  );
  const [orgSlug, setOrgSlug] = useState(
    fallbackData.organization?.slug || ""
  );
  const [orgTimezone, setOrgTimezone] = useState("");
  const [creatingNewOrganization, setCreatingNewOrganization] = useState(false);
  const [newOrgName, setNewOrgName] = useState("");
  const [newOrgSlug, setNewOrgSlug] = useState("");
  const [newOrgSlugEdited, setNewOrgSlugEdited] = useState(false);
  const [newOrgDepartment, setNewOrgDepartment] = useState("General");
  const [newOrgTimezone, setNewOrgTimezone] = useState("");
  const [departmentName, setDepartmentName] = useState("");
  const [departmentDescription, setDepartmentDescription] = useState("");
  const [departmentEmail, setDepartmentEmail] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [notificationPreferences, setNotificationPreferences] = useState<NotificationPreferences>(defaultNotificationPreferences);
  const [savedNotificationPreferences, setSavedNotificationPreferences] = useState<NotificationPreferences>(defaultNotificationPreferences);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [manualInvite, setManualInvite] = useState<{ email: string; name: string } | null>(null);
  const [manualInviteLink, setManualInviteLink] = useState<string | null>(null);
  const sectionRef = useRef<Section>(section);

  useEffect(() => {
    sectionRef.current = section;
  }, [section]);

  useEffect(() => {
    void (async () => {
      const client = createClient();
      const { data: { user } } = await client.auth.getUser();

      if (user) {
        setProfileName(user.user_metadata?.full_name || user.email?.split("@")[0] || "Usuario");
        setData((current) => ({
          ...current,
          profile: {
            ...current.profile,
            full_name: user.user_metadata?.full_name || user.email?.split("@")[0] || "Usuario",
            email: user.email || null,
          },
        }));
      }

      const { data: response } = await client.functions.invoke(
        "settings",
        {
          body: { operation: "get" },
        }
      );

      if (!response?.profile) {
        return;
      }

      const nextData = response as SettingsData;

      setData(nextData);
      setProfileName(nextData.profile.full_name || "");
      setAvatarUrl(nextData.profile.avatar_url || null);
      setOrgName(nextData.organization?.name || "");
      setOrgSlug(nextData.organization?.slug || "");
      const organizationSettings = nextData.organization?.settings;
      setOrgTimezone(
        organizationSettings && typeof organizationSettings.timezone === "string"
          ? organizationSettings.timezone
          : ""
      );

      const profileSettings = nextData.profile.settings;
      setProfileTimezone(
        profileSettings && typeof profileSettings.timezone === "string"
          ? profileSettings.timezone
          : ""
      );
      if (profileSettings && typeof profileSettings === "object") {
        const savedPreferences = (profileSettings as { notifications?: Record<string, boolean> }).notifications;
        if (savedPreferences) {
          const mergedPreferences = {
            ...defaultNotificationPreferences,
            ...savedPreferences,
          };
          setNotificationPreferences(mergedPreferences);
          setSavedNotificationPreferences(mergedPreferences);
        }
      }
      setSettingsLoaded(true);
    })();
  }, []);

  const refreshSettingsData = useCallback(async () => {
    const { data: response } = await createClient().functions.invoke("settings", { body: { operation: "get" } });
    if (response?.profile) setData(response as SettingsData);
  }, []);

  // When a provider OAuth popup finishes it posts the result params here and
  // closes itself: refresh the connections and reflect the params in the URL
  // so the connection panels show their toasts and error banners.
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      const payload = event.data as { type?: string; params?: Record<string, string> } | null;
      if (payload?.type !== OAUTH_RESULT_MESSAGE_TYPE || !payload.params) return;
      if (Object.keys(payload.params).length === 0) return;
      void refreshSettingsData();
      setCalendarRefreshKey((key) => key + 1);
      const resultSection = payload.params.email || payload.params.email_error
        ? "correos"
        : payload.params.calendar || payload.params.calendar_error
          ? "calendars"
          : sectionRef.current;
      setMobileDetailOpen(true);
      router.replace(activeOrg.path(`/settings?section=${resultSection}&${new URLSearchParams(payload.params).toString()}`));
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [router, refreshSettingsData, activeOrg]);

  const createOrganizationRequested = searchParams.get("create") === "1";
  const effectiveRole = activeOrg.role || data.profile.role || "viewer";
  const canCreateOrganization = activeOrg.role === "owner";

  useEffect(() => {
    if (!createOrganizationRequested) return;
    setSection("organization");
    setMobileDetailOpen(true);
    if (canCreateOrganization) setCreatingNewOrganization(true);
  }, [createOrganizationRequested, canCreateOrganization]);

  useEffect(() => {
    const requestedSection = searchParams.get("section") as Section | null;
    if (!requestedSection || !sections.some((item) => item.id === requestedSection)) return;
    if (!canAccessSettingsSection(effectiveRole, requestedSection)) return;
    setSection(requestedSection);
    setMobileDetailOpen(true);
  }, [searchParams, effectiveRole]);

  useEffect(() => {
    if (
      effectiveRole &&
      !canAccessSettingsSection(effectiveRole, section)
    ) {
      setSection("profile");
    }
  }, [effectiveRole, section]);

  const visibleSections = sections.filter((s) =>
    canAccessSettingsSection(effectiveRole, s.id)
  );

  function selectSection(nextSection: Section, openMobileDetail: boolean) {
    setSection(nextSection);
    setMessage(null);
    setMobileDetailOpen(openMobileDetail);
    window.history.replaceState(null, "", `${activeOrg.path("/settings")}?section=${nextSection}`);
  }

  const savedProfileTimezone = data.profile.settings && typeof data.profile.settings.timezone === "string"
    ? data.profile.settings.timezone
    : "";
  const profileDirty = settingsLoaded && (
    profileName !== (data.profile.full_name || "") ||
    profileTimezone !== savedProfileTimezone
  );
  const savedOrgTimezone = data.organization?.settings && typeof data.organization.settings.timezone === "string"
    ? data.organization.settings.timezone
    : "";
  const organizationDirty = settingsLoaded && (
    orgName !== (data.organization?.name || "") ||
    orgSlug !== (data.organization?.slug || "") ||
    orgTimezone !== savedOrgTimezone
  );
  const notificationsDirty = settingsLoaded &&
    JSON.stringify(notificationPreferences) !== JSON.stringify(savedNotificationPreferences);

  const stickySave = (() => {
    if (section === "profile" && profileDirty) {
      return {
        label: "1 cambio de perfil sin guardar.",
        onSave: () => void save("profile", { full_name: profileName, avatar_url: avatarUrl, timezone: profileTimezone.trim() }),
        onDiscard: () => {
          setProfileName(data.profile.full_name || "");
          setProfileTimezone(savedProfileTimezone);
        },
      };
    }
    if (section === "organization" && organizationDirty) {
      return {
        label: "Cambios de organización sin guardar.",
        onSave: () => {
          const nextSettings = { ...(data.organization?.settings || {}) };
          if (orgTimezone.trim()) nextSettings.timezone = orgTimezone.trim();
          else delete nextSettings.timezone;
          void save("organization", {
            name: orgName,
            slug: orgSlug,
            settings: nextSettings,
          });
        },
        onDiscard: () => {
          setOrgName(data.organization?.name || "");
          setOrgSlug(data.organization?.slug || "");
          setOrgTimezone(savedOrgTimezone);
        },
      };
    }
    if (section === "notifications" && notificationsDirty) {
      return {
        label: "Preferencias de notificación sin guardar.",
        onSave: () => void save("preferences", { preferences: notificationPreferences }),
        onDiscard: () => setNotificationPreferences(savedNotificationPreferences),
      };
    }
    return null;
  })();

  async function save(
    operation: string,
    payload: Record<string, unknown>
  ) {
    setSaving(true);
    setMessage(null);

    const { error } = await createClient().functions.invoke("settings", {
      body: {
        operation,
        ...payload,
      },
    });

    setSaving(false);

    if (!error) {
      if (operation === "profile") {
        setData((current) => ({
          ...current,
          profile: {
            ...current.profile,
            full_name: profileName,
            avatar_url: avatarUrl,
            settings: (() => {
              const nextSettings = { ...current.profile.settings };
              if (profileTimezone.trim()) nextSettings.timezone = profileTimezone.trim();
              else delete nextSettings.timezone;
              return nextSettings;
            })(),
          },
        }));
      }
      if (operation === "organization") {
        setData((current) => ({
          ...current,
          organization: current.organization
            ? {
                ...current.organization,
                name: orgName,
                slug: orgSlug,
                settings: (() => {
                  const nextSettings = { ...current.organization?.settings };
                  if (orgTimezone.trim()) nextSettings.timezone = orgTimezone.trim();
                  else delete nextSettings.timezone;
                  return nextSettings;
                })(),
              }
            : current.organization,
        }));
      }
      if (operation === "preferences") {
        setSavedNotificationPreferences(notificationPreferences);
      }
    }

    setMessage(
      error
        ? await extractEdgeFunctionError(error, "No se pudo guardar la configuración.")
        : "Cambios guardados correctamente."
    );
  }

  async function createOrganization() {
    if (!canCreateOrganization) {
      setMessage("Solo un owner puede crear organizaciones.");
      return;
    }
    if (!newOrgName.trim() || !newOrgSlug.trim()) {
      setMessage("Completa el nombre y el slug de la organización.");
      return;
    }

    setSaving(true);
    setMessage(null);

    const { data: response, error } = await createClient().functions.invoke("settings", {
      body: {
        operation: "create_organization",
        name: newOrgName.trim(),
        slug: newOrgSlug.trim().toLowerCase(),
        timezone: newOrgTimezone.trim() || null,
        initial_department_name: newOrgDepartment.trim() || "General",
      },
    });

    setSaving(false);

    if (error) {
      setMessage(await extractEdgeFunctionError(error, "No se pudo crear la organización."));
      return;
    }

    const slug = response?.organization?.slug || newOrgSlug.trim().toLowerCase();
    document.cookie = `last_org_slug=${slug}; path=/; max-age=${60 * 60 * 24 * 180}; samesite=lax`;
    router.push(`/${slug}/dashboard`);
    router.refresh();
  }

  async function inviteUser() {
    if (!inviteEmail.trim()) {
      return;
    }

    setSaving(true);
    setMessage(null);

    const { data: response, error } = await createClient().functions.invoke(
      "settings",
      {
        body: {
          operation: "invite_user",
          email: inviteEmail,
          full_name: inviteName.trim() || undefined,
        },
      }
    );

    setSaving(false);

    if (error) {
      setManualInvite({ email: inviteEmail.trim().toLowerCase(), name: inviteName.trim() });
      setMessage(await extractEdgeFunctionError(error, "No se pudo enviar la invitación."));
      return;
    }

    setManualInvite(null);
    setData((current) => ({
      ...current,
      users: [
        ...current.users,
        {
          id: response?.user_id || `pending-${inviteEmail}`,
          full_name: inviteName.trim() || null,
          email: inviteEmail,
          avatar_url: null,
          role: "agent",
          is_active: true,
          whatsapp_phone: null,
          auth_provider: "email",
          department_id: null,
          last_sign_in_at: null,
        },
      ],
    }));
    setInviteEmail("");
    setInviteName("");
    setMessage("Invitación enviada correctamente.");
  }

  async function createUserWithoutInvite() {
    if (!manualInvite) return;

    setSaving(true);
    setMessage(null);

    const { data: response, error } = await createClient().functions.invoke("settings", {
      body: {
        operation: "create_user_without_invite",
        email: manualInvite.email,
        full_name: manualInvite.name || undefined,
      },
    });

    setSaving(false);

    if (error) {
      setMessage(await extractEdgeFunctionError(error, "No se pudo crear el usuario."));
      return;
    }

    setData((current) => ({
      ...current,
      users: [
        ...current.users,
        {
          id: response?.user_id || `manual-${manualInvite.email}`,
          full_name: manualInvite.name || null,
          email: manualInvite.email,
          avatar_url: null,
          role: "agent",
          is_active: true,
          whatsapp_phone: null,
          auth_provider: "email",
          department_id: null,
          last_sign_in_at: null,
        },
      ],
    }));
    setInviteEmail("");
    setInviteName("");
    setManualInvite(null);
    setManualInviteLink(typeof response?.manual_invite_link === "string" ? response.manual_invite_link : null);
    setMessage(
      typeof response?.manual_invite_link === "string"
        ? "Usuario creado. Comparte el enlace de activación de un solo uso que aparece abajo."
        : "Usuario creado, pero no se pudo generar el enlace de activación; el usuario puede recuperar su acceso desde /forgot-password."
    );
  }

  async function deleteUser(userId: string) {
    setSaving(true);
    setMessage(null);

    const { error } = await createClient().functions.invoke("settings", {
      body: { operation: "user_delete", user_id: userId },
    });

    setSaving(false);

    if (error) {
      setMessage(await extractEdgeFunctionError(error, "No se pudo eliminar el usuario."));
      return;
    }

    setData((current) => ({
      ...current,
      users: current.users.filter((u) => u.id !== userId),
    }));
    setMessage("Usuario eliminado correctamente.");
  }

  async function createCommand(payload: Record<string, unknown>) {
    setSaving(true);
    setMessage(null);
    const { data: response, error } = await createClient().functions.invoke("settings", {
      body: { operation: "command_create", ...payload },
    });
    setSaving(false);
    if (error) {
      setMessage(await extractEdgeFunctionError(error, "No se pudo crear el comando."));
      return null;
    }
    if (response?.command) {
      setData((current) => ({ ...current, commands: [response.command, ...current.commands] }));
    }
    setMessage("Comando creado correctamente.");
    return response?.command || null;
  }

  async function addDepartment() {
    if (!departmentName.trim()) {
      return;
    }

    setSaving(true);

    const { data: response, error } = await createClient().functions.invoke(
      "settings",
      {
        body: {
          operation: "department",
          name: departmentName,
          description: departmentDescription,
          email: departmentEmail.trim() || null,
        },
      }
    );

    setSaving(false);

    if (error) {
      setMessage(await extractEdgeFunctionError(error, "No se pudo crear el departamento."));
      return;
    }

    if (response?.department) {
      setData((current) => ({
        ...current,
        departments: [...current.departments, response.department],
      }));
    }

    setDepartmentName("");
    setDepartmentDescription("");
    setDepartmentEmail("");
    setMessage("Departamento creado correctamente.");
  }

  async function uploadAvatar(file: File): Promise<string | null> {
    const client = createClient();
    const { data: { user } } = await client.auth.getUser();
    if (!user) return null;

    if (!activeOrg.organizationId) return null;

    // Validate file size (5MB limit from bucket config)
    if (file.size > 5 * 1024 * 1024) {
      setMessage("La imagen es demasiado grande. El límite es 5MB.");
      return null;
    }

    // Normalize MIME type — some browsers report image/jpg instead of image/jpeg
    const extToMime: Record<string, string> = {
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
      webp: "image/webp",
      gif: "image/gif",
    };
    const ext = (file.name.split(".").pop() || "").toLowerCase();
    const contentType = file.type || extToMime[ext] || "image/jpeg";

    const filePath = `${activeOrg.organizationId}/${user.id}/avatar-${Date.now()}.${ext || "jpg"}`;

    const { error: uploadError } = await client.storage
      .from("avatars")
      .upload(filePath, file, { upsert: true, contentType });

    if (uploadError) {
      setMessage(`No se pudo subir la imagen: ${uploadError.message}`);
      return null;
    }

    // The avatars bucket is private: store the authenticated proxy path
    // instead of a public object URL.
    return `/api/avatars/${filePath}`;
  }

  async function handleAvatarUpload(file: File) {
    setSaving(true);
    setMessage(null);
    const url = await uploadAvatar(file);
    setSaving(false);
    if (!url) return;
    setAvatarUrl(url);
    await save("profile", { full_name: profileName, avatar_url: url });
    setData((current) => ({ ...current, profile: { ...current.profile, avatar_url: url } }));
  }

  return (
    <div className="space-y-7">
      <Suspense fallback={null}>
        <OAuthReturnHandler />
      </Suspense>
       {mobileDetailOpen && (
        <div className="lg:hidden">
          <Button
            type="button"
            variant="outline"
            className="h-11 rounded-full border-border/80 bg-background px-4 font-medium shadow-sm"
            onClick={() => setMobileDetailOpen(false)}
          >
            <ChevronLeft className="h-4 w-4" />
            Volver a configuración
          </Button>
        </div>
      )}
      <div>
        <p className="font-mono text-[11px] uppercase tracking-[.18em] text-muted-foreground mb-3">
          Panel de Control
        </p>
        <h1 className="text-3xl font-semibold tracking-[-.04em]">
          Configuración
        </h1>
        <p className="text-muted-foreground mt-1.5">
          Administra tu espacio de trabajo y las reglas que protegen la operación.
        </p>
      </div>

      <OrgContextBar
        organizationName={activeOrg.user?.organizationName || data.organization?.name || ""}
        organizationSlug={activeOrg.organizationSlug || data.organization?.slug || orgSlug}
        role={effectiveRole}
        additionalOrganizations={data.owned_organizations.length}
      />

      {!mobileDetailOpen && (
        <MobileSettingsIndex
          sections={visibleSections}
          organizationName={activeOrg.user?.organizationName || data.organization?.name || "tu organización"}
          onSelect={(nextSection) => selectSection(nextSection as Section, true)}
        />
      )}

      <div className="grid min-w-0 gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        <div className="hidden lg:block">
          <SettingsNavigation
            sections={visibleSections}
            activeSection={section}
            onSelect={(nextSection) => selectSection(nextSection as Section, false)}
          />
        </div>

        <div className={cn("min-w-0 space-y-5", mobileDetailOpen ? "block" : "hidden lg:block")}>
          {section === "profile" && (
            <ProfileSection
              name={profileName}
              setName={setProfileName}
              timezone={profileTimezone}
              setTimezone={setProfileTimezone}
              email={data.profile.email || ""}
              role={data.profile.role}
              avatarUrl={avatarUrl}
              saving={saving}
              onAvatarUpload={handleAvatarUpload}
            />
          )}

          {section === "organization" && (
            <OrganizationSection
              name={orgName}
              setName={setOrgName}
              slug={orgSlug}
              setSlug={setOrgSlug}
              timezone={orgTimezone}
              setTimezone={setOrgTimezone}
              saving={saving}
              canCreateOrganization={canCreateOrganization}
              creatingNewOrganization={creatingNewOrganization}
              setCreatingNewOrganization={setCreatingNewOrganization}
              newOrgName={newOrgName}
              setNewOrgName={setNewOrgName}
              newOrgSlug={newOrgSlug}
              newOrgSlugEdited={newOrgSlugEdited}
              setNewOrgSlug={setNewOrgSlug}
              setNewOrgSlugEdited={setNewOrgSlugEdited}
              newOrgDepartment={newOrgDepartment}
              setNewOrgDepartment={setNewOrgDepartment}
              newOrgTimezone={newOrgTimezone}
              setNewOrgTimezone={setNewOrgTimezone}
              onCreateOrganization={() => void createOrganization()}
            />
          )}

          {section === "users" && (
            <UsersSection
              users={data.users}
              departments={data.departments}
              ownedOrganizations={data.owned_organizations}
              showOwnedOrganizations={activeOrg.role === "owner"}
              onRoleChange={(userId, role) =>
                void save("user_role", {
                  user_id: userId,
                  role,
                })
              }
              onWhatsAppChange={(userId, whatsappPhone) =>
                void save("whatsapp_phone", {
                  user_id: userId,
                  whatsapp_phone: whatsappPhone,
                })
              }
              onDepartmentChange={(userId, departmentId) =>
                void save("user_department", {
                  user_id: userId,
                  department_id: departmentId,
                })
              }
              inviteEmail={inviteEmail}
              setInviteEmail={setInviteEmail}
              inviteName={inviteName}
              setInviteName={setInviteName}
              onInvite={() => void inviteUser()}
              manualInvite={manualInvite}
              manualInviteLink={manualInviteLink}
              onDismissManualInviteLink={() => setManualInviteLink(null)}
              onCreateWithoutInvite={() => void createUserWithoutInvite()}
              onDelete={(userId) => void deleteUser(userId)}
              currentUserId={data.profile.id}
              canEditSelfDepartment={effectiveRole === "owner" || effectiveRole === "admin"}
            />
          )}

          {section === "departments" && (
            <DepartmentsSection
              departments={data.departments}
              name={departmentName}
              setName={setDepartmentName}
              description={departmentDescription}
              setDescription={setDepartmentDescription}
              email={departmentEmail}
              setEmail={setDepartmentEmail}
              saving={saving}
              onAdd={() => void addDepartment()}
            />
          )}

          {section === "correos" && (
            <>
              <SectionHeading
                eyebrow="Integraciones"
                title="Correos conectados"
                description="Conecta tu buzón personal (Microsoft 365 o Gmail) para leer y enviar correo desde la plataforma. Los buzones de departamento son de solo lectura."
              />
              <Suspense fallback={null}>
                <EmailConnectionsPanel
                  connections={data.email_connections}
                  departments={data.departments}
                  currentUserId={data.profile.id}
                  role={effectiveRole}
                  onRefresh={() => void refreshSettingsData()}
                />
              </Suspense>
            </>
          )}

          {section === "notifications" && (
            <NotificationsSection
              preferences={notificationPreferences}
              setPreferences={setNotificationPreferences}
            />
          )}
          {section === "calendars" && (
            <>
              <SectionHeading
                eyebrow="Integraciones"
                title="Calendarios conectados"
                description="Conecta Google Calendar y Outlook para unificar tu agenda y agendar reuniones con aprobación."
              />
              <Suspense fallback={null}>
                <CalendarConnectionsPanel refreshKey={calendarRefreshKey} />
              </Suspense>
            </>
          )}
          {section === "ai" && <AISection />}
          {section === "automation" && <AutomationSection />}
          {section === "commands" && (
            <CommandsSection
              conversations={data.conversations}
              cases={data.cases}
              commands={data.commands}
              saving={saving}
              onCreate={createCommand}
            />
          )}
          {section === "security" && <SecuritySection role={effectiveRole} />}

          {stickySave && (
            <StickySaveBar
              label={stickySave.label}
              saving={saving}
              onDiscard={stickySave.onDiscard}
              onSave={stickySave.onSave}
            />
          )}

          {message && (
            <p
              role="status"
              className="flex items-center gap-2 text-xs text-success"
            >
              <Check className="h-4 w-4" />
              {message}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function SectionHeading({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <div className="mb-5">
      <p className="font-mono text-[10px] uppercase tracking-[.16em] text-muted-foreground">
        {eyebrow}
      </p>
      <h2 className="text-xl font-semibold tracking-tight mt-2">{title}</h2>
      <p className="text-sm text-muted-foreground mt-1">{description}</p>
    </div>
  );
}

function ProfileSection({
  name,
  setName,
  timezone,
  setTimezone,
  email,
  role,
  avatarUrl,
  saving,
  onAvatarUpload,
}: {
  name: string;
  setName: (value: string) => void;
  timezone: string;
  setTimezone: (value: string) => void;
  email: string;
  role: string;
  avatarUrl: string | null;
  saving: boolean;
  onAvatarUpload: (file: File) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const initials = (name || "?")
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <>
      <SectionHeading
        eyebrow="Personal"
        title="Perfil"
        description="Actualiza la información que utiliza tu equipo para identificarte."
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Información personal</CardTitle>
        </CardHeader>

        <CardContent className="space-y-5">
          <div className="flex items-center gap-4 pb-4 border-b">
            <div className="relative group">
              <Avatar className="h-14 w-14">
                <AvatarImage src={avatarUrl || undefined} alt={name || "Avatar"} />
                <AvatarFallback className="bg-primary/15 text-lg font-semibold text-primary">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={saving}
                className="absolute inset-0 flex items-center justify-center rounded-full bg-black/40 opacity-0 transition-opacity group-hover:opacity-100 disabled:opacity-50"
                aria-label="Cambiar avatar"
              >
                <Upload className="h-4 w-4 text-white" />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) onAvatarUpload(file);
                  event.target.value = "";
                }}
              />
            </div>
            <div>
              <p className="text-sm font-medium">{name || "Tu nombre"}</p>
              <p className="text-xs text-muted-foreground mt-1">
                {avatarUrl ? "Click para cambiar tu avatar" : "Avatar generado a partir de tus iniciales"}
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="full-name">Nombre completo</Label>
              <Input
                id="full-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="profile-email">Correo electrónico</Label>
              <Input id="profile-email" value={email} disabled />
            </div>

            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="profile-timezone">Zona horaria personal</Label>
              <Input
                id="profile-timezone"
                value={timezone}
                onChange={(event) => setTimezone(event.target.value)}
                placeholder="America/Mexico_City"
              />
              <p className="text-[11px] text-muted-foreground">
                Opcional. Tiene prioridad sobre la zona del navegador y de la organización para tus fechas personales.
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium">Rol actual</p>
              <p className="text-xs text-muted-foreground mt-1">
                Tu rol determina las acciones disponibles.
              </p>
            </div>
            <Badge variant="info">{roleLabel(role)}</Badge>
          </div>

        </CardContent>
      </Card>
    </>
  );
}

function OrganizationSection({
  name,
  setName,
  slug,
  setSlug,
  timezone,
  setTimezone,
  saving,
  canCreateOrganization,
  creatingNewOrganization,
  setCreatingNewOrganization,
  newOrgName,
  setNewOrgName,
  newOrgSlug,
  newOrgSlugEdited,
  setNewOrgSlug,
  setNewOrgSlugEdited,
  newOrgDepartment,
  setNewOrgDepartment,
  newOrgTimezone,
  setNewOrgTimezone,
  onCreateOrganization,
}: {
  name: string;
  setName: (value: string) => void;
  slug: string;
  setSlug: (value: string) => void;
  timezone: string;
  setTimezone: (value: string) => void;
  saving: boolean;
  canCreateOrganization: boolean;
  creatingNewOrganization: boolean;
  setCreatingNewOrganization: (value: boolean) => void;
  newOrgName: string;
  setNewOrgName: (value: string) => void;
  newOrgSlug: string;
  newOrgSlugEdited: boolean;
  setNewOrgSlug: (value: string) => void;
  setNewOrgSlugEdited: (value: boolean) => void;
  newOrgDepartment: string;
  setNewOrgDepartment: (value: string) => void;
  newOrgTimezone: string;
  setNewOrgTimezone: (value: string) => void;
  onCreateOrganization: () => void;
}) {
  return (
    <>
      <SectionHeading
        eyebrow="Espacio de trabajo"
        title="Organización"
        description="Define la identidad y el espacio de trabajo de tu equipo."
      />

      {canCreateOrganization && !creatingNewOrganization && (
        <div className="mb-5 rounded-xl border border-dashed p-4 sm:flex sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium">Crear una nueva organización</p>
            <p className="text-xs text-muted-foreground mt-1">
              Disponible porque tu rol en esta organización es owner.
            </p>
          </div>
          <Button variant="outline" className="mt-3 sm:mt-0" onClick={() => setCreatingNewOrganization(true)}>
            <Plus className="h-4 w-4" />
            Nueva organización
          </Button>
        </div>
      )}

      {canCreateOrganization && creatingNewOrganization && (
        <Card className="mb-5">
          <CardHeader>
            <CardTitle className="text-sm">Nueva organización</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="new-org-name">Nombre</Label>
                <Input
                  id="new-org-name"
                  value={newOrgName}
                  onChange={(event) => {
                    const value = event.target.value;
                    setNewOrgName(value);
                    if (!newOrgSlugEdited) {
                      setNewOrgSlug(value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""));
                    }
                  }}
                  placeholder="Acme Logistics"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-org-slug">Slug</Label>
                <Input
                  id="new-org-slug"
                  value={newOrgSlug}
                  onChange={(event) => {
                    setNewOrgSlugEdited(true);
                    setNewOrgSlug(event.target.value.toLowerCase());
                  }}
                  placeholder="acme-logistics"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-org-department">Departamento inicial</Label>
                <Input
                  id="new-org-department"
                  value={newOrgDepartment}
                  onChange={(event) => setNewOrgDepartment(event.target.value)}
                  placeholder="General"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-org-timezone">Zona horaria opcional</Label>
                <Input
                  id="new-org-timezone"
                  value={newOrgTimezone}
                  onChange={(event) => setNewOrgTimezone(event.target.value)}
                  placeholder="America/Mexico_City"
                />
              </div>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button onClick={onCreateOrganization} disabled={saving}>
                {saving ? <Loader2 className="animate-spin" /> : <Plus />}
                Crear organización
              </Button>
              <Button variant="outline" onClick={() => setCreatingNewOrganization(false)} disabled={saving}>
                Cancelar
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="space-y-5 p-4 sm:p-6">
          <div className="space-y-2">
            <Label htmlFor="org-name">Nombre de la organización</Label>
            <Input
              id="org-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="org-slug">Slug</Label>
            <Input
              id="org-slug"
              value={slug}
              onChange={(event) => setSlug(event.target.value.toLowerCase())}
            />
            <p className="text-[11px] text-muted-foreground">
              Solo letras minúsculas, números y guiones.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="org-timezone">Zona horaria de la organización</Label>
            <Input
              id="org-timezone"
              value={timezone}
              onChange={(event) => setTimezone(event.target.value)}
              placeholder="America/Mexico_City"
            />
            <p className="text-[11px] text-muted-foreground">
              Se usa como respaldo cuando el usuario no tiene zona personal ni cookie del navegador.
            </p>
          </div>

          <div className="rounded-lg border bg-muted/30 p-4 flex items-start gap-3">
            <Database className="h-4 w-4 text-muted-foreground mt-0.5" />
            <div>
              <p className="text-xs font-medium">Multi-tenant activo</p>
              <p className="text-xs text-muted-foreground mt-1">
                Los datos están aislados por organización mediante RLS de Supabase.
              </p>
            </div>
          </div>

        </CardContent>
      </Card>
    </>
  );
}

const memberRoleLabels: Record<string, string> = {
  owner: "Propietario",
  admin: "Administrador",
  manager: "Supervisor",
  agent: "Agente",
  viewer: "Observador",
};

function UsersSection({
  users,
  departments,
  ownedOrganizations,
  showOwnedOrganizations,
  onRoleChange,
  onWhatsAppChange,
  onDepartmentChange,
  inviteEmail,
  setInviteEmail,
  inviteName,
  setInviteName,
  onInvite,
  manualInvite,
  manualInviteLink,
  onDismissManualInviteLink,
  onCreateWithoutInvite,
  onDelete,
  currentUserId,
  canEditSelfDepartment,
}: {
  users: SettingsData["users"];
  departments: SettingsData["departments"];
  ownedOrganizations: SettingsData["owned_organizations"];
  showOwnedOrganizations: boolean;
  onRoleChange: (userId: string, role: string) => void;
  onWhatsAppChange: (userId: string, whatsappPhone: string | null) => void;
  onDepartmentChange: (userId: string, departmentId: string | null) => void;
  inviteEmail: string;
  setInviteEmail: (value: string) => void;
  inviteName: string;
  setInviteName: (value: string) => void;
  onInvite: () => void;
  manualInvite: { email: string; name: string } | null;
  manualInviteLink: string | null;
  onDismissManualInviteLink: () => void;
  onCreateWithoutInvite: () => void;
  onDelete: (userId: string) => void;
  currentUserId: string;
  canEditSelfDepartment: boolean;
}) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  function handleDeleteClick(userId: string) {
    if (confirmDeleteId === userId) {
      onDelete(userId);
      setConfirmDeleteId(null);
    } else {
      setConfirmDeleteId(userId);
    }
  }

  return (
    <>
      <SectionHeading
        eyebrow="Control de acceso"
        title="Usuarios y roles"
        description="Administra el acceso de los miembros de tu organización."
      />

      <Card>
        <CardContent className="p-0">
          <div className="space-y-3 p-3 sm:space-y-0 sm:p-0 sm:divide-y">
            {users.map((user) => {
              const isInvited = !user.last_sign_in_at;
              const isSelf = user.id === currentUserId;
              const selfDepartmentLocked = isSelf && !canEditSelfDepartment;

              return (
              <div
                key={user.id}
                className="rounded-2xl border bg-card p-4 shadow-sm sm:rounded-none sm:border-0 sm:p-0 sm:shadow-none"
              >
                <div className="grid gap-4 sm:grid-cols-2 sm:px-5 sm:py-4 xl:grid-cols-[minmax(190px,1.35fr)_minmax(150px,.9fr)_minmax(150px,.9fr)_minmax(120px,.75fr)_auto] xl:items-center">
                  <div className="flex min-w-0 items-center gap-3 sm:col-span-2 xl:col-span-1">
                    <Avatar className="h-10 w-10 shrink-0">
                      <AvatarImage src={user.avatar_url || undefined} alt={user.full_name || "Avatar"} />
                      <AvatarFallback className="bg-muted text-xs font-semibold">
                        {(user.full_name || "?")
                          .split(" ")
                          .map((part) => part[0])
                          .join("")
                          .slice(0, 2)}
                      </AvatarFallback>
                    </Avatar>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{user.full_name || "Sin nombre"}</p>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {user.email}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-[10px] font-semibold uppercase tracking-[.12em] text-muted-foreground sm:hidden">
                      WhatsApp
                    </span>
                    <Input
                      aria-label={`WhatsApp de ${user.full_name || user.email}`}
                      defaultValue={user.whatsapp_phone || ""}
                      onBlur={(event) => onWhatsAppChange(user.id, event.target.value.trim() || null)}
                      placeholder="whatsapp:+521..."
                      className="h-10 w-full text-xs"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-[10px] font-semibold uppercase tracking-[.12em] text-muted-foreground sm:hidden">
                      Departamento
                    </span>
                    <select
                      aria-label={`Departamento de ${user.full_name || user.email}`}
                      defaultValue={user.department_id || ""}
                      disabled={selfDepartmentLocked}
                      title={selfDepartmentLocked ? "Solo owner/admin puede cambiar su propio departamento." : undefined}
                      onChange={(event) =>
                        onDepartmentChange(
                          user.id,
                          event.target.value || null
                        )
                      }
                      className="h-10 w-full rounded-md border bg-background px-3 text-xs disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <option value="">Sin departamento</option>
                      {departments.map((department) => (
                        <option key={department.id} value={department.id}>
                          {department.name}
                        </option>
                      ))}
                    </select>
                    {selfDepartmentLocked && (
                      <p className="text-[10px] leading-snug text-muted-foreground">
                        Tu departamento solo lo puede cambiar un owner/admin.
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-[10px] font-semibold uppercase tracking-[.12em] text-muted-foreground sm:hidden">
                      Rol
                    </span>
                    <select
                      aria-label={`Rol de ${user.full_name || user.email}`}
                      defaultValue={user.role}
                      onChange={(event) =>
                        onRoleChange(user.id, event.target.value)
                      }
                      className="h-10 w-full rounded-md border bg-background px-3 text-xs"
                    >
                      <option value="owner">Propietario</option>
                      <option value="admin">Administrador</option>
                      <option value="manager">Supervisor</option>
                      <option value="agent">Agente</option>
                      <option value="viewer">Observador</option>
                    </select>
                  </div>

                  <div className="flex items-center justify-between gap-3 border-t pt-3 sm:col-span-2 xl:col-span-1 xl:justify-end xl:border-0 xl:pt-0">
                    {isInvited ? (
                      <Badge variant="warning">Invitado</Badge>
                    ) : (
                      <Badge variant={user.is_active ? "success" : "secondary"}>
                        {user.is_active ? "Activo" : "Inactivo"}
                      </Badge>
                    )}

                    <Button
                      variant={confirmDeleteId === user.id ? "destructive" : "ghost"}
                      size="sm"
                      className={confirmDeleteId === user.id ? "h-10 px-3" : "h-10 w-10 shrink-0 px-0"}
                      disabled={isSelf}
                      onClick={() => handleDeleteClick(user.id)}
                      aria-label={`Eliminar usuario ${user.full_name || user.email || ""}`}
                      title={isSelf ? "No puedes eliminar tu propia cuenta" : undefined}
                    >
                      {confirmDeleteId === user.id ? (
                        "¿Confirmar?"
                      ) : (
                        <Trash2 className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                </div>
              </div>
              );
            })}
          </div>

          <div className="p-5 border-t space-y-3">
            <p className="text-xs font-semibold">Invitar usuario</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                type="text"
                value={inviteName}
                onChange={(event) => setInviteName(event.target.value)}
                placeholder="Nombre completo"
                className="sm:max-w-48"
              />
              <Input
                type="email"
                value={inviteEmail}
                onChange={(event) => setInviteEmail(event.target.value)}
                placeholder="correo@empresa.com"
              />
              <Button
                variant="outline"
                onClick={onInvite}
                disabled={!inviteEmail.trim()}
              >
                <Plus />
                Enviar invitación
              </Button>
            </div>

            {manualInvite ? (
              <div className="rounded-md border border-warning/30 bg-warning/10 p-3 text-xs">
                <p className="font-medium">No se pudo enviar el correo a {manualInvite.email}.</p>
                <p className="mt-1 text-muted-foreground">
                  Puedes crear el usuario de todos modos y compartirle manualmente un enlace de activación de un solo uso.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-3"
                  onClick={onCreateWithoutInvite}
                >
                  Crear usuario sin enviar correo
                </Button>
              </div>
            ) : null}

            {manualInviteLink ? (
              <div className="rounded-md border border-success/30 bg-success/10 p-3 text-xs">
                <p className="font-medium">Enlace de activación (un solo uso):</p>
                <p className="mt-1 break-all font-mono text-[11px] text-muted-foreground select-all">{manualInviteLink}</p>
                <div className="mt-3 flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      void navigator.clipboard.writeText(manualInviteLink);
                      toast.success("Enlace copiado. Compártelo solo con la persona invitada.");
                    }}
                  >
                    Copiar enlace
                  </Button>
                  <Button type="button" variant="ghost" onClick={onDismissManualInviteLink}>
                    Ocultar
                  </Button>
                </div>
                <p className="mt-2 text-muted-foreground">
                  El enlace autentica a la persona invitada y le permite crear su contraseña. Trátalo como una contraseña temporal.
                </p>
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {showOwnedOrganizations ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Miembros de otras organizaciones</CardTitle>
            <p className="text-xs text-muted-foreground">
              Solo lectura. Incluye organizaciones distintas a la activa donde también eres propietario.
            </p>
          </CardHeader>
          <CardContent className="p-0">
            {ownedOrganizations.length === 0 ? (
              <div className="px-5 py-4 text-xs text-muted-foreground">
                No perteneces como propietario a otras organizaciones.
              </div>
            ) : (
              <div className="divide-y">
                {ownedOrganizations.map((organization) => (
                  <div key={organization.id} className="px-5 py-4">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{organization.name}</p>
                        <p className="truncate text-xs text-muted-foreground">/{organization.slug}</p>
                      </div>
                      <Badge variant="secondary">{organization.members.length} miembros</Badge>
                    </div>

                    <div className="space-y-2">
                      {organization.members.map((member) => (
                        <div key={`${organization.id}-${member.id}`} className="flex items-center gap-3 rounded-md border px-3 py-2">
                          <Avatar className="h-7 w-7">
                            <AvatarImage src={member.avatar_url || undefined} alt={member.full_name || "Avatar"} />
                            <AvatarFallback className="text-[11px] font-semibold">
                              {(member.full_name || "?")
                                .split(" ")
                                .map((part) => part[0])
                                .join("")
                                .slice(0, 2)}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium">{member.full_name || "Sin nombre"}</p>
                            <p className="truncate text-[11px] text-muted-foreground">{member.email}</p>
                          </div>
                          <div className="hidden sm:block text-right">
                            <p className="text-[11px] text-muted-foreground">{member.department_name || "Sin departamento"}</p>
                          </div>
                          <div className="flex flex-col items-end gap-0.5">
                            <Badge variant="info">{memberRoleLabels[member.role] || member.role}</Badge>
                            <span className="text-[10px] text-muted-foreground">{member.is_active ? "Activo" : "Inactivo"}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}

function DepartmentsSection({
  departments,
  name,
  setName,
  description,
  setDescription,
  email,
  setEmail,
  saving,
  onAdd,
}: {
  departments: SettingsData["departments"];
  name: string;
  setName: (value: string) => void;
  description: string;
  setDescription: (value: string) => void;
  email: string;
  setEmail: (value: string) => void;
  saving: boolean;
  onAdd: () => void;
}) {
  return (
    <>
      <SectionHeading
        eyebrow="Espacio de trabajo"
        title="Departamentos"
        description="Organiza los casos por equipos y responsabilidades. El correo del departamento recibe el correo entrante de clientes y otras áreas."
      />

      <Card>
        <CardContent className="p-0">
          <div className="space-y-3 p-3 sm:space-y-0 sm:p-0 sm:divide-y">
            {departments.map((department) => (
              <div
                key={department.id}
                className="rounded-2xl border bg-card p-4 shadow-sm sm:rounded-none sm:border-0 sm:p-0 sm:shadow-none"
              >
                <div className="sm:px-5 sm:py-4">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                      <Users className="h-4 w-4" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{department.name}</p>
                          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                            {department.description || "Sin descripción"}
                          </p>
                        </div>
                        <Badge
                          variant={department.is_active ? "success" : "secondary"}
                          className="shrink-0"
                        >
                          {department.is_active ? "Activo" : "Inactivo"}
                        </Badge>
                      </div>

                      <div className="mt-3 flex items-start gap-2 rounded-lg bg-muted/45 px-3 py-2 text-xs text-muted-foreground">
                        <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span className="min-w-0 break-all leading-relaxed">
                          {department.email || "Sin correo de departamento"}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="border-t bg-muted/20 p-4 sm:p-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold">Nuevo departamento</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Crea un equipo para enrutar casos, correo y responsabilidades.
                </p>
              </div>
              <div className="hidden h-9 w-9 items-center justify-center rounded-full bg-background text-muted-foreground sm:flex">
                <Plus className="h-4 w-4" />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="new-department-name" className="text-xs">Nombre</Label>
                <Input
                  id="new-department-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Operaciones"
                  className="h-10 bg-background"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-department-description" className="text-xs">Descripción</Label>
                <Input
                  id="new-department-description"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Coordinación de rutas y entregas"
                  className="h-10 bg-background"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="new-department-email" className="text-xs">Correo del departamento</Label>
                <Input
                  id="new-department-email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="operaciones@empresa.com (opcional)"
                  type="email"
                  className="h-10 bg-background"
                />
              </div>
            </div>

            <Button className="mt-4 h-10 w-full sm:w-fit" onClick={onAdd} disabled={saving || !name.trim()}>
              {saving ? <Loader2 className="animate-spin" /> : <Plus />}
              Añadir departamento
            </Button>
          </div>
        </CardContent>
      </Card>
    </>
  );
}

function NotificationsSection({
  preferences,
  setPreferences,
}: {
  preferences: Record<string, boolean>;
  setPreferences: (preferences: Record<string, boolean>) => void;
}) {
  const notifications = [
    [
      "approval_required",
      "Aprobaciones requeridas",
      "Cuando un agente necesita una decisión humana.",
    ],
    [
      "urgent_case",
      "Casos urgentes",
      "Cuando un caso es clasificado como urgente o crítico.",
    ],
    [
      "workflow_failed",
      "Flujo fallido",
      "Cuando una automatización no puede completar su ejecución.",
    ],
    [
      "follow_up_due",
      "Seguimientos vencidos",
      "Cuando una fecha de seguimiento ha pasado.",
    ],
  ];

  return (
    <>
      <SectionHeading
        eyebrow="Preferencias"
        title="Notificaciones"
        description="Controla qué eventos requieren tu atención inmediata."
      />

      <Card>
        <CardContent className="divide-y p-0">
          {notifications.map(([key, title, description]) => (
            <div key={key} className="flex items-center gap-4 px-5 py-4">
              <div className="flex-1">
                <p className="text-sm font-medium">{title}</p>
                <p className="text-xs text-muted-foreground mt-1">{description}</p>
              </div>
              <SettingsToggle
                checked={Boolean(preferences[key])}
                onCheckedChange={(checked) =>
                  setPreferences({
                    ...preferences,
                    [key]: checked,
                  })
                }
                label={title}
              />
            </div>
          ))}
        </CardContent>
      </Card>
    </>
  );
}

function AISection() {
  return (
    <>
      <SectionHeading
        eyebrow="Capa de inteligencia"
        title="Configuración de IA"
        description="La IA se ejecuta de forma segura a través de n8n y Edge Functions."
      />

      <Card>
        <CardContent className="space-y-5 p-4 sm:p-6">
          <div className="flex items-center justify-between rounded-lg border p-4">
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-lg bg-primary/15 text-primary flex items-center justify-center">
                <Cpu className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-medium">OpenAI</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Proveedor conectado mediante n8n
                </p>
              </div>
            </div>

            <Badge variant="success">
              <span className="h-1.5 w-1.5 rounded-full bg-success mr-1.5" />
              Conectado
            </Badge>
          </div>

          <div className="space-y-2">
            <Label>Modelo</Label>
            <select
              defaultValue="gpt-4o-mini"
              className="h-9 w-full rounded-md border bg-background px-3 text-sm"
            >
              <option value="gpt-4o-mini">GPT-4o mini</option>
              <option value="gpt-4o">GPT-4o</option>
            </select>
          </div>

          <div className="rounded-lg bg-muted/40 p-4 flex gap-3">
            <KeyRound className="h-4 w-4 text-muted-foreground shrink-0" />
            <p className="text-xs text-muted-foreground leading-relaxed">
              La API key está almacenada en las credenciales seguras de n8n.
              Nunca se transmite al navegador ni se muestra en esta interfaz.
            </p>
          </div>
        </CardContent>
      </Card>
    </>
  );
}

function AutomationSection() {
  const settings = [
    [
      "Ejecución de workflows",
      "Las acciones pendientes se envían a n8n automáticamente.",
    ],
    [
      "Reintentos de entrega",
      "PE10 reintenta entregas fallidas según la política configurada.",
    ],
    [
      "Registro de ejecuciones",
      "Cada ejecución se persiste en workflow_executions.",
    ],
  ];

  return (
    <>
      <SectionHeading
        eyebrow="Orquestación"
        title="Configuración de automatizaciones"
        description="Controla cómo se comunican Supabase, n8n y tus flujos."
      />

      <Card>
        <CardContent className="space-y-4 p-4 sm:p-6">
          {settings.map(([title, description]) => (
            <div
              key={title}
              className="flex items-center justify-between gap-4 rounded-lg border p-4"
            >
              <div>
                <p className="text-sm font-medium">{title}</p>
                <p className="text-xs text-muted-foreground mt-1">
                  {description}
                </p>
              </div>
              <AutomationToggle label={title} />
            </div>
          ))}
        </CardContent>
      </Card>
    </>
  );
}


function AutomationToggle({ label }: { label: string }) {
  const [enabled, setEnabled] = useState(true);
  return <SettingsToggle checked={enabled} onCheckedChange={setEnabled} label={label} />;
}

function CommandsSection({
  conversations,
  cases,
  commands,
  saving,
  onCreate,
}: {
  conversations: SettingsData["conversations"];
  cases: SettingsData["cases"];
  commands: SettingsData["commands"];
  saving: boolean;
  onCreate: (payload: Record<string, unknown>) => Promise<unknown>;
}) {
  const [mode, setMode] = useState<"pe03" | "advanced">("pe03");
  const [conversationId, setConversationId] = useState("");
  const [caseId, setCaseId] = useState("");
  const [draft, setDraft] = useState("");
  const [workflowCode, setWorkflowCode] = useState("PE03");
  const [commandType, setCommandType] = useState("PREPARE_EMAIL_DRAFT");
  const [advancedInput, setAdvancedInput] = useState('{\n  "draft": ""\n}');
  const [idempotencyKey, setIdempotencyKey] = useState("");

  const searchConversations = async (query: string) => conversations
    .filter((item) => `${item.title || "Sin título"} ${item.id}`.toLowerCase().includes(query.toLowerCase()))
    .map((item) => ({ value: item.id, label: item.title || "Conversación sin título", description: item.id }));
  const searchCases = async (query: string) => cases
    .filter((item) => `${item.case_number} ${item.title} ${item.id}`.toLowerCase().includes(query.toLowerCase()))
    .map((item) => ({ value: item.id, label: `Caso #${item.case_number} · ${item.title}`, description: item.status }));
  const searchWorkflows = async (query: string) => [
    ["PE01", "Recepción de Outlook"], ["PE03", "Orquestador de respuestas"], ["PE05", "Monitor de enviados"],
    ["PE07", "Entrega"], ["PE08", "Comandos del asistente"], ["PE10", "Acuse de entrega"], ["PE13", "Conversación de casos"],
  ].filter(([code, label]) => `${code} ${label}`.toLowerCase().includes(query.toLowerCase()))
    .map(([code, label]) => ({ value: code, label: `${code} · ${label}` }));

  async function submitPE03(event: FormEvent) {
    event.preventDefault();
    if (!conversationId || !draft.trim()) return;
    const result = await onCreate({ workflow_code: "PE03", command_type: "PREPARE_EMAIL_DRAFT", conversation_id: conversationId, case_id: caseId || null, input_data: { draft: draft.trim() }, idempotency_key: idempotencyKey.trim() || undefined });
    if (result) { setDraft(""); setIdempotencyKey(""); }
  }

  async function submitAdvanced(event: FormEvent) {
    event.preventDefault();
    try {
      const inputData = JSON.parse(advancedInput);
      const result = await onCreate({ workflow_code: workflowCode, command_type: commandType, conversation_id: conversationId || null, case_id: caseId || null, input_data: inputData, idempotency_key: idempotencyKey.trim() || undefined });
      if (result) { setAdvancedInput('{\n  "draft": ""\n}'); setIdempotencyKey(""); }
    } catch { return; }
  }

  return (
    <>
      <SectionHeading eyebrow="Control de ejecución" title="Comandos" description="Crea órdenes autorizadas para ejecutar flujos desde n8n." />
      <div className="flex gap-2 border-b">
        <Button type="button" variant={mode === "pe03" ? "default" : "ghost"} onClick={() => setMode("pe03")}>PE03 guiado</Button>
        <Button type="button" variant={mode === "advanced" ? "default" : "ghost"} onClick={() => setMode("advanced")}>Comando avanzado</Button>
      </div>
      <Card>
        <CardHeader><CardTitle>{mode === "pe03" ? "Preparar borrador de email" : "Crear comando genérico"}</CardTitle></CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={mode === "pe03" ? submitPE03 : submitAdvanced}>
            {mode === "advanced" && <>
              <div className="space-y-2"><Label>Workflow</Label><SearchableCombobox value={workflowCode} onChange={setWorkflowCode} onSearch={searchWorkflows} placeholder="Selecciona un workflow" aria-label="Workflow" /></div>
              <div className="space-y-2"><Label>Tipo de comando</Label><Input value={commandType} onChange={(event) => setCommandType(event.target.value)} required /></div>
            </>}
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2"><Label>Conversación{mode === "pe03" && " *"}</Label><SearchableCombobox value={conversationId} onChange={setConversationId} onSearch={searchConversations} placeholder="Buscar conversación" emptyMessage="No hay conversaciones disponibles." aria-label="Conversación" /></div>
              <div className="space-y-2"><Label>Caso</Label><SearchableCombobox value={caseId} onChange={setCaseId} onSearch={searchCases} placeholder="Buscar caso (opcional)" emptyMessage="No hay casos disponibles." aria-label="Caso" /></div>
            </div>
            {mode === "pe03" ? <div className="space-y-2"><Label>Instrucción del borrador *</Label><textarea className="min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Describe la respuesta que debe preparar la IA..." required /></div> : <div className="space-y-2"><Label>Input data JSON *</Label><textarea className="min-h-40 w-full rounded-md border bg-background px-3 py-2 font-mono text-xs" value={advancedInput} onChange={(event) => setAdvancedInput(event.target.value)} required /></div>}
            <div className="space-y-2"><Label>Idempotency key</Label><Input value={idempotencyKey} onChange={(event) => setIdempotencyKey(event.target.value)} placeholder="Opcional; se genera automáticamente" /></div>
            <Button type="submit" disabled={saving || (mode === "pe03" && (!conversationId || !draft.trim()))}>{saving ? <Loader2 className="animate-spin" /> : <Plus />} Crear comando</Button>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Últimos comandos</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {!commands.length ? (
            <p className="text-sm text-muted-foreground">Todavía no hay comandos creados.</p>
          ) : (
            commands.slice(0, 10).map((command) => (
              <div key={command.id} className="flex items-center justify-between gap-4 rounded-lg border p-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{command.workflow_code} · {command.command_type}</p>
                  <p className="truncate text-xs text-muted-foreground">{command.idempotency_key}</p>
                </div>
                <Badge variant={command.status === "created" ? "secondary" : "success"}>{command.status}</Badge>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </>
  );
}

function SecuritySection({ role }: { role: string }) {
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState(false);

  async function changePassword() {
    setPasswordError(null);
    setPasswordSuccess(false);

    if (newPassword.length < 8) {
      setPasswordError("La contraseña debe tener al menos 8 caracteres.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError("Las contraseñas no coinciden.");
      return;
    }

    setChangingPassword(true);

    const { error: updateError } = await createClient().auth.updateUser({
      password: newPassword,
    });

    setChangingPassword(false);

    if (updateError) {
      setPasswordError(updateError.message);
      return;
    }

    setPasswordSuccess(true);
    setNewPassword("");
    setConfirmPassword("");
  }

  return (
    <>
      <SectionHeading
        eyebrow="Protección"
        title="Seguridad"
        description="Revisa las capas que protegen tu organización y tus datos."
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Cambiar contraseña</CardTitle>
        </CardHeader>

        <CardContent className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="new-password">Nueva contraseña</Label>
              <Input
                id="new-password"
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                autoComplete="new-password"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="confirm-password">Confirmar contraseña</Label>
              <Input
                id="confirm-password"
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                autoComplete="new-password"
              />
            </div>
          </div>

          {passwordError && (
            <p className="text-sm text-destructive bg-destructive/10 rounded-md px-3 py-2">
              {passwordError}
            </p>
          )}

          {passwordSuccess && (
            <p className="flex items-center gap-2 text-sm text-success">
              <Check className="h-4 w-4" />
              Contraseña actualizada correctamente.
            </p>
          )}

          <Button className="w-full sm:w-fit" onClick={changePassword} disabled={changingPassword}>
            {changingPassword ? <Loader2 className="animate-spin" /> : <KeyRound />}
            Actualizar contraseña
          </Button>
        </CardContent>
      </Card>

      {role === "owner" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <SecurityCard
            icon={<ShieldCheck />}
            title="Row Level Security"
            detail="Activo en todas las tablas expuestas."
          />
          <SecurityCard
            icon={<KeyRound />}
            title="Credenciales"
            detail="Secretos fuera del cliente y localStorage."
          />
          <SecurityCard
            icon={<Users />}
            title="RBAC"
            detail="Roles validados en Edge Functions."
          />
          <SecurityCard
            icon={<Database />}
            title="Aislamiento tenant"
            detail="Consultas limitadas a tu organización."
          />
        </div>
      )}
    </>
  );
}

function SecurityCard({
  icon,
  title,
  detail,
}: {
  icon: React.ReactNode;
  title: string;
  detail: string;
}) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="h-8 w-8 rounded-lg bg-success/10 text-success flex items-center justify-center">
          {icon}
        </div>
        <p className="text-sm font-medium mt-3">{title}</p>
        <p className="text-xs text-muted-foreground mt-1">{detail}</p>
        <Badge variant="success" className="mt-3">
          <Check className="h-3 w-3 mr-1" />
          Verificado
        </Badge>
      </CardContent>
    </Card>
  );
}
