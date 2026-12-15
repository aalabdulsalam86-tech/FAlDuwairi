-- Money operations: recurring expense schedule anchor, expense idempotency, cron lookup index.
-- Additive only: no existing column, row or policy changes meaning. RLS and grants on these tables already exist
-- (tenant policies on expenses.read / expenses.write; table-level grants to app_user cover new columns).

-- The day a recurring expense follows. A monthly expense anchored on the 31st runs on Jan 31, Feb 28 (29),
-- Mar 31...: next_run_on alone cannot remember the 31st after a short month. null = use next_run_on.
alter table app.recurring_expenses add column if not exists anchor_on date;
update app.recurring_expenses set anchor_on = next_run_on where anchor_on is null;

-- Same methods as app.expenses.payment_method (null = not recorded). NOT VALID keeps any old rows untouched.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'recurring_expenses_payment_method_check') then
    alter table app.recurring_expenses add constraint recurring_expenses_payment_method_check check (payment_method is null or payment_method in
      ('cash', 'knet', 'bank_transfer', 'payment_link', 'credit_card', 'debit_card', 'apple_pay', 'other')) not valid;
  end if;
end
$$;

-- Due-run lookup for the cron job.
create index if not exists recurring_expenses_due_idx on app.recurring_expenses (next_run_on) where is_active;

-- A double-tapped "Save" must not record the same expense twice.
alter table app.expenses add column if not exists client_request_id uuid;
create unique index if not exists expenses_client_request_key on app.expenses (business_id, client_request_id)
  where client_request_id is not null;

-- One expense per recurring run (already created in the foundation migration; kept here for fresh databases that
-- might have dropped it).
create unique index if not exists expenses_recurring_run_key on app.expenses (recurring_expense_id, recurring_run_on)
  where recurring_expense_id is not null;
