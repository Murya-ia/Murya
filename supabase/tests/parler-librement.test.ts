// « Parler librement » : éteint par défaut, questions à la fin d'une série, transcription
// obligatoire, export et vérification du son adaptés.

import type { PGlite } from '@electric-sql/pglite';
import { createHash, randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { asUser, createMember, createSentence, createTestDb } from './helpers/db';

let db: PGlite;
let admin: string;
let verifier: string;
let consentId: number;

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const POINTS = ['enregistrement', 'entrainement_ia', 'usage_commercial', 'metadonnees', 'majeur'];

interface Item {
  id: number;
  code: string;
  mode: string;
  image: boolean;
  duree_max_s: number | null;
}
interface Step {
  etape: string;
  phrases: Item[];
  a_refaire: Item[];
  encore: number;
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
const step = (h: string) => call<Step>('voice_sentences', h);
const questions = (s: Step) => s.phrases.filter((p) => p.mode === 'libre');

async function newVoice(): Promise<string> {
  const { jeton } = await call<{ jeton: string }>('voice_self_register', 'dje', null);
  const h = hash(jeton);
  await call('voice_consent', h, consentId, POINTS, 'fr', 'Personne Test', null);
  await call('voice_profile', h, 'femme', '26-40', 'Niamey', 'zarma', null);
  return h;
}

async function record(h: string, sentenceId: number): Promise<{ id: string; statut: string }> {
  const id = randomUUID();
  await call('voice_prepare_upload', h, id, sentenceId);
  const done = await call<{ statut_voix: string }>(
    ...(['voice_confirm_upload', h, id, 640_044, 20_000, 16_000] as const),
  );
  return { id, statut: done.statut_voix };
}

const importRows = (rows: Record<string, string>[]) =>
  as<{ ajoutees: number; erreurs: unknown[] }>(
    admin,
    'import_sentences',
    'dje',
    JSON.stringify(rows.map((r) => ({ statut: 'Validée', ...r }))),
  );
const sentenceId = (code: string) =>
  one<number>(`select id::int as r from public.sentences where code = $1`, [code]);

beforeAll(async () => {
  db = await createTestDb();
  admin = await createMember(db, 'admin', ['admin']);
  verifier = await createMember(db, 'verif', ['verificateur']);
  consentId = await one<number>(
    `insert into public.consent_versions (language_code, version, texts, published_at)
     values ('dje', 1, '{"fr": {"intro": "Texte"}}', now() - interval '1 minute') returning id as r`,
  );
  await db.exec(`
    update public.sentences set active = false;
    insert into public.settings (scope, key, value) values ('dje', 'series_size', '3')
    on conflict (scope, key) do update set value = excluded.value`);
  for (let i = 1; i <= 40; i++) await createSentence(db, `P${i}`, `Phrase ${i}`);
});

describe('parler librement', () => {
  it('refuse de poser des questions tant qu’il n’y en a pas', async () => {
    await expect(as(admin, 'set_free_questions', 'dje', 1, true)).rejects.toThrow(
      'aucune_question',
    );
  });

  it('s’importe avec le mode « libre », la question dans la colonne du français', async () => {
    const result = await importRows([
      { id: 'Q1', mode: 'libre', francais: 'Racontez votre journée d’hier.' },
      { id: 'Q2', mode: 'question', francais: 'Que voyez-vous sur cette image ?' },
      { id: 'Q3', mode: 'libre', francais: '' },
    ]);
    expect(result).toMatchObject({ ajoutees: 2 });
    expect(result.erreurs).toHaveLength(1);
  });

  it('est éteint par défaut : aucune voix ne reçoit de question', async () => {
    const s = await step(await newVoice());
    expect(s.phrases).toHaveLength(3);
    expect(questions(s)).toHaveLength(0);
  });

  it('ne s’allume que par un admin qui confirme l’accord', async () => {
    await expect(as(verifier, 'set_free_questions', 'dje', 1, true)).rejects.toThrow(
      'acces_refuse',
    );
    await expect(as(admin, 'set_free_questions', 'dje', 1)).rejects.toThrow('accord_a_confirmer');
    await expect(as(admin, 'set_free_questions', 'dje', 6, true)).rejects.toThrow(
      'nombre_invalide',
    );
    await as(admin, 'set_free_questions', 'dje', 1, true);
    expect(
      await one(
        `select details as r from public.audit_log where action = 'parler_librement' limit 1`,
      ),
    ).toEqual({ par_serie: 1, accord_confirme: true });
  });

  it('ajoute une question à la fin de chaque série, sans enlever de phrase', async () => {
    const h = await newVoice();
    const s = await step(h);
    expect(s.phrases).toHaveLength(4);
    expect(s.phrases.at(-1)).toMatchObject({ mode: 'libre', image: false, duree_max_s: 35 });
    expect(s.phrases[0]).toMatchObject({ mode: 'lecture', duree_max_s: null });
    expect(s.encore).toBe(3);
    expect((await step(h)).phrases).toHaveLength(4); // relue : la même série

    // La série est finie quand la question est faite, et la suivante apporte l'autre question.
    const statuts: string[] = [];
    for (const p of s.phrases) statuts.push((await record(h, p.id)).statut);
    expect(statuts).toEqual(['active', 'active', 'active', 'terminee']);
    const next = await call<Step>('voice_more', h);
    expect(next.phrases).toHaveLength(4);
    expect(questions(next)[0]!.code).not.toBe(questions(s)[0]!.code);
    // Plus de question nouvelle : les séries suivantes n'ont que des phrases.
    for (const p of next.phrases) await record(h, p.id);
    expect(questions(await call<Step>('voice_more', h))).toHaveLength(0);
  });

  it('se passe sans être signalée comme une phrase illisible', async () => {
    const h = await newVoice();
    const [q] = questions(await step(h));
    await call('voice_skip_sentence', h, q!.id);
    expect(
      await one(`select count(*)::int as r from public.sentence_flags where sentence_id = $1`, [
        q!.id,
      ]),
    ).toBe(0);
    expect(questions(await step(h))).toHaveLength(1); // passée : pas remplacée
  });

  it('une image se pose par un admin et se lit par la voix qui a la question', async () => {
    const [q1, q2] = [await sentenceId('Q1'), await sentenceId('Q2')];
    await expect(as(verifier, 'set_question_image', q2, 'questions/a.jpg')).rejects.toThrow(
      'acces_refuse',
    );
    await expect(as(admin, 'set_question_image', q2, 'dje/varie/x.wav')).rejects.toThrow(/check/);
    await expect(
      as(admin, 'set_question_image', await sentenceId('P1'), 'questions/a.jpg'),
    ).rejects.toThrow('phrase_inconnue');
    expect(await as(admin, 'set_question_image', q2, 'questions/a.jpg')).toBeNull();
    expect(await as(admin, 'set_question_image', q2, 'questions/b.jpg')).toBe('questions/a.jpg');

    await db.query(`update public.sentences set active = false where id = $1`, [q1]);
    const h = await newVoice();
    const [q] = questions(await step(h));
    expect(q).toMatchObject({ code: 'Q2', image: true });
    expect(await call('voice_image_key', h, q2)).toBe('questions/b.jpg');
    expect(await call('voice_image_key', h, q1)).toBeNull(); // pas sa question
    await db.query(`update public.sentences set active = true where id = $1`, [q1]);
  });

  it('une personne qui ne lit pas ne reçoit que des images', async () => {
    const h = await newVoice();
    await db.query(
      `update public.speakers set assisted_reading = true
       where id = (select s.id from public.speakers s join public.invites i on i.id = s.invite_id
                   where i.token_hash = decode($1, 'hex'))`,
      [h],
    );
    const s = await step(h);
    expect(questions(s).map((q) => q.code)).toEqual(['Q2']);
  });

  it('la voix principale n’en reçoit pas', async () => {
    const h = await newVoice();
    await db.query(
      `update public.speakers set is_principal = true
       where id = (select s.id from public.speakers s join public.invites i on i.id = s.invite_id
                   where i.token_hash = decode($1, 'hex'))`,
      [h],
    );
    const s = await step(h);
    expect(s.phrases.length).toBeGreaterThan(3);
    expect(questions(s)).toHaveLength(0);
  });

  it('se transcrit à l’écoute, se vérifie sans débit, et s’exporte avec sa question', async () => {
    const h = await newVoice();
    const [q] = questions(await step(h));
    const { id } = await record(h, q!.id);

    const check = await call<{ mots: number | null; seuils: { max_duration_ms: number } }>(
      'worker_recording',
      id,
    );
    expect(check).toMatchObject({ mots: null, seuils: { max_duration_ms: 35_500 } });

    await expect(as(verifier, 'review_submit', id, 'valide')).rejects.toThrow(
      'transcription_requise',
    );
    await as(verifier, 'review_submit', id, 'corrige', 'Ay koy habu ra.');
    expect(
      await as<Record<string, unknown>[]>(admin, 'validated_texts', 'dje', q!.code),
    ).toMatchObject([{ texte: 'Ay koy habu ra.', francais: null, question: expect.any(String) }]);

    const exportId = await one<number>(
      `insert into public.exports (language_code, kind, version, requested_by)
       values ('dje', 'varie', 1, $1) returning id::int as r`,
      [admin],
    );
    const { audios } = await call<{ audios: Record<string, unknown>[] }>(
      'worker_export_start',
      exportId,
    );
    expect(audios.find((a) => a.phrase === q!.code)).toMatchObject({
      mode: 'libre',
      texte: 'Ay koy habu ra.',
      francais: null,
      question: expect.any(String) as string,
    });
  });

  it('se rejette quand la personne a dit un nom ou un numéro', async () => {
    const h = await newVoice();
    const [q] = questions(await step(h));
    const { id } = await record(h, q!.id);
    await as(verifier, 'review_submit', id, 'rejete', null, 'infos_personnelles');
    // Elle peut la refaire.
    expect((await step(h)).a_refaire).toMatchObject([{ id: q!.id, mode: 'libre' }]);
  });

  it('s’éteint d’un geste : plus de question dans les nouvelles séries', async () => {
    await as(admin, 'set_free_questions', 'dje', 0);
    expect(questions(await step(await newVoice()))).toHaveLength(0);
  });

  it('les fonctions des voix ne sont pas appelables par l’équipe', async () => {
    await asUser(db, admin, async () => {
      await expect(db.query(`select public.voice_image_key('00', 1)`)).rejects.toThrow(
        /permission denied/,
      );
    });
  });
});
