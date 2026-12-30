// Bornes contre les abus : places réservées sans rien lire, envois sans fin, rappels, surnoms.
// Les fonctions `voice_*` sont appelées comme le fait l'API.

import type { PGlite } from '@electric-sql/pglite';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { asUser, createMember, createSentence, createTestDb } from './helpers/db';

let db: PGlite;
let admin: string;
let consentId: number;

const POINTS = ['enregistrement', 'entrainement_ia', 'usage_commercial', 'metadonnees', 'majeur'];
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

interface Step {
  etape: string;
  phrases: { id: number; code: string; enregistree: boolean }[];
}

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<{ r: T }>(sql, params);
  return rows[0]!.r;
}
function call<T = Record<string, unknown>>(fn: string, ...args: unknown[]): Promise<T> {
  return one<T>(`select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as r`, args);
}
const sentences = (h: string) => call<Step>('voice_sentences', h);
const speakerId = (h: string) =>
  one<string>(
    `select s.id as r from public.speakers s join public.invites i on i.id = s.invite_id
     where i.token_hash = decode($1, 'hex')`,
    [h],
  );

async function newVoice(): Promise<string> {
  const { jeton } = await call<{ jeton: string }>('voice_self_register', 'dje', null);
  const h = hash(jeton);
  await call('voice_consent', h, consentId, POINTS, 'fr', 'Personne Test', null);
  await call('voice_profile', h, 'femme', '26-40', 'niamey', 'zarma', null);
  return h;
}
async function record(h: string, sentence: number): Promise<string> {
  const id = randomUUID();
  await call('voice_prepare_upload', h, id, sentence);
  await call('voice_confirm_upload', h, id, 64_044, 2000, 16_000);
  return id;
}

beforeEach(async () => {
  db = await createTestDb();
  admin = await createMember(db, 'Ousmane', ['admin']);
  consentId = await one<number>(
    `insert into public.consent_versions (language_code, version, texts, published_at)
     values ('dje', 1, '{"fr": {"intro": "Texte"}}', now() - interval '1 minute') returning id as r`,
  );
  for (let n = 1; n <= 3; n++) await createSentence(db, `S${n}`, `Phrase ${n}`);
});

describe('places réservées sans rien lire', () => {
  it('des voix muettes ne bloquent plus la collecte', async () => {
    for (let n = 0; n < 3; n++) await sentences(await newVoice()); // toutes les places sont prises
    expect(await one<number>(`select min(pending_reads)::int as r from public.sentences`)).toBe(3);

    const h = await newVoice();
    const step = await sentences(h);
    expect(step.etape).toBe('lot');
    expect(step.phrases.map((p) => p.code).sort()).toEqual(['S1', 'S2', 'S3']);
    for (const p of step.phrases) await record(h, p.id);
    expect(await sentences(h)).toMatchObject({ etape: 'fin' });
  });

  it('les phrases libres passent toujours avant les phrases réservées', async () => {
    for (let n = 0; n < 3; n++) await sentences(await newVoice());
    await createSentence(db, 'LIBRE', 'Phrase libre');
    await db.query(`update public.settings set value = '1' where key = 'series_size'`);
    const h = await newVoice();
    expect((await sentences(h)).phrases[0]!.code).toBe('LIBRE');
  });

  it('une phrase vraiment lue par trois voix n’est plus donnée ; un audio suspect ne compte pas', async () => {
    const audios: string[] = [];
    for (let n = 0; n < 3; n++) {
      const h = await newVoice();
      for (const p of (await sentences(h)).phrases) audios.push(await record(h, p.id));
    }
    await expect(newVoice()).rejects.toThrow('plus_de_phrases');
    await db.query(`update public.recordings set suspect = true where id = $1`, [audios[0]]);
    expect((await sentences(await newVoice())).phrases).toHaveLength(1);
  });
});

describe('envois', () => {
  it('dix prises par phrase au plus, sans compter celles que l’équipe a rejetées', async () => {
    const h = await newVoice();
    const id = (await sentences(h)).phrases[0]!.id;
    const audios: string[] = [];
    for (let n = 0; n < 10; n++) audios.push(await record(h, id));
    await expect(call('voice_prepare_upload', h, randomUUID(), id)).rejects.toThrow(
      'trop_de_prises',
    );
    // Le même audio, renvoyé après une coupure, passe toujours.
    expect(await call('voice_prepare_upload', h, audios[9], id)).toMatchObject({ statut: 'recu' });
    await db.query(
      `update public.recordings set qc_status = 'rejete', reject_reason = 'inaudible' where id = $1`,
      [audios[0]],
    );
    expect(await call('voice_prepare_upload', h, randomUUID(), id)).toMatchObject({ prise: 11 });
  });

  it('quarante envois jamais terminés dans la journée : on attend le lendemain', async () => {
    for (let n = 4; n <= 5; n++) await createSentence(db, `S${n}`, `Phrase ${n}`);
    const h = await newVoice();
    const { phrases } = await sentences(h);
    const first = randomUUID();
    await call('voice_prepare_upload', h, first, phrases[0]!.id);
    for (let n = 1; n < 40; n++) {
      await call('voice_prepare_upload', h, randomUUID(), phrases[n % 5]!.id);
    }
    const more = () => call('voice_prepare_upload', h, randomUUID(), phrases[0]!.id);
    await expect(more()).rejects.toThrow('trop_d_envois');
    // Un envoi déjà commencé peut toujours finir.
    expect(await call('voice_prepare_upload', h, first, phrases[0]!.id)).toMatchObject({
      statut: 'en_envoi',
    });
    await db.query(`update public.recordings set created_at = now() - interval '25 hours'`);
    expect(await more()).toMatchObject({ statut: 'en_envoi' });
  });
});

it('un rappel de l’accord n’est noté qu’une fois toutes les cinq minutes', async () => {
  const h = await newVoice();
  const count = () => one<number>(`select count(*)::int as r from public.consent_reminders`);
  for (let n = 0; n < 5; n++) await call('voice_reminder', h, 'fr');
  expect(await count()).toBe(1);
  await db.query(`update public.consent_reminders set created_at = now() - interval '6 minutes'`);
  await call('voice_reminder', h, 'fr');
  expect(await count()).toBe(2);
});

it('un surnom ne se fait pas passer pour l’équipe', async () => {
  const h = await newVoice();
  for (const name of ['Équipe Murya', 'M.u.r.y.a', 'ADMIN', 'Modérateur', 'Admin 2']) {
    await expect(call('voice_set_nickname', h, name), name).rejects.toThrow('surnom_pris');
  }
  for (const name of ['Petit Baobab', 'محمد', 'Mourya', 'Amina']) {
    await call('voice_set_nickname', h, name);
  }
});

it('la fonction interne n’est appelable par personne', async () => {
  for (const user of [admin, null]) {
    await expect(
      asUser(db, user, () => db.query(`select * from acces.unread_sentences('dje', null)`)),
    ).rejects.toThrow(/permission denied/);
  }
});

it('le retour arrière remet les fonctions d’avant, et la migration peut repasser', async () => {
  const dir = join(import.meta.dirname, '..');
  const file = '20261230150000_securite.sql';
  const source = () =>
    one<string>(
      `select string_agg(pg_get_functiondef(p.oid), '' order by p.proname) as r from pg_proc p
       where p.proname in ('count_available', 'assign_batch', 'voice_prepare_upload',
                           'voice_reminder', 'voice_set_nickname')`,
    );
  const after = await source();
  await db.exec(readFileSync(join(dir, 'retours', file), 'utf8'));
  expect(await source()).not.toContain('unread_sentences');
  await db.exec(readFileSync(join(dir, 'migrations', file), 'utf8'));
  expect(await source()).toBe(after);
  expect(await speakerId(await newVoice())).toBeTruthy();
});
