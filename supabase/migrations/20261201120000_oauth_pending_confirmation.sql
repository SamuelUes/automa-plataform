-- OAuth account-linking CSRF hardening.
-- Provider callbacks now create connections in `pending` status bound to the
-- initiating user; the connection only becomes active when the same user
-- finalizes it from an authenticated app session with the one-time token
-- embedded in the post-callback redirect. This prevents an attacker from
-- tricking a victim into consenting with their own Google/Microsoft account
-- and getting that account linked to the attacker's organization.

alter table public.calendar_connections
  add column if not exists oauth_initiated_by uuid,
  add column if not exists oauth_finalize_token_hash text;

alter table public.email_connections
  add column if not exists oauth_initiated_by uuid,
  add column if not exists oauth_finalize_token_hash text;

comment on column public.calendar_connections.oauth_finalize_token_hash is
  'SHA-256 hex of the one-time finalization token; cleared when the connection is activated.';
comment on column public.email_connections.oauth_finalize_token_hash is
  'SHA-256 hex of the one-time finalization token; cleared when the connection is activated.';
