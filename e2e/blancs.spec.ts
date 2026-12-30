// Une personne qui attend avant et après sa phrase : l'équipe ne reçoit qu'une seconde de blanc de
// chaque côté, et le choc du doigt sur le bouton ne fait pas refuser la phrase.

import { expect, test } from '@playwright/test';
import { microphone } from './faux-micro';
import { fakeServer, TOKEN, welcome } from './faux-serveur';

test.use({
  launchOptions: { args: microphone({ before: 4, voice: 1.4, after: 6, taps: [0.3, 7.2] }) },
});

test('quatre secondes de blanc avant, trois après : il en reste une de chaque côté', async ({
  page,
}) => {
  const server = await fakeServer(page);
  Object.assign(server, { consent: { consentement_id: 1 }, profile: {}, tutorial: true });
  await page.goto(`/i/${TOKEN}`);
  await welcome(page);

  await page.getByRole('button', { name: 'Touchez pour enregistrer' }).click();
  await expect(page.getByText(/Parlez maintenant… 8 \//)).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Parlez maintenant…' }).click();
  await page.getByRole('button', { name: 'Valider', exact: true }).click();

  await expect.poll(() => server.files.length).toBe(1);
  const seconds = (server.files[0]!.length - 44) / 2 / 16_000;
  expect(seconds).toBeGreaterThan(3.3);
  expect(seconds).toBeLessThan(3.5);
});
