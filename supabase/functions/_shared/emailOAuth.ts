declare const Deno: { env: { get(name: string): string | undefined } };

export type MailProvider = "google" | "microsoft";

export type MailOAuthTokens = {
  access_token: string;
  refresh_token: string | null;
  expires_in: number;
  scope: string | null;
};

export type MailOAuthState = {
  user_id: string;
  org_id: string;
  provider: MailProvider;
  purpose: "email";
  owner_type: "personal" | "department";
  department_id: string | null;
  nonce: string;
  exp: number;
};

export type AccountIdentity = { id: string | null; email: string | null };

type ProviderConfig = {
  authorizeUrl: string;
  tokenUrl: string;
  scope: string;
  extraAuthorize: Record<string, string>;
  clientIdEnv: string;
  clientSecretEnv: string;
};

const providerConfig: Record<MailProvider, ProviderConfig> = {
  google: {
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    scope: "openid email https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.modify",
    extraAuthorize: { access_type: "offline", prompt: "consent" },
    clientIdEnv: "GOOGLE_OAUTH_CLIENT_ID",
    clientSecretEnv: "GOOGLE_OAUTH_CLIENT_SECRET",
  },
  microsoft: {
    authorizeUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    tokenUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    scope: "offline_access User.Read Mail.Read Mail.Read.Shared Mail.ReadWrite Mail.Send",
    extraAuthorize: {},
    clientIdEnv: "MICROSOFT_OAUTH_CLIENT_ID",
    clientSecretEnv: "MICROSOFT_OAUTH_CLIENT_SECRET",
  },
};

function config(provider: MailProvider): ProviderConfig {
  const conf = providerConfig[provider];
  if (!conf) throw new Error("OAUTH_PROVIDER_UNSUPPORTED");
  return conf;
}

function clientCredentials(provider: MailProvider) {
  const conf = config(provider);
  const clientId = Deno.env.get(conf.clientIdEnv);
  const clientSecret = Deno.env.get(conf.clientSecretEnv);
  if (!clientId || !clientSecret) throw new Error(`OAUTH_CLIENT_NOT_CONFIGURED:${provider}`);
  return { clientId, clientSecret };
}

export function isMailProvider(value: unknown): value is MailProvider {
  return value === "google" || value === "microsoft";
}

export function mailOAuthRedirectUri(): string {
  const url = Deno.env.get("SUPABASE_URL");
  if (!url) throw new Error("SUPABASE_URL_NOT_CONFIGURED");
  return `${url.replace(/\/$/, "")}/functions/v1/email-oauth/callback`;
}

function b64url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(value: string): Uint8Array {
  const b64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function hmacSha256(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret) as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data) as BufferSource);
  return b64url(new Uint8Array(signature));
}

function stateSecret(): string {
  const secret = Deno.env.get("OAUTH_STATE_SECRET") || Deno.env.get("N8N_WEBHOOK_SECRET");
  if (!secret) throw new Error("OAUTH_STATE_SECRET_MISSING");
  return secret;
}

export async function signMailState(
  payload: Pick<MailOAuthState, "user_id" | "org_id" | "provider" | "owner_type"> & { department_id?: string | null },
): Promise<string> {
  const full: MailOAuthState = {
    user_id: payload.user_id,
    org_id: payload.org_id,
    provider: payload.provider,
    purpose: "email",
    owner_type: payload.owner_type,
    department_id: payload.department_id || null,
    nonce: crypto.randomUUID(),
    exp: Date.now() + 10 * 60 * 1000,
  };
  const encoded = b64url(new TextEncoder().encode(JSON.stringify(full)));
  const signature = await hmacSha256(stateSecret(), encoded);
  return `${encoded}.${signature}`;
}

export async function verifyMailState(state: string | null): Promise<MailOAuthState | null> {
  if (!state) return null;
  const dot = state.lastIndexOf(".");
  if (dot <= 0) return null;
  const encoded = state.slice(0, dot);
  const signature = state.slice(dot + 1);
  const expected = await hmacSha256(stateSecret(), encoded);
  if (signature.length !== expected.length) return null;
  let mismatch = 0;
  for (let i = 0; i < signature.length; i += 1) mismatch |= signature.charCodeAt(i) ^ expected.charCodeAt(i);
  if (mismatch !== 0) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(b64urlDecode(encoded))) as MailOAuthState;
    if (!parsed.user_id || !parsed.org_id || !isMailProvider(parsed.provider)) return null;
    if (parsed.purpose !== "email") return null;
    if (parsed.owner_type !== "personal" && parsed.owner_type !== "department") return null;
    if (typeof parsed.exp !== "number" || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function buildMailAuthorizeUrl(provider: MailProvider, state: string): Promise<string> {
  const conf = config(provider);
  const { clientId } = clientCredentials(provider);
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: mailOAuthRedirectUri(),
    response_type: "code",
    scope: conf.scope,
    state,
    ...conf.extraAuthorize,
  });
  return `${conf.authorizeUrl}?${params.toString()}`;
}

async function tokenRequest(provider: MailProvider, params: Record<string, string>): Promise<MailOAuthTokens> {
  const conf = config(provider);
  const { clientId, clientSecret } = clientCredentials(provider);
  const response = await fetch(conf.tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...params }).toString(),
  });
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const code = typeof data.error === "string" ? data.error : `OAUTH_HTTP_${response.status}`;
    throw new Error(`OAUTH_TOKEN_FAILED:${code}`);
  }
  if (typeof data.access_token !== "string" || !data.access_token) throw new Error("OAUTH_TOKEN_FAILED:no_access_token");
  return {
    access_token: data.access_token,
    refresh_token: typeof data.refresh_token === "string" ? data.refresh_token : null,
    expires_in: typeof data.expires_in === "number" ? data.expires_in : 3600,
    scope: typeof data.scope === "string" ? data.scope : null,
  };
}

export function exchangeMailCode(provider: MailProvider, code: string): Promise<MailOAuthTokens> {
  return tokenRequest(provider, {
    grant_type: "authorization_code",
    code,
    redirect_uri: mailOAuthRedirectUri(),
  });
}

export function refreshMailAccessToken(provider: MailProvider, refreshToken: string): Promise<MailOAuthTokens> {
  return tokenRequest(provider, {
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });
}

async function providerGet(provider: MailProvider, url: string, accessToken: string): Promise<Record<string, unknown>> {
  const response = await fetch(url, { headers: { authorization: `Bearer ${accessToken}` } });
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) throw new Error(`OAUTH_PROVIDER_HTTP_${response.status}`);
  return data;
}

export async function fetchMailAccountIdentity(provider: MailProvider, accessToken: string): Promise<AccountIdentity> {
  if (provider === "google") {
    const data = await providerGet(provider, "https://openidconnect.googleapis.com/v1/userinfo", accessToken);
    return {
      id: typeof data.sub === "string" ? data.sub : null,
      email: typeof data.email === "string" ? data.email : null,
    };
  }
  const data = await providerGet(provider, "https://graph.microsoft.com/v1.0/me?$select=id,mail,userPrincipalName", accessToken);
  return {
    id: typeof data.id === "string" ? data.id : null,
    email: (typeof data.mail === "string" && data.mail) || (typeof data.userPrincipalName === "string" ? data.userPrincipalName : null),
  };
}

export async function revokeMailGrant(provider: MailProvider, refreshToken: string | null): Promise<void> {
  if (!refreshToken) return;
  if (provider !== "google") return; // Microsoft no expone revoke para grants delegados; el usuario retira consentimiento en su cuenta.
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(refreshToken)}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
  }).catch(() => {});
}
