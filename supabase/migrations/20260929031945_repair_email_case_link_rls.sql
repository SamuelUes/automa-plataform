revoke update on public.emails from authenticated;
grant update (case_id) on public.emails to authenticated;

drop policy if exists emails_case_link_update on public.emails;
create policy emails_case_link_update
on public.emails
for update
to authenticated
using (organization_id = public.current_user_organization_id())
with check (
  organization_id = public.current_user_organization_id()
  and (
    case_id is null
    or exists (
      select 1
      from public.cases c
      where c.id = public.emails.case_id
        and c.organization_id = public.emails.organization_id
    )
  )
);
