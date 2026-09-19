-- Atomically retire a previous email draft/creation and create its replacement request.
create or replace function public.replace_email_draft_creation(
    p_organization_id uuid,
    p_previous_draft_id uuid,
    p_created_by uuid,
    p_email_id uuid,
    p_case_id uuid,
    p_conversation_id uuid,
    p_idempotency_key text,
    p_title text,
    p_prompt text,
    p_context_snapshot jsonb,
    p_metadata jsonb
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
    previous_draft record;
    previous_creation_id uuid;
    new_creation_id uuid;
begin
    select id, status, email_id, metadata
    into previous_draft
    from public.email_drafts
    where id = p_previous_draft_id
      and organization_id = p_organization_id
    for update;

    if not found then
        raise exception 'DRAFT_NOT_FOUND';
    end if;

    if previous_draft.email_id is distinct from p_email_id then
        raise exception 'DRAFT_EMAIL_MISMATCH';
    end if;

    if previous_draft.status not in ('draft', 'pending_review', 'rejected') then
        raise exception 'DRAFT_NOT_REPLACEABLE';
    end if;

    previous_creation_id := nullif(previous_draft.metadata->>'creation_id', '')::uuid;

    update public.email_drafts
    set status = 'discarded'
    where id = previous_draft.id
      and organization_id = p_organization_id;

    if previous_creation_id is not null then
        update public.creations
        set status = 'cancelled',
            completed_at = coalesce(completed_at, now())
        where id = previous_creation_id
          and organization_id = p_organization_id;
    end if;

    insert into public.creations (
        organization_id,
        created_by,
        email_id,
        case_id,
        conversation_id,
        idempotency_key,
        creation_type,
        status,
        title,
        prompt,
        context_snapshot,
        metadata
    ) values (
        p_organization_id,
        p_created_by,
        p_email_id,
        p_case_id,
        p_conversation_id,
        p_idempotency_key,
        'email_draft',
        'queued'::public.action_status,
        p_title,
        p_prompt,
        coalesce(p_context_snapshot, '{}'::jsonb),
        coalesce(p_metadata, '{}'::jsonb) || jsonb_build_object('revision_of', previous_draft.id)
    )
    returning id into new_creation_id;

    return new_creation_id;
end;
$$;

revoke execute on function public.replace_email_draft_creation(uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.replace_email_draft_creation(uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, jsonb, jsonb) to service_role;
