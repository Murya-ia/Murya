// Classement des voix : ce qui compte, les périodes, le groupe, les surnoms, et ce que l'équipe
// voit. Les fonctions `voice_*` sont appelées comme le fait l'API.

import type { PGlite } from '@electric-sql/pglite';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { asUser, createMember, createSentence, createTestDb } from './helpers/db';

let db: PGlite;
let admin: string;
let awa: string;
let bachir: string;
let verifier: string;
let consentId: number;

const POINTS = ['enregistrement', 'entrainement_ia', 'usage_commercial', 'metadonnees', 'majeur'];
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

interface Board {
  participants: number;
  premiers: { rang: number; surnom: string | null; phrases: number; moi: boolean }[];
  moi: { rang: number; phrases: number; manque: number | null; devant: string | null } | null;
}
interface Ranking {
  surnom: string | null;
  masque: boolean;
  tableaux: Record<'semaine' | 'total', { tous: Board; groupe?: Board }>;
}

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<{ r: T }>(sql, params);
  return rows[0]!.r;
}
function call<T = Record<string, unknown>>(fn: string, ...args: unknown[]): Promise<T> {
  return one<T>(`select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as r`, args);
}
const as = <T>(user: string, fn: string, ...args: unknown[]) =>
  asUser(db, user, () => call<T>(fn, ...args));

const ranking = (h: string) => call<Ranking>('voice_ranking', h);
const nickname = (h: string, name: string) => call('voice_set_nickname', h, name);
const speakerId = (h: string) =>
  one<string>(
    `select s.id as r from public.speakers s join public.invites i on i.id = s.invite_id
     where i.token_hash = decode($1, 'hex')`,
    [h],
  );

async function newVoice(code: string | null = null, name = 'Personne Test'): Promise<string> {
  const { jeton } = await call<{ jeton: string }>('voice_self_register', 'dje', code);
  const h = hash(jeton);
  await call('voice_consent', h, consentId, POINTS, 'fr', name, null);
  await call('voice_profile', h, 'femme', '26-40', 'Niamey', 'zarma', null);
  return h;
}

/** Enregistre `n` phrases de la série. Renvoie les identifiants des audios. */
async function record(h: string, n: number): Promise<string[]> {
  const { phrases } = await call<{ phrases: { id: number; enregistree: boolean }[] }>(
    'voice_sentences',
    h,
  );
  const ids: string[] = [];
  for (const p of phrases.filter((x) => !x.enregistree).slice(0, n)) {
    const id = randomUUID();
    await call('voice_prepare_upload', h, id, p.id);
    await call('voice_confirm_upload', h, id, 64_044, 2000, 16_000);
    ids.push(id);
  }
  expect(ids).toHaveLength(n);
  return ids;
}
const reject = (id: string) =>
  db.query(
    `update public.recordings set qc_status = 'rejete', reject_reason = 'inaudible' where id = $1`,
    [id],
  );
const lines = (b: Board) => b.premiers.map((p) => [p.rang, p.surnom, p.phrases]);

beforeAll(async () => {
  db = await createTestDb();
  admin = await createMember(db, 'admin', ['admin']);
  awa = await createMember(db, 'awa', ['recruteur']);
  bachir = await createMember(db, 'bachir', ['recruteur']);
  verifier = await createMember(db, 'verif', ['verificateur']);
  consentId = await one<number>(
    `insert into public.consent_versions (language_code, version, texts, published_at)
     values ('dje', 1, '{"fr": {"intro": "Texte"}}', now() - interval '1 minute') returning id as r`,
  );
  // Assez de place pour tout le monde : la limite de trois voix par phrase n'est pas le sujet ici.
  await db.exec(
    `insert into public.settings (scope, key, value) values ('dje', 'target_reads', '100')`,
  );
  for (let i = 1; i <= 40; i++) await createSentence(db, `S${i}`, `Phrase ${i}`);
});

beforeEach(async () => {
  await db.exec(`delete from public.recordings; delete from public.speakers;
                 delete from public.invites; delete from public.group_links;
                 update public.sentences set validated_reads = 0, pending_reads = 0;`);
});

describe('ce qui compte', () => {
  it('classe les voix, dit ma place et ce qu’il manque pour passer devant', async () => {
    const [a, b, c] = [await newVoice(), await newVoice(), await newVoice()];
    await record(a, 5);
    await record(b, 3);
    await record(c, 1);
    await nickname(a, 'Gazelle du Nord');
    const board = (await ranking(b)).tableaux.semaine.tous;
    expect(board.participants).toBe(3);
    expect(lines(board)).toEqual([
      [1, 'Gazelle du Nord', 5],
      [2, null, 3],
      [3, null, 1],
    ]);
    expect(board.premiers.map((p) => p.moi)).toEqual([false, true, false]);
    expect(board.moi).toEqual({ rang: 2, phrases: 3, manque: 3, devant: 'Gazelle du Nord' });
    expect((await ranking(a)).tableaux.semaine.tous.moi).toEqual({
      rang: 1,
      phrases: 5,
      manque: null,
      devant: null,
    });
  });

  it('à égalité, même place ; la suivante en tient compte', async () => {
    const [a, b, c] = [await newVoice(), await newVoice(), await newVoice()];
    await record(a, 4);
    await record(b, 4);
    await record(c, 2);
    const board = (await ranking(b)).tableaux.total.tous;
    expect(board.premiers.map((p) => p.rang)).toEqual([1, 1, 3]);
    expect(board.premiers[0]!.moi).toBe(true); // celle qui regarde se voit d'abord
  });

  it('une phrase rejetée ne compte plus, refaite elle compte une seule fois', async () => {
    const a = await newVoice();
    const [first] = await record(a, 3);
    await reject(first!);
    expect((await ranking(a)).tableaux.total.tous.moi).toMatchObject({ phrases: 2 });
    const sentence = await one<number>(
      `select sentence_id as r from public.recordings where id = $1`,
      [first],
    );
    for (let n = 0; n < 2; n++) {
      const id = randomUUID();
      await call('voice_prepare_upload', a, id, sentence);
      await call('voice_confirm_upload', a, id, 64_044, 2000, 16_000);
    }
    expect((await ranking(a)).tableaux.total.tous.moi).toMatchObject({ phrases: 3 });
  });

  it('la semaine repart de zéro, le total reste', async () => {
    const [a, b] = [await newVoice(), await newVoice()];
    const old = await record(a, 5);
    await record(b, 1);
    await db.query(
      `update public.recordings set received_at = now() - interval '8 days' where id = any($1)`,
      [old],
    );
    const { semaine, total } = (await ranking(a)).tableaux;
    expect(semaine.tous).toMatchObject({ participants: 1, moi: null });
    expect(total.tous.moi).toMatchObject({ rang: 1, phrases: 5 });
  });

  it('sans la voix principale, ni une personne qui se retire, ni un lien retiré', async () => {
    const voices = [await newVoice(), await newVoice(), await newVoice(), await newVoice()];
    for (const h of voices) await record(h, 1);
    await db.query(`update public.speakers set is_principal = true where id = $1`, [
      await speakerId(voices[1]!),
    ]);
    await db.query(
      `insert into public.withdrawal_requests (speaker_id, requested_by) values ($1, $2)`,
      [await speakerId(voices[2]!), admin],
    );
    await db.query(
      `update public.invites set revoked_at = now() where token_hash = decode($1, 'hex')`,
      [voices[3]],
    );
    expect((await ranking(voices[0]!)).tableaux.total.tous.participants).toBe(1);
  });

  it('dix lignes au plus, et ma place même après la dixième', async () => {
    for (let i = 0; i < 11; i++) await record(await newVoice(), 2);
    const last = await newVoice();
    await record(last, 1);
    const board = (await ranking(last)).tableaux.total.tous;
    expect(board.premiers).toHaveLength(10);
    expect(board.participants).toBe(12);
    expect(board.moi).toEqual({ rang: 12, phrases: 1, manque: 2, devant: null });
  });

  it('personne n’a rien enregistré : des tableaux vides, pas d’erreur', async () => {
    const empty = { participants: 0, premiers: [], moi: null };
    expect(await ranking(await newVoice())).toEqual({
      surnom: null,
      masque: false,
      tableaux: { semaine: { tous: empty }, total: { tous: empty } },
    });
  });
});

describe('le groupe', () => {
  it('ne montre que les voix du même lien de groupe', async () => {
    const { code } = await as<{ code: string }>(awa, 'create_group_link', 'Classe', 'dje');
    const [mine, friend, other] = [await newVoice(code), await newVoice(code), await newVoice()];
    await record(mine, 1);
    await record(friend, 2);
    await record(other, 3);
    const { semaine } = (await ranking(mine)).tableaux;
    expect(semaine.groupe!.participants).toBe(2);
    expect(semaine.groupe!.moi).toMatchObject({ rang: 2 });
    expect(semaine.tous.moi).toMatchObject({ rang: 3 });
    expect((await ranking(other)).tableaux.semaine.groupe).toBeUndefined();
  });
});

describe('les surnoms', () => {
  it('se choisit, se change, s’enlève', async () => {
    const a = await newVoice();
    await nickname(a, '  Petit   Baobab ');
    expect((await ranking(a)).surnom).toBe('Petit Baobab');
    await nickname(a, 'Étoile de Dosso');
    expect((await ranking(a)).surnom).toBe('Étoile de Dosso');
    await nickname(a, '');
    expect((await ranking(a)).surnom).toBeNull();
  });

  it('un seul par personne et par langue, sans tenir compte des majuscules', async () => {
    const [a, b] = [await newVoice(), await newVoice()];
    await nickname(a, 'Baobab');
    await expect(nickname(b, 'BAOBAB')).rejects.toThrow('surnom_pris');
    await nickname(a, 'BAOBAB'); // la même personne peut changer sa façon de l'écrire
    expect((await ranking(a)).surnom).toBe('BAOBAB');
  });

  it('refuse un numéro, une adresse, un surnom trop court ou trop long, et le vrai nom', async () => {
    const a = await newVoice(null, 'Aïcha  Moussa');
    for (const bad of ['A', 'x'.repeat(21), 'Ali 90 12 34', 'ali@exemple', 'site/abc']) {
      await expect(nickname(a, bad), bad).rejects.toThrow('surnom_invalide');
    }
    await expect(nickname(a, 'aïcha moussa')).rejects.toThrow('surnom_vrai_nom');
    await nickname(a, 'Aïcha 26');
    expect((await ranking(a)).surnom).toBe('Aïcha 26');
  });

  it('un retrait efface aussi le surnom', async () => {
    const a = await newVoice();
    await nickname(a, 'Baobab');
    await db.query(`select acces.erase_speaker(s) from public.speakers s where s.id = $1`, [
      await speakerId(a),
    ]);
    expect(await one<number>(`select count(*)::int as r from prive.nicknames`)).toBe(0);
  });
});

describe('l’équipe', () => {
  interface Overview {
    participants: number;
    surnoms: number;
    lignes: { id: string; numero: string | null; surnom: string | null; masque: boolean }[];
  }

  it('masque un surnom déplacé : il disparaît, et ne peut pas être repris', async () => {
    const [a, b] = [await newVoice(), await newVoice()];
    await record(a, 1);
    await nickname(a, 'Vilain mot');
    await as(awa, 'set_nickname_hidden', await speakerId(a), true);
    expect(lines((await ranking(b)).tableaux.total.tous)).toEqual([[1, null, 1]]);
    expect(await ranking(a)).toMatchObject({ surnom: 'Vilain mot', masque: true });
    await expect(nickname(a, 'vilain mot')).rejects.toThrow('surnom_refuse');
    await nickname(a, '');
    await expect(nickname(a, 'Vilain mot')).rejects.toThrow('surnom_refuse');
    await nickname(a, 'Beau mot');
    expect(await ranking(a)).toMatchObject({ surnom: 'Beau mot', masque: false });
    expect(
      await one<number>(
        `select count(*)::int as r from public.audit_log where action = 'surnom_masque'`,
      ),
    ).toBe(1);
  });

  it('voit le numéro d’une voix seulement si elle l’a invitée (ou admin)', async () => {
    const { code } = await as<{ code: string }>(awa, 'create_group_link', 'Classe', 'dje');
    await record(await newVoice(code), 1);
    const numbers = async (user: string) =>
      (await as<Overview>(user, 'ranking_overview', 'dje')).lignes.map((l) => l.numero);
    expect(await numbers(awa)).toEqual([expect.stringMatching(/^V\d+$/)]);
    expect(await numbers(admin)).toEqual([expect.stringMatching(/^V\d+$/)]);
    expect(await numbers(bachir)).toEqual([null]);
    await expect(numbers(verifier)).rejects.toThrow('acces_refuse');
  });

  it('personne ne lit les surnoms ni les scores sans passer par ces fonctions', async () => {
    const h = await newVoice();
    await nickname(h, 'Baobab');
    for (const user of [admin, null]) {
      await expect(
        asUser(db, user, () => db.query(`select * from prive.nicknames`)),
      ).rejects.toThrow(/permission denied/);
      for (const fn of [`voice_ranking('${h}')`, `voice_set_nickname('${h}', 'Autre')`]) {
        await expect(asUser(db, user, () => db.query(`select public.${fn}`))).rejects.toThrow(
          /permission denied/,
        );
      }
      await expect(
        asUser(db, user, () => db.query(`select * from acces.ranking_scores('dje')`)),
      ).rejects.toThrow(/permission denied/);
    }
  });
});

it('le retour arrière enlève tout, et la migration peut repasser', async () => {
  const dir = join(import.meta.dirname, '..');
  const file = '20261230090000_classement.sql';
  await db.exec(readFileSync(join(dir, 'retours', file), 'utf8'));
  await expect(db.query(`select 1 from prive.nicknames`)).rejects.toThrow(/does not exist/);
  await db.exec(readFileSync(join(dir, 'migrations', file), 'utf8'));
  expect(await one<number>(`select count(*)::int as r from prive.nicknames`)).toBe(0);
});
