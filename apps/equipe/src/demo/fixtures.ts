// Données d'exemple du mode démo : une campagne en cours, inventée (aucune vraie personne).

import type { Session } from '@supabase/supabase-js';
import type { Dashboard } from '../lib/dashboard';

const MEMBERS = [
  {
    user_id: '00000000-0000-4000-8000-000000000001',
    display_name: 'Awa',
    roles: ['admin', 'recruteur', 'verificateur', 'qualite'],
    languages: ['dje'],
  },
  {
    user_id: '00000000-0000-4000-8000-000000000002',
    display_name: 'Bachir',
    roles: ['verificateur'],
    languages: ['dje', 'kby'],
  },
  {
    user_id: '00000000-0000-4000-8000-000000000003',
    display_name: 'Mariama',
    roles: ['recruteur'],
    languages: ['dje'],
  },
];

let member = MEMBERS[0]!;

/** Choisit qui regarde la démo, par son prénom (Awa, admin, par défaut). */
export function chooseMember(name: string) {
  member = MEMBERS.find((m) => m.display_name.toLowerCase() === name) ?? MEMBERS[0]!;
}

export const demoMember = () => member;

export const demoSession = () =>
  ({
    access_token: 'demo',
    token_type: 'bearer',
    expires_in: 3600,
    refresh_token: 'demo',
    user: { id: member.user_id, email: 'demo@murya.chat' },
  }) as unknown as Session;

const TEXTS = [
  'Ay ga koy habu.',
  'Ni kaani baani?',
  'Le marché de Niamey ouvre tôt le matin.',
  'Il a plu toute la nuit sur le fleuve.',
  'Mon frère vend du mil et du riz.',
  'Nous irons au village la semaine prochaine.',
  'Les enfants jouent devant la maison.',
  'Ma tante prépare le repas du soir pour toute la famille.',
];

const SENTENCES = Array.from({ length: 40 }, (_, i) => ({
  id: i + 1,
  code: i < 5 ? `T000${i + 1}` : `S${String(i - 4).padStart(4, '0')}`,
  text: TEXTS[i % TEXTS.length]!,
  translation_fr: i % 3 === 0 ? 'Traduction française de la phrase.' : null,
  theme: ['marché', 'famille', 'salutations', 'météo'][i % 4]!,
  active: i !== 17,
  is_test: i < 5,
  version: i === 9 ? 2 : 1,
  validated_reads: i < 5 ? 0 : [0, 1, 1, 2, 3, 0, 2][i % 7]!,
  pending_reads: i % 5 === 0 ? 1 : 0,
  collection_mode: 'lecture',
  image_key: null as string | null,
}));

const QUESTIONS = [
  ['Racontez ce que vous avez fait hier, du matin au soir.', null],
  ['Que voyez-vous sur cette image ? Racontez ce que font les gens.', 'questions/42.jpg'],
].map(([text, image_key], i) => ({
  ...SENTENCES[10]!,
  id: 41 + i,
  code: `Q000${i + 1}`,
  text: text!,
  translation_fr: null,
  theme: 'parole libre',
  validated_reads: 4 - i,
  pending_reads: i,
  collection_mode: 'libre',
  image_key: image_key ?? null,
}));

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

const voice = (number: string, status: string, assisted_reading = false) => ({
  id: `spk-${number}`,
  number,
  status,
  assisted_reading,
});

/** Liens personnels : `phrases` = enregistrées, sur un lot de 150. */
const PERSONAL = [
  { label: 'Fati (cousine de Mariama)', speaker: voice('V012', 'active'), phrases: 12 },
  { label: 'Monsieur Issa, enseignant', speaker: voice('V011', 'active'), phrases: 96 },
  { label: 'Hadiza', speaker: voice('V010', 'terminee'), phrases: 150 },
  { label: 'Grand-mère de Bachir', speaker: voice('V009', 'active', true), phrases: 40 },
  { label: 'Ali du quartier Lazaret', speaker: null, phrases: 0 },
  { label: 'Zeinabou', speaker: voice('V008', 'inscrite'), phrases: 0 },
].map(({ label, speaker, phrases }, i) => ({
  id: `inv-${i}`,
  label,
  created_at: day(-i * 2),
  expires_at: day(90 - i * 2),
  revoked_at: null,
  recruiter_id: MEMBERS[i % 2 === 0 ? 0 : 2]!.user_id as string | null,
  group_link_id: null as string | null,
  speaker,
  progress:
    phrases > 0 ? { total: 150, enregistrees: phrases, sautees: phrases < 150 ? i : 0 } : null,
}));

const GROUP_LINKS = [
  { code: 'k7mpq2x', libelle: 'Classe de Niamey', inscrits: 41, actifs: 33, phrases: 702 },
  { code: 't4hw9cb', libelle: 'Jeunes de Dosso', inscrits: 18, actifs: 15, phrases: 344 },
  { code: 'ra8nx3e', libelle: 'Essai entre nous', inscrits: 3, actifs: 3, phrases: 60 },
].map((link, i) => ({
  ...link,
  id: `grp-${i}`,
  phrases_par_serie: i === 1 ? 50 : null,
  objectif: i === 0 ? 1000 : null,
  recruteur: i === 1 ? 'Mariama' : 'Awa',
  cree_le: day(-i * 5 - 1),
  ferme_le: i === 2 ? day(-8) : null,
  dernier_audio: day(-i * 4 - 0.1),
}));

/** Voix venues par un lien de groupe ou par le lien public : assez pour trois pages. */
const OPEN = Array.from({ length: 62 }, (_, i) => {
  const group = i % 3 === 2 ? null : GROUP_LINKS[i % 3]!;
  const done = i % 4 === 0;
  return {
    id: `libre-${i}`,
    label: group?.libelle ?? 'Auto-inscription',
    created_at: day(-i / 6),
    expires_at: day(90 - i / 6),
    revoked_at: null,
    recruiter_id: group ? MEMBERS[i % 3 === 0 ? 0 : 2]!.user_id : null,
    group_link_id: group?.id ?? null,
    speaker: voice(`V${String(75 - i).padStart(3, '0')}`, done ? 'terminee' : 'active'),
    progress: { total: 20, enregistrees: done ? 20 : (i * 7) % 20, sautees: 0 },
  };
});

const VOICES = [...PERSONAL, ...OPEN].map((v) => ({
  ...v,
  audios: v.progress?.enregistrees ?? 0,
}));

/** Les enregistrements d'une voix, page par page, comme la fonction de la base. */
function voiceRecordings(args: Record<string, unknown>) {
  const total = VOICES.find((v) => v.speaker?.id === args.p_speaker_id)?.audios ?? 8;
  const offset = Number(args.p_offset ?? 0);
  const statuts = ['a_verifier', 'valide', 'corrige', 'rejete', 'doute'];
  const lignes = Array.from({ length: total }, (_, i) => {
    const sentence = SENTENCES[5 + (i % 30)]!;
    const oral = i % 2 === 1;
    return {
      id: `${String(args.p_speaker_id)}-${i}`,
      phrase: sentence.code,
      test: false,
      prise: i % 7 === 3 ? 2 : 1,
      oral,
      texte: oral ? 'Le marché de Niamey ouvre tôt le matin.' : sentence.text,
      traduction: oral ? null : sentence.translation_fr,
      transcription: oral && i % 4 === 1 ? 'Ay ga koy habu.' : null,
      duree_ms: 2400 + (i % 5) * 600,
      statut: statuts[i % statuts.length],
    };
  });
  return { total, lignes: lignes.slice(offset, offset + Number(args.p_limit ?? 50)) };
}

const part = (audios: number, heures: number, voix: number) => ({ audios, heures, voix });

const EXPORTS = [
  {
    id: 3,
    kind: 'varie',
    version: 3,
    status: 'en_cours',
    requested_at: day(0),
    finished_at: null,
    stats: null,
    hf_repo: null,
    error: null,
  },
  {
    id: 2,
    kind: 'varie',
    version: 2,
    status: 'pret',
    requested_at: day(-7),
    finished_at: day(-7),
    stats: {
      ...part(5210, 6.42, 31),
      pret: part(5061, 6.24, 31),
      a_corriger: part(84, 0.1, 22),
      en_double: part(65, 0.08, 25),
      train: part(4551, 5.62, 28),
      test: part(510, 0.62, 3),
      archive_octets: 742_000_000,
      textes: { arranges: 3120, a_verifier: 84 },
      fichiers: ['README.md', 'metadata.csv', 'metadata.jsonl', 'phrases.xlsx', 'archive.zip'],
    },
    hf_repo: 'murya-ai/murya-dje-varie@v002',
    error: null,
  },
  {
    id: 1,
    kind: 'varie',
    version: 1,
    status: 'pret',
    requested_at: day(-21),
    finished_at: day(-21),
    stats: {
      ...part(1904, 2.31, 14),
      train: part(1720, 2.08, 13),
      test: part(184, 0.23, 1),
      archive_octets: 268_000_000,
    },
    hf_repo: 'murya-ai/murya-dje-varie@v001',
    error: null,
  },
];

const exam = (
  id: string,
  numero: string,
  sexe: string,
  age: string,
  region: string,
  figee?: boolean,
) => ({ id, numero, sexe, age, region, figee });

const EXAM_OVERVIEW = {
  voix_eligibles: 47,
  cible: 5,
  examen: [
    exam('ex-1', 'V004', 'femme', '26-40', 'Niamey', true),
    exam('ex-2', 'V017', 'homme', '41-60', 'Dosso', true),
    exam('ex-3', 'V023', 'femme', '18-25', 'Tillabéri', false),
  ],
  proposition: [
    exam('ex-4', 'V031', 'homme', '18-25', 'Niamey'),
    exam('ex-5', 'V042', 'femme', '60+', 'Tahoua'),
  ],
};

const session = (
  numero: number,
  statut: string,
  enregistrees: number,
  a_verifier: number,
  rejetees: number,
  opened: number,
) => ({
  numero,
  statut,
  ouverte_le: day(opened),
  terminee_le: statut === 'en_cours' ? null : day(opened + 2),
  verifiee_le: statut === 'verifiee' ? day(opened + 3) : null,
  phrases: 150,
  enregistrees,
  a_verifier,
  rejetees,
});

const PRINCIPAL = {
  phrases_total: 3000,
  voix: {
    id: 'spk-principale',
    numero: 'V004',
    statut: 'active',
    libelle: 'Hadiza (voix principale)',
    reference: { id: 'test-0', code: 'S0012', texte: 'Ay ga koy habu suba.' },
    phrases_validees: 437,
    seances: [
      session(1, 'verifiee', 150, 0, 6, -12),
      session(2, 'verifiee', 150, 0, 3, -8),
      session(3, 'a_verifier', 150, 41, 1, -4),
    ],
    candidats_reference: SENTENCES.slice(0, 4).map((s, i) => ({
      id: `test-${i}`,
      code: s.code,
      texte: s.text,
    })),
  },
  candidats: [],
};

/** Les langues du Niger, comme dans la base (trois actives). */
const LANGUAGES = [
  ['dje', 'Zarma', 'Zarma ciine', null, true, 'zarma'],
  ['kby', 'Kanouri', 'Kanuri', 'manga', true, 'kanouri'],
  ['ttq', 'Tamasheq', 'Tamajaq', 'tawellemmet', true, 'tamasheq'],
  ['hau', 'Haoussa', 'Hausa', null, false, 'haoussa'],
  ['fuh', 'Peul', 'Fulfulde', null, false, 'peul'],
  ['gux', 'Gourmantché', 'Gulmancema', null, false, 'gourmantche'],
  ['tda', 'Tagdal', 'Tagdal', null, false, 'tagdal'],
  ['twq', 'Tasawaq', 'Tasawaq', null, false, 'tasawaq'],
  ['bdm', 'Boudouma', 'Yedina', null, false, 'boudouma'],
  ['tuq', 'Toubou', 'Tedaga', null, false, 'toubou'],
  ['ara', 'Arabe', null, null, false, 'arabe'],
].map(([code, name_fr, name_native, variety, active, mother_tongue_code]) => ({
  code,
  name_fr,
  name_native,
  variety,
  active,
  mother_tongue_code,
}));

const TABLES: Record<string, unknown[]> = {
  team_members: MEMBERS,
  languages: LANGUAGES,
  exports: EXPORTS,
  consent_versions: [{ id: 1, version: 1 }],
  consent_audios: [{ ui_language: 'dje', kind: 'complet', uploaded_at: day(-2) }],
  withdrawal_requests: [
    {
      speaker_id: 'spk-V009',
      requested_by: MEMBERS[2]!.user_id,
      requested_at: day(-1),
      note: 'Elle préfère arrêter.',
      speakers: { number: 'V009', invites: { label: 'Grand-mère de Bachir' } },
    },
  ],
  speakers: VOICES.filter((v) => v.speaker).map((v) => v.speaker),
  sentence_flags: [{ sentence_id: 8 }, { sentence_id: 8 }, { sentence_id: 21 }],
  sentences: [...QUESTIONS, ...SENTENCES],
  settings: [{ scope: '*', value: 0 }],
  orthography_decisions: [
    {
      id: 1,
      word: 'ŋwa',
      chosen_spelling: 'ŋwa',
      rejected_variants: ['ngwa'],
      note: 'En français : manger · Arrêté de 1999',
      decided_at: day(-3),
    },
    {
      id: 2,
      word: 'telefon',
      chosen_spelling: 'telefon',
      rejected_variants: ['telefone'],
      note: 'Mot français modifié : téléphone',
      decided_at: day(-1),
    },
  ],
};

/** Un mot ajouté au dictionnaire pendant la démonstration. */
export function addRow(table: string, row: Record<string, unknown>) {
  if (table === 'orthography_decisions') TABLES[table]!.push({ id: Date.now(), ...row });
}

/** Heures par semaine : une campagne qui monte en puissance sur 12 semaines. */
function weeks(): Dashboard['par_semaine'] {
  const monday = new Date();
  monday.setUTCHours(0, 0, 0, 0);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const recorded = [0, 0, 0.4, 1.1, 2.3, 3.0, 4.6, 5.2, 6.8, 7.5, 8.1, 3.2];
  return recorded.map((h, i) => {
    const d = new Date(monday);
    d.setUTCDate(d.getUTCDate() - 7 * (11 - i));
    return {
      semaine: d.toISOString().slice(0, 10),
      enregistrees: h,
      validees: i === 11 ? 1.1 : Math.round(h * 0.82 * 100) / 100,
    };
  });
}

const DASHBOARD: Dashboard = {
  voix_par_statut: {
    invitee: 6,
    inscrite: 4,
    active: 31,
    terminee: 12,
    retiree: 1,
  },
  heures: { enregistrees: 42.2, validees: 33.4 },
  par_semaine: weeks(),
  audios: { recus: 9480, a_verifier: 1210, doutes: 14, valides: 7610, rejetes: 646, suspects: 87 },
  taux_rejet: 0.078,
  repartition: {
    total: 47,
    sexe: { femme: 21, homme: 25, non_precise: 1 },
    age: { '18-25': 18, '26-40': 17, '41-60': 9, '60+': 3 },
    region: { niamey: 29, dosso: 7, tillaberi: 6, maradi: 2, autre_pays: 3 },
    langue_maternelle: { zarma: 38, haoussa: 6, peul: 3 },
  },
  quotas: {
    femmes_min: 0.5,
    plus_40_ans_min: 0.2,
    hors_niamey_min: 0.3,
    langue_maternelle_min: 0.7,
  },
  langue_maternelle_code: 'zarma',
  par_recruteur: [
    { recruteur: 'Awa', voix: 21, actives: 14, terminees: 6, audios: 4210 },
    { recruteur: 'Bachir', voix: 9, actives: 7, terminees: 1, audios: 1630 },
    { recruteur: 'Mariama', voix: 18, actives: 10, terminees: 5, audios: 3640 },
  ],
  phrases_lectures: { zero: 820, une: 1340, deux: 610, trois_ou_plus: 230, total: 3000 },
  voix_principale: { numero: 4, validees: 1180, total: 3000 },
  alertes: {
    voix_trop_de_rejets: [{ numero: 27, rejets: 4, sur: 10 }],
    audios_en_attente: { nombre: 58, plus_ancien: day(-6), jours: 3 },
  },
  double_ecoute: {
    part: 0.1,
    a_faire: 23,
    faites: 140,
    desaccords: 9,
    par_verificateur: [
      { verificateur: 'Awa', faites: 52, desaccords: 2 },
      { verificateur: 'Bachir', faites: 61, desaccords: 6 },
      { verificateur: 'Mariama', faites: 27, desaccords: 1 },
    ],
  },
  taches: { en_attente: 4, en_echec: 0, derniere_terminee: day(-0.004) },
};

export function tableRows(table: string): unknown[] {
  if (table === 'dashboard_snapshots') {
    return [{ data: DASHBOARD, computed_at: day(-0.003) }];
  }
  return TABLES[table] ?? [];
}

/** Textes validés d'exemple : l'un est déjà bien écrit, deux sont arrangés à l'export, un
 *  autre a un mot à ajouter. */
const VALIDATED = [
  ['S0009', 'V011', 'Ay ga koy habu.', 'Je vais au marché.'],
  ['S0014', 'V008', 'irma tchi ngwari hanno', 'Mangeons bien.'],
  ['S0021', 'V012', 'ay ga ba ay ma dey [fr]machine[/fr] kang', 'Je veux acheter une machine.'],
  ['S0033', 'V015', 'ay go kwizino ra', 'Je suis dans la cuisine.'],
].map(([phrase, voix, texte, francais], i) => ({
  id: `valide-${i}`,
  phrase,
  voix,
  duree_ms: 2400 + i * 300,
  verifie_le: day(-i - 0.2),
  texte,
  francais,
}));

let claims = 0;

/** Audio à écouter : chaque nouvelle demande en donne un autre. */
function reviewItem(mode: string): Record<string, unknown> {
  claims++;
  const sentence = SENTENCES[5 + (claims % 30)]!;
  // Un audio sur deux est un prompt oral : la phrase est en français, l'équipe transcrit.
  const oral = claims % 2 === 0;
  // Un sur trois est une réponse libre, à une question ou à une image.
  if (claims % 3 === 2) return freeAnswer(mode);
  return {
    id: `rec-${claims}`,
    statut: mode === 'doute' ? 'doute' : 'a_verifier',
    type: 'varie',
    prise: 1,
    duree_ms: 3100,
    suspect: claims % 3 === 0,
    verifications_serveur:
      claims % 4 === 1
        ? null
        : {
            format: { frequence: 16000, canaux: 1, bits: 16, ok: true },
            rsb_db: claims % 3 === 0 ? 11.2 : 21.4,
            mots_par_seconde: 2.6,
            alertes: claims % 3 === 0 ? ['bruit'] : [],
          },
    mesures_navigateur: {
      voix_dbfs: -24,
      bruit_dbfs: -52,
      saturation: 0,
      silence_avant_ms: 540,
      silence_apres_ms: 420,
    },
    reserve_jusqua: day(5 / 1440),
    phrase: {
      code: sentence.code,
      texte: oral ? 'Le marché de Niamey ouvre tôt le matin.' : sentence.text,
      traduction: oral ? null : sentence.translation_fr,
      mots: sentence.text.split(/\s+/).length,
      mode: oral ? 'traduction_orale' : 'lecture',
    },
    voix: `V0${10 + (claims % 20)}`,
    avis:
      mode === 'doute'
        ? [{ decision: 'doute', motif: null, commentaire: 'Un mot semble différent à la fin.' }]
        : [],
    ...(oral ? { brouillon: 'niamey habou ga fey hala susubay' } : {}),
    ...(mode === 'double' ? { double_ecoute: true } : {}),
  };
}

function freeAnswer(mode: string): Record<string, unknown> {
  return {
    id: `rec-${claims}`,
    statut: mode === 'doute' ? 'doute' : 'a_verifier',
    type: 'varie',
    prise: 1,
    duree_ms: 24_300,
    suspect: false,
    verifications_serveur: {
      format: { frequence: 16000, canaux: 1, bits: 16, ok: true },
      rsb_db: 23.1,
      mots_par_seconde: null,
      alertes: [],
    },
    mesures_navigateur: { voix_dbfs: -23, bruit_dbfs: -54, saturation: 0 },
    reserve_jusqua: day(5 / 1440),
    phrase: {
      code: 'Q0002',
      texte: 'Que voyez-vous sur cette image ? Racontez ce que font les gens.',
      traduction: null,
      mots: 12,
      mode: 'libre',
      id_image: 42,
    },
    voix: `V0${10 + (claims % 20)}`,
    avis: [],
    brouillon: 'ay go ga di boro boobo habu ra i go ga neera i go ga day',
    ...(mode === 'double' ? { double_ecoute: true } : {}),
  };
}

const JOURNAL = [
  ['retrait_voix', 'Awa', 'V007', { audios: 37 }],
  ['demande_retrait', 'Mariama', 'V009', {}],
  ['acces_identite', 'Awa', 'V011', {}],
  ['recherche_identite', 'Awa', 'dje', { resultats: 1 }],
  ['audio_corrige', 'Bachir', 'V011 · S0004', {}],
  ['audio_rejete', 'Bachir', 'V010 · S0012', {}],
  ['texte_repris', 'Awa', 'V008 · S0009', {}],
  ['double_ecoute', 'Awa', 'V008 · S0003', { accord: false }],
  ['import_phrases', 'Awa', 'dje', { ajoutees: 120, modifiees: 3, erreurs: 0 }],
  ['phrase_desactivee', 'Awa', 'S0013', {}],
  ['membre_modifie', 'Awa', 'Bachir', { roles: ['verificateur'], actif: true }],
  ['collecte_ouverte', 'la voix', 'V012', {}],
].map(([action, par, cible, details], i) => ({
  id: 500 - i,
  date: day(-i * 0.3),
  action,
  par,
  cible,
  details,
}));

/**
 * Suivi des voix : filtré et page par page, comme la fonction de la base. Un membre qui n'est pas
 * admin voit toutes les voix, mais ni le nom ni le lien de celles des autres.
 */
function voicesPage(args: Record<string, unknown>) {
  const admin = member.roles.includes('admin');
  const visible = VOICES.filter((v) => admin || v.speaker || v.recruiter_id === member.user_id);
  const shown = visible.map((v) =>
    admin || v.recruiter_id === member.user_id
      ? v
      : { ...v, label: null, expires_at: null, group_link_id: null },
  );
  const filters: Record<string, (v: (typeof shown)[number]) => boolean> = {
    toutes: () => true,
    miennes: (v) => v.recruiter_id === member.user_id,
    actives: (v) => v.speaker?.status === 'active',
    personnels: (v) => v.recruiter_id !== null && v.group_link_id === null,
  };
  const chosen = shown.filter(filters[String(args.p_filter)] ?? filters.toutes!);
  const offset = Number(args.p_offset ?? 0);
  return {
    total: chosen.length,
    compteurs: Object.fromEntries(
      Object.entries(filters).map(([name, keep]) => [name, shown.filter(keep).length]),
    ),
    lignes: chosen.slice(offset, offset + Number(args.p_limit ?? 50)),
  };
}

/** Classement d'exemple : trois surnoms choisis, deux voix restées anonymes. */
const RANKING = [
  { surnom: 'Gazelle du Nord', groupe: 'Classe de Niamey', semaine: 64, total: 214 },
  { surnom: null, groupe: 'Classe de Niamey', semaine: 41, total: 96 },
  { surnom: 'Étoile de Dosso', groupe: null, semaine: 41, total: 41 },
  { surnom: 'Baobab', groupe: null, semaine: 0, total: 180 },
  { surnom: null, groupe: null, semaine: 3, total: 3 },
].map((v, i) => ({ ...v, id: `rang-${i}`, numero: `V0${11 + i}`, masque: false }));

export function rpcResult(name: string, args: Record<string, unknown>): unknown {
  switch (name) {
    case 'review_counts':
      return { a_verifier: 1210, a_verifier_vos_recrues: 96, doutes: 14, doutes_vos_recrues: 0 };
    case 'review_claim':
      return reviewItem(String(args.p_mode ?? 'premiere'));
    case 'double_review_claim':
      return reviewItem('double');
    case 'double_review_submit':
      return claims % 2 === 0;
    case 'validated_texts': {
      const words = String(args.p_search ?? '')
        .toLowerCase()
        .split(/\s+/);
      return VALIDATED.filter((t) =>
        words.every((w) =>
          `${t.phrase} ${t.voix} ${t.texte} ${t.francais}`.toLowerCase().includes(w),
        ),
      );
    }
    case 'create_invite':
      return { token: 'exemple-de-lien', expires_at: day(90) };
    case 'create_group_link':
      return { id: 'grp-0', code: 'k7mpq2x' };
    case 'group_links_overview':
      return {
        serie_par_defaut: 20,
        liens: GROUP_LINKS,
        public: { inscrits: 57, actifs: 44, phrases: 981, dernier_audio: day(-0.05) },
      };
    case 'voices_page':
      return voicesPage(args);
    case 'voice_recordings':
      return voiceRecordings(args);
    case 'import_sentences':
      return { importees: 0, mises_a_jour: 0, ignorees: 0 };
    case 'find_speakers':
      return [
        {
          id: 'spk-1',
          numero: 'V011',
          statut: 'active',
          recruteur: 'Mariama',
          nom: 'Issa Moussa',
          contact: '+227 90 00 00 00',
          consentement_oral: false,
          retrait_demande: false,
        },
      ];
    case 'speaker_identity':
      return { nom: 'Issa Moussa', contact: '+227 90 00 00 00', consentement_oral: false };
    case 'team_directory':
      return MEMBERS.map((m, i) => ({
        user_id: m.user_id,
        nom: m.display_name,
        email: `${m.display_name.toLowerCase()}@murya.org`,
        roles: m.roles,
        langues: m.languages,
        actif: true,
        derniere_connexion: i === 3 ? null : day(-i),
      }));
    case 'team_activity':
      return demoActivity(Number(args.p_days ?? 7));
    case 'ranking_overview':
      return { participants: RANKING.length, surnoms: 3, lignes: RANKING };
    case 'set_nickname_hidden': {
      const voice = RANKING.find((v) => v.id === args.p_speaker_id);
      if (voice) voice.masque = Boolean(args.p_hidden);
      return null;
    }
    case 'principal_overview':
      return PRINCIPAL;
    case 'exam_overview':
      return EXAM_OVERVIEW;
    case 'request_export':
      return { id: 4, version: 4 };
    case 'journal':
      return JOURNAL.filter((e) => !args.p_action || e.action === args.p_action);
    default:
      return null;
  }
}

/** Activité d'exemple (page « Activité ») : Bachir écoute beaucoup, Awa un peu, Mariama recrute. */
function demoActivity(days: number) {
  const series = (base: number) =>
    Array.from({ length: days }, (_, i) => ({
      jour: day(i - days + 1).slice(0, 10),
      n: Math.max(0, Math.round(base * (0.6 + ((i * 37) % 10) / 10)) - (i % 6 === 5 ? base : 0)),
    }));
  const listener = (base: number, rythme: number, controles: number, accords: number) => {
    const par_jour = series(base);
    const total = par_jour.reduce((sum, d) => sum + d.n, 0);
    return {
      premieres: total,
      valide: Math.round(total * 0.82),
      corrige: Math.round(total * 0.06),
      rejete: Math.round(total * 0.09),
      doute: total - Math.round(total * 0.82) - Math.round(total * 0.06) - Math.round(total * 0.09),
      arbitrages: base > 30 ? 0 : Math.round(days * 1.5),
      doubles: base > 30 ? 0 : Math.round(days * 2),
      rythme_s: rythme,
      par_jour,
      controle: {
        controles: Math.round((controles * days) / 7),
        accords: Math.round((accords * days) / 7),
      },
    };
  };
  const awa = listener(12, 31, 0, 0);
  const bachir = listener(48, 22, 20, 17);
  const empty = {
    premieres: 0,
    valide: 0,
    corrige: 0,
    rejete: 0,
    doute: 0,
    arbitrages: 0,
    doubles: 0,
    rythme_s: null,
    par_jour: null,
  };
  const member = (
    m: (typeof MEMBERS)[number],
    ecoute: typeof empty | ReturnType<typeof listener>,
    recrutement: { invitations: number },
    hours: number,
  ) => {
    const { controle, ...rest } = { controle: { controles: 0, accords: 0 }, ...ecoute };
    return {
      user_id: m.user_id,
      nom: m.display_name,
      roles: m.roles,
      actif: true,
      derniere_connexion: new Date(Date.now() - hours * 3_600_000).toISOString(),
      derniere_action: new Date(Date.now() - hours * 3_600_000).toISOString(),
      ecoute: rest,
      controle,
      recrutement,
    };
  };
  const membres = [
    member(MEMBERS[1]!, bachir, { invitations: 0 }, 1),
    member(MEMBERS[0]!, awa, { invitations: 2 }, 0.2),
    member(MEMBERS[2]!, empty, { invitations: Math.min(days, 6) }, 30),
  ];
  return {
    jours: days,
    depuis: day(-days + 1).slice(0, 10),
    equipe: {
      decisions: bachir.premieres + awa.premieres + awa.arbitrages,
      a_verifier: 1210,
      doutes: 14,
    },
    membres,
  };
}
