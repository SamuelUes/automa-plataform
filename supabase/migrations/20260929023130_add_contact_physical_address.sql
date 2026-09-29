alter table public.contacts
  add column if not exists physical_address text;
