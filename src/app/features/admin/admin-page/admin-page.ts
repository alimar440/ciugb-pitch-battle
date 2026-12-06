import { Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { createClient, type Session } from '@supabase/supabase-js';
import { getRuntimeConfig } from '../../../core/runtime-config';

type Status = 'registered' | 'contacted' | 'assigned' | 'withdrawn';
interface Participant { id: string; reference: string; full_name: string; ufr: string | null; email: string | null; phone: string | null; gender: string; team_name: string | null; status: Status; created_at: string; }
interface LegacyApplication { id: string; reference: string; team_name: string; project_title: string; summary: string; problem: string; solution: string; status: string; team_members: { full_name: string; ufr: string | null; email: string | null; phone: string | null; is_leader: boolean }[]; }
interface Dashboard { registrationOpen: boolean; finalistsPublished: boolean; counts: { total: number; submitted: number; underReview: number; shortlisted: number; selected: number }; }

@Component({ selector: 'app-admin-page', imports: [FormsModule, RouterLink], styleUrl: './admin-page.css', templateUrl: './admin-page.html' })
export class AdminPage {
  private readonly config = getRuntimeConfig();
  private readonly client = this.config.supabaseUrl && this.config.supabaseAnonKey ? createClient(this.config.supabaseUrl, this.config.supabaseAnonKey) : null;
  protected readonly configured = Boolean(this.client); protected readonly session = signal<Session | null>(null); protected readonly participants = signal<Participant[]>([]);
  protected readonly legacyApplications = signal<LegacyApplication[]>([]); protected readonly selectedLegacy = signal<LegacyApplication | null>(null); protected readonly legacyError = signal('');
  protected readonly busy = signal(false); protected readonly message = signal(''); protected readonly email = signal(''); protected readonly password = signal(''); protected readonly passwordVisible = signal(false);
  protected readonly dashboard = signal<Dashboard>({ registrationOpen: false, finalistsPublished: false, counts: { total: 0, submitted: 0, underReview: 0, shortlisted: 0, selected: 0 } });
  protected readonly selectedParticipant = signal<Participant | null>(null); protected readonly teamName = signal(''); protected readonly isSignedIn = computed(() => Boolean(this.session()));
  protected readonly groupSize = signal(4);
  protected readonly groupPreview = signal<{ name: string; members: Participant[] }[]>([]);
  protected readonly groupNotice = signal('');
  constructor() { if (this.client) void this.restoreSession(); }
  protected async signIn(): Promise<void> {
    if (!this.client) return; this.busy.set(true); this.message.set('');
    const { data, error } = await this.client.auth.signInWithPassword({ email: this.email(), password: this.password() }); this.busy.set(false);
    if (error || !data.session) { this.message.set(error?.message === 'Invalid login credentials' ? 'E-mail ou mot de passe incorrect.' : error?.message ?? 'Connexion impossible.'); return; }
    this.session.set(data.session); this.password.set(''); await this.load();
  }
  protected async signOut(): Promise<void> { await this.client?.auth.signOut(); this.session.set(null); this.participants.set([]); this.legacyApplications.set([]); this.selectedLegacy.set(null); }
  protected openParticipant(participant: Participant): void { this.selectedParticipant.set(participant); this.teamName.set(participant.team_name ?? ''); }
  protected closeParticipant(): void { this.selectedParticipant.set(null); this.teamName.set(''); }
  protected statusLabel(status: Status): string { return { registered: 'Inscrit', contacted: 'Convoqué', assigned: 'Équipe formée', withdrawn: 'Retiré' }[status]; }
  protected genderLabel(gender: string): string { return { female: 'Femme', male: 'Homme', not_specified: 'Non précisé' }[gender] ?? 'Non précisé'; }
  protected prepareGroups(): void {
    this.groupNotice.set(''); this.groupPreview.set([]);
    if (this.dashboard().registrationOpen) { this.groupNotice.set('Fermez les inscriptions avant de former les groupes.'); return; }
    const size = Number(this.groupSize());
    if (!Number.isInteger(size) || size < 2 || size > 20) { this.groupNotice.set('Choisissez une taille entre 2 et 20.'); return; }
    const candidates = this.participants().filter((p) => (p.status === 'registered' || p.status === 'contacted') && !p.team_name);
    if (candidates.length < 2) { this.groupNotice.set('Il faut au moins deux participants sans équipe.'); return; }
    const count = Math.ceil(candidates.length / size);
    const existing = new Set(this.participants().map((p) => p.team_name?.trim().toLocaleLowerCase('fr')).filter(Boolean));
    let number = 1;
    const groups = Array.from({ length: count }, () => { let name: string; do { name = `Équipe ${String(number++).padStart(2, '0')}`; } while (existing.has(name.toLocaleLowerCase('fr'))); existing.add(name.toLocaleLowerCase('fr')); return { name, members: [] as Participant[] }; });
    const normalize = (value: string | null) => value?.trim().toLocaleLowerCase('fr').replace(/\s+/g, ' ') ?? '';
    const frequency = new Map<string, number>();
    for (const p of candidates) frequency.set(normalize(p.ufr), (frequency.get(normalize(p.ufr)) ?? 0) + 1);
    candidates.sort((a, b) => (frequency.get(normalize(b.ufr)) ?? 0) - (frequency.get(normalize(a.ufr)) ?? 0) || a.full_name.localeCompare(b.full_name, 'fr'));
    for (const participant of candidates) {
      const minSize = Math.min(...groups.map((group) => group.members.length));
      const choices = groups.filter((group) => group.members.length === minSize);
      choices.sort((a, b) => {
        const score = (group: typeof a) => (participant.ufr ? group.members.filter((m) => normalize(m.ufr) === normalize(participant.ufr)).length * 10 : 0) + (participant.gender === 'not_specified' ? 0 : group.members.filter((m) => m.gender === participant.gender).length);
        return score(a) - score(b);
      });
      choices[0].members.push(participant);
    }
    this.groupPreview.set(groups);
  }
  protected async saveGroups(): Promise<void> {
    if (!this.session() || !this.groupPreview().length) return;
    this.busy.set(true); this.groupNotice.set('');
    try {
      const assignments = this.groupPreview().flatMap((group) => group.members.map((member) => ({ id: member.id, team: group.name })));
      const response = await fetch(`${this.config.supabaseUrl.replace(/\/$/, '')}/functions/v1/admin`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', apikey: this.config.supabaseAnonKey, Authorization: `Bearer ${this.session()!.access_token}` }, body: JSON.stringify({ action: 'assign-groups', assignments }) });
      const result = await response.json() as { error?: string; count?: number };
      if (!response.ok) throw new Error(result.error ?? 'Enregistrement impossible.');
      this.groupPreview.set([]); await this.load(); this.groupNotice.set(`${result.count ?? assignments.length} participants affectés aux équipes.`);
    } catch (cause) { this.groupNotice.set(cause instanceof Error ? cause.message : 'Enregistrement impossible.'); } finally { this.busy.set(false); }
  }
  protected exportParticipants(): void {
    const cell = (value: string) => { const safe = /^[\s]*[=+@\-\t\r]/.test(value) ? `'${value}` : value; return `"${safe.replace(/"/g, '""')}"`; };
    const rows = [['Nom', 'UFR', 'E-mail', 'Téléphone', 'Genre', 'Équipe', 'Statut'], ...this.participants().map((p) => [p.full_name, p.ufr ?? '', p.email ?? '', p.phone ?? '', this.genderLabel(p.gender), p.team_name ?? '', this.statusLabel(p.status)])];
    const blob = new Blob(['\uFEFF' + rows.map((row) => row.map(cell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = 'participants-pitch-battle.csv'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  protected async deleteParticipant(): Promise<void> {
    const participant = this.selectedParticipant();
    if (!participant || !this.session() || !window.confirm(`Supprimer définitivement ${participant.full_name} de la liste des participants ?`)) return;
    this.busy.set(true); this.message.set('');
    try {
      const response = await fetch(`${this.config.supabaseUrl.replace(/\/$/, '')}/functions/v1/admin`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', apikey: this.config.supabaseAnonKey, Authorization: `Bearer ${this.session()!.access_token}` }, body: JSON.stringify({ action: 'delete-participant', participantId: participant.id }) });
      const result = await response.json() as { error?: string }; if (!response.ok) throw new Error(result.error ?? 'Suppression impossible.');
      this.participants.update((items) => items.filter((item) => item.id !== participant.id)); this.selectedParticipant.set(null); this.groupPreview.set([]); await this.loadDashboard(); this.message.set(`${participant.full_name} a été supprimé de la liste des participants.`);
    } catch (cause) { this.message.set(cause instanceof Error ? cause.message : 'Suppression impossible.'); } finally { this.busy.set(false); }
  }
  protected async updateParticipant(status: Status): Promise<void> {
    const participant = this.selectedParticipant(); if (!participant || !this.session()) return;
    if (status === 'assigned' && !this.teamName().trim()) { this.message.set('Saisissez un nom d’équipe avant l’affectation.'); return; }
    this.busy.set(true); this.message.set('');
    try {
      const response = await fetch(`${this.config.supabaseUrl.replace(/\/$/, '')}/functions/v1/admin`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', apikey: this.config.supabaseAnonKey, Authorization: `Bearer ${this.session()!.access_token}` }, body: JSON.stringify({ action: 'participant', participantId: participant.id, status, teamName: this.teamName() }) });
      const result = await response.json() as { error?: string }; if (!response.ok) throw new Error(result.error);
      const next = { ...participant, status, team_name: this.teamName().trim() || null }; this.selectedParticipant.set(next); this.participants.update((items) => items.map((item) => item.id === next.id ? next : item)); await this.loadDashboard();
    } catch (cause) { this.message.set(cause instanceof Error ? cause.message : 'Mise à jour impossible.'); } finally { this.busy.set(false); }
  }
  protected async updateEventState(value: boolean): Promise<void> {
    if (!this.session()) return; this.busy.set(true);
    try { const response = await fetch(`${this.config.supabaseUrl.replace(/\/$/, '')}/functions/v1/admin`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', apikey: this.config.supabaseAnonKey, Authorization: `Bearer ${this.session()!.access_token}` }, body: JSON.stringify({ action: 'event-state', registrationOpen: value, finalistsPublished: this.dashboard().finalistsPublished }) }); if (!response.ok) throw new Error(); this.dashboard.update((value) => ({ ...value, registrationOpen: !value.registrationOpen })); }
    catch { this.message.set('Mise à jour impossible.'); } finally { this.busy.set(false); }
  }
  private async restoreSession(): Promise<void> { const { data } = await this.client!.auth.getSession(); this.session.set(data.session); if (data.session) await this.load(); }
  private async load(): Promise<void> { await Promise.all([this.loadParticipants(), this.loadDashboard(), this.loadLegacy()]); }
  private async loadLegacy(): Promise<void> {
    if (!this.session()) return;
    try { const response = await fetch(`${this.config.supabaseUrl.replace(/\/$/, '')}/functions/v1/admin?resource=legacy`, { headers: { apikey: this.config.supabaseAnonKey, Authorization: `Bearer ${this.session()!.access_token}` } }); const result = await response.json() as { data?: LegacyApplication[]; error?: string }; if (!response.ok) throw new Error(result.error); this.legacyApplications.set(result.data ?? []); this.legacyError.set(''); }
    catch { this.legacyError.set('Impossible de charger les anciennes candidatures.'); }
  }
  private async loadParticipants(): Promise<void> {
    if (!this.session()) return; this.busy.set(true); this.message.set('');
    try { const response = await fetch(`${this.config.supabaseUrl.replace(/\/$/, '')}/functions/v1/admin`, { headers: { apikey: this.config.supabaseAnonKey, Authorization: `Bearer ${this.session()!.access_token}` } }); const result = await response.json() as { data?: Participant[]; error?: string }; if (!response.ok) throw new Error(result.error); this.participants.set(result.data ?? []); }
    catch (cause) { this.message.set(cause instanceof Error ? `Tableau indisponible : ${cause.message}` : 'Tableau indisponible.'); } finally { this.busy.set(false); }
  }
  private async loadDashboard(): Promise<void> { if (!this.session()) return; try { const response = await fetch(`${this.config.supabaseUrl.replace(/\/$/, '')}/functions/v1/admin?resource=dashboard`, { headers: { apikey: this.config.supabaseAnonKey, Authorization: `Bearer ${this.session()!.access_token}` } }); const result = await response.json() as { data?: Dashboard }; if (response.ok && result.data) this.dashboard.set(result.data); } catch { this.message.set('Tableau de bord indisponible.'); } }
}
