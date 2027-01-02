// Petit serveur de fichiers local + ouverture de Chrome avec la carte graphique.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { chromium } = createRequire(path.join(__dirname, '../../../package.json'))(
  '@playwright/test',
);
const PROJET = path.join(__dirname, '../../..');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
};

function servir() {
  return new Promise((ok) => {
    const s = http.createServer((q, r) => {
      // « projet/… » : fichiers du projet Murya (logo, police). Le reste : ce dossier.
      const chemin = decodeURIComponent(new URL(q.url, 'http://x').pathname);
      const base = chemin.startsWith('/projet/') ? PROJET : __dirname;
      const f = path.normalize(path.join(base, chemin.replace(/^\/projet\//, '/')));
      if (!f.startsWith(base) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
        r.writeHead(404);
        return r.end();
      }
      r.writeHead(200, {
        'Content-Type': TYPES[path.extname(f)] ?? 'application/octet-stream',
        'Cache-Control': 'max-age=600',
      });
      fs.createReadStream(f).pipe(r);
    });
    s.listen(0, '127.0.0.1', () =>
      ok({ url: `http://127.0.0.1:${s.address().port}/`, fermer: () => s.close() }),
    );
  });
}
async function ouvrir(fichier, taille = { width: 1080, height: 1920 }) {
  const srv = await servir();
  const nav = await chromium.launch({
    channel: 'chrome',
    args: [
      '--use-angle=d3d11',
      '--enable-gpu',
      '--ignore-gpu-blocklist',
      '--force_high_performance_gpu',
      '--force-color-profile=srgb',
      '--disable-lcd-text',
      '--font-render-hinting=none',
      ...(process.env.DRAPEAUX ?? '--disable-gpu-vsync --disable-frame-rate-limit')
        .split(' ')
        .filter(Boolean),
    ],
  });
  const page = await nav.newPage({ viewport: taille, deviceScaleFactor: 1 });
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type())) console.log('  [page]', m.text().slice(0, 300));
  });
  page.on('pageerror', (e) => console.log('  [erreur]', String(e).slice(0, 400)));
  await page.goto(srv.url + fichier);
  await page.waitForFunction('window.pret===true', null, { timeout: 45000 });
  return {
    page,
    fermer: async () => {
      await nav.close();
      srv.fermer();
    },
  };
}
module.exports = { servir, ouvrir };
