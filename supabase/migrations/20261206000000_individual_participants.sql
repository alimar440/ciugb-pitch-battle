-- Individual registrations replace project/team applications for the current edition.
create type public.participant_status as enum ('registered', 'contacted', 'assigned', 'withdrawn');

create table public.participants (
  id uuid primary key default gen_random_uuid(),
  contest_id uuid not null references public.contests(id) on delete cascade,
  reference text not null unique,
  full_name text not null check (length(btrim(full_name)) between 1 and 160),
  ufr text not null check (length(btrim(ufr)) between 1 and 160),
  email text not null check (length(email) <= 254),
  phone text not null check (length(btrim(phone)) between 1 and 40),
  gender text not null default 'not_specified' check (gender in ('female', 'male', 'not_specified')),
  team_name text check (team_name is null or length(btrim(team_name)) between 1 and 120),
  status public.participant_status not null default 'registered',
  rules_accepted_at timestamptz not null,
  privacy_notice_accepted_at timestamptz not null,
  rules_version text not null,
  privacy_notice_version text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (contest_id, email)
);
create index participants_contest_status_created on public.participants (contest_id, status, created_at desc);
alter table public.participants enable row level security;
revoke all on public.participants from anon, authenticated;

-- The committee forms diverse teams manually; only its service-role function can assign a team.
create or replace function public.update_participant(p_participant_id uuid, p_status public.participant_status, p_team_name text, p_admin_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.participants where id = p_participant_id) then raise exception 'PARTICIPANT_NOT_FOUND'; end if;
  update public.participants set status = p_status, team_name = nullif(btrim(p_team_name), ''), updated_at = now() where id = p_participant_id;
end;
$$;
revoke all on function public.update_participant(uuid, public.participant_status, text, uuid) from public, anon, authenticated;
grant execute on function public.update_participant(uuid, public.participant_status, text, uuid) to service_role;

update public.contest_settings
set rules_version = 'v2-participants',
    registration_deadline = '2026-12-21',
    privacy_notice_version = 'v2-participants',
    rules_text = 'L’inscription est individuelle. Les personnes inscrites seront contactées par le comité, qui constituera des équipes équilibrées et pluri-UFR. Chaque participant doit fournir des informations exactes, respecter les autres participants et se présenter lorsqu’il est convoqué. Le comité organise librement la composition des équipes et peut refuser ou retirer une inscription en cas de fausse information ou de comportement contraire au règlement.',
    privacy_notice_text = 'Le Club Informatique de l’Université Gaston Berger utilise vos nom, UFR et coordonnées uniquement pour organiser le Pitch Battle, vous contacter et constituer des équipes. L’indication facultative du genre sert exclusivement à favoriser la mixité des équipes ; elle n’est pas publiée. Ces informations sont accessibles seulement au comité habilité et ne sont pas cédées à des tiers. Vous pouvez demander la correction ou la suppression de vos données avant la clôture de l’édition en contactant le comité organisateur.',
    updated_at = now()
where contest_id = (select id from public.contests order by created_at desc limit 1);
