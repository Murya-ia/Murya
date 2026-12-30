// Espace équipe : un mot s'ajoute au dictionnaire de partout, sans quitter la page. Les données
// sont celles de la démonstration : rien n'est envoyé.

import { expect, test, type Page } from '@playwright/test';

const card = (page: Page) => page.getByRole('group', { name: 'Ajouter un mot' });
const add = (page: Page) => page.getByRole('button', { name: 'Ajouter pour toute l’équipe' });
const button = (page: Page) => page.getByRole('button', { name: '+ Ajouter un mot' });

async function open(page: Page, path: string) {
  await page.addInitScript(() => localStorage.setItem('murya-equipe-langue', 'dje'));
  await page.goto(path);
}

/** Va jusqu'à un audio à transcrire. */
async function transcribe(page: Page) {
  const start = page.getByRole('button', { name: /^Transcrire/ });
  const number = page.locator('.entete-audio').first();
  await expect(number).toBeVisible();
  for (let i = 0; i < 4 && !(await start.isVisible()); i++) {
    const before = await number.innerText();
    await page.getByRole('button', { name: /^Passer/ }).click();
    await expect(number).not.toHaveText(before, { useInnerText: true });
  }
  await start.click();
}

test('Écoute : une fiche vide, même sans rien transcrire', async ({ page }) => {
  await open(page, '/ecoute?demo=bachir');
  const number = page.locator('.entete-audio').first();
  const before = await number.innerText();
  await button(page).click();
  await card(page).getByLabel('Le mot, bien écrit').fill('kwizino');
  await expect(card(page).getByRole('radio', { name: /^Mot français modifié/ })).toBeChecked();
  await expect(card(page).getByLabel('Le mot français d’origine')).toHaveValue('cuisine');

  // Les raccourcis de l'écoute (3 : rejeter, → : passer) se taisent pendant l'ajout.
  await card(page).getByRole('button', { name: 'Annuler' }).focus();
  await page.keyboard.press('3');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByLabel('Motif du rejet')).toHaveCount(0);
  await expect(number).toHaveText(before, { useInnerText: true });

  await card(page).getByRole('button', { name: 'cuisino' }).click();
  await add(page).click();
  await expect(page.getByRole('status')).toContainText('« cuisino » (mot français modifié)');
  await expect(card(page)).toHaveCount(0);
});

test('Transcription : l’écriture française en un geste, et tous les mots inconnus', async ({
  page,
}) => {
  await open(page, '/ecoute?demo=bachir');
  await transcribe(page);
  await expect(button(page)).toHaveCount(1);
  const text = page.locator('#texte-audio');
  await text.fill('ay go vwazino do nda barfoya nda matakan nda gorbata nda tumbuyo nda filgata');
  await page.getByRole('button', { name: 'Écrire « voisino » au lieu de « vwazino »' }).click();
  await expect(text).toHaveValue(/^ay go \[fr\]voisino\[\/fr\] do/);

  await page.getByRole('button', { name: 'Voir l’autre mot' }).click();
  await page.getByRole('button', { name: 'Ajouter « filgata » au dictionnaire' }).click();
  await add(page).click();
  await expect(page.getByRole('status')).toContainText('« filgata » est dans le dictionnaire');
  await expect(
    page.getByRole('button', { name: 'Ajouter « filgata » au dictionnaire' }),
  ).toHaveCount(0);
});

test('Textes validés et essai des règles : les mots s’ajoutent aussi', async ({ page }) => {
  await open(page, '/ecoute?demo=awa');
  await page.getByRole('tab', { name: 'Textes validés' }).click();
  await page.getByRole('button', { name: 'Ajouter « kwizino » au dictionnaire' }).click();
  await expect(card(page).getByLabel('Le mot français d’origine')).toHaveValue('cuisine');
  await add(page).click();
  await expect(page.getByText('« kwizino » (mot français modifié) est dans')).toBeVisible();
  await expect(page.getByText('✓ Réglée')).toBeVisible();

  await page.goto('/phrases?demo=awa');
  await page.getByLabel(/^Essayez/).fill('barfoya kaa');
  await page.getByRole('button', { name: /^Ajouter « barfoya »/i }).click();
  await add(page).click();
  await expect(page.getByText('« barfoya » est dans le dictionnaire')).toBeVisible();
});

test('Textes validés : une phrase sans mot inconnu quitte la liste', async ({ page }) => {
  await open(page, '/ecoute?demo=awa');
  await page.getByRole('tab', { name: 'Textes validés' }).click();
  const lines = page.locator('.liste-textes li');
  await expect(page.getByRole('button', { name: 'À régler · 2' })).toBeVisible();
  await expect(lines).toHaveCount(2);

  // Mot ajouté : la phrase est cochée, puis s'en va.
  await page.getByRole('button', { name: 'Ajouter « dey » au dictionnaire' }).click();
  await add(page).click();
  await expect(page.getByText('✓ Réglée')).toBeVisible();
  await expect(lines).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'À régler · 1' })).toBeVisible();

  // Texte corrigé : pareil. Puis plus rien à régler, et tous les textes restent là.
  await lines.getByRole('button', { name: 'Corriger' }).click();
  await lines.getByRole('textbox').fill('ay go fuwo ra');
  await lines.getByRole('button', { name: /^Enregistrer/ }).click();
  await expect(page.getByText('Tout est réglé.')).toBeVisible();
  await page.getByRole('button', { name: 'Voir tous les textes' }).click();
  await expect(lines).toHaveCount(4);
});

test('une page et l’audio suivant s’ouvrent en haut', async ({ page }) => {
  const down = async () => {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  };
  const top = () => expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await open(page, '/voix?demo=awa');
  await expect(page.getByRole('heading', { name: 'Voix', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Écouter/ }).first()).toBeVisible();
  await down();
  await page.getByRole('link', { name: 'Écoute', exact: true }).filter({ visible: true }).click();
  await expect(page.getByRole('heading', { name: 'Écoute', exact: true })).toBeVisible();
  await top();

  await transcribe(page);
  const number = page.locator('.entete-audio').first();
  const before = await number.innerText();
  await page.locator('#texte-audio').fill('ay go koy habu');
  await down();
  await page.getByRole('button', { name: /^Enregistrer/ }).click();
  await expect(number).not.toHaveText(before, { useInnerText: true });
  await top();
});
