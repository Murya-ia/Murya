// Parcours complet d'une voix (spec §3) : lien d'invitation → langue → accord → fiche →
// tutoriel → première phrase enregistrée au micro, réécoutée, validée → envoi.
// Puis l'accès ouvert : lien de groupe → participation créée → série → « Encore ».

import { expect, test, type Page } from '@playwright/test';
import {
  consent,
  CONSENT_POINTS,
  fakeServer,
  recordSentence,
  TOKEN,
  welcome,
} from './faux-serveur';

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
  await welcome(page);

  // Accord : une carte par point, qu'on accepte l'une après l'autre.
  await expect(page.getByRole('heading', { name: 'Votre accord' })).toBeVisible();
  const accept = page.getByRole('button', { name: "J'accepte" });
  const points = Object.values(CONSENT_POINTS);
  for (const [i, point] of points.entries()) {
    await expect(page.getByText(point)).toBeVisible();
    await expect(page.getByText(`${i + 1} / ${points.length}`)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tout accepter' })).toBeInViewport();
    if (i === 2) {
      // Retour à la carte d'avant, puis on reprend.
      await page.getByRole('button', { name: 'Point précédent' }).click();
      await expect(page.getByText(points[1]!)).toBeVisible();
      await accept.click();
      await expect(page.getByText(point)).toBeVisible();
    }
    await accept.click();
  }
  // Rien n'est envoyé avant le nom et « Je donne mon accord ».
  await expect(page.getByText('Vous acceptez les 8 points.')).toBeVisible();
  const give = page.getByRole('button', { name: 'Je donne mon accord' });
  await give.click();
  await expect(page.getByText('Écrivez votre nom pour finir.')).toBeVisible();
  expect(server.consent).toBeNull();
  await page.getByLabel('Votre nom').fill('Essai Bout-en-bout');
  await give.click();

  // Fiche : l'écran s'ouvre en haut de la page.
  await expect(page.getByRole('heading', { name: 'Quelques questions' })).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByText('Répondez à ce qui est en orange pour continuer.')).toBeVisible();
  expect(server.profile).toBeNull();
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
    points: Object.keys(CONSENT_POINTS),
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
  await welcome(page);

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
  // La langue des textes se choisit sur la page de bienvenue : on ne la redemande pas ensuite.
  await expect(page.getByRole('radio', { name: 'Français' })).toBeChecked();
  await page.getByRole('radio', { name: 'Zarma' }).check();
  await expect(page.getByText(/Les textes en zarma arrivent bientôt/)).toBeVisible();
  await page.getByRole('radio', { name: 'Français' }).check();
  await page.getByRole('button', { name: 'Participer maintenant' }).click();
  await expect(page).toHaveURL('/');
  expect(server.registrations).toEqual([{ groupe: 'k7mpq2x' }]);

  // L'accord d'abord, comme pour tout le monde.
  await expect(page.getByRole('heading', { name: 'Votre accord' })).toBeVisible();
  // « Tout accepter » : la page suivante montre tout ce qu'on accepte, avant de donner son accord.
  await page.getByRole('button', { name: 'Tout accepter' }).click();
  for (const point of Object.values(CONSENT_POINTS)) {
    await expect(page.getByText(point)).toBeVisible();
  }
  expect(server.consent).toBeNull();
  await page.getByLabel('Votre nom').fill('Essai Groupe');
  await page.getByRole('button', { name: 'Je donne mon accord' }).click();
  await page.getByText('Un homme').click();
  await page.getByText('18 à 25 ans').click();
  await page.getByLabel('Région où vous avez grandi').selectOption({ index: 1 });
  await page.getByLabel('Votre langue maternelle').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: /^J.ai compris$/ }).click();

  // Première série. « Garder ma place » est là aussi pendant l'enregistrement, replié.
  await expect(page.getByText('Phrase de série 201.')).toBeVisible();
  await expect(page.getByText('1 / 2')).toBeVisible();
  const whatsapp = page.getByRole('link', { name: "Me l'envoyer sur WhatsApp" });
  await expect(whatsapp).toBeHidden();
  await page.getByText('Garder ma place').click();
  await expect(whatsapp).toBeVisible();
  await recordSentence(page);
  await expect(page.getByText('Bravo !')).toBeVisible();

  // La personne rouvre le lien de groupe au milieu de sa série : la page de bienvenue, ce qu'il lui
  // reste, et elle reprend, sans se réinscrire.
  await expect.poll(() => server.confirmed.length).toBe(1);
  await page.goto('/g/k7mpq2x');
  await expect(page.getByRole('heading', { name: 'Bienvenue sur Murya' })).toBeVisible();
  await expect(page.getByText("C'est la dernière phrase !")).toBeVisible();
  await welcome(page);
  await expect(page.getByText('Phrase de série 202.')).toBeVisible();
  await expect(page).toHaveURL('/');
  expect(server.registrations).toHaveLength(1);
  await recordSentence(page);

  // Fin de la série : l'avancée du groupe, l'invitation d'un proche (le lien du groupe, jamais son
  // lien personnel), son lien à elle, et la suite si elle veut.
  await expect(page.getByRole('heading', { name: 'Merci beaucoup !' })).toBeVisible();
  await expect(page.getByText('Vous avez enregistré 2 phrases.')).toBeVisible();
  await expect(page.getByText("Encore 18 phrases pour découvrir : Croix d'Agadez.")).toBeVisible();
  const origin = new URL(page.url()).origin;
  await expect(page.getByText('Votre groupe a enregistré 240 phrases sur 242.')).toBeVisible({
    timeout: 15_000,
  });
  const invitation = await page
    .getByRole('link', { name: 'Inviter sur WhatsApp' })
    .getAttribute('href');
  expect(decodeURIComponent(invitation!)).toContain(`${origin}/g/k7mpq2x`);
  expect(invitation).not.toContain(TOKEN);
  await page.getByText('Garder ma place').click();
  const href = await whatsapp.getAttribute('href');
  expect(decodeURIComponent(href!)).toContain(`${origin}/i/${TOKEN}`);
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
  await expect(
    page.getByText('Objectif atteint ! Votre groupe a enregistré 242 phrases.'),
  ).toBeVisible();
  expect(server.confirmed.map((c) => c.phrase_id)).toEqual([201, 202, 203, 204]);
});

test('parler librement : une question, une image, et une réponse plus longue', async ({ page }) => {
  const server = await fakeServer(page, { question: true });
  Object.assign(server, { consent: { consentement_id: 1 }, profile: {}, tutorial: true });
  await page.goto(`/i/${TOKEN}`);
  await welcome(page);

  await expect(page.getByRole('heading', { name: 'À vous de parler !' })).toBeVisible();
  await expect(page.getByText('Répondez en zarma, avec vos mots')).toBeVisible();
  const image = page.getByRole('img', { name: 'Image à décrire' });
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((e) => (e as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  await expect(page.getByRole('button', { name: 'Passer cette question' })).toBeVisible();

  await expect(page.getByText('Il vous reste 13 phrases')).toBeVisible();
  const longer = expect(page.getByText(/Parlez maintenant… [0-9] \/ 35 s/)).toBeVisible({
    timeout: 15_000,
  });
  await Promise.all([longer, recordSentence(page)]);
  await expect.poll(() => server.confirmed.map((c) => c.phrase_id)).toEqual([901]);

  // Puis les phrases, comme d'habitude.
  await expect(page.getByText('Phrase du lot numéro 1.')).toBeVisible();
  await expect(image).toHaveCount(0);
  await page.getByRole('button', { name: 'Touchez pour enregistrer' }).click();
  await expect(page.getByText(/Parlez maintenant… [0-9] \/ 20 s/)).toBeVisible();
});

test("nouvelle version de l'accord : on la relit tout de suite, et rien n'est perdu", async ({
  page,
}) => {
  const server = await fakeServer(page, { open: true });
  // Une voix qui a déjà tout rempli, et qui est en train d'enregistrer.
  Object.assign(server, { consent: { consentement_id: 1 }, profile: {}, tutorial: true });
  await page.goto(`/i/${TOKEN}`);
  await welcome(page);
  await expect(page.getByText('Phrase de série 201.')).toBeVisible();

  // L'accord change pendant la série : le serveur refuse l'audio, l'écran de l'accord s'ouvre.
  server.consentVersion = 2;
  await recordSentence(page);
  const changed = page.getByText('Le texte a changé depuis votre dernière visite.');
  await expect(changed).toBeVisible();
  await expect(page.getByLabel('Votre nom')).toHaveCount(0);
  expect(server.confirmed).toHaveLength(0);

  // Accord donné : l'audio gardé dans le téléphone part, et la série reprend où elle en était.
  await consent(page);
  await expect.poll(() => server.confirmed.map((c) => c.phrase_id)).toEqual([201]);
  await expect(page.getByText('Phrase de série 202.')).toBeVisible();
  await recordSentence(page);

  // Même chose si l'accord change alors que la série est finie : « Encore » le redemande.
  const more = page.getByRole('button', { name: 'Encore 2 phrases' });
  await expect(more).toBeEnabled({ timeout: 15_000 });
  server.consentVersion = 3;
  await more.click();
  await expect(changed).toBeVisible();
  await consent(page);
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
  await expect(page.getByRole('heading', { name: 'Votre accord' })).toBeVisible();
  expect(server.registrations).toEqual([{ groupe: 'ferme22' }, { langue: 'dje' }]);
});

test('au retour : toujours la page de bienvenue, « Continuer », même sans réseau', async ({
  page,
}) => {
  const server = await fakeServer(page);
  Object.assign(server, { consent: { consentement_id: 1 }, profile: {}, tutorial: true });
  server.reminder = true;
  await page.goto(`/i/${TOKEN}`);
  const title = page.getByRole('heading', { name: 'Bienvenue sur Murya' });
  await expect(title).toBeVisible();
  await expect(page.getByText('Il vous reste 12 phrases')).toBeVisible();
  await welcome(page);
  await recordSentence(page);
  await expect(page.getByText('Phrase du lot numéro 2.')).toBeVisible();
  await expect.poll(() => server.confirmed.length).toBe(1);

  // Elle revient plus tard, sans réseau : la même page, avec ce qu'il lui reste.
  await page.route('https://api.essai/**', (route) => route.abort('internetdisconnected'));
  await page.reload();
  await expect(title).toBeVisible();
  await expect(page.getByText('Il vous reste 11 phrases')).toBeVisible();
  await welcome(page);
  await expect(page.getByText('Phrase du lot numéro 2.')).toBeVisible();
});

test('classement : sa place, puis un surnom à la place de « Voix anonyme »', async ({ page }) => {
  const server = await fakeServer(page, { open: true });
  Object.assign(server, { consent: { consentement_id: 1 }, profile: {}, tutorial: true });
  await page.goto(`/i/${TOKEN}`);
  await welcome(page);
  for (const id of [201, 202]) {
    await expect(page.getByText(`Phrase de série ${id}.`)).toBeVisible();
    await recordSentence(page);
  }
  const board = page.getByRole('region', { name: 'Classement' });
  await expect(board.getByText(/^Vous êtes à la \d+(re|e) place/)).toBeVisible({ timeout: 15_000 });

  await board.getByRole('button', { name: 'Choisir mon surnom' }).click();
  const field = board.getByLabel('Votre surnom');
  const keep = board.getByRole('button', { name: 'Garder ce surnom' });
  await field.fill('Baobab');
  await keep.click();
  await expect(board.getByText('Une autre personne a déjà ce surnom.')).toBeVisible();
  await field.fill('Étoile du Sahel');
  await keep.click();
  await expect(board.getByRole('button', { name: 'Changer mon surnom' })).toBeVisible();
  await expect(board.getByText('Étoile du Sahel')).toBeVisible();
  expect(server.nickname).toBe('Étoile du Sahel');
});

test('phrase validée en bas de page : la suivante s’ouvre en haut', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 });
  const server = await fakeServer(page);
  Object.assign(server, { consent: { consentement_id: 1 }, profile: {}, tutorial: true });
  await page.goto(`/i/${TOKEN}`);
  await welcome(page);
  await recordSentence(page);
  await expect(page.getByText('Phrase du lot numéro 2.')).toBeInViewport();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(2);
});
