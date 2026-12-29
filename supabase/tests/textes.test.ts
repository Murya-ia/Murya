// Les textes des audios, de l'écoute à l'export : la phrase française ne passe jamais pour le
// texte d'un audio, l'équipe écrit sur une seule ligne, et un texte déjà validé se corrige.
// (Les phrases d'exemple sont inventées.)

import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  applyMigrations,
  asUser,
  createMember,
  createRecording,
  createSentence,
  createSpeaker,
  createTestDb,
} from './helpers/db';

const MIGRATION = '20261223120000';

let db: PGlite;
let admin: string;
let quality: string;
let verifier: string;
let recruiter: string;

async function sql<T>(query: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<{ r: T }>(query, params);
  return rows[0]!.r;
}

async function as<T>(user: string, query: string, params: unknown[] = []): Promise<T> {
  return asUser(db, user, () => sql<T>(query, params));
}

const review = (user: string, id: string, decision: string, text: string | null = null) =>
  as(user, `select public.review_submit($1, $2, $3) as r`, [id, decision, text]);

const stored = (id: string) =>
  sql<{ statut: string; texte: string | null }>(
    `select jsonb_build_object('statut', qc_status, 'texte', corrected_text) as r
     from public.recordings where id = $1`,
    [id],
  );

async function activeVoice(recruiterId = recruiter) {
  const speaker = await createSpeaker(db, recruiterId);
  await db.query(`update public.speakers set status = 'active' where id = $1`, [speaker.id]);
  return speaker;
}

interface ExportJob {
  nom_langue: string;
  mots_decides: {
    word: string;
    chosen_spelling: string;
    rejected_variants: string[];
    note: string;
  }[];
  audios: {
    phrase: string;
    texte: string;
    francais: string | null;
    mode: string;
    essai: boolean;
    partition: string;
  }[];
}

async function runExport(): Promise<ExportJob> {
  const { id } = await as<{ id: number }>(
    admin,
    `select public.request_export('dje', 'varie') as r`,
  );
  const job = await sql<ExportJob>(`select public.worker_export_start($1) as r`, [id]);
  await sql(`select public.worker_export_failed($1, 'essai') as r`, [id]);
  return job;
}

beforeAll(async () => {
  // Données d'avant la migration : une seule voix, partie à tort dans « test » et figée, et une
  // phrase à traduire à l'oral dont le français a été retouché une fois.
  db = await createTestDb(MIGRATION);
  admin = await createMember(db, 'admin', ['admin']);
  quality = await createMember(db, 'qualite', ['qualite', 'recruteur']);
  verifier = await createMember(db, 'verif', ['verificateur']);
  recruiter = await createMember(db, 'recruteur', ['recruteur']);
  const first = await activeVoice();
  await db.query(
    `update public.speakers set is_exam = true, partition_fixed_at = now() where id = $1`,
    [first.id],
  );
  const old = await createSentence(db, '9001', 'Je vais au marché', { oral: true });
  await db.query(`update public.sentences set text = 'Je vais au marché.' where id = $1`, [old]);
  await createSentence(db, '9002', 'Ay ga koy habu.');
  await applyMigrations(db, MIGRATION);
});

describe('la mise à niveau des données', () => {
  it("remet dans « train » la voix d'une langue qui n'a pas encore 10 voix", async () => {
    expect(
      await sql(`select jsonb_build_object('examen', is_exam, 'figee', partition_fixed_at is not null) as r
                 from public.speakers where language_code = 'dje'`),
    ).toEqual({ examen: false, figee: false });
    expect(
      await sql(
        `select details->'retirees' as r from public.audit_log where action = 'voix_examen'`,
      ),
    ).toEqual(['V001']);
  });

  it('donne à chaque version de phrase le mode de sa phrase', async () => {
    expect(
      await sql(`select jsonb_agg(jsonb_build_array(s.code, v.version, v.collection_mode)
                                  order by s.code, v.version) as r
                 from public.sentence_versions v join public.sentences s on s.id = v.sentence_id`),
    ).toEqual([
      ['9001', 1, 'traduction_orale'],
      ['9001', 2, 'traduction_orale'],
      ['9002', 1, 'lecture'],
    ]);
  });
});

describe("un audio traduit à l'oral", () => {
  let speaker: { id: string; number: string };
  let recording: string;

  beforeAll(async () => {
    speaker = await activeVoice();
    const sentence = await createSentence(db, '1001', 'Le puits est loin.', { oral: true });
    recording = await createRecording(db, speaker.id, sentence);
    // Plus tard, la même phrase est réimportée avec un texte à lire.
    await db.query(
      `update public.sentences set text = 'Dayo ga mooru.', translation_fr = 'Le puits est loin.',
         collection_mode = 'lecture' where id = $1`,
      [sentence],
    );
  });

  it('reste à transcrire, même si sa phrase est devenue une phrase à lire', async () => {
    const item = await sql<{ phrase: { mode: string; texte: string } }>(
      `select acces.review_item($1) as r`,
      [recording],
    );
    expect(item.phrase).toMatchObject({ mode: 'traduction_orale', texte: 'Le puits est loin.' });
    await expect(review(verifier, recording, 'valide')).rejects.toThrow('transcription_requise');
  });

  it("s'exporte avec sa transcription, la phrase française et le bon mode", async () => {
    await review(verifier, recording, 'corrige', 'Dayo ga mooru.');
    await db.exec(`insert into public.orthography_decisions
        (language_code, word, chosen_spelling, rejected_variants, note, decided_by)
      values ('dje', 'habu', 'habu', '{habou}', 'En français : marché', '${admin}')`);
    const reading = await createRecording(
      db,
      speaker.id,
      await createSentence(db, '1002', 'Ay ga koy habu.', { isTest: true }),
    );
    await review(verifier, reading, 'valide');

    const job = await runExport();
    expect(job.nom_langue).toBe('Zarma');
    expect(job.mots_decides).toEqual([
      {
        word: 'habu',
        chosen_spelling: 'habu',
        rejected_variants: ['habou'],
        note: 'En français : marché',
      },
    ]);
    expect(job.audios).toEqual([
      expect.objectContaining({
        phrase: '1001',
        texte: 'Dayo ga mooru.',
        francais: 'Le puits est loin.',
        mode: 'traduction_orale',
        essai: false,
        partition: 'train',
      }),
      expect.objectContaining({
        phrase: '1002',
        texte: 'Ay ga koy habu.',
        francais: 'traduction',
        mode: 'lecture',
        essai: true,
      }),
    ]);
  });

  it("n'est jamais exporté avec la phrase française à la place de son texte", async () => {
    // Impossible par l'application ; vérifié quand même, car une seule erreur abîmerait l'IA.
    await db.query(
      `insert into public.double_reviews (recording_id, week, first_reviewer_id, first_decision)
       values ($1, current_date, $2, 'corrige')`,
      [recording, verifier],
    );
    await expect(
      as(quality, `select public.double_review_submit($1, 'valide') as r`, [recording]),
    ).rejects.toThrow('transcription_requise');
    await db.query(
      `update public.recordings set qc_status = 'valide', corrected_text = null where id = $1`,
      [recording],
    );
    expect((await runExport()).audios.map((a) => a.phrase)).toEqual(['1002']);
    await db.query(
      `update public.recordings set qc_status = 'corrige', corrected_text = 'Dayo ga mooru.'
       where id = $1`,
      [recording],
    );
  });
});

describe("le texte écrit par l'équipe", () => {
  it('tient sur une ligne, sans espaces en trop', async () => {
    const { id } = await activeVoice();
    const recording = await createRecording(db, id, await createSentence(db, '1003', 'Texte.'));
    await expect(review(verifier, recording, 'corrige', ' \n\u00a0 ')).rejects.toThrow(
      'texte_corrige_obligatoire',
    );
    await review(verifier, recording, 'corrige', '  Ay ga\u00a0koy\r\n\r\nhabu. \n');
    expect(await stored(recording)).toEqual({ statut: 'corrige', texte: 'Ay ga koy habu.' });
  });
});

describe('corriger un texte déjà validé', () => {
  let recording: string;
  let voice: string;

  beforeAll(async () => {
    const speaker = await activeVoice();
    voice = speaker.number;
    const sentence = await createSentence(db, '2001', "L'eau est froide.", { oral: true });
    recording = await createRecording(db, speaker.id, sentence);
    await review(verifier, recording, 'corrige', 'haro yeno');
  });

  const search = (user: string, words: string | null, language = 'dje') =>
    as<{ phrase: string; voix: string; texte: string; francais: string }[]>(
      user,
      `select public.validated_texts($2, $1) as r`,
      [words, language],
    );
  const correct = (user: string, id: string, text: string) =>
    as(user, `select public.correct_validated_text($1, $2) as r`, [id, text]);

  it('se cherche par code, voix, texte ou français ; tous les mots comptent', async () => {
    const found = [expect.objectContaining({ phrase: '2001', voix: voice, texte: 'haro yeno' })];
    expect(await search(quality, '2001')).toEqual(found);
    expect(await search(quality, `  ${voice.toLowerCase()}  FROIDE `)).toEqual(found);
    expect(await search(quality, 'haro 1001')).toEqual([]);
    expect((await search(quality, null)).map((t) => t.phrase).sort()).toEqual([
      '1001',
      '1002',
      '1003',
      '2001',
    ]);
  });

  it("est réservé au responsable qualité et à l'admin, dans leurs langues", async () => {
    await expect(search(verifier, null)).rejects.toThrow('acces_refuse');
    await expect(correct(verifier, recording, 'Haro yeno.')).rejects.toThrow('acces_refuse');
    await expect(search(quality, null, 'kby')).rejects.toThrow('langue_non_attribuee');
    const other = await createMember(db, 'autre', ['qualite'], ['kby']);
    await expect(correct(other, recording, 'Haro yeno.')).rejects.toThrow('langue_non_attribuee');
    expect((await stored(recording)).texte).toBe('haro yeno');
  });

  it('remplace le texte et garde une trace, sans le texte au journal', async () => {
    await correct(quality, recording, ' Haro\nyeno. ');
    expect(await stored(recording)).toEqual({ statut: 'corrige', texte: 'Haro yeno.' });
    await correct(quality, recording, 'Haro yeno.'); // le même texte : rien de plus
    expect(
      await sql(
        `select jsonb_agg(jsonb_build_array(kind, corrected_text) order by id) as r
                 from public.reviews where recording_id = $1`,
        [recording],
      ),
    ).toEqual([
      ['premiere', 'haro yeno'],
      ['reprise', 'Haro yeno.'],
    ]);
    const { rows } = await db.query<{ details: unknown }>(
      `select details from public.audit_log where action = 'texte_repris'`,
    );
    expect(rows).toEqual([{ details: {} }]);
  });

  it('demande un texte, et un audio déjà validé', async () => {
    await expect(correct(quality, recording, '  ')).rejects.toThrow('texte_corrige_obligatoire');
    const { id } = await activeVoice();
    const waiting = await createRecording(db, id, await createSentence(db, '2002', 'Texte.'));
    await expect(correct(quality, waiting, 'Autre.')).rejects.toThrow('enregistrement_inconnu');
    expect(await search(quality, '2002')).toEqual([]);
  });

  it("n'ouvre pas ses propres recrues, sauf à l'admin", async () => {
    const { id } = await activeVoice(quality);
    const own = await createRecording(db, id, await createSentence(db, '2003', 'Texte.'));
    await review(verifier, own, 'valide');
    expect(await search(quality, '2003')).toEqual([]);
    await expect(correct(quality, own, 'Autre.')).rejects.toThrow('acces_refuse');
    await correct(admin, own, 'Autre.');
    expect(await stored(own)).toEqual({ statut: 'corrige', texte: 'Autre.' });
  });
});
