// Quelques images du film :  node apercu.cjs nom 1.2,3.4,…
const { ouvrir } = require('./outils.cjs');
const [, , nom, liste] = process.argv;
(async () => {
  const { page, fermer } = await ouvrir('film.html');
  // Brouillon rapide : QUALITE=8 node apercu.cjs …
  if (process.env.QUALITE)
    await page.evaluate((q) => (window.QUALITE = q), Number(process.env.QUALITE));
  if (nom === 'reperes') {
    console.log(JSON.stringify(await page.evaluate('({S:REPERES.S,T:REPERES.T,U:REPERES.U,FIN})')));
    return fermer();
  }
  const f = [];
  for (const t of liste.split(',').map(Number)) {
    await page.evaluate((x) => aller(x), t);
    const p = `apercu/${nom}-${t.toFixed(2)}.jpg`;
    await page.screenshot({ path: p, type: 'jpeg', quality: 90 });
    f.push(p);
  }
  await fermer();
  require('child_process').execFileSync(
    'python',
    ['planche.py', `apercu/${nom}.jpg`, process.argv[4] || '880', ...f],
    { cwd: __dirname },
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
