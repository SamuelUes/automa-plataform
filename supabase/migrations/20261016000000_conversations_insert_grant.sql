-- La migración de hardening otorgó SELECT + UPDATE(is_show) en conversations
-- y creó la política conversations_insert_scoped, pero nunca otorgó INSERT.
-- Sin el privilegio de tabla la política es inalcanzable y el insert del
-- cliente autenticado (assistant, case-messages) falla con "permission denied".
-- RLS sigue siendo el límite de seguridad: WITH CHECK exige
-- organization_id = current_user_organization_id() y user_id = auth.uid().
grant insert on table public.conversations to authenticated;
