// Faux serveur des essais de bout en bout : il joue le rôle de l'API et de R2, et garde ce qu'il
// reçoit. Partagé par tous les fichiers d'essais.

import { expect, type Page, type Route } from '@playwright/test';

export const TOKEN = 'E2eJetonDessai_0123456789abcdefghijklmnopqr'; // 43 caractères
const LOT_SENTENCES = Array.from({ length: 12 }, (_, i) => ({
  id: 101 + i,
  code: `LOT${101 + i}`,
  texte: `Phrase du lot numéro ${i + 1}.`,
  version: 1,
}));

/** « Parler librement » : une question avec une image à décrire. */
const QUESTION = {
  id: 901,
  code: 'Q901',
  texte: 'Que voyez-vous sur cette image ? Racontez ce que font les gens.',
  version: 1,
  mode: 'libre',
  image: true,
  duree_max_s: 35,
};
const IMAGE = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="700">
  <rect width="1000" height="700" fill="#E3B27C"/><circle cx="500" cy="350" r="200" fill="#113D2F"/></svg>`;

/** Accès ouvert : séries de deux phrases en français, à dire dans sa langue (essai court). */
const SERIES = [
  [201, 202],
  [203, 204],
].map((ids) =>
  ids.map((id) => ({
    id,
    code: `S${id}`,
    texte: `Phrase de série ${id}.`,
    version: 1,
    mode: 'traduction_orale',
  })),
);

/** Les points du vrai accord zarma (supabase/seed/consentement_dje.sql) : leur longueur compte. */
export const CONSENT_POINTS = {
  enregistrement: "J'accepte d'enregistrer ma voix pour aider à créer des outils en zarma.",
  entrainement_ia:
    "J'accepte que mes enregistrements servent à entraîner des intelligences artificielles (des programmes qui apprennent à comprendre et parler le zarma).",
  usage_commercial:
    "J'accepte que mes enregistrements soient utilisés à des fins commerciales : Murya peut les vendre ou les licencier à des entreprises.",
  cession:
    "Je donne mes enregistrements à Murya. Murya en devient le propriétaire et peut les utiliser, les copier et les confier à d'autres, partout, sans limite de durée.",
  benevolat:
    'Je participe bénévolement : je comprends que je ne reçois aucune rémunération pour mes enregistrements.',
  retrait:
    "Je peux demander à tout moment que Murya arrête d'utiliser mes enregistrements et les efface. Je comprends que des copies déjà remises à un client avant ma demande peuvent ne pas pouvoir être rappelées.",
  donnees_personnelles:
    "Je comprends que mon nom et mon téléphone sont gardés à part, ne sont jamais vendus, et servent seulement à l'équipe pour me contacter.",
  majeur: "J'ai 18 ans ou plus.",
};

/** Les autres personnes du classement : surnom, phrases de la semaine, phrases en tout. */
const OTHERS: [string | null, number, number][] = [
  ['Gazelle du Nord', 214, 640],
  ['Baobab', 180, 402],
  [null, 96, 1250],
  ['Étoile de Dosso', 41, 41],
  ['La voix de Gaya', 20, 380],
  ['Petit frère', 3, 88],
  [null, 1, 12],
];

export interface Server {
  /** Surnom choisi pour le classement. */
  nickname: string | null;
  /** Séries de deux phrases (accès ouvert) au lieu du lot ; `current` : série en cours. */
  series: { current: number } | null;
  registrations: Record<string, unknown>[];
  /** Version de l'accord en vigueur : en changer oblige la voix à l'accepter de nouveau. */
  consentVersion: number;
  consent: Record<string, unknown> | null;
  profile: Record<string, unknown> | null;
  tutorial: boolean;
  /** Vrai : la personne revient après une pause, l'accord est rappelé. */
  reminder: boolean;
  deposits: string[];
  /** Fichiers WAV reçus, tels que l'appli les a envoyés. */
  files: Buffer[];
  confirmed: Record<string, unknown>[];
  authorizations: Set<string>;
}

export async function fakeServer(
  page: Page,
  options: { open?: boolean; question?: boolean } = {},
): Promise<Server> {
  const server: Server = {
    nickname: null,
    series: options.open ? { current: 1 } : null,
    registrations: [],
    consentVersion: 1,
    consent: null,
    profile: null,
    tutorial: false,
    reminder: false,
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

  await page.route('https://r2.essai/questions/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/svg+xml', body: IMAGE }),
  );
  await page.route('https://r2.essai/dje/**', async (route) => {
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
        // Les autres personnes du groupe ont déjà dit 238 phrases.
        ...(done
          ? {
              groupe: {
                code: 'k7mpq2x',
                ouvert: true,
                objectif: 242,
                phrases: 238 + recorded.size,
              },
            }
          : {}),
      };
    };

    // Classement, comme la fonction SQL `voice_ranking`.
    const board = (column: 1 | 2, others = OTHERS) => {
      const all = [...others.map((o) => ({ surnom: o[0], phrases: o[column], moi: false }))];
      if (recorded.size > 0) {
        all.push({ surnom: server.nickname, phrases: recorded.size, moi: true });
      }
      all.sort((a, b) => b.phrases - a.phrases || Number(b.moi) - Number(a.moi));
      const places = all.map((p) => ({
        ...p,
        rang: 1 + all.filter((x) => x.phrases > p.phrases).length,
      }));
      const me = places.find((p) => p.moi);
      const above = me && places.filter((p) => p.phrases > me.phrases).pop();
      return {
        participants: places.length,
        premiers: places.slice(0, 10),
        moi: me
          ? {
              rang: me.rang,
              phrases: me.phrases,
              manque: above ? above.phrases - me.phrases + 1 : null,
              devant: above?.surnom ?? null,
            }
          : null,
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
            points: Object.keys(CONSENT_POINTS),
            textes: {
              fr: { intro: 'Accord de test.', points: CONSENT_POINTS },
            },
            audios: {},
          },
          reglages: { verifications: null, duree_max_s: 20, pause_toutes: 50 },
          voix: server.consent && {
            numero: 'V042',
            statut: recorded.size > 0 ? 'active' : 'inscrite',
            consentement_a_jour: consentGiven,
            rappel_requis: server.reminder,
            fiche_remplie: server.profile !== null,
            tutoriel_vu: server.tutorial,
            principale: false,
          },
        });
      case '/voix/consentement':
        server.consent = body;
        return json(route, { ok: true });
      case '/voix/rappel':
        server.reminder = false;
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
          phrases: [...(options.question ? [QUESTION] : []), ...LOT_SENTENCES].map((s) => ({
            ...s,
            enregistree: recorded.has(s.id),
          })),
        });
      case '/voix/classement':
        return json(route, {
          surnom: server.nickname,
          masque: false,
          tableaux: {
            semaine: { tous: board(1), groupe: board(1, OTHERS.slice(4)) },
            total: { tous: board(2), groupe: board(2, OTHERS.slice(4)) },
          },
        });
      case '/voix/surnom':
        if (body?.surnom === 'Baobab') return json(route, { erreur: 'surnom_pris' }, 409);
        server.nickname = (body?.surnom as string) || null;
        return json(route, { ok: true });
      case '/voix/image/901':
        return json(route, { url: 'https://r2.essai/questions/901.svg' });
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
export async function recordSentence(page: Page) {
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

/** L'accord : tous les points d'un coup, le nom (la première fois), puis « Je donne mon accord ». */
export async function consent(page: Page, name?: string) {
  await page.getByRole('button', { name: 'Tout accepter' }).click();
  if (name) await page.getByLabel('Votre nom').fill(name);
  await page.getByRole('button', { name: 'Je donne mon accord' }).click();
}

/** Première arrivée par un lien personnel : la page de bienvenue, en français. */
export async function welcome(page: Page) {
  await expect(page.getByRole('heading', { name: 'Bienvenue sur Murya' })).toBeVisible();
  await page.getByRole('radio', { name: 'Français' }).check();
  await page.getByRole('button', { name: 'Continuer' }).click();
}
