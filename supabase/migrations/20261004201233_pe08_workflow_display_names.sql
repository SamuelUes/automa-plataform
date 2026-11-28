update public.workflow_definitions
set name = 'PE08 · Executive Assistant · Supabase',
    description = 'Asistente ejecutivo del dashboard con contexto por rol, memoria, planes y callbacks.',
    updated_at = now()
where code = 'PE08'
  and configuration ->> 'catalog_key' = 'PE08_V5';

update public.workflow_definitions
set name = 'PE08 · Whatsapp Assistant · Supabase',
    description = 'Asistente ejecutivo de WhatsApp con entrada Twilio, análisis de documentos y entrega de resultados.',
    updated_at = now()
where code = 'PE08'
  and configuration ->> 'catalog_key' = 'PE08_LEGACY';
