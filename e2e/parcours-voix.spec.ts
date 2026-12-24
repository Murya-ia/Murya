// Parcours complet d'une voix (spec §3) : lien d'invitation → langue → accord → fiche →
// tutoriel → première phrase enregistrée au micro, réécoutée, validée → envoi.
// Puis l'accès ouvert : lien de groupe → participation créée → série → « Encore ».
// Le faux serveur ci-dessous joue le rôle de l'API et de R2, et garde ce qu'il reçoit.

import { expect, test, type Page, type Route } from '@playwright/test';

const TOKEN = 'E2eJetonDessai_0123456789abcdefghijklmnopqr'; // 43 caractères
const LOT_SENTENCES = Array.from({ length: 12 }, (_, i) => ({
  id: 101 + i,
  code: `LOT${101 + i}`,
  texte: `Phrase du lot numéro ${i + 1}.`,
  version: 1,
}));

/** Accès ouvert : séries de deux phrases, pour un essai court. */
const SERIES = [
  [201, 202],
  [203, 204],
].map((ids) =>
  ids.map((id) => ({ id, code: `S${id}`, texte: `Phrase de série ${id}.`, version: 1 })),
);

interface Server {
  /** Séries de deux phrases (accès ouvert) au lieu du lot ; `current` : série en cours. */
  series: { current: number } | null;
  registrations: Record<string, unknown>[];
  /** Version de l'accord en vigueur : en changer oblige la voix à l'accepter de nouveau. */
  consentVersion: number;
  consent: Record<string, unknown> | null;
  profile: Record<string, unknown> | null;
  tutorial: boolean;
  deposits: string[];
  /** Fichiers WAV reçus, tels que l'appli les a envoyés. */
  files: Buffer[];
  confirmed: Record<string, unknown>[];
  authorizations: Set<string>;
}

async function fakeServer(page: Page, options: { open?: boolean } = {}): Promise<Server> {
  const server: Server = {
    series: options.open ? { current: 1 } : null,
    registrations: [],
    consentVersion: 1,
    consent: null,
    profile: null,
    tutorial: false,
    deposits: [],
    files: [],
    confirmed: [],
    authorizations: new Set(),
  };
  const json = (route: Route, body: unknown, status = 200) =>
    route.fulfill({
      status,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify(body),
    });

  await page.route('https://r2.essai/**', async (route) => {
    if (route.request().method() === 'PUT') {
      server.deposits.push(route.request().url());
      server.files.push(route.request().postDataBuffer() ?? Buffer.alloc(0));
    }
    await route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*' } });
  });

  await page.route('https://api.essai/**', async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      return route.fulfill({
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type',
          'Access-Control-Allow-Methods': 'GET, POST',
        },
      });
    }
    server.authorizations.add(request.headers()['authorization'] ?? '');
    const path = new URL(request.url()).pathname;
    const body = request.postDataJSON() as Record<string, unknown> | null;
    const recorded = new Set(server.confirmed.map((c) => c.phrase_id));
    // Réponse d'une série, comme la fonction SQL `voice_sentences`.
    const seriesStep = (current: number) => {
      const sentences = SERIES[current - 1]!.map((s) => ({
        ...s,
        enregistree: recorded.has(s.id),
      }));
      const done = sentences.every((s) => s.enregistree);
      return {
        etape: done ? 'fin' : 'lot',
        a_refaire: [],
        phrases: done ? [] : sentences,
        serie: current,
        total: recorded.size,
        encore: current < SERIES.length ? 2 : 0,
      };
    };

    // Accord changé depuis la dernière fois : le serveur refuse tout, sauf de l'accepter.
    const consentGiven = server.consent?.consentement_id === server.consentVersion;
    if (!consentGiven && ['/voix/phrases', '/voix/encore', '/voix/envoi/preparer'].includes(path)) {
      return json(route, { erreur: 'consentement_requis' }, 409);
    }

    switch (path) {
      case '/inscription':
        server.registrations.push(body ?? {});
        return body?.groupe === 'ferme22'
          ? json(route, { erreur: 'groupe_ferme' }, 410)
          : json(route, { jeton: TOKEN });
      case '/voix/encore':
        if (seriesStep(server.series!.current).etape === 'fin') server.series!.current += 1;
        return json(route, seriesStep(server.series!.current));
      case '/voix/session':
        return json(route, {
          langue: 'dje',
          consentement: {
            id: server.consentVersion,
            version: server.consentVersion,
            points: ['enregistrement', 'majeur'],
            textes: {
              fr: {
                intro: 'Accord de test.',
                points: { enregistrement: 'J’accepte d’être enregistré.', majeur: 'J’ai 18 ans.' },
              },
            },
            audios: {},
          },
          reglages: { verifications: null, duree_max_s: 20, pause_toutes: 50 },
          voix: server.consent && {
            numero: 'V042',
            statut: recorded.size > 0 ? 'active' : 'inscrite',
            consentement_a_jour: consentGiven,
            rappel_requis: false,
            fiche_remplie: server.profile !== null,
            tutoriel_vu: server.tutorial,
            principale: false,
          },
        });
      case '/voix/consentement':
        server.consent = body;
        return json(route, { ok: true });
      case '/voix/fiche':
        server.profile = body;
        return json(route, { ok: true });
      case '/voix/tutoriel':
        server.tutorial = true;
        return json(route, { ok: true });
      case '/voix/phrases':
        if (server.series) return json(route, seriesStep(server.series.current));
        return json(route, {
          etape: 'lot',
          a_refaire: [],
          phrases: LOT_SENTENCES.map((s) => ({ ...s, enregistree: recorded.has(s.id) })),
        });
      case '/voix/envoi/preparer':
        return json(route, {
          url: `https://r2.essai/dje/varie/V042/${String(body?.id)}.wav`,
          cle: `dje/varie/V042/${String(body?.id)}.wav`,
          prise: 1,
          deja_recu: false,
          jeton_envoi: `jeton-${String(body?.id)}`,
        });
      case '/voix/envoi/confirmer':
        server.confirmed.push(body ?? {});
        return json(route, { statut_voix: 'active', deja_recu: false });
      default:
        return json(route, { erreur: 'introuvable' }, 404);
    }
  });
  return server;
}

/** Enregistre la phrase affichée : enregistrer, parler (2 s comptées), arrêter, valider. */
async function recordSentence(page: Page) {
  for (let attempt = 0; attempt < 4; attempt++) {
    // Premier essai : le gros bouton ; ensuite, « Recommencer » relance l'enregistrement.
    await (
      attempt === 0
        ? page.getByRole('button', { name: 'Touchez pour enregistrer' })
        : page.getByRole('button', { name: 'Recommencer' })
    ).click();
    await expect(page.getByText(/Parlez maintenant… [2-9] \//)).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Parlez maintenant…' }).click();
    const validate = page.getByRole('button', { name: 'Valider', exact: true });
    const anyway = page.getByRole('button', { name: 'Valider quand même' });
    const again = page.getByRole('button', { name: 'Recommencer' });
    await expect(validate.or(again).first()).toBeVisible();
    if (await validate.isVisible()) return validate.click();
    if (await anyway.isVisible()) return anyway.click();
  }
  throw new Error('enregistrement refusé à chaque essai');
}

/** Note chaque son joué : sa force (crête, de 0 à 1) et s'il est allé jusqu'au bout. */
async function watchPlayback(page: Page) {
  await page.addInitScript(() => {
    const played: { src: string; ended: boolean }[] = [];
    Object.assign(window, { played });
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      const entry = { src: this.src, ended: false };
      this.addEventListener('ended', () => (entry.ended = true));
      played.push(entry);
      return play.call(this);
    };
  });
}

/** Crête (0 à 1) du dernier son joué, relu depuis son fichier WAV. */
async function lastPlayedPeak(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const { played } = window as unknown as { played: { src: string }[] };
    const bytes = await (await fetch(played.at(-1)!.src)).arrayBuffer();
    return new Int16Array(bytes, 44).reduce((max, v) => Math.max(max, Math.abs(v)), 0) / 32_768;
  });
}

test("parcours d'une nouvelle voix, du lien jusqu'à ses premières phrases", async ({ page }) => {
  const server = await fakeServer(page);
  await watchPlayback(page);
  await page.goto(`/i/${TOKEN}`);

  // Le jeton quitte aussitôt la barre d'adresse.
  await expect(page).toHaveURL('/');
  await page.getByRole('button', { name: 'Français' }).click();

  // Accord : bouton désactivé tant que tout n'est pas coché et le nom rempli.
  await expect(page.getByRole('heading', { name: 'Votre accord' })).toBeVisible();
  const accept = page
    .getByRole('button', { name: 'J’accepte' })
    .or(page.getByRole('button', { name: "J'accepte" }));
  await expect(accept).toBeDisabled();
  for (const box of await page.getByRole('checkbox').all()) await box.check();
  await page.getByLabel('Votre nom').fill('Essai Bout-en-bout');
  await accept.click();

  // Fiche : l'écran s'ouvre en haut de la page.
  await expect(page.getByRole('heading', { name: 'Quelques questions' })).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.getByText('Une femme').click();
  await page.getByText('26 à 40 ans').click();
  await page.getByLabel('Région où vous avez grandi').selectOption({ index: 1 });
  await page.getByLabel('Votre langue maternelle').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Continuer' }).click();

  // Tutoriel.
  await expect(page.getByRole('heading', { name: 'Comment bien enregistrer' })).toBeVisible();
  await page
    .getByRole('button', { name: 'J’ai compris' })
    .or(page.getByRole('button', { name: "J'ai compris" }))
    .click();

  // Tout de suite les vraies phrases, et ce qu'il reste à faire.
  await expect(page.getByText('Phrase du lot numéro 1.')).toBeVisible();
  await expect(page.getByText('Il vous reste 12 phrases')).toBeVisible();
  await expect(page.getByText('1 / 12')).toBeVisible();
  await recordSentence(page);
  await expect(page.getByText('Phrase du lot numéro 2.')).toBeVisible();
  await expect(page.getByText('Il vous reste 11 phrases')).toBeVisible();
  await expect.poll(() => server.confirmed.length).toBe(1);

  // Ce que le serveur a reçu.
  expect(server.consent).toMatchObject({
    points: ['enregistrement', 'majeur'],
    nom: 'Essai Bout-en-bout',
  });
  expect(server.profile).toMatchObject({ sexe: 'femme', tranche_age: '26-40' });
  expect(server.deposits).toHaveLength(1);
  // Chaque confirmation renvoie le jeton d'envoi reçu à la préparation (un seul appel à la base).
  for (const confirmation of server.confirmed) {
    expect(confirmation.jeton_envoi).toBe(`jeton-${String(confirmation.id)}`);
  }
  expect(server.confirmed.map((c) => c.phrase_id)).toEqual([101]);
  expect([...server.authorizations]).toEqual([`Bearer ${TOKEN}`]);
});

test('réécouter sa phrase : on l’entend, on peut l’arrêter, puis valider', async ({ page }) => {
  const server = await fakeServer(page);
  Object.assign(server, { consent: { consentement_id: 1 }, profile: {}, tutorial: true });
  await watchPlayback(page);
  await page.goto(`/i/${TOKEN}`);
  await page.getByRole('button', { name: 'Français' }).click();

  await page.getByRole('button', { name: 'Touchez pour enregistrer' }).click();
  await expect(page.getByText(/Parlez maintenant… [2-9] \//)).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Parlez maintenant…' }).click();

  // Le bouton montre que le son joue, puis revient tout seul à la fin.
  const replay = page.getByRole('button', { name: 'Réécouter' });
  const stop = page.getByRole('button', { name: 'Arrêter' });
  await replay.click();
  await expect(stop).toBeVisible();
  await expect(replay).toBeVisible({ timeout: 15_000 });
  const played = () =>
    page.evaluate(() => (window as unknown as { played: { ended: boolean }[] }).played);
  expect(await played()).toMatchObject([{ ended: true }]);
  expect(await lastPlayedPeak(page)).toBeGreaterThan(0.15);

  // Réécouter encore, et arrêter au milieu.
  await replay.click();
  await stop.click();
  await expect(replay).toBeVisible();
  expect(await played()).toHaveLength(2);

  // Le micro a été libéré pour l'écoute : recommencer et valider marchent toujours.
  await page.getByRole('button', { name: 'Recommencer' }).click();
  await expect(page.getByText(/Parlez maintenant… [2-9] \//)).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Parlez maintenant…' }).click();
  await replay.click();
  await expect(stop).toBeVisible();
  await page
    .getByRole('button', { name: 'Valider', exact: true })
    .or(page.getByRole('button', { name: 'Valider quand même' }))
    .click();
  await expect(page.getByText('Phrase du lot numéro 2.')).toBeVisible();
  await expect.poll(() => server.confirmed.map((c) => c.phrase_id)).toEqual([101]);
  // Le fichier envoyé reste le son brut du micro, très bas.
  const sent = server.files[0]!;
  let peak = 0;
  for (let i = 44; i < sent.length; i += 2) peak = Math.max(peak, Math.abs(sent.readInt16LE(i)));
  expect(peak / 32_768).toBeLessThan(0.03);
  expect(peak).toBeGreaterThan(0);
});

test('lien de groupe : participer sans compte, finir une série, en refaire une', async ({
  page,
}) => {
  const server = await fakeServer(page, { open: true });
  await page.goto('/g/k7mpq2x');
  await page.getByRole('button', { name: 'Participer maintenant' }).click();
  await page.getByRole('button', { name: 'Français' }).click();
  await expect(page).toHaveURL('/');
  expect(server.registrations).toEqual([{ groupe: 'k7mpq2x' }]);

  // L'accord d'abord, comme pour tout le monde.
  await expect(page.getByRole('heading', { name: 'Votre accord' })).toBeVisible();
  for (const box of await page.getByRole('checkbox').all()) await box.check();
  await page.getByLabel('Votre nom').fill('Essai Groupe');
  await page.getByRole('button', { name: /^J.accepte$/ }).click();
  await page.getByText('Un homme').click();
  await page.getByText('18 à 25 ans').click();
  await page.getByLabel('Région où vous avez grandi').selectOption({ index: 1 });
  await page.getByLabel('Votre langue maternelle').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: /^J.ai compris$/ }).click();

  // Première série. « Garder ma place » est là aussi pendant l'enregistrement, replié.
  await expect(page.getByText('Phrase de série 201.')).toBeVisible();
  await expect(page.getByText('1 / 2')).toBeVisible();
  const whatsapp = page.getByRole('link', { name: /sur WhatsApp/ });
  await expect(whatsapp).toBeHidden();
  await page.getByText('Garder ma place').click();
  await expect(whatsapp).toBeVisible();
  await recordSentence(page);

  // La personne rouvre le lien de groupe au milieu de sa série : elle reprend, sans se réinscrire.
  await expect.poll(() => server.confirmed.length).toBe(1);
  await page.goto('/g/k7mpq2x');
  await expect(page.getByText('Phrase de série 202.')).toBeVisible();
  await expect(page).toHaveURL('/');
  expect(server.registrations).toHaveLength(1);
  await recordSentence(page);

  // Fin de la série : son lien personnel, et la suite si elle veut.
  await expect(page.getByRole('heading', { name: 'Merci beaucoup !' })).toBeVisible();
  await expect(page.getByText('Vous avez enregistré 2 phrases.')).toBeVisible();
  const href = await whatsapp.getAttribute('href');
  expect(decodeURIComponent(href!)).toContain(`${new URL(page.url()).origin}/i/${TOKEN}`);
  const more = page.getByRole('button', { name: 'Encore 2 phrases' });
  await expect(more).toBeEnabled({ timeout: 15_000 });
  await more.click();

  await expect(page.getByText('Phrase de série 203.')).toBeVisible();
  await expect(page.getByText('1 / 2')).toBeVisible();
  await recordSentence(page);
  await expect(page.getByText('Phrase de série 204.')).toBeVisible();
  await recordSentence(page);

  // Plus rien à enregistrer : on remercie, sans bouton.
  await expect(page.getByText(/toutes les phrases ont assez de voix/)).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByRole('button', { name: /^Encore/ })).toHaveCount(0);
  expect(server.confirmed.map((c) => c.phrase_id)).toEqual([201, 202, 203, 204]);
});

test("nouvelle version de l'accord : on la relit tout de suite, et rien n'est perdu", async ({
  page,
}) => {
  const server = await fakeServer(page, { open: true });
  // Une voix qui a déjà tout rempli, et qui est en train d'enregistrer.
  Object.assign(server, { consent: { consentement_id: 1 }, profile: {}, tutorial: true });
  await page.goto(`/i/${TOKEN}`);
  await page.getByRole('button', { name: 'Français' }).click();
  await expect(page.getByText('Phrase de série 201.')).toBeVisible();

  // L'accord change pendant la série : le serveur refuse l'audio, l'écran de l'accord s'ouvre.
  server.consentVersion = 2;
  await recordSentence(page);
  const changed = page.getByText('Le texte a changé depuis votre dernière visite.');
  await expect(changed).toBeVisible();
  await expect(page.getByLabel('Votre nom')).toHaveCount(0);
  expect(server.confirmed).toHaveLength(0);

  // Accord donné : l'audio gardé dans le téléphone part, et la série reprend où elle en était.
  const accept = async () => {
    for (const box of await page.getByRole('checkbox').all()) await box.check();
    await page.getByRole('button', { name: /^J.accepte$/ }).click();
  };
  await accept();
  await expect.poll(() => server.confirmed.map((c) => c.phrase_id)).toEqual([201]);
  await expect(page.getByText('Phrase de série 202.')).toBeVisible();
  await recordSentence(page);

  // Même chose si l'accord change alors que la série est finie : « Encore » le redemande.
  const more = page.getByRole('button', { name: 'Encore 2 phrases' });
  await expect(more).toBeEnabled({ timeout: 15_000 });
  server.consentVersion = 3;
  await more.click();
  await expect(changed).toBeVisible();
  await accept();
  await expect(more).toBeEnabled({ timeout: 15_000 });
  await more.click();
  await expect(page.getByText('Phrase de série 203.')).toBeVisible();
  expect(server.confirmed.map((c) => c.phrase_id)).toEqual([201, 202]);
});

test('lien de groupe fermé : on le dit, et on peut participer quand même', async ({ page }) => {
  const server = await fakeServer(page, { open: true });
  await page.goto('/g/ferme22');
  const participate = page.getByRole('button', { name: 'Participer maintenant' });
  await participate.click();
  await expect(page.getByText('Ce lien de groupe est fermé.')).toBeVisible();
  await participate.click();
  await expect(page.getByRole('button', { name: 'Français' })).toBeVisible();
  expect(server.registrations).toEqual([{ groupe: 'ferme22' }, { langue: 'dje' }]);
});
