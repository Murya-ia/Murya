// File d'envoi des audios (spec §3.8) :
//   - chaque audio validé est d'abord écrit dans le téléphone (IndexedDB) ;
//   - il est envoyé en arrière-plan, un à la fois, avec de nouvelles tentatives à délai croissant ;
//   - il n'est supprimé du téléphone qu'après confirmation du serveur ;
//   - la file reprend toute seule à la réouverture de l'app.
// La logique ne dépend ni d'IndexedDB ni du réseau (ils sont « injectés ») : on la teste
// facilement avec des faux.

import { ApiError } from './api';

export interface UploadItem {
  /** UUID généré dans le navigateur : renvoyer le même audio ne crée jamais de doublon. */
  id: string;
  /**
   * Jeton de la voix qui a enregistré. Gardé avec chaque audio : sur un téléphone partagé,
   * si une autre personne ouvre son lien, les audios de la première partent quand même.
   */
  token: string;
  sentenceId: number;
  wav: Blob;
  metrics: Record<string, unknown>;
  mic: Record<string, unknown>;
  createdAt: number;
  attempts: number;
  nextAttemptAt: number;
  /** Refusé définitivement par le serveur : gardé pour l'équipe, plus renvoyé. */
  blocked?: string;
}

export interface UploadStore {
  all(): Promise<UploadItem[]>;
  put(item: UploadItem): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface UploadTransport {
  /**
   * Réserve l'envoi ; `url` absente si le serveur a déjà reçu cet audio. `receipt` : ce que
   * le serveur demande de lui renvoyer à la confirmation (clé du fichier et jeton d'envoi).
   */
  prepare(item: UploadItem): Promise<{ url?: string; receipt?: Record<string, string> }>;
  upload(url: string, wav: Blob): Promise<void>;
  confirm(item: UploadItem, receipt?: Record<string, string>): Promise<{ statut_voix?: string }>;
}

export interface QueueState {
  /** Audios pas encore confirmés par le serveur (bloqués compris). */
  pending: number;
  blocked: number;
  /** Envoi arrêté pour une voix : lien expiré, révoqué, ou consentement à refaire. */
  paused: string | null;
  /**
   * Audios que le téléphone n'a pas pu garder (mémoire pleine, navigation privée) : perdus si la
   * page se ferme avant leur envoi. On prévient la personne.
   */
  unsaved: number;
}

/** Délais entre deux tentatives : 2 s, 4 s, 8 s… jusqu'à 5 minutes au plus. */
export function retryDelay(attempts: number): number {
  return Math.min(2000 * 2 ** (attempts - 1), 5 * 60_000);
}

/** Erreurs qui arrêtent les envois d'une voix : rien ne passera tant qu'elle n'a pas agi. */
const PAUSE_CODES = new Set(['lien_inconnu', 'lien_revoque', 'lien_expire', 'consentement_requis']);
/** Erreurs propres à un audio, définitives : le renvoyer ne changerait rien. */
const BLOCK_CODES = new Set([
  'format_invalide',
  'pas_un_wav',
  'fichier_trop_gros',
  'phrase_non_attribuee',
  'phrase_inconnue',
  'enregistrement_inconnu',
  'trop_de_prises',
  'requete_invalide',
]);

export class UploadQueue {
  private items = new Map<string, UploadItem>();
  /** Audios confirmés par le serveur depuis l'ouverture de l'app. */
  private sent: Pick<UploadItem, 'token' | 'sentenceId'>[] = [];
  /** Audios seulement en mémoire (voir QueueState.unsaved). */
  private unsaved = new Set<string>();
  private running = false;
  /**
   * Voix (jetons) dont les envois sont arrêtés, et pourquoi. Par voix : un ancien lien expiré
   * sur ce téléphone ne bloque pas les audios de la personne qui participe maintenant.
   */
  private paused = new Map<string, string>();
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly store: UploadStore,
    private readonly transport: UploadTransport,
    private readonly onChange: (state: QueueState) => void = () => {},
    private readonly onVoiceStatus: (status: string) => void = () => {},
    private readonly now: () => number = Date.now,
  ) {}

  /** Recharge les audios laissés dans le téléphone (onglet fermé, coupure…) et les envoie. */
  async start(): Promise<void> {
    // Mémoire du téléphone illisible (navigation privée, vieux navigateur) : on part de zéro.
    const kept = await this.store.all().catch((): UploadItem[] => []);
    for (const item of kept) this.items.set(item.id, item);
    this.notify();
    void this.kick();
  }

  /**
   * Ajoute un audio validé. Il est écrit dans le téléphone AVANT tout envoi. Si le téléphone est
   * plein, il part quand même, depuis la mémoire de la page : « Valider » marche toujours.
   */
  async add(item: Omit<UploadItem, 'attempts' | 'nextAttemptAt'>): Promise<void> {
    const full: UploadItem = { ...item, attempts: 0, nextAttemptAt: 0 };
    await this.save(full);
    this.items.set(full.id, full);
    this.notify();
    void this.kick();
  }

  /** Relance tout de suite (retour du réseau, consentement refait…). */
  retryNow(): void {
    this.paused.clear();
    for (const item of this.items.values()) if (!item.blocked) item.nextAttemptAt = 0;
    this.notify();
    void this.kick();
  }

  get state(): QueueState {
    const all = [...this.items.values()];
    return {
      pending: all.length,
      blocked: all.filter((i) => i.blocked).length,
      paused: [...this.paused.values()][0] ?? null,
      unsaved: this.unsaved.size,
    };
  }

  /** Pourquoi les envois de cette voix sont arrêtés (null : ils ne le sont pas). */
  pausedFor(token: string): string | null {
    return this.paused.get(token) ?? null;
  }

  /** Audios de cette voix qui doivent encore partir (sans ceux refusés définitivement). */
  sendingFor(token: string): number {
    return [...this.items.values()].filter((i) => i.token === token && !i.blocked).length;
  }

  /**
   * Phrases déjà enregistrées par cette voix sur ce téléphone : un audio attend son envoi, ou a
   * été envoyé depuis l'ouverture de l'app. Elles ne doivent pas être redemandées, même si la
   * dernière réponse du serveur ne les compte pas encore. Un audio refusé définitivement ne
   * compte pas : sa phrase est à refaire.
   */
  recordedSentenceIds(token: string): Set<number> {
    const waiting = [...this.items.values()].filter((i) => !i.blocked);
    return new Set(
      [...this.sent, ...waiting].filter((i) => i.token === token).map((i) => i.sentenceId),
    );
  }

  private async kick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    clearTimeout(this.timer);
    try {
      let next: UploadItem | undefined;
      while ((next = this.nextDue())) await this.send(next);
    } finally {
      this.running = false;
    }
    this.scheduleNext();
  }

  /** Audios qu'on peut envoyer : pas refusés, et dont la voix n'est pas arrêtée. */
  private sendable(): UploadItem[] {
    return [...this.items.values()].filter((i) => !i.blocked && !this.paused.has(i.token));
  }

  private nextDue(): UploadItem | undefined {
    return this.sendable()
      .filter((i) => i.nextAttemptAt <= this.now())
      .sort((a, b) => a.createdAt - b.createdAt)[0];
  }

  private scheduleNext(): void {
    const waiting = this.sendable();
    if (waiting.length === 0) return;
    const soonest = Math.min(...waiting.map((i) => i.nextAttemptAt));
    this.timer = setTimeout(() => void this.kick(), Math.max(0, soonest - this.now()));
  }

  private async send(item: UploadItem): Promise<void> {
    try {
      const { url, receipt } = await this.transport.prepare(item);
      if (url) {
        await this.transport.upload(url, item.wav);
        const { statut_voix } = await this.transport.confirm(item, receipt);
        if (statut_voix) this.onVoiceStatus(statut_voix);
      }
      // Confirmé par le serveur : seulement maintenant on efface l'audio du téléphone.
      // (Effacement refusé par un téléphone plein : on réessaiera à la prochaine ouverture.)
      await this.store.remove(item.id).catch(() => {});
      this.unsaved.delete(item.id);
      this.items.delete(item.id);
      this.sent.push({ token: item.token, sentenceId: item.sentenceId });
    } catch (error) {
      const code = error instanceof ApiError ? error.code : null;
      if (code && PAUSE_CODES.has(code)) {
        this.paused.set(item.token, code);
      } else if (code && BLOCK_CODES.has(code)) {
        item.blocked = code;
        await this.save(item);
      } else {
        // Réseau absent ou lent, serveur indisponible, fichier pas encore arrivé : on réessaiera.
        item.attempts += 1;
        item.nextAttemptAt = this.now() + retryDelay(item.attempts);
        await this.save(item);
      }
    }
    this.notify();
  }

  /** Écrit l'audio dans le téléphone ; s'il est plein, on le note au lieu de tout arrêter. */
  private async save(item: UploadItem): Promise<void> {
    try {
      await this.store.put(item);
      this.unsaved.delete(item.id);
    } catch {
      this.unsaved.add(item.id);
    }
  }

  private notify(): void {
    this.onChange(this.state);
  }
}
