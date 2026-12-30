// L'app des voix sur toutes sortes de téléphones. On part du Chrome d'aujourd'hui et on lui retire
// ce que les autres n'ont pas (vieux moteur audio, mémoire pleine, micro muet…), puis on parcourt
// les écrans sur de petites et de grandes tailles. L'app est ici celle qui est construite pour la
// mise en ligne, pas celle du développement.

import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { fakeServer, recordSentence, TOKEN, welcome, type Server } from './faux-serveur';

/** Une voix qui a déjà tout rempli : elle arrive directement sur ses phrases. */
async function readyToRecord(page: Page): Promise<Server> {
  const server = await fakeServer(page);
  Object.assign(server, { consent: { consentement_id: 1 }, profile: {}, tutorial: true });
  return server;
}

async function openSentences(page: Page) {
  await page.goto(`/i/${TOKEN}`);
  await welcome(page);
  await expect(page.getByText('Phrase du lot numéro 1.')).toBeVisible();
}

/** Fréquence et durée (s) d'un WAV reçu. */
const wavInfo = (file: Buffer) => ({
  rate: file.readUInt32LE(24),
  seconds: (file.length - 44) / 2 / file.readUInt32LE(24),
});

/**
 * Secondes pendant lesquelles on entend le la (220 Hz) du micro simulé, à sa vraie hauteur : une
 * voix ralentie, accélérée ou hachée ne compterait pas.
 */
function secondsOfTone(file: Buffer): number {
  const rate = file.readUInt32LE(24);
  const size = rate / 10;
  const level = (start: number, hz: number) => {
    let re = 0;
    let im = 0;
    for (let i = 0; i < size; i++) {
      const v = file.readInt16LE(44 + (start + i) * 2) / 32_768;
      re += v * Math.cos((2 * Math.PI * hz * i) / rate);
      im += v * Math.sin((2 * Math.PI * hz * i) / rate);
    }
    return (2 * Math.hypot(re, im)) / size;
  };
  let heard = 0;
  for (let start = 0; start + size <= (file.length - 44) / 2; start += size) {
    if (level(start, 220) > 0.01 && level(start, 440) < 0.001) heard += 0.1;
  }
  return heard;
}

test('vieux téléphone : sans rien de récent, on enregistre et le son est bon', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    const Modern = window.AudioContext;
    // Safari d'avant 2021 : ancien nom, pas d'AudioWorklet, et `connect` ne renvoie rien.
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (this: AudioNode, ...args: never[]) {
      (connect as (...a: never[]) => void).apply(this, args);
    } as typeof connect;
    for (const name of [
      'AudioContext',
      'AudioWorkletNode',
      'AudioWorklet',
      'OfflineAudioContext',
      'AbortController',
      'queueMicrotask',
      'structuredClone',
      'reportError',
      'ResizeObserver',
      'IntersectionObserver',
    ]) {
      delete w[name];
    }
    w.webkitAudioContext = Modern;
    const remove = (target: object, ...names: string[]) => {
      for (const name of names) Reflect.deleteProperty(target, name);
    };
    remove(Promise.prototype, 'finally');
    remove(Promise, 'allSettled', 'any', 'withResolvers');
    remove(Object, 'entries', 'values', 'fromEntries', 'hasOwn', 'groupBy');
    remove(Array.prototype, 'at', 'flat', 'flatMap', 'findLast', 'toSorted', 'with');
    remove(String.prototype, 'at', 'replaceAll', 'matchAll', 'padStart', 'padEnd');
    remove(Crypto.prototype, 'randomUUID');
    remove(Element.prototype, 'append', 'prepend', 'replaceChildren', 'getAnimations');
    remove(
      Navigator.prototype,
      'clipboard',
      'storage',
      'wakeLock',
      'permissions',
      'userAgentData',
      'serviceWorker',
    );
  });
  const server = await readyToRecord(page);
  await openSentences(page);
  await recordSentence(page);
  await expect(page.getByText('Phrase du lot numéro 2.')).toBeVisible();
  await expect.poll(() => server.confirmed.length).toBe(1);

  expect(server.confirmed[0]!.micro).toMatchObject({ capture: 'script' });
  const file = server.files[0]!;
  expect(wavInfo(file).rate).toBe(16_000);
  expect(wavInfo(file).seconds).toBeGreaterThan(1.8);
  expect(secondsOfTone(file)).toBeGreaterThan(0.5);
  expect(errors).toEqual([]);
});

test('téléphone plein : « Valider » marche quand même, et la phrase part', async ({ page }) => {
  await page.addInitScript(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('Plus de place', 'QuotaExceededError');
    };
    Storage.prototype.setItem = () => {
      throw new DOMException('Plus de place', 'QuotaExceededError');
    };
  });
  const server = await readyToRecord(page);
  await openSentences(page);
  await recordSentence(page);
  await expect(page.getByText('Phrase du lot numéro 2.')).toBeVisible();
  await expect.poll(() => server.confirmed.map((c) => c.phrase_id)).toEqual([101]);
});

test('micro muet en son brut : on reprend tout seul avec les réglages du téléphone', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    const asked: unknown[] = [];
    Object.assign(window, { asked });
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      asked.push(constraints?.audio);
      if (constraints?.audio === true) return real(constraints);
      // Un micro ouvert qui ne donne que des zéros.
      return new AudioContext().createMediaStreamDestination().stream;
    };
  });
  const server = await readyToRecord(page);
  await openSentences(page);
  await recordSentence(page);
  await expect.poll(() => server.confirmed.length).toBe(1);
  expect(server.confirmed[0]!.micro).toMatchObject({ reglages_du_telephone: true });
  expect(secondsOfTone(server.files[0]!)).toBeGreaterThan(0.5);
  expect(await page.evaluate(() => (window as unknown as { asked: unknown[] }).asked.length)).toBe(
    2,
  );
});

test('micro pris par un appel : on le dit, et ça repart après', async ({ page }) => {
  await page.addInitScript(() => {
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    Object.assign(window, { inCall: true });
    navigator.mediaDevices.getUserMedia = async (constraints) =>
      (window as unknown as { inCall: boolean }).inCall
        ? new AudioContext().createMediaStreamDestination().stream
        : real(constraints);
  });
  const server = await readyToRecord(page);
  await openSentences(page);
  await page.getByRole('button', { name: 'Touchez pour enregistrer' }).click();
  await page.getByRole('button', { name: 'Parlez maintenant…' }).click({ timeout: 15_000 });
  await expect(page.getByText(/il ne donne aucun son/)).toBeVisible();

  await page.evaluate(() => Object.assign(window, { inCall: false }));
  await recordSentence(page);
  await expect.poll(() => server.confirmed.length).toBe(1);
});

test('appel reçu en pleine phrase : on le dit, et on peut recommencer', async ({ page }) => {
  const server = await readyToRecord(page);
  await openSentences(page);
  await page.getByRole('button', { name: 'Touchez pour enregistrer' }).click();
  await expect(page.getByText(/Parlez maintenant… [1-9] \//)).toBeVisible({ timeout: 15_000 });
  const setVisibility = (state: string) =>
    page.evaluate((value) => {
      Object.defineProperty(document, 'visibilityState', { value, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  await setVisibility('hidden');
  await setVisibility('visible');
  await expect(page.getByText(/a été interrompu/)).toBeVisible();
  await recordSentence(page);
  await expect(page.getByText(/a été interrompu/)).toBeHidden();
  await expect.poll(() => server.confirmed.map((c) => c.phrase_id)).toEqual([101]);
});

test('micro refusé : la marche à suivre du téléphone, et l’ouverture dans Chrome', async ({
  page,
}) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException('Refusé', 'NotAllowedError'));
    // Un autre navigateur que Chrome (dans Chrome, on ne propose pas d'ouvrir Chrome).
    Object.defineProperty(navigator, 'userAgentData', { value: { brands: [{ brand: 'Opera' }] } });
  });
  await readyToRecord(page);
  await openSentences(page);
  await page.getByRole('button', { name: 'Touchez pour enregistrer' }).click();
  await expect(page.getByText('Le micro est bloqué')).toBeVisible();
  await expect(page.getByText(/Paramètres du téléphone/)).toBeVisible();
  await expect(page.getByText(/Réglages de l'iPhone/)).toHaveCount(0);
  const href = await page.getByRole('link', { name: 'Ouvrir dans Chrome' }).getAttribute('href');
  expect(href).toContain(`/i/${TOKEN}#Intent;`);
  await checkScreen(page, '8-micro-refuse');
});

test('navigateur sans micro : on le dit dès l’ouverture', async ({ page }) => {
  await page.addInitScript(() => Reflect.deleteProperty(Navigator.prototype, 'mediaDevices'));
  await fakeServer(page, { open: true });
  await page.goto('/g/k7mpq2x');
  await expect(page.getByRole('heading', { name: 'Ouvrez Murya dans Chrome' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continuer ici quand même' })).toHaveCount(0);
  const href = await page.getByRole('link', { name: 'Ouvrir dans Chrome' }).getAttribute('href');
  expect(href).toContain('/g/k7mpq2x#Intent;');
});

test.describe('lien touché dans Facebook', () => {
  test.use({
    userAgent:
      'Mozilla/5.0 (Linux; Android 11; TECNO BF7) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/440.0.0.30.110;]',
  });

  test('on propose Chrome d’abord, sans obliger', async ({ page }) => {
    await fakeServer(page, { open: true });
    await page.goto('/g/k7mpq2x');
    await expect(page.getByText(/Vous êtes dans Facebook/)).toBeVisible();
    await page.getByRole('button', { name: 'Copier le lien' }).click();
    await expect(page.getByRole('button', { name: 'Lien copié' })).toBeVisible();
    await checkScreen(page, '9-facebook');
    await page.getByRole('button', { name: 'Continuer ici quand même' }).click();
    await expect(page.getByRole('button', { name: 'Participer maintenant' })).toBeVisible();
  });
});

// ------------------------------------------------------------------ sans réseau, ou presque

test.describe('une personne déjà venue', () => {
  test.use({ serviceWorkers: 'allow' });

  test('le site s’ouvre sans réseau, et sans attendre un réseau trop lent', async ({ page }) => {
    // Le site construit, servi comme chez Cloudflare : « /index.html » renvoie vers « / », et
    // toute adresse inconnue donne la page. `slow` : la page met une minute à venir. `partial` :
    // mise en ligne en cours, un symbole n'est pas encore arrivé (la page vient à sa place).
    const root = join('node_modules', '.cache', 'voix-essai');
    let slow = false;
    let partial = true;
    const server = createServer((request, response) => {
      const path = request.url!.split('?')[0]!;
      if (path === '/index.html') {
        response.writeHead(307, { Location: '/' }).end();
        return;
      }
      const missing = partial && path === '/favicon.svg';
      const file = extname(path) && !missing ? path : '/index.html';
      const type = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
      const send = () =>
        response
          .writeHead(200, {
            'Content-Type': type[extname(file) as keyof typeof type] ?? 'application/octet-stream',
            'Cache-Control': 'no-store', // seule la copie de l'app compte, pas celle du navigateur
          })
          .end(readFileSync(join(root, file)));
      if (slow && file === '/index.html') setTimeout(send, 60_000).unref();
      else send();
    });
    await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
    const home = `http://localhost:${(server.address() as AddressInfo).port}/`;
    const participate = page.getByRole('button', { name: 'Participer maintenant' });
    /** La page est là, avec sa mise en page (sans elle, les choix ne sont pas arrondis). */
    const expectHome = async () => {
      await expect(participate).toBeVisible({ timeout: 15_000 });
      await expect(participate).toHaveCSS('border-top-left-radius', '999px');
    };
    try {
      const kept = () =>
        page.evaluate(async () => {
          const registration = await navigator.serviceWorker.getRegistration();
          return registration?.installing ? 'en cours' : registration?.active ? 'oui' : 'non';
        });
      await page.goto(home);
      await expectHome();
      await page.waitForTimeout(1500);
      expect(await kept()).toBe('non');

      partial = false;
      await page.goto(home);
      await expect.poll(kept).toBe('oui');
      await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

      slow = true;
      await page.goto(`${home}g/k7mpq2x`, { waitUntil: 'commit' });
      await expectHome();

      await page.context().setOffline(true);
      await page.goto(home, { waitUntil: 'commit' });
      await expectHome();
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});

// ------------------------------------------------------------------ tailles d'écran

const SIZES = [
  { name: 'pliable fermé', width: 280, height: 653 },
  { name: 'petit Android', width: 320, height: 480 },
  { name: 'iPhone SE', width: 320, height: 568 },
  { name: 'Android courant', width: 360, height: 640 },
  { name: 'iPhone 15', width: 393, height: 852 },
  { name: 'grand téléphone', width: 430, height: 932 },
  { name: 'téléphone couché', width: 640, height: 320 },
  { name: 'tablette', width: 768, height: 1024 },
];

/** Ce qui déborde de l'écran, ou qui se touche, sur l'écran affiché. */
async function layoutProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > width) problems.push('la page défile de côté');
    const label = (e: Element) => `<${e.tagName.toLowerCase()}> ${e.textContent!.slice(0, 40)}`;
    const visible = [...document.querySelectorAll<HTMLElement>('main *')].filter(
      (e) =>
        e.getClientRects().length > 0 &&
        !(e instanceof SVGElement) &&
        // Le contenu d'un volet replié (« Garder ma place ») ne se voit pas : il n'a pas sa taille.
        !e.closest('details:not([open]) > :not(summary)'),
    );
    for (const element of visible) {
      const box = element.getBoundingClientRect();
      if (box.left < -1 || box.right > width + 1) problems.push(`${label(element)} : hors écran`);
      const holdsText = element.matches('button, a, p, h1, h2, li, label, summary');
      if (holdsText && element.scrollWidth > element.clientWidth + 1 && element.clientWidth > 0) {
        problems.push(`${label(element)} : texte coupé`);
      }
    }
    const buttons = visible.filter((e) => e.matches('button, a.bouton'));
    for (const button of buttons) {
      if (button.getBoundingClientRect().height < 44)
        problems.push(`${label(button)} : trop petit`);
    }
    // « Tout accepter » est fixé en bas : la page défile dessous, et ne finit jamais cachée par lui.
    const fixed = document.querySelector('.barre-fixe');
    if (fixed) {
      window.scrollTo(0, document.documentElement.scrollHeight);
      const last = visible.filter((e) => !fixed.contains(e) && !e.contains(fixed));
      const bottom = Math.max(...last.map((e) => e.getBoundingClientRect().bottom));
      if (bottom > fixed.querySelector('button')!.getBoundingClientRect().top) {
        problems.push('la fin de la page est cachée par le bouton fixe');
      }
      window.scrollTo(0, 0);
    }
    for (const [i, a] of buttons.entries()) {
      for (const b of buttons.slice(i + 1)) {
        if (fixed && fixed.contains(a) !== fixed.contains(b)) continue;
        const [p, q] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
        const apart =
          p.right + 4 <= q.left ||
          q.right + 4 <= p.left ||
          p.bottom + 4 <= q.top ||
          q.bottom + 4 <= p.top;
        if (!apart) problems.push(`${label(a)} touche ${label(b)}`);
      }
    }
    return problems;
  });
}

/** Un message, une carte arrivent en glissant : on ne mesure qu'une fois tout à sa place. */
async function settled(page: Page) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ).then(() => undefined),
  );
}

/** Contrôle l'écran affiché sur toutes les tailles, puis avec le texte agrandi de moitié. */
async function checkScreen(page: Page, screen: string) {
  await settled(page);
  // Chaque téléphone a sa police : on contrôle celle de la machine, puis une police très large
  // (Verdana sur Windows, DejaVu sur Linux).
  for (const police of ['', 'Verdana, "DejaVu Sans", sans-serif']) {
    const suite = police && ', police large';
    await page.evaluate((f) => document.documentElement.style.setProperty('--police', f), police);
    for (const { name, width, height } of SIZES) {
      await page.setViewportSize({ width, height });
      expect.soft(await layoutProblems(page), `${screen}, ${name}${suite}`).toEqual([]);
    }
    await page.setViewportSize({ width: 360, height: 640 });
    const taille = police ? '29px' : '27px';
    await page.evaluate((t) => (document.documentElement.style.fontSize = t), taille);
    expect.soft(await layoutProblems(page), `${screen}, gros texte${suite}`).toEqual([]);
    await page.evaluate(() => (document.documentElement.style.fontSize = ''));
  }
  await page.evaluate(() => document.documentElement.style.removeProperty('--police'));
  // Navigateur d'avant 2020 : pas de « gap », les marges de secours prennent le relais.
  await page.evaluate(() => {
    document.documentElement.classList.add('sans-gap');
    for (const e of document.querySelectorAll<HTMLElement>('main, main *')) {
      if (getComputedStyle(e).display.includes('flex')) e.style.gap = '0';
    }
  });
  expect.soft(await layoutProblems(page), `${screen}, vieux navigateur`).toEqual([]);
  const dir = process.env.E2E_CAPTURES;
  if (dir) await page.screenshot({ path: `${dir}/${screen}-vieux.png`, fullPage: true });
  await page.evaluate(() => {
    document.documentElement.classList.remove('sans-gap');
    for (const e of document.querySelectorAll<HTMLElement>('main, main *')) e.style.gap = '';
  });
  if (dir) {
    await page.setViewportSize({ width: 320, height: 480 });
    await page.screenshot({ path: `${dir}/${screen}-320.png`, fullPage: true });
  }
}

/** La photo de la bienvenue arrive en fondu, un peu agrandie : on attend qu'elle soit posée. */
async function photoReady(page: Page) {
  await expect(page.locator('.photo img')).toHaveCSS('transform', 'none');
  await expect(page.locator('.photo img')).toHaveCSS('opacity', '1');
}

test('tous les écrans tiennent sur tous les téléphones', async ({ page }) => {
  await fakeServer(page, { open: true });
  await page.goto('/g/k7mpq2x');
  await expect(page.getByRole('button', { name: 'Participer maintenant' })).toBeVisible();
  await photoReady(page);
  await checkScreen(page, '1-accueil');
  await page.getByRole('button', { name: 'Participer maintenant' }).click();
  await expect(page.getByRole('heading', { name: 'Votre accord' })).toBeVisible();
  await checkScreen(page, '3-accord');
  // Le point le plus long.
  for (let i = 1; i < 6; i++) {
    await page.getByRole('button', { name: "J'accepte" }).click();
    await expect(page.getByText(`${i + 1} / 8`)).toBeVisible();
  }
  await expect(page.locator('.carte-accord')).toHaveCSS('transform', 'none');
  await checkScreen(page, '3-accord-long');
  await page.getByRole('button', { name: 'Tout accepter' }).click();
  await checkScreen(page, '3-accord-fin');
  await page.getByLabel('Votre nom').fill('Essai Tailles');
  await page.getByRole('button', { name: 'Je donne mon accord' }).click();

  await expect(page.getByRole('heading', { name: 'Quelques questions' })).toBeVisible();
  await checkScreen(page, '4-fiche');
  await page.getByText('Une femme').click();
  await page.getByText('41 à 60 ans').click();
  await page.getByLabel('Région où vous avez grandi').selectOption({ index: 1 });
  await page.getByLabel('Votre langue maternelle').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Continuer' }).click();

  await expect(page.getByRole('heading', { name: 'Comment bien enregistrer' })).toBeVisible();
  await checkScreen(page, '5-conseils');
  await page.getByRole('button', { name: /^J.ai compris$/ }).click();

  await expect(page.getByText('Phrase de série 201.')).toBeVisible();
  await page.getByText('Garder ma place').click();
  await checkScreen(page, '6-phrase');
  await page.getByRole('button', { name: 'Touchez pour enregistrer' }).click();
  await page.getByText(/Parlez maintenant… [2-9] \//).waitFor({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Parlez maintenant…' }).click();
  await expect(page.getByRole('button', { name: 'Réécouter' })).toBeVisible();
  await checkScreen(page, '7-resultat');

  // Le micro simulé donne tantôt une bonne prise, tantôt « attendez une seconde » : les deux écrans
  // n'ont pas les mêmes boutons, on contrôle aussi celui de la bonne prise.
  const validate = page.getByRole('button', { name: 'Valider', exact: true });
  for (let i = 0; i < 8 && !(await validate.isVisible()); i++) {
    await page.getByRole('button', { name: 'Recommencer' }).click();
    await page.getByText(/Parlez maintenant… [1-9]/).waitFor({ timeout: 15_000 });
    await page.waitForTimeout(700 + i * 170);
    await page.getByRole('button', { name: 'Parlez maintenant…' }).click();
    await expect(page.getByRole('button', { name: 'Réécouter' })).toBeVisible();
  }
  await expect(validate).toBeVisible();
  await checkScreen(page, '7-bonne-prise');
});

test('la question libre et l’écran de fin tiennent aussi sur tous les téléphones', async ({
  page,
}) => {
  const ready = { consent: { consentement_id: 1 }, profile: {}, tutorial: true };
  Object.assign(await fakeServer(page, { question: true }), ready);
  await page.goto(`/i/${TOKEN}`);
  await welcome(page);
  await expect(page.getByRole('img', { name: 'Image à décrire' })).toBeVisible();
  await checkScreen(page, '8-question');

  await page.unrouteAll();
  const finished = await fakeServer(page, { open: true });
  Object.assign(finished, ready, { confirmed: [{ phrase_id: 201 }, { phrase_id: 202 }] });
  await page.reload();
  await expect(page.getByText('Il vous reste')).toHaveCount(0);
  await photoReady(page);
  await checkScreen(page, '2-retour');
  await welcome(page);
  await expect(page.getByRole('link', { name: 'Inviter sur WhatsApp' })).toBeVisible();
  await page.getByRole('button', { name: 'Choisir mon surnom' }).click();
  await checkScreen(page, '9-fin');
});
