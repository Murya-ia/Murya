// Données de la voix gardées dans le téléphone : jeton, langue d'interface, et dernières
// réponses du serveur (pour que l'app s'ouvre et qu'on puisse enregistrer sans réseau).

import type { ClientCheckThresholds } from '@murya/commun';
import type { UiLanguage } from '../i18n/i18n';

export interface ConsentText {
  intro?: string;
  points?: Record<string, string>;
  rappel?: string;
}

export interface Session {
  langue: string;
  consentement: {
    id: number;
    version: number;
    points: string[];
    textes: Partial<Record<UiLanguage, ConsentText>>;
    /** Par langue : une langue d'interface, ou la langue de la voix (ex. « kby »). */
    audios: Partial<Record<string, string | { complet?: string; rappel?: string }>>;
  } | null;
  reglages: {
    verifications: ClientCheckThresholds | null;
    duree_max_s: number | null;
    pause_toutes: number | null;
  };
  voix: {
    numero: string;
    statut: 'inscrite' | 'active' | 'terminee';
    consentement_a_jour: boolean;
    rappel_requis: boolean;
    fiche_remplie: boolean;
    tutoriel_vu: boolean;
    principale: boolean;
    /** Mode « écouter puis répéter » : la personne ne lit pas, elle répète un modèle. */
    repetition?: boolean;
  } | null;
}

export interface Sentence {
  id: number;
  code: string;
  texte: string;
  version: number;
  /**
   * 'traduction_orale' : `texte` est en français, à dire dans la langue de la voix.
   * 'libre' : `texte` est une question ; la personne répond avec ses propres mots.
   */
  mode?: 'lecture' | 'traduction_orale' | 'libre';
  /** Question avec une image à regarder. */
  image?: boolean;
  /** Durée la plus longue, si elle n'est pas celle des autres phrases (réponse libre). */
  duree_max_s?: number | null;
  enregistree?: boolean;
  sautee?: boolean;
}

/** Le groupe d'une voix venue par un lien de groupe. */
export interface Group {
  code: string;
  /** Un lien fermé n'accepte plus de nouvelles personnes : on ne le partage plus. */
  ouvert: boolean;
  /** Objectif fixé par l'équipe, en phrases ; null : pas d'objectif. */
  objectif: number | null;
  phrases: number;
}

export interface Sentences {
  /** `verification` : voix principale, séance finie, en attente de la vérification de l'équipe. */
  etape: 'lot' | 'verification' | 'sans_modele' | 'fin';
  phrases: Sentence[];
  a_refaire?: Sentence[];
  /** Série en cours (1, 2…) : on enregistre par petites séries, puis « Encore ». */
  serie?: number;
  /** Phrases de cette voix reçues par le serveur, toutes séries comprises. */
  total?: number;
  /** Taille de la série suivante ; 0 : toutes les phrases ont assez de voix. */
  encore?: number;
  /** À la fin d'une série : l'avancée du groupe ; null si la voix n'est pas venue par un groupe. */
  groupe?: Group | null;
  /** Voix principale : séance en cours et audio de référence (adresse signée, 1 h). */
  seance?: { numero: number; reference_url?: string };
}

/** Langue de l'inscription libre (sans lien de groupe). */
export const PUBLIC_LANGUAGE = 'dje';

const KEYS = {
  token: 'murya-jeton',
  language: 'murya-langue',
  session: 'murya-session',
  sentences: 'murya-phrases',
};

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Navigation privée ou stockage plein : l'app marche quand même, sans mémoire.
  }
}

export const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export function readToken(): string | null {
  const token = read(KEYS.token);
  return token && TOKEN_RE.test(token) ? token : null;
}

/** Nouveau lien ouvert : on garde le jeton et on oublie les réponses de l'ancien lien. */
export function saveToken(token: string): void {
  if (read(KEYS.token) !== token) {
    write(KEYS.session, null);
    write(KEYS.sentences, null);
  }
  write(KEYS.token, token);
}

/** Lien refusé par le serveur : ce téléphone repart de l'accueil. */
export function forgetToken(): void {
  for (const key of [KEYS.token, KEYS.session, KEYS.sentences]) write(key, null);
}

export function readLanguage(): UiLanguage | null {
  const value = read(KEYS.language);
  return value === 'dje' || value === 'fr' ? value : null;
}

export function saveLanguage(language: UiLanguage): void {
  write(KEYS.language, language);
}

function readJson<T>(key: string): T | null {
  try {
    return JSON.parse(read(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

export const cache = {
  session: () => readJson<Session>(KEYS.session),
  saveSession: (s: Session) => write(KEYS.session, JSON.stringify(s)),
  sentences: (): Sentences | null => {
    const data = readJson<Sentences>(KEYS.sentences);
    // Réponse gardée d'avant la suppression des phrases d'essai (« test ») : on la finit comme
    // une série ; le serveur donnera la suite.
    const known = !data || ['lot', 'verification', 'sans_modele', 'fin'].includes(data.etape);
    return known ? data : { ...data, etape: 'lot' };
  },
  saveSentences: (s: Sentences) => write(KEYS.sentences, JSON.stringify(s)),
  /**
   * Phrase reçue par le serveur, ou passée : on le note dans la dernière réponse connue. Sinon, la
   * personne qui revient sans réseau la verrait encore dans ce qu'il lui reste, et la redirait.
   */
  markDone(token: string, id: number, as: 'enregistree' | 'sautee' = 'enregistree') {
    const data = cache.sentences();
    if (!data || readToken() !== token) return;
    const mark = (p: Sentence) => (p.id === id ? { ...p, [as]: true } : p);
    const counts = as === 'enregistree' && data.phrases.some((p) => p.id === id && !p.enregistree);
    cache.saveSentences({
      ...data,
      phrases: data.phrases.map(mark),
      a_refaire: data.a_refaire?.map(mark),
      total: data.total === undefined ? undefined : data.total + Number(counts),
    });
  },
};

/**
 * Phrases enregistrées par cette voix : celles que le serveur avait reçues, plus celles faites
 * depuis sur ce téléphone (envoyées ou en attente).
 */
export function recordedCount(data: Sentences, onPhone: Set<number>): number {
  const received = data.phrases.filter((p) => p.enregistree).length;
  const since = data.phrases.filter((p) => !p.enregistree && onPhone.has(p.id)).length;
  return Math.max(data.total ?? 0, received) + since;
}

/** Phrases qu'il reste à enregistrer dans la série en cours, d'après la dernière réponse connue. */
export function remainingCount(data: Sentences | null, onPhone: Set<number>): number {
  if (data?.etape !== 'lot') return 0;
  const ids = [...(data.a_refaire ?? []), ...data.phrases]
    .filter((p) => !p.enregistree && !p.sautee && !onPhone.has(p.id))
    .map((p) => p.id);
  return new Set(ids).size;
}

/**
 * Adresse à partager à un proche : le lien du groupe s'il est ouvert, sinon l'adresse publique.
 * Celle-ci enregistre une seule langue : pour les autres, null, il n'y a rien à partager.
 */
export function invitePath(group: Group | null | undefined, language: string): string | null {
  if (group?.ouvert) return `/g/${group.code}`;
  return language === PUBLIC_LANGUAGE ? '/' : null;
}

/** Une coupure réseau (fetch impossible) se reconnaît à une TypeError. */
export function isOffline(error: unknown): boolean {
  return error instanceof TypeError;
}
