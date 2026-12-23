// Passe toutes les images en brouillon, sans les filmer, pour trouver les erreurs :  node verifier.cjs 0 60
const { ouvrir } = require('./outils.cjs');
const [, , de, a] = process.argv.map(Number);
(async () => {
  const { page, fermer } = await ouvrir('film.html');
  const r = await page.evaluate(
    ([de, a]) => {
      window.QUALITE = 1;
      const e = [];
      for (let i = Math.round(de * 30); i < Math.round(a * 30); i++) {
        try {
          window.aller(i / 30);
        } catch (x) {
          e.push([i / 30, String(x).slice(0, 160), String(x.stack).split('\n')[1]]);
        }
      }
      return e;
    },
    [de, a],
  );
  console.log(
    de,
    '→',
    a,
    r.length ? JSON.stringify(r.slice(0, 12), null, 1) + ` (${r.length})` : 'aucune erreur',
  );
  await fermer();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
