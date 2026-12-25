// Accès ouvert : liens de groupe, séries (« Encore 20 »), plafond de voix par phrase, reprise
// après expiration, suivi côté équipe. Les fonctions `voice_*` sont appelées comme le fait l'API.

import type { PGlite } from '@electric-sql/pglite';
import { createHash, randomUUID } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { asUser, createMember, createSentence, createTestDb } from './helpers/db';

let db: PGlite;
let admin: string;
let awa: string; // recruteuse et vérificatrice
let bachir: string; // recruteur et vérificateur
let verifier: string; // vérificateur seulement
let consentId: number;

const POINTS = ['enregistrement', 'entrainement_ia', 'usage_commercial', 'metadonnees', 'majeur'];
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

interface Step {
  etape: string;
  phrases: { id: number; code: string; enregistree: boolean }[];
  a_refaire: { id: number }[];
  serie: number;
  total: number;
  encore: number;
  groupe?: { code: string; ouvert: boolean; objectif: number | null; phrases: number } | null;
}

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<{ r: T }>(sql, params);
  return rows[0]!.r;
}

/** Appel d'une fonction de la base, avec les droits de l'API. */
function call<T = Record<string, unknown>>(fn: string, ...args: unknown[]): Promise<T> {
  return one<T>(`select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as r`, args);
}

/** Même chose, avec la session d'un membre de l'équipe. */
function as<T>(user: string, fn: string, ...args: unknown[]): Promise<T> {
  return asUser(db, user, () => call<T>(fn, ...args));
}

const groupLink = (user: string, quota: number | null = null, label = 'Classe de Niamey') =>
  as<{ id: string; code: string }>(user, 'create_group_link', label, 'dje', quota);

/** Lien personnel créé par un recruteur. Renvoie le jeton. */
const personalLink = (user: string, quota: number | null = null) =>
  asUser(db, user, async () => {
    const { rows } = await db.query<{ token: string }>(
      `select token from public.create_invite('Issa', 'dje', $1)`,
      [quota],
    );
    return rows[0]!.token;
  });

/** Une personne qui arrive : inscription, accord et fiche. Renvoie l'empreinte de son jeton. */
async function newVoice(code: string | null = null): Promise<string> {
  const { jeton } = await call<{ jeton: string }>('voice_self_register', 'dje', code);
  return ready(hash(jeton));
}

async function ready(h: string): Promise<string> {
  await call('voice_consent', h, consentId, POINTS, 'fr', 'Personne Test', null);
  await call('voice_profile', h, 'femme', '26-40', 'Niamey', 'zarma', null);
  return h;
}

const sentences = (h: string) => call<Step>('voice_sentences', h);
const more = (h: string) => call<Step>('voice_more', h);
const codes = (step: Step) => step.phrases.map((p) => p.code).sort();

async function record(h: string, sentenceId: number): Promise<{ id: string; statut: string }> {
  const id = randomUUID();
  await call('voice_prepare_upload', h, id, sentenceId);
  const { statut_voix } = await call<{ statut_voix: string }>(
    'voice_confirm_upload',
    h,
    id,
    64_044,
    2000,
    16_000,
  );
  return { id, statut: statut_voix };
}

/** Enregistre tout ce qui reste de la série en cours. Renvoie les identifiants des audios. */
async function finishSeries(h: string): Promise<string[]> {
  const audios: string[] = [];
  for (const p of (await sentences(h)).phrases.filter((x) => !x.enregistree)) {
    audios.push((await record(h, p.id)).id);
  }
  return audios;
}

const speakerId = (h: string) =>
  one<string>(
    `select s.id as r from public.speakers s join public.invites i on i.id = s.invite_id
     where i.token_hash = decode($1, 'hex')`,
    [h],
  );

const counters = (code: string) =>
  one<{ v: number; p: number }>(
    `select jsonb_build_object('v', validated_reads, 'p', pending_reads) as r
     from public.sentences where code = $1`,
    [code],
  );

/** Repart d'un corpus neuf de n phrases (les anciennes sont désactivées, sans les effacer). */
let batch = 0;
async function corpus(n: number): Promise<string[]> {
  batch++;
  await db.exec(`update public.sentences set active = false where language_code = 'dje'`);
  const created: string[] = [];
  for (let i = 1; i <= n; i++) {
    const code = `C${batch}-${String(i).padStart(3, '0')}`;
    await createSentence(db, code, `Phrase ${batch} ${i}`);
    created.push(code);
  }
  return created;
}

async function setting(key: string, value: number) {
  await db.query(
    `insert into public.settings (scope, key, value) values ('dje', $1, $2::jsonb)
     on conflict (scope, key) do update set value = excluded.value`,
    [key, JSON.stringify(value)],
  );
}

beforeAll(async () => {
  db = await createTestDb();
  admin = await createMember(db, 'admin', ['admin']);
  awa = await createMember(db, 'awa', ['recruteur', 'verificateur']);
  bachir = await createMember(db, 'bachir', ['recruteur', 'verificateur']);
  verifier = await createMember(db, 'verif', ['verificateur']);
  consentId = await one<number>(
    `insert into public.consent_versions (language_code, version, texts, published_at)
     values ('dje', 1, '{"fr": {"intro": "Texte"}}', now() - interval '1 minute') returning id as r`,
  );
  await setting('series_size', 3);
});

describe('liens de groupe', () => {
  beforeAll(() => corpus(30));

  it('un recruteur crée un lien court, lisible et réutilisable', async () => {
    const link = await groupLink(awa, 5);
    expect(link.code).toMatch(/^[a-hjkmnp-z2-9]{7}$/);
    expect(link.code).not.toContain('classe');
    const first = await newVoice(link.code);
    const second = await newVoice(link.code.toUpperCase()); // recopié à la main en majuscules
    expect(await speakerId(first)).not.toBe(await speakerId(second));
    // La langue, le recruteur et le nombre de phrases viennent du lien.
    expect((await sentences(first)).phrases).toHaveLength(5);
    expect(
      await one<string>(`select recruiter_id as r from public.speakers where id = $1`, [
        await speakerId(first),
      ]),
    ).toBe(awa);
  });

  it('refuse un membre sans rôle recruteur, une langue non attribuée ou un nombre absurde', async () => {
    await expect(groupLink(verifier)).rejects.toThrow('acces_refuse');
    await expect(as(awa, 'create_group_link', 'X', 'kby', null)).rejects.toThrow(
      'langue_non_attribuee',
    );
    await expect(as(awa, 'create_group_link', '  ', 'dje', null)).rejects.toThrow(
      'libelle_obligatoire',
    );
    for (const quota of [0, 5001]) {
      await expect(groupLink(awa, quota)).rejects.toThrow('quota_invalide');
    }
  });

  it('un code inconnu ou fermé donne une erreur claire, sans créer de participation', async () => {
    const link = await groupLink(awa);
    const h = await newVoice(link.code);
    await as(awa, 'close_group_link', link.id);
    const before = await one<number>(`select count(*)::int as r from public.invites`);
    await expect(newVoice(link.code)).rejects.toThrow('groupe_ferme');
    await expect(newVoice('zzzzzzz')).rejects.toThrow('groupe_inconnu');
    expect(await one<number>(`select count(*)::int as r from public.invites`)).toBe(before);
    // Les personnes déjà inscrites continuent ; le lien peut être rouvert.
    expect((await sentences(h)).etape).toBe('lot');
    await as(awa, 'close_group_link', link.id, false);
    await newVoice(link.code);
  });

  it('chacun voit et ferme ses liens ; un admin, tous ; personne n’écrit dans la table', async () => {
    const link = await groupLink(awa, null, 'Groupe d’Awa');
    const visible = (user: string) =>
      asUser(db, user, async () => {
        const { rows } = await db.query(`select id from public.group_links where id = $1`, [
          link.id,
        ]);
        return rows.length;
      });
    expect([await visible(awa), await visible(admin)]).toEqual([1, 1]);
    expect([await visible(bachir), await visible(verifier)]).toEqual([0, 0]);
    await expect(as(bachir, 'close_group_link', link.id)).rejects.toThrow('acces_refuse');
    await asUser(db, awa, async () => {
      await expect(
        db.query(`update public.group_links set label = 'X' where id = $1`, [link.id]),
      ).rejects.toThrow(/permission denied/);
    });
    await as(admin, 'close_group_link', link.id);
    await as(admin, 'close_group_link', link.id); // deux fois : une seule ligne au journal
    expect(
      await one<string[]>(
        `select jsonb_agg(action order by id) as r from public.audit_log where target_id = $1`,
        [link.code],
      ),
    ).toEqual(['lien_groupe_cree', 'lien_groupe_ferme']);
  });

  it('à la fin d’une série, la voix voit l’avancée de son groupe, jamais son nom interne', async () => {
    const link = await as<{ id: string; code: string }>(
      awa,
      'create_group_link',
      'Classe secrète',
      'dje',
      2,
      500,
    );
    const first = await newVoice(link.code);
    const second = await newVoice(link.code);
    await finishSeries(first);
    await record(second, (await sentences(second)).phrases[0]!.id);
    const end = await sentences(first);
    expect(end.groupe).toEqual({ code: link.code, ouvert: true, objectif: 500, phrases: 3 });
    expect(JSON.stringify(end)).not.toContain('secrète');

    await as(awa, 'close_group_link', link.id);
    expect((await sentences(first)).groupe).toMatchObject({ ouvert: false });
    // Sans lien de groupe : rien à montrer.
    const alone = await newVoice();
    await finishSeries(alone);
    expect((await sentences(alone)).groupe).toBeNull();
  });

  it('l’objectif se fixe, se change et s’enlève, par son recruteur ou un admin', async () => {
    const link = await groupLink(awa, null, 'Objectif');
    const goal = () =>
      one<number | null>(`select to_jsonb(goal) as r from public.group_links where id = $1`, [
        link.id,
      ]);
    expect(await goal()).toBeNull();
    await as(awa, 'set_group_goal', link.id, 200);
    await as(admin, 'set_group_goal', link.id, 300);
    await as(admin, 'set_group_goal', link.id, 300); // sans changement : rien au journal
    expect(await goal()).toBe(300);
    await expect(as(bachir, 'set_group_goal', link.id, 100)).rejects.toThrow('acces_refuse');
    await expect(as(verifier, 'set_group_goal', link.id, 100)).rejects.toThrow('acces_refuse');
    for (const absurd of [0, 1_000_001]) {
      await expect(as(awa, 'set_group_goal', link.id, absurd)).rejects.toThrow('objectif_invalide');
      await expect(as(awa, 'create_group_link', 'X', 'dje', null, absurd)).rejects.toThrow(
        'objectif_invalide',
      );
    }
    await as(awa, 'set_group_goal', link.id, null);
    expect(await goal()).toBeNull();
    expect(
      await one<number>(
        `select count(*)::int as r from public.audit_log
         where target_id = $1 and action = 'objectif_groupe'`,
        [link.code],
      ),
    ).toBe(3);
  });
});

describe('séries', () => {
  beforeEach(() => corpus(12));

  it('sans réglage propre à la langue, une inscription libre reçoit 20 phrases', async () => {
    await corpus(25);
    await db.exec(`delete from public.settings where scope = 'dje' and key = 'series_size'`);
    const h = await newVoice();
    const step = await sentences(h);
    expect(step).toMatchObject({ etape: 'lot', serie: 1, total: 0, encore: 5 });
    expect(step.phrases).toHaveLength(20);
    await setting('series_size', 3);
  });

  it('« Encore » donne d’autres phrases ; le total de la personne continue', async () => {
    const h = await newVoice();
    const first = await sentences(h);
    expect(first.phrases).toHaveLength(3);
    expect(codes(await sentences(h))).toEqual(codes(first)); // recharger ne change rien
    await finishSeries(h);

    const end = await sentences(h);
    expect(end).toMatchObject({ etape: 'fin', phrases: [], serie: 1, total: 3, encore: 3 });
    const next = await more(h);
    expect(next).toMatchObject({ etape: 'lot', serie: 2, total: 3 });
    expect(next.phrases).toHaveLength(3);
    expect(next.phrases.every((p) => !p.enregistree && !codes(first).includes(p.code))).toBe(true);
    await finishSeries(h);
    expect(await sentences(h)).toMatchObject({ etape: 'fin', serie: 2, total: 6 });
  });

  it('un double appui, ou une série pas finie, ne donne rien de plus', async () => {
    const h = await newVoice();
    const first = await sentences(h);
    expect(codes(await more(h))).toEqual(codes(first)); // série 1 pas finie
    await finishSeries(h);
    const next = await more(h);
    expect(codes(await more(h))).toEqual(codes(next));
    expect(
      await one<number>(`select count(*)::int as r from public.assignments where speaker_id = $1`, [
        await speakerId(h),
      ]),
    ).toBe(6);
  });

  it('un lien personnel garde son nombre de phrases, puis continue par séries', async () => {
    const h = await ready(hash(await personalLink(awa, 5)));
    expect((await sentences(h)).phrases).toHaveLength(5);
    await finishSeries(h);
    expect(await sentences(h)).toMatchObject({ etape: 'fin', encore: 3 });
    expect((await more(h)).phrases).toHaveLength(3);
  });

  it('la voix principale a ses séances, pas de série', async () => {
    const h = await newVoice();
    const id = await speakerId(h);
    await db.query(
      `update public.speakers set is_principal = true, status = 'terminee' where id = $1`,
      [id],
    );
    expect(await more(h)).toMatchObject({ etape: 'fin', encore: 0 });
    await db.query(`update public.speakers set is_principal = false where id = $1`, [id]);
  });
});

describe('plafond : trois voix par phrase', () => {
  it('ne donne plus une phrase qui a ses trois voix, et le dit simplement', async () => {
    const all = await corpus(3);
    for (let n = 0; n < 3; n++) {
      const h = await newVoice();
      expect(codes(await sentences(h))).toEqual(all);
      await finishSeries(h);
    }
    expect(await counters(all[0]!)).toEqual({ v: 0, p: 3 });
    // Inscription refusée avant l'accord et le test : il n'y a rien à lire.
    await expect(newVoice()).rejects.toThrow('plus_de_phrases');
  });

  it('une voix déjà inscrite arrive sur l’écran de fin, sans rien à faire de plus', async () => {
    const [code] = await corpus(1);
    const late = await newVoice(); // inscrite avant que la phrase ait ses trois voix
    for (let n = 0; n < 3; n++) await finishSeries(await newVoice());
    expect(await sentences(late)).toMatchObject({ etape: 'fin', total: 0, encore: 0 });
    expect(await more(late)).toMatchObject({ etape: 'fin', encore: 0 });

    // De nouvelles phrases sont ajoutées : « Encore » les donne, toujours en série 1.
    await createSentence(db, 'AJOUT-1', 'Phrase ajoutée');
    expect(await sentences(late)).toMatchObject({ etape: 'fin', encore: 1 });
    const step = await more(late);
    expect(step).toMatchObject({ etape: 'lot', serie: 1 });
    expect(codes(step)).toEqual(['AJOUT-1']);
    expect(await counters(code!)).toEqual({ v: 0, p: 3 });
  });

  it('un rejet libère la place ; l’audio refait la reprend, un audio validé compte', async () => {
    const [code] = await corpus(1);
    const voices = [await newVoice(), await newVoice(), await newVoice()];
    const audios: string[] = [];
    for (const h of voices) audios.push((await finishSeries(h))[0]!);

    const review = (id: string, decision: string, motif: string | null = null) =>
      as(admin, 'review_submit', id, decision, null, motif);
    await review(audios[0]!, 'valide');
    expect(await counters(code!)).toEqual({ v: 1, p: 2 });
    await review(audios[1]!, 'doute');
    expect(await counters(code!)).toEqual({ v: 1, p: 2 });
    await review(audios[1]!, 'rejete', 'bruit_fort');
    expect(await counters(code!)).toEqual({ v: 1, p: 1 });

    // La place est libre pour quelqu'un d'autre.
    const other = await newVoice();
    expect(codes(await sentences(other))).toEqual([code]);
    expect(await counters(code!)).toEqual({ v: 1, p: 2 });
    // La voix rejetée peut refaire sa phrase : elle reprend une place.
    const redo = await sentences(voices[1]!);
    expect(redo.a_refaire).toHaveLength(1);
    await record(voices[1]!, redo.a_refaire[0]!.id);
    expect(await counters(code!)).toEqual({ v: 1, p: 3 });
  });

  it('une phrase sautée libère la place et n’est pas redonnée à la même voix', async () => {
    const [code] = await corpus(1);
    const h = await newVoice();
    const step = await sentences(h);
    expect(await counters(code!)).toEqual({ v: 0, p: 1 });
    await call('voice_skip_sentence', h, step.phrases[0]!.id);
    expect(await counters(code!)).toEqual({ v: 0, p: 0 });
    expect(await sentences(h)).toMatchObject({ etape: 'fin', encore: 0 });
  });

  it('le retrait d’une voix rend ses places, et seulement les siennes', async () => {
    const all = await corpus(3);
    const [a, b] = [await newVoice(), await newVoice()];
    const audios = await finishSeries(a); // 3 audios
    await sentences(b); // 3 phrases attribuées, pas encore dites
    await as(admin, 'review_submit', audios[0]!, 'valide');
    await as(admin, 'review_submit', audios[1]!, 'rejete', null, 'bruit_fort');
    const number = await one<string>(`select number as r from public.speakers where id = $1`, [
      await speakerId(a),
    ]);
    await as(admin, 'withdraw_speaker', await speakerId(a), number);
    for (const code of all) expect(await counters(code)).toEqual({ v: 0, p: 1 });
  });
});

describe('reprise après une longue absence', () => {
  const age = (h: string, days: number) =>
    speakerId(h).then((id) =>
      db.query(
        `update public.assignments set assigned_at = now() - make_interval(days => $2)
         where speaker_id = $1 and status = 'attribuee'`,
        [id, days],
      ),
    );

  it('la personne reçoit de quoi finir sa série au lieu de rester coincée', async () => {
    await corpus(12);
    const h = await newVoice();
    const first = await sentences(h);
    await record(h, first.phrases[0]!.id);
    await age(h, 8);
    await db.exec(`select public.expire_assignments()`);

    const back = await sentences(h);
    expect(back).toMatchObject({ etape: 'lot', serie: 1, total: 1 });
    expect(back.phrases).toHaveLength(3);
    expect(back.phrases.filter((p) => p.enregistree)).toHaveLength(1);
  });

  it('peut recevoir de nouveau une phrase qu’elle avait laissée expirer', async () => {
    const all = await corpus(3);
    const h = await newVoice();
    await sentences(h);
    await age(h, 8);
    await db.exec(`select public.expire_assignments()`);
    expect(codes(await sentences(h))).toEqual(all);
    for (const code of all) expect(await counters(code)).toEqual({ v: 0, p: 1 });
  });

  it('les phrases laissées par d’autres reviennent sans attendre le passage de la nuit', async () => {
    const all = await corpus(3);
    for (let n = 0; n < 3; n++) {
      const h = await newVoice();
      await sentences(h);
      await age(h, 8);
    }
    // Les trois places sont prises par des personnes parties : elles se libèrent à la demande.
    const h = await newVoice();
    expect(codes(await sentences(h))).toEqual(all);
    for (const code of all) expect(await counters(code)).toEqual({ v: 0, p: 1 });
  });

  it('un audio envoyé après l’expiration est accepté et reprend sa place', async () => {
    const [code] = await corpus(1);
    const h = await newVoice();
    const step = await sentences(h);
    await age(h, 8);
    await db.exec(`select public.expire_assignments()`);
    expect(await counters(code!)).toEqual({ v: 0, p: 0 });
    expect((await record(h, step.phrases[0]!.id)).statut).toBe('terminee');
    expect(await counters(code!)).toEqual({ v: 0, p: 1 });
  });
});

describe('« Garder ma place »', () => {
  it('la validité repart à chaque visite, sauf pour un lien personnel', async () => {
    await corpus(6);
    const link = await groupLink(awa);
    const personal = await ready(hash(await personalLink(awa)));
    const days = async (h: string) => {
      await db.query(
        `update public.invites set expires_at = now() + interval '10 days'
         where token_hash = decode($1, 'hex')`,
        [h],
      );
      await sentences(h);
      return one<number>(
        `select round(extract(epoch from expires_at - now()) / 86400)::int as r
         from public.invites where token_hash = decode($1, 'hex')`,
        [h],
      );
    };
    expect(await days(await newVoice())).toBe(90);
    expect(await days(await newVoice(link.code))).toBe(90);
    expect(await days(personal)).toBe(10);
  });
});

describe('espace équipe', () => {
  interface Overview {
    serie_par_defaut: number;
    liens: { code: string; libelle: string; inscrits: number; actifs: number; phrases: number }[];
    public: { inscrits: number; actifs: number; phrases: number } | null;
  }
  interface VoicePage {
    total: number;
    compteurs: Record<string, number>;
    lignes: {
      id: string;
      label: string | null;
      recruiter_id: string | null;
      group_link_id: string | null;
      expires_at: string | null;
      speaker: { id: string; number: string; status: string } | null;
      progress: { total: number; enregistrees: number } | null;
      audios: number;
    }[];
  }

  it('le suivi compte les inscrits, les actifs et les phrases de chaque lien', async () => {
    await corpus(30);
    const link = await groupLink(bachir, null, 'Groupe de Bachir');
    await finishSeries(await newVoice(link.code));
    await newVoice(link.code); // inscrite, n'a encore rien enregistré
    await call('voice_self_register', 'dje', link.code); // simple visite, pas d'accord

    const mine = await as<Overview>(bachir, 'group_links_overview', 'dje');
    expect(mine.liens).toHaveLength(1);
    expect(mine.liens[0]).toMatchObject({
      libelle: 'Groupe de Bachir',
      inscrits: 2,
      actifs: 1,
      phrases: 3,
    });
    expect(mine.public).toBeNull(); // le lien public : pour les admins
    expect(mine.serie_par_defaut).toBe(3);

    const all = await as<Overview>(admin, 'group_links_overview', 'dje');
    expect(all.liens.length).toBeGreaterThan(1);
    expect(all.public!.inscrits).toBeGreaterThan(0);
    await expect(as(verifier, 'group_links_overview', 'dje')).rejects.toThrow('acces_refuse');
  });

  it('la liste des voix se lit page par page, sans les simples visites', async () => {
    const page = (user: string, filter = 'toutes', limit = 50, offset = 0) =>
      as<VoicePage>(user, 'voices_page', 'dje', filter, limit, offset);
    const mine = await page(bachir, 'miennes');
    // Deux personnes d'accord ; la visite sans accord n'apparaît pas.
    expect(mine.total).toBe(2);
    expect(mine.compteurs).toMatchObject({ miennes: 2, personnels: 0 });
    expect(mine.lignes.map((l) => l.speaker?.status).sort()).toEqual(['inscrite', 'terminee']);
    expect(mine.lignes.find((l) => l.speaker?.status === 'terminee')).toMatchObject({
      label: 'Groupe de Bachir',
      progress: { total: 3, enregistrees: 3 },
      audios: 3,
    });
    expect(mine.lignes.find((l) => l.speaker?.status === 'inscrite')!.audios).toBe(0);

    const all = await page(admin, 'toutes', 5);
    expect(all.lignes).toHaveLength(5);
    expect(all.total).toBeGreaterThan(10);
    const second = await page(admin, 'toutes', 5, 5);
    const ids = [...all.lignes, ...second.lignes].map((l) => l.id);
    expect(new Set(ids).size).toBe(10);
    const personal = await page(admin, 'personnels', 200);
    expect(personal.total).toBe(all.compteurs.personnels);
    expect(personal.lignes.every((l) => l.group_link_id === null)).toBe(true);
    // Une invitation personnelle pas encore ouverte reste visible.
    await asUser(db, bachir, () =>
      db.query(`select token from public.create_invite('Contact à relancer', 'dje')`),
    );
    expect((await page(bachir, 'personnels')).lignes[0]).toMatchObject({
      label: 'Contact à relancer',
      speaker: null,
      progress: null,
      audios: 0,
    });
  });

  it('toute l’équipe voit les voix de tous les liens, mais pas le nom des personnes', async () => {
    await corpus(3);
    const invitation = await personalLink(bachir); // libellé « Issa »
    const h = await ready(hash(invitation));
    await finishSeries(h);
    const id = await speakerId(h);
    const all = (user: string) =>
      as<VoicePage>(user, 'voices_page', 'dje', 'toutes', 200, 0).then((p) => ({
        ...p,
        speakers: p.lignes.filter((l) => l.speaker).map((l) => l.speaker!.id),
        row: p.lignes.find((l) => l.speaker?.id === id)!,
      }));

    const seen = { admin: await all(admin), owner: await all(bachir), other: await all(awa) };
    const listener = await all(verifier);
    // Les mêmes voix pour tous, dans le même ordre.
    expect(seen.owner.speakers).toEqual(seen.admin.speakers);
    expect(seen.other.speakers).toEqual(seen.admin.speakers);
    expect(listener.speakers).toEqual(seen.admin.speakers);

    // Le nom : seulement celui qui a invité, et les admins.
    expect(seen.owner.row).toMatchObject({ label: 'Issa', recruiter_id: bachir });
    expect(seen.admin.row.label).toBe('Issa');
    for (const page of [seen.other, listener]) {
      expect(page.row).toMatchObject({
        label: null,
        expires_at: null,
        recruiter_id: bachir,
        audios: seen.admin.row.audios,
      });
      expect(page.row.audios).toBeGreaterThan(0);
      // Un lien personnel pas encore ouvert reste entre celui qui l'a créé et les admins.
      expect(page.lignes.some((l) => l.label === 'Contact à relancer')).toBe(false);
    }
    expect(listener.lignes.every((l) => l.label === null)).toBe(true);
    expect(listener.compteurs).toMatchObject({ miennes: 0, personnels: 0 });
  });

  it('toute l’équipe écoute une voix inscrite librement ou venue par un lien de groupe', async () => {
    await corpus(1);
    const [audio] = await finishSeries(await newVoice());
    const link = await groupLink(awa);
    await corpus(1);
    const [recruit] = await finishSeries(await newVoice(link.code));
    for (const user of [verifier, awa, bachir, admin]) {
      expect(await as<string | null>(user, 'team_audio_key', audio!)).toMatch(/\.wav$/);
      expect(await as<string | null>(user, 'team_audio_key', recruit!)).toMatch(/\.wav$/);
    }
    // Décider reste l'affaire d'un autre : la file d'Awa ne lui propose pas sa recrue.
    await expect(as(awa, 'review_submit', recruit!, 'valide')).rejects.toThrow('acces_refuse');
  });

  it('visites et bénévoles ne gonflent ni les « invitées » ni les voix principales possibles', async () => {
    await corpus(3);
    const invited = () =>
      one<number>(
        `select (public.compute_dashboard('dje')->'voix_par_statut'->>'invitee')::int as r`,
      );
    const before = await invited();
    await call('voice_self_register', 'dje');
    expect(await invited()).toBe(before);

    const h = await newVoice();
    const candidates = await as<{ candidats: { id: string }[] }>(
      admin,
      'principal_overview',
      'dje',
    );
    expect(candidates.candidats.map((c) => c.id)).not.toContain(await speakerId(h));
  });
});

describe('droits', () => {
  it('les fonctions des voix et les fonctions internes ne sont pas appelables par l’équipe', async () => {
    const calls = [
      `select public.voice_self_register('dje', null)`,
      `select public.voice_more('00')`,
      `select acces.count_available('dje', null, 1)`,
      `select acces.pending_place(gen_random_uuid(), 1)`,
      `select acces.open_collection(gen_random_uuid())`,
      `select acces.group_progress(gen_random_uuid())`,
    ];
    for (const sql of calls) {
      await asUser(db, admin, async () => {
        await expect(db.query(sql), sql).rejects.toThrow(/permission denied/);
      });
    }
    await asUser(db, null, async () => {
      await expect(db.query(`select * from public.group_links`)).rejects.toThrow(
        /permission denied/,
      );
    });
  });
});
