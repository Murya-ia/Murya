// Texte d'accord publié (supabase/seed/consentement_dje.sql) : une nouvelle version seulement si
// le texte change, et chaque voix l'accepte avant de continuer. La participation est bénévole.

import type { PGlite } from '@electric-sql/pglite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createSentence, createTestDb } from './helpers/db';

const SEED = readFileSync(join(import.meta.dirname, '..', 'seed', 'consentement_dje.sql'), 'utf8');

interface Consent {
  id: number;
  version: number;
  points: string[];
  textes: { fr: { intro: string; points: Record<string, string> } };
}

let db: PGlite;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<{ r: T }>(sql, params);
  return rows[0]!.r;
}

const versions = () =>
  one<number>(`select count(*)::int as r from public.consent_versions where language_code = 'dje'`);

const session = (h: string) =>
  one<{ consentement: Consent; voix: { consentement_a_jour: boolean } }>(
    `select public.voice_session($1) as r`,
    [h],
  );

/** Une personne arrivée par l'adresse publique. Renvoie l'empreinte de son jeton. */
async function register(): Promise<string> {
  const { jeton } = await one<{ jeton: string }>(`select public.voice_self_register('dje') as r`);
  return createHash('sha256').update(jeton).digest('hex');
}

const accept = (h: string, consent: Consent, points = consent.points) =>
  db.query(`select public.voice_consent($1, $2, $3, 'fr', 'Personne Test', null)`, [
    h,
    consent.id,
    points,
  ]);

beforeEach(async () => {
  db = await createTestDb();
  await createSentence(db, 'S0001', 'Phrase');
});

describe("texte d'accord publié", () => {
  it('est publié une seule fois tant que le texte ne change pas', async () => {
    await db.exec(SEED);
    expect(await versions()).toBe(1);
    await db.exec(SEED);
    expect(await versions()).toBe(1);
  });

  it('dit que la participation est bénévole, et ne promet aucun paiement', async () => {
    await db.exec(SEED);
    const { consentement } = await session(await register());
    const { intro, points } = consentement.textes.fr;
    // Chaque point à cocher a son texte, et aucun texte n'est orphelin.
    expect(Object.keys(points).sort()).toEqual([...consentement.points].sort());
    expect(intro).toContain('Ta participation est bénévole');
    expect(points.benevolat).toContain('aucune rémunération');
    expect(JSON.stringify(consentement.textes)).not.toMatch(/pay[ée]|paiement|récompens/i);
  });

  it("remplace une ancienne version : la voix l'accepte avant de continuer", async () => {
    // L'accord d'avant : mêmes points sauf un, même début de texte, mais un paiement promis.
    await db.exec(`
      insert into public.consent_versions (language_code, version, points, texts, published_at)
      values ('dje', 1, array['enregistrement', 'paiement'],
              '{"fr": {"intro": "Bonjour, et merci de vouloir aider à créer des outils en zarma.",
                "points": {"enregistrement": "Oui.", "paiement": "Je serai payé(e)."}}}',
              now() - interval '1 day')`);
    const h = await register();
    await accept(h, (await session(h)).consentement);
    await db.query(`select public.voice_profile($1, 'femme', '26-40', 'Niamey', 'zarma', null)`, [
      h,
    ]);
    expect((await session(h)).voix.consentement_a_jour).toBe(true);

    await db.exec(SEED);
    expect(await versions()).toBe(2);
    const { consentement, voix } = await session(h);
    expect(consentement.version).toBe(2);
    expect(voix.consentement_a_jour).toBe(false);
    await expect(db.query(`select public.voice_sentences($1)`, [h])).rejects.toThrow(
      'consentement_requis',
    );
    // Les anciennes cases ne suffisent pas : il faut cocher tous les points du nouveau texte.
    await expect(accept(h, consentement, ['enregistrement', 'paiement'])).rejects.toThrow(
      'consentement_incomplet',
    );

    await accept(h, consentement);
    expect((await session(h)).voix.consentement_a_jour).toBe(true);
    await db.query(`select public.voice_sentences($1)`, [h]);
    // La preuve garde les deux accords, avec les cases cochées à chaque fois.
    expect(
      await one(`select jsonb_agg(to_jsonb(checked_points) order by id) as r from public.consents`),
    ).toEqual([['enregistrement', 'paiement'], consentement.points]);
  });

  it('publie aussi un changement qui ne touche que le texte', async () => {
    await db.exec(SEED);
    await db.exec(SEED.replace('pour te contacter si besoin', 'pour te contacter'));
    expect(await versions()).toBe(2);
  });
});
