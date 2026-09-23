alter table public.calendar_connections
  drop column if exists n8n_credential_id,
  drop column if exists n8n_credential_name,
  add column if not exists provider_account_id text,
  add column if not exists access_token_encrypted text,
  add column if not exists refresh_token_encrypted text,
  add column if not exists token_expires_at timestamptz,
  add column if not exists oauth_scope text;

alter publication supabase_realtime add table public.calendar_connections;
