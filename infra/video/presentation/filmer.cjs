// Tourne le film image par image, en plusieurs fenêtres à la fois.
//   node filmer.cjs [--de 0] [--a 58.8] [--ips 30] [--fenetres 3] [--sortie parties]
const { ouvrir } = require('./outils.cjs');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const opt = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i > 0 ? process.argv[i + 1] : d;
};
const IPS = Number(opt('ips', 30));
const N = Number(opt('fenetres', 3));
const DOSSIER = path.join(__dirname, opt('sortie', 'parties'));
fs.mkdirSync(DOSSIER, { recursive: true });

async function partie(k, de, a) {
  const { page, fermer } = await ouvrir('film.html');
  const cdp = await page.context().newCDPSession(page);
  const f = path.join(DOSSIER, `p${k}.mkv`);
  const ff = spawn(
    'ffmpeg',
    [
      '-v',
      'error',
      '-y',
      '-f',
      'image2pipe',
      '-framerate',
      String(IPS),
      '-c:v',
      'mjpeg',
      '-i',
      '-',
      '-c',
      'copy',
      f,
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
  for (let i = de; i < a; i++) {
    await page.evaluate((t) => window.aller(t), i / IPS);
    const { data } = await cdp.send('Page.captureScreenshot', {
      format: 'jpeg',
      quality: 97,
      optimizeForSpeed: true,
    });
    if (!ff.stdin.write(Buffer.from(data, 'base64')))
      await new Promise((ok) => ff.stdin.once('drain', ok));
  }
  ff.stdin.end();
  await new Promise((ok) => ff.on('close', ok));
  await fermer();
  return f;
}

(async () => {
  const t0 = Date.now();
  const cal = JSON.parse(fs.readFileSync(path.join(__dirname, 'calage.json')));
  const de = Math.round(Number(opt('de', 0)) * IPS);
  const a = Math.round(Number(opt('a', cal.fin)) * IPS);
  const bornes = Array.from({ length: N + 1 }, (_, k) => de + Math.round(((a - de) * k) / N));
  const fs2 = await Promise.all(
    Array.from({ length: N }, (_, k) => partie(k, bornes[k], bornes[k + 1])),
  );
  fs.writeFileSync(
    path.join(DOSSIER, 'liste.txt'),
    fs2.map((f) => `file '${f.replaceAll('\\', '/')}'`).join('\n'),
  );
  const s = (Date.now() - t0) / 1000;
  console.log(
    `${a - de} images en ${s.toFixed(0)} s (${((a - de) / s).toFixed(1)} images par seconde)`,
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
