-- Email analysis runs before a case exists; the evaluation must not require one.
-- Same precedent as approvals.case_id (20260919150000).

alter table public.evaluations
  alter column case_id drop not null;
