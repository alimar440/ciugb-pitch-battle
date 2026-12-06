import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const service = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const origins = (Deno.env.get('ALLOWED_ORIGIN') ?? '').split(',').map((v) => v.trim()).filter(Boolean);
const headers = (request: Request): HeadersInit => ({ 'Access-Control-Allow-Origin': origins.includes(request.headers.get('origin') ?? '') ? request.headers.get('origin')! : 'null', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'GET, PATCH, OPTIONS', 'Content-Type': 'application/json; charset=utf-8', Vary: 'Origin' });
const reply = (request: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers(request) });

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(request) });
  if (!origins.includes(request.headers.get('origin') ?? '')) return reply(request, { error: 'Origine non autorisée.' }, 403);
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return reply(request, { error: 'Authentification requise.' }, 401);
  const { data: auth } = await service.auth.getUser(token);
  if (!auth.user) return reply(request, { error: 'Session invalide.' }, 401);
  const { data: profile } = await service.from('profiles').select('role').eq('id', auth.user.id).maybeSingle();
  if (profile?.role !== 'admin') return reply(request, { error: 'Accès administrateur requis.' }, 403);
  if (request.method === 'GET') {
    const resource = new URL(request.url).searchParams.get('resource');
    if (resource === 'legacy') {
      const { data, error } = await service.from('applications').select('id,reference,team_name,project_title,summary,problem,solution,status,team_members(full_name,ufr,email,phone,is_leader)').order('created_at', { ascending: false });
      return error ? reply(request, { error: 'Lecture des anciennes candidatures impossible.' }, 400) : reply(request, { data });
    }
    if (resource === 'dashboard') {
      const [{ data: settings, error: settingsError }, { data: participants, error: participantsError }] = await Promise.all([service.from('contest_settings').select('registration_open,finalists_published').limit(1).maybeSingle(), service.from('participants').select('status')]);
      if (settingsError || participantsError) return reply(request, { error: 'Lecture du tableau de bord impossible.' }, 400);
      const counts = { total: participants?.length ?? 0, submitted: 0, underReview: 0, shortlisted: 0, selected: 0 };
      for (const participant of participants ?? []) { if (participant.status === 'registered') counts.submitted++; if (participant.status === 'contacted') counts.underReview++; if (participant.status === 'assigned') counts.selected++; }
      return reply(request, { data: { registrationOpen: settings?.registration_open ?? false, finalistsPublished: settings?.finalists_published ?? false, counts } });
    }
    const { data, error } = await service.from('participants').select('id,reference,full_name,ufr,email,phone,gender,team_name,status,created_at').order('created_at', { ascending: false });
    return error ? reply(request, { error: 'Lecture des participants impossible.' }, 400) : reply(request, { data });
  }
  if (request.method === 'PATCH') {
    const body = await request.json() as { action?: string; registrationOpen?: boolean; finalistsPublished?: boolean; participantId?: string; status?: string; teamName?: string; assignments?: unknown };
    if (body.action === 'delete-participant') {
      if (!body.participantId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.participantId)) return reply(request, { error: 'Participant invalide.' }, 422);
      const { data, error } = await service.from('participants').delete().eq('id', body.participantId).select('id').maybeSingle();
      if (error || !data) return reply(request, { error: 'Suppression impossible ou participant introuvable.' }, 400);
      return reply(request, { ok: true });
    }
    if (body.action === 'assign-groups') {
      if (!Array.isArray(body.assignments) || body.assignments.length < 1 || body.assignments.length > 10000) return reply(request, { error: 'Répartition invalide.' }, 422);
      const { data, error } = await service.rpc('assign_participant_groups', { p_assignments: body.assignments });
      if (error) return reply(request, { error: error.message.includes('REGISTRATION_OPEN') ? 'Fermez les inscriptions avant de former les groupes.' : 'La liste a changé ou la répartition est invalide. Rechargez la page.' }, 409);
      return reply(request, { count: data });
    }
    if (body.action === 'event-state') {
      if (typeof body.registrationOpen !== 'boolean') return reply(request, { error: 'État invalide.' }, 422);
      const { error } = await service.from('contest_settings').update({ registration_open: body.registrationOpen, finalists_published: Boolean(body.finalistsPublished), updated_at: new Date().toISOString(), updated_by: auth.user.id }).neq('contest_id', '00000000-0000-0000-0000-000000000000');
      return error ? reply(request, { error: 'Mise à jour impossible.' }, 400) : reply(request, { ok: true });
    }
    if (body.action === 'participant') {
      const statuses = ['registered', 'contacted', 'assigned', 'withdrawn'];
      if (!body.participantId || !body.status || !statuses.includes(body.status) || typeof body.teamName !== 'string' || body.teamName.length > 120) return reply(request, { error: 'Affectation invalide.' }, 422);
      if (body.status === 'assigned' && !body.teamName.trim()) return reply(request, { error: 'Un nom d’équipe est obligatoire pour cette affectation.' }, 422);
      const { error } = await service.rpc('update_participant', { p_participant_id: body.participantId, p_status: body.status, p_team_name: body.teamName, p_admin_id: auth.user.id });
      return error ? reply(request, { error: 'Mise à jour impossible.' }, 400) : reply(request, { ok: true });
    }
  }
  return reply(request, { error: 'Méthode non prise en charge.' }, 405);
});
