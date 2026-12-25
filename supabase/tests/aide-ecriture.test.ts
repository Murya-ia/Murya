// Aide à l'écriture : quels audios l'IA doit écouter, et ce que l'équipe en voit.

import type { PGlite } from '@electric-sql/pglite';
import { createHash, randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { asUser, createMember, createSentence, createTestDb } from './helpers/db';

let db: PGlite;
let admin: string;
let verifier: string;
let oral: string;
let lecture: string;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<{ r: T }>(sql, params);
  return rows[0]!.r;
}
function call<T = Record<string, unknown>>(fn: string, ...args: unknown[]): Promise<T> {
  return one<T>(`select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) as r`, args);
}
const todo = async () => (await call<{ id: string }[]>('worker_drafts_todo', 50)).map((r) => r.id);

beforeAll(async () => {
  db = await createTestDb();
  admin = await createMember(db, 'admin', ['admin']);
  verifier = await createMember(db, 'verif', ['verificateur']);
  const consentId = await one<number>(
    `insert into public.consent_versions (language_code, version, texts, published_at)
     values ('dje', 1, '{"fr": {"intro": "Texte"}}', now() - interval '1 minute') returning id as r`,
  );
  await db.exec(`update public.sentences set active = false`);
  await createSentence(db, 'L1', 'Ay ga koy habu.');
  await createSentence(db, 'O1', 'Je vais au marché.');
  await db.exec(
    `update public.sentences set collection_mode = 'traduction_orale' where code = 'O1'`,
  );
  const { jeton } = await call<{ jeton: string }>('voice_self_register', 'dje', null);
  const h = createHash('sha256').update(jeton).digest('hex');
  const points = ['enregistrement', 'entrainement_ia', 'usage_commercial', 'metadonnees', 'majeur'];
  await call('voice_consent', h, consentId, points, 'fr', 'Personne Test', null);
  await call('voice_profile', h, 'femme', '26-40', 'Niamey', 'zarma', null);
  const { phrases } = await call<{ phrases: { id: number; code: string }[] }>('voice_sentences', h);
  const record = async (code: string) => {
    const id = randomUUID();
    await call('voice_prepare_upload', h, id, phrases.find((p) => p.code === code)!.id);
    await call('voice_confirm_upload', h, id, 96_044, 3000, 16_000);
    return id;
  };
  lecture = await record('L1');
  oral = await record('O1');
});

describe('aide à l’écriture', () => {
  it('ne concerne que les audios à transcrire, une seule fois', async () => {
    expect(await todo()).toEqual([oral]);
    await call('worker_save_draft', oral, ' ay ga koy  habou ', 'essai');
    expect(await todo()).toEqual([]);
  });

  it('montre la proposition à l’écoute, sans jamais en faire le texte validé', async () => {
    const claim = () =>
      asUser(db, verifier, () =>
        call<{ id: string; brouillon: string | null }>('review_claim', 'dje', 'premiere', '{}'),
      );
    const first = await claim();
    await asUser(db, verifier, () => call('review_submit', first.id, 'doute'));
    const second = await claim();
    const seen = Object.fromEntries([first, second].map((i) => [i.id, i.brouillon]));
    expect(seen).toEqual({ [oral]: 'ay ga koy habou', [lecture]: null });
    expect(
      await one(`select corrected_text as r from public.recordings where id = $1`, [oral]),
    ).toBeNull();
  });

  it('se coupe langue par langue', async () => {
    await db.query(`delete from public.drafts`);
    expect(await todo()).toEqual([oral]);
    await db.exec(
      `insert into public.settings (scope, key, value) values ('dje', 'ai_draft', 'false')`,
    );
    expect(await todo()).toEqual([]);
    await db.exec(`delete from public.settings where scope = 'dje' and key = 'ai_draft'`);
  });

  it('s’efface avec l’audio, et n’est lisible que par les fonctions prévues', async () => {
    await call('worker_save_draft', oral, 'ay ga koy habu', 'essai');
    for (const sql of [`select * from public.drafts`, `select public.worker_drafts_todo(1)`]) {
      await expect(asUser(db, admin, () => db.query(sql))).rejects.toThrow(/permission denied/);
    }
    await db.query(`delete from public.reviews where recording_id = $1`, [oral]);
    await db.query(`delete from public.recordings where id = $1`, [oral]);
    expect(await one(`select count(*)::int as r from public.drafts`)).toBe(0);
  });
});
