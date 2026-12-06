-- Save the committee's reviewed allocation atomically and reject stale allocations.
create or replace function public.assign_participant_groups(p_assignments jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
  v_updated integer;
begin
  if jsonb_typeof(p_assignments) is distinct from 'array' then raise exception 'INVALID_ASSIGNMENTS'; end if;
  v_count := jsonb_array_length(p_assignments);
  if v_count < 1 or v_count > 10000 then raise exception 'INVALID_ASSIGNMENTS'; end if;
  if exists (select 1 from jsonb_array_elements(p_assignments) a where jsonb_typeof(a) <> 'object' or nullif(btrim(a->>'id'), '') is null or nullif(btrim(a->>'team'), '') is null or length(btrim(a->>'team')) > 120) then raise exception 'INVALID_ASSIGNMENTS'; end if;
  if (select count(distinct a->>'id') from jsonb_array_elements(p_assignments) a) <> v_count then raise exception 'DUPLICATE_PARTICIPANT'; end if;
  if exists (select 1 from public.contest_settings s join public.participants p on p.contest_id = s.contest_id where p.id in (select (a->>'id')::uuid from jsonb_array_elements(p_assignments) a) and s.registration_open) then raise exception 'REGISTRATION_OPEN'; end if;
  update public.participants p set team_name = btrim(a->>'team'), status = 'assigned', updated_at = now()
  from jsonb_array_elements(p_assignments) a
  where p.id = (a->>'id')::uuid and p.status in ('registered', 'contacted') and p.team_name is null;
  get diagnostics v_updated = row_count;
  if v_updated <> v_count then raise exception 'PARTICIPANTS_CHANGED'; end if;
  return v_updated;
end;
$$;
revoke all on function public.assign_participant_groups(jsonb) from public, anon, authenticated;
grant execute on function public.assign_participant_groups(jsonb) to service_role;
