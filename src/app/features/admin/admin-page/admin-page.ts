import { Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { createClient, type Session } from '@supabase/supabase-js';
import { getRuntimeConfig } from '../../../core/runtime-config';

type Status = 'registered' | 'contacted' | 'assigned' | 'withdrawn';
interface Participant { id: string; reference: string; full_name: string; ufr: string; email: string; phone: string; gender: string; team_name: string | null; status: Status; created_at: string; }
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
