create or replace function public.consume_auth_rate_limit(
    p_scope text,
    p_identifier text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
    v_limit integer;
    v_window_seconds integer;
    v_key text;
    current_count integer;
begin
    if p_identifier is null or p_identifier !~ '^[a-f0-9]{64}$' then
        return false;
    end if;

    case p_scope
        when 'login_ip' then
            v_limit := 20;
            v_window_seconds := 300;
        when 'login_email' then
            v_limit := 8;
            v_window_seconds := 900;
        when 'recovery_ip' then
            v_limit := 20;
            v_window_seconds := 3600;
        when 'recovery_email' then
            v_limit := 4;
            v_window_seconds := 3600;
        when 'password_update' then
            v_limit := 8;
            v_window_seconds := 600;
        else
            return false;
    end case;

    v_key := 'auth:' || p_scope || ':' || p_identifier;

    insert into public.rate_limits (key, window_started_at, request_count)
    values (v_key, now(), 1)
    on conflict (key) do update
    set
        window_started_at = case
            when public.rate_limits.window_started_at + make_interval(secs => v_window_seconds) <= now()
                then now()
            else public.rate_limits.window_started_at
        end,
        request_count = case
            when public.rate_limits.window_started_at + make_interval(secs => v_window_seconds) <= now()
                then 1
            else public.rate_limits.request_count + 1
        end
    returning request_count into current_count;

    return current_count <= v_limit;
end;
$$;

revoke all on function public.consume_auth_rate_limit(text, text) from public;
grant execute on function public.consume_auth_rate_limit(text, text) to anon, authenticated;
