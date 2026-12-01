-- Enlaces de reunión en eventos de calendario.
-- meeting_url ya existía (lo puebla la sincronización con el proveedor);
-- meeting_provider identifica la plataforma para mostrar el botón "Unirse" correcto
-- y para enlaces pegados manualmente (Zoom, Meet, Teams u otro).

alter table public.calendar_events
  add column if not exists meeting_provider text;

alter table public.calendar_events
  drop constraint if exists calendar_events_meeting_provider_check;
alter table public.calendar_events
  add constraint calendar_events_meeting_provider_check
  check (meeting_provider is null or meeting_provider in ('google_meet', 'zoom', 'teams', 'other'));

comment on column public.calendar_events.meeting_provider is
  'Proveedor del enlace de reunión: google_meet | zoom | teams | other. NULL si el evento no tiene enlace.';

create index if not exists calendar_events_meeting_url_idx
  on public.calendar_events (organization_id, start_at)
  where meeting_url is not null;
