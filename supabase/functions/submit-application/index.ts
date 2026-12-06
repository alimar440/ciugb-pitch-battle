import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = { 'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') ?? '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Content-Type': 'application/json; charset=utf-8' };
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: corsHeaders });
const client = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

async function activeSettings() {
  const { data, error } = await client.from('contest_settings').select('contest_id,registration_open,rules_text,rules_version,privacy_notice_text,privacy_notice_version,registration_deadline,contests!inner(created_at)').order('created_at', { referencedTable: 'contests', ascending: false }).limit(50);
  if (error || !data) return null;
  const today = new Date().toISOString().slice(0, 10);
  return data.find((s) => s.registration_open && (!s.registration_deadline || s.registration_deadline >= today) && Boolean(s.rules_text?.trim() && s.rules_version?.trim() && s.privacy_notice_text?.trim() && s.privacy_notice_version?.trim())) ?? null;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method === 'GET') {
    const s = await activeSettings();
    return s ? response({ registrationOpen: true, rulesText: s.rules_text, rulesVersion: s.rules_version, privacyText: s.privacy_notice_text, privacyVersion: s.privacy_notice_version }) : response({ registrationOpen: false, rulesText: '', rulesVersion: '', privacyText: '', privacyVersion: '' });
  }
  if (request.method !== 'POST') return response({ error: 'Méthode non prise en charge.' }, 405);
  try {
    const raw = await request.text();
    if (raw.length > 12000) return response({ error: 'Le formulaire dépasse la taille autorisée.' }, 413);
    const body = JSON.parse(raw) as Record<string, unknown>;
    const s = await activeSettings();
    if (!s) return response({ error: 'Les inscriptions ne sont pas ouvertes.' }, 403);
    if (body.rulesVersion !== s.rules_version || body.privacyVersion !== s.privacy_notice_version) return response({ error: 'Les modalités ont changé. Rechargez la page.' }, 409);
    if (body.website || body.rulesAccepted !== true || body.privacyAccepted !== true) return response({ error: 'Veuillez compléter les validations demandées.' }, 400);
    const fullName = body.fullName; const ufr = body.ufr; const email = body.email; const phone = body.phone;
    if (typeof fullName !== 'string' || !fullName.trim() || fullName.length > 160 || typeof ufr !== 'string' || !ufr.trim() || ufr.length > 160) return response({ error: 'Indiquez votre nom complet et votre UFR.' }, 422);
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || typeof phone !== 'string' || !phone.trim() || phone.length > 40) return response({ error: 'Vérifiez votre e-mail et votre téléphone.' }, 422);
    const hmacSecret = Deno.env.get('RATE_LIMIT_HMAC_SECRET'); const ip = request.headers.get('cf-connecting-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown';
    if (!hmacSecret) return response({ error: 'La plateforme doit terminer sa configuration.' }, 503);
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(hmacSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const signed = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(ip));
    const fingerprint = Array.from(new Uint8Array(signed), (byte) => byte.toString(16).padStart(2, '0')).join('');
    const rate = await client.rpc('consume_submission_attempt', { p_fingerprint: fingerprint });
    if (rate.error || !rate.data) return response({ error: 'Trop de tentatives. Réessayez plus tard.' }, 429);
    const secret = Deno.env.get('TURNSTILE_SECRET_KEY');
    if (!secret || typeof body.challengeToken !== 'string') return response({ error: 'La vérification anti-robot est requise.' }, 400);
    const verify = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ secret, response: body.challengeToken }) });
    const challenge = await verify.json() as { success?: boolean; hostname?: string; action?: string };
    if (!challenge.success || challenge.hostname !== Deno.env.get('TURNSTILE_ALLOWED_HOSTNAME') || challenge.action !== 'application') return response({ error: 'La vérification anti-robot a échoué. Réessayez.' }, 400);
    const gender = body.gender === 'female' || body.gender === 'male' ? body.gender : 'not_specified';
    const reference = `CIUGB-${crypto.randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase()}`;
    const { error } = await client.from('participants').insert({ contest_id: s.contest_id, reference, full_name: fullName.trim(), ufr: ufr.trim(), email: email.trim().toLowerCase(), phone: phone.trim(), gender, rules_version: s.rules_version, privacy_notice_version: s.privacy_notice_version, rules_accepted_at: new Date().toISOString(), privacy_notice_accepted_at: new Date().toISOString() });
    if (error?.code === '23505') return response({ error: 'Cette adresse e-mail est déjà inscrite pour cet événement.' }, 409);
    if (error) return response({ error: 'Votre inscription n’a pas pu être enregistrée.' }, 400);
    return response({ reference }, 201);
  } catch { return response({ error: 'Une erreur inattendue est survenue. Réessayez plus tard.' }, 400); }
});
