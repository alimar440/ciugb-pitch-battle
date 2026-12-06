-- Retain original records and consent versions; missing member details remain unknown.
alter table public.participants alter column ufr drop not null;
alter table public.participants alter column email drop not null;
alter table public.participants alter column phone drop not null;
alter table public.participants add column legacy_member_id uuid unique references public.team_members(id);

insert into public.participants (contest_id, reference, full_name, ufr, email, phone, gender, rules_accepted_at, privacy_notice_accepted_at, rules_version, privacy_notice_version, created_at, legacy_member_id)
select a.contest_id, 'ANCIEN-' || replace(m.id::text, '-', ''), btrim(m.full_name), nullif(btrim(m.ufr), ''), nullif(lower(btrim(m.email)), ''), nullif(btrim(m.phone), ''), 'not_specified', a.rules_accepted_at, a.privacy_notice_accepted_at, a.rules_version, a.privacy_notice_version, a.created_at, m.id
from public.team_members m
join public.applications a on a.id = m.application_id
order by a.created_at, m.id
on conflict do nothing;
