// Essais de bout en bout (spec §9) : le parcours complet d'une voix, dans un vrai navigateur,
// avec un micro simulé (un fichier WAV : silence, « voix », silence). L'API est remplacée par
// un faux serveur dans l'essai : on vérifie l'appli, ses écrans et ses envois. L'espace équipe est
// essayé avec ses données de démonstration (`?demo=`).
//
//   npx playwright install chromium   (une seule fois)
//   npm run e2e                       (E2E_PORT=… si le port 5173 sert déjà une autre copie)

import { defineConfig, devices } from '@playwright/test';
import { microphone } from './e2e/faux-micro';

const PORT = Number(process.env.E2E_PORT ?? 5173);
/** L'app construite, telle que les téléphones la reçoivent (le serveur de développement ne sert que
 * du code récent). Dossier à part : jamais confondue avec ce qu'on met en ligne. */
const BUILT_PORT = PORT + 1000;
const TEAM_PORT = PORT + 2000;
const BUILT = '--outDir ../../node_modules/.cache/voix-essai';

export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    ...devices['Pixel 7'],
    permissions: ['microphone'],
    // En local : le Chrome de l'ordinateur. Dans la CI : le Chromium installé par Playwright.
    channel: process.env.CI ? undefined : 'chrome',
    launchOptions: {
      // 0,8 s de silence, 1,4 s de « voix », 0,8 s de silence, en boucle.
      args: microphone({ before: 0.8, voice: 1.4, after: 0.8 }),
    },
  },
  projects: [
    { name: 'parcours', testMatch: ['parcours-voix.spec.ts', 'blancs.spec.ts'] },
    {
      name: 'telephones',
      testMatch: 'telephones.spec.ts',
      // Le service worker cacherait les requêtes au faux serveur.
      use: { baseURL: `http://localhost:${BUILT_PORT}`, serviceWorkers: 'block' },
    },
    {
      name: 'equipe',
      testMatch: 'equipe.spec.ts',
      use: { baseURL: `http://localhost:${TEAM_PORT}` },
    },
  ],
  webServer: [
    {
      command: `npm run dev -w @murya/voix -- --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: true,
      timeout: 120_000,
      env: { VITE_API_URL: 'https://api.essai' },
    },
    {
      command: `npm run build -w @murya/voix -- ${BUILT} --emptyOutDir && npm run preview -w @murya/voix -- ${BUILT} --port ${BUILT_PORT} --strictPort`,
      url: `http://localhost:${BUILT_PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { VITE_API_URL: 'https://api.essai' },
    },
    {
      command: `npm run dev -w @murya/equipe -- --port ${TEAM_PORT} --strictPort`,
      url: `http://localhost:${TEAM_PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
