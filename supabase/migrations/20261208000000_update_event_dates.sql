-- Update the latest edition without changing its registration-open state.
update public.contest_settings
set registration_deadline = '2026-12-10', event_date = '2026-12-20', updated_at = now()
where contest_id = (select id from public.contests order by created_at desc limit 1);
