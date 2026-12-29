// Qui voit les voix et leurs audios, et dans quelles langues on peut valider. Les refus rejouent
// des attaques qui avaient marché (test d'intrusion). Depuis le 24/12/2026, toute l'équipe
// écoute toutes les voix de ses langues, quel que soit celui qui a envoyé le lien.

import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  asUser,
  createMember,
  createRecording,
  createSentence,
  createSpeaker,
  createTestDb,
} from './helpers/db';

let db: PGlite;
let admin: string;
let recruiter: string;
let otherRecruiter: string;
let verifier: string;
let quality: string;
let noRole: string;
let inactive: string;
let outsider: string;
let zarmaSpeaker: string;
let zarmaAudio: string;
let testAudio: string;
let tamasheqAudio: string;

async function as<T>(user: string, query: string, params: unknown[] = []): Promise<T[]> {
  return asUser(db, user, async () => (await db.query<T>(query, params)).rows);
}

const audioKey = (user: string, id: string) =>
  as<{ k: string | null }>(user, `select public.team_audio_key($1) as k`, [id]).then(
    (rows) => rows[0]!.k,
  );

beforeAll(async () => {
  db = await createTestDb();
  admin = await createMember(db, 'admin', ['admin'], []);
  recruiter = await createMember(db, 'recruteur', ['recruteur']);
  otherRecruiter = await createMember(db, 'autre', ['recruteur']);
  verifier = await createMember(db, 'verificateur', ['verificateur']);
  quality = await createMember(db, 'qualite', ['qualite']);
  noRole = await createMember(db, 'sans-role', []);
  inactive = await createMember(db, 'parti', ['verificateur']);
  await db.query(`update public.team_members set active = false where user_id = $1`, [inactive]);
  outsider = await createMember(db, 'dehors', null);
  const tamasheqRecruiter = await createMember(db, 'zidane', ['recruteur'], ['ttq']);

  const speaker = await createSpeaker(db, recruiter);
  zarmaSpeaker = speaker.id;
  zarmaAudio = await createRecording(
    db,
    speaker.id,
    await createSentence(db, 'S1', 'Ay ga koy habu.'),
  );
  testAudio = await createRecording(
    db,
    speaker.id,
    await createSentence(db, 'T1', 'Phrase de test.', { isTest: true }),
  );
  tamasheqAudio = await createRecording(
    db,
    (await createSpeaker(db, tamasheqRecruiter, 'ttq')).id,
    await createSentence(db, 'T2', 'Tekst.', { language: 'ttq' }),
  );
});

describe('écouter les audios', () => {
  it('toute l’équipe écoute, quel que soit son rôle et celui qui a envoyé le lien', async () => {
    for (const user of [recruiter, otherRecruiter, verifier, quality, noRole, admin]) {
      expect(await audioKey(user, zarmaAudio)).toBeTruthy();
      expect(await audioKey(user, testAudio)).toBeTruthy();
    }
  });

  it("personne n'écoute une langue qui n'est pas la sienne, sauf un admin", async () => {
    for (const user of [recruiter, otherRecruiter, verifier, quality, noRole]) {
      expect(await audioKey(user, tamasheqAudio)).toBeNull();
      expect(
        await as(user, `select id from public.recordings where id = $1`, [tamasheqAudio]),
      ).toEqual([]);
    }
    expect(await audioKey(admin, tamasheqAudio)).toBeTruthy();
  });

  it('un membre désactivé ou un compte hors de l’équipe n’écoute rien', async () => {
    for (const user of [inactive, outsider]) {
      expect(await audioKey(user, zarmaAudio)).toBeNull();
      expect(await audioKey(user, testAudio)).toBeNull();
      expect(await as(user, `select id from public.speakers`)).toEqual([]);
    }
  });
});

describe('les enregistrements d’une voix (« Écouter »)', () => {
  interface Listening {
    total: number;
    lignes: Record<string, unknown>[];
  }
  const listen = (user: string, speaker: string, limit = 50, offset = 0) =>
    as<{ r: Listening }>(user, `select public.voice_recordings($1, $2, $3) as r`, [
      speaker,
      limit,
      offset,
    ]).then((rows) => rows[0]!.r);

  it('donne à toute l’équipe la phrase lue et son audio, du plus récent au plus ancien', async () => {
    await db.query(
      `update public.recordings set received_at = now() - interval '1 hour' where id = $1`,
      [testAudio],
    );
    for (const user of [otherRecruiter, noRole, recruiter]) {
      const { total, lignes } = await listen(user, zarmaSpeaker);
      expect(total).toBe(2);
      expect(lignes.map((l) => l.id)).toEqual([zarmaAudio, testAudio]);
      expect(lignes[0]).toMatchObject({
        phrase: 'S1',
        texte: 'Ay ga koy habu.',
        traduction: 'traduction',
        transcription: null,
        oral: false,
        test: false,
        prise: 1,
        statut: 'a_verifier',
      });
      expect(lignes[1]).toMatchObject({ phrase: 'T1', test: true });
    }
  });

  it('se lit page par page', async () => {
    const first = await listen(verifier, zarmaSpeaker, 1);
    const second = await listen(verifier, zarmaSpeaker, 1, 1);
    expect([first.total, second.total]).toEqual([2, 2]);
    expect([first.lignes[0]!.id, second.lignes[0]!.id]).toEqual([zarmaAudio, testAudio]);
    expect((await listen(verifier, zarmaSpeaker, 1, 2)).lignes).toEqual([]);
  });

  it('montre le texte que la personne avait sous les yeux, et la transcription', async () => {
    const oral = await createSentence(db, 'O1', 'Je vais au marché.', { oral: true });
    const speaker = await createSpeaker(db, recruiter);
    const audio = await createRecording(db, speaker.id, oral);
    await db.query(`update public.sentences set text = 'Je vais au grand marché.' where id = $1`, [
      oral,
    ]);
    expect((await listen(noRole, speaker.id)).lignes[0]).toMatchObject({
      oral: true,
      texte: 'Je vais au marché.',
      transcription: null,
    });
    await as(verifier, `select public.review_submit($1, 'corrige', 'Ay ga koy habu.')`, [audio]);
    expect((await listen(noRole, speaker.id)).lignes[0]).toMatchObject({
      statut: 'corrige',
      transcription: 'Ay ga koy habu.',
    });
    await db.query(`delete from public.speakers where id = $1`, [speaker.id]);
  });

  it('ne donne rien pour une autre langue, un envoi inachevé ou un compte hors de l’équipe', async () => {
    const [tamasheq] = await as<{ id: string }>(
      admin,
      `select id from public.speakers where language_code = 'ttq'`,
    );
    expect(await listen(verifier, tamasheq!.id)).toEqual({ total: 0, lignes: [] });
    expect((await listen(admin, tamasheq!.id)).total).toBe(1);
    for (const user of [inactive, outsider]) {
      expect(await listen(user, zarmaSpeaker)).toEqual({ total: 0, lignes: [] });
    }
    await expect(
      asUser(db, null, () => db.query(`select public.voice_recordings($1)`, [zarmaSpeaker])),
    ).rejects.toThrow(/permission denied/);

    await db.query(`update public.recordings set upload_status = 'en_envoi' where id = $1`, [
      testAudio,
    ]);
    expect((await listen(verifier, zarmaSpeaker)).total).toBe(1);
    await db.query(`update public.recordings set upload_status = 'recu' where id = $1`, [
      testAudio,
    ]);
  });
});

describe('voir les fiches des voix', () => {
  it('chaque membre voit les fiches de ses langues, et seulement celles-là', async () => {
    for (const user of [recruiter, otherRecruiter, verifier, quality, noRole]) {
      expect(await as(user, `select id from public.speakers`)).toEqual([{ id: zarmaSpeaker }]);
    }
  });

  it('un admin voit toutes les langues', async () => {
    expect(await as(admin, `select id from public.speakers`)).toHaveLength(2);
  });
});

describe('agir sur un audio', () => {
  it('écouter ne donne pas le droit de décider', async () => {
    const decide = (user: string, id: string) =>
      as(user, `select public.review_submit($1, 'valide')`, [id]);
    await expect(decide(otherRecruiter, zarmaAudio)).rejects.toThrow('acces_refuse');
    await expect(decide(noRole, zarmaAudio)).rejects.toThrow('acces_refuse');
    // Un vérificateur entend ses propres recrues, mais un autre membre décide.
    const own = await createSpeaker(db, verifier);
    const audio = await createRecording(db, own.id, await createSentence(db, 'S9', 'Phrase 9'));
    expect(await audioKey(verifier, audio)).toBeTruthy();
    await expect(decide(verifier, audio)).rejects.toThrow('acces_refuse');
    await db.query(`delete from public.speakers where id = $1`, [own.id]);
  });

  it("refuse de valider un audio d'une autre langue, même avec son identifiant", async () => {
    await expect(
      as(verifier, `select public.review_submit($1, 'valide')`, [tamasheqAudio]),
    ).rejects.toThrow('langue_non_attribuee');
    await expect(
      as(quality, `select public.double_review_submit($1, 'valide')`, [tamasheqAudio]),
    ).rejects.toThrow('langue_non_attribuee');
  });

  it('valide normalement dans sa langue', async () => {
    await as(verifier, `select public.review_submit($1, 'valide')`, [zarmaAudio]);
    const { rows } = await db.query<{ qc_status: string }>(
      `select qc_status from public.recordings where id = $1`,
      [zarmaAudio],
    );
    expect(rows[0]!.qc_status).toBe('valide');
  });

  it('un audio inconnu garde son message habituel', async () => {
    await expect(
      as(verifier, `select public.review_submit(gen_random_uuid(), 'valide')`),
    ).rejects.toThrow('enregistrement_inconnu');
  });
});

describe('mots décidés', () => {
  const decide = (user: string, language: string, word: string) =>
    as(
      user,
      `insert into public.orthography_decisions (language_code, word, chosen_spelling, decided_by)
       values ($1, $2, $2, auth.uid())`,
      [language, word],
    );

  it('seulement dans ses langues (admin : toutes)', async () => {
    await decide(quality, 'dje', 'koy');
    await expect(decide(quality, 'ttq', 'mot')).rejects.toThrow(/row-level security/);
    await decide(admin, 'ttq', 'mot');
  });

  it('ceux qui écoutent ajoutent et complètent un mot, sans pouvoir en retirer', async () => {
    await decide(verifier, 'dje', 'zanka');
    await expect(decide(verifier, 'ttq', 'autre')).rejects.toThrow(/row-level security/);
    await expect(decide(recruiter, 'dje', 'autre')).rejects.toThrow(/row-level security/);
    await expect(decide(noRole, 'dje', 'autre')).rejects.toThrow(/row-level security/);
    const update = `update public.orthography_decisions
      set note = 'En français : partir', decided_by = auth.uid() where word = 'koy' returning id`;
    expect(await as(verifier, update)).toHaveLength(1);
    expect(await as(recruiter, update)).toHaveLength(0);
    // Personne ne signe à la place d'un autre.
    await expect(
      as(verifier, `update public.orthography_decisions set decided_by = $1 where word = 'koy'`, [
        admin,
      ]),
    ).rejects.toThrow(/row-level security/);
    const remove = `delete from public.orthography_decisions where word = 'koy' returning id`;
    expect(await as(verifier, remove)).toHaveLength(0);
    expect(await as(quality, remove)).toHaveLength(1);
  });
});

describe('accord oral : contrôle avant d’écrire le fichier', () => {
  let invite: string;

  beforeAll(async () => {
    const rows = await as<{ invite_id: string }>(
      recruiter,
      `select invite_id from public.create_invite('Mariama', 'dje')`,
    );
    invite = rows[0]!.invite_id;
  });

  it('accepte le recruteur du lien et les admins', async () => {
    await as(recruiter, `select public.check_oral_consent($1)`, [invite]);
    await as(admin, `select public.check_oral_consent($1)`, [invite]);
  });

  it('refuse un autre recruteur et un lien inconnu', async () => {
    await expect(
      as(otherRecruiter, `select public.check_oral_consent($1)`, [invite]),
    ).rejects.toThrow('acces_refuse');
    await expect(
      as(recruiter, `select public.check_oral_consent(gen_random_uuid())`),
    ).rejects.toThrow('lien_inconnu');
  });
});

describe('sans compte', () => {
  it('ne peut plus appeler create_invite ni is_member', async () => {
    await expect(
      asUser(db, null, () => db.query(`select * from public.create_invite('x', 'dje')`)),
    ).rejects.toThrow(/permission denied for function create_invite/);
    await expect(asUser(db, null, () => db.query(`select public.is_member()`))).rejects.toThrow(
      /permission denied/,
    );
  });

  it("is_member dit si la session est celle d'un membre actif", async () => {
    const rows = await as<{ m: boolean }>(noRole, `select public.is_member() as m`);
    expect(rows[0]!.m).toBe(true);
    const out = await as<{ m: boolean }>(outsider, `select public.is_member() as m`);
    expect(out[0]!.m).toBe(false);
  });
});
