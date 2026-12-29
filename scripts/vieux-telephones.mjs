// Vérifie que l'app des voix reste lisible par les vieux navigateurs (après `npm run build`).
// Une seule virgule de syntaxe trop récente, et ces téléphones affichent une page blanche : on ne
// le verrait jamais sur les nôtres.
//
//   - la page charge un script classique, pas un module (inconnu avant Chrome 61) ;
//   - aucun fichier JavaScript n'utilise une syntaxe plus récente que 2015. Méthode : on demande à
//     esbuild de convertir le fichier pour 2015 ; s'il doit changer quelque chose, c'est trop récent.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { transform } from 'esbuild';

const dist = join(import.meta.dirname, '..', 'apps', 'voix', 'dist');
const problems = [];

const html = readFileSync(join(dist, 'index.html'), 'utf8');
if (/type="module"|modulepreload/.test(html)) problems.push('index.html charge un module');

const scripts = readdirSync(join(dist, 'assets')).filter((f) => f.endsWith('.js'));
for (const name of ['../sw.js', ...scripts]) {
  const code = readFileSync(join(dist, 'assets', name), 'utf8');
  const [asIs, for2015] = await Promise.all(
    ['esnext', 'es2015'].map((target) => transform(code, { target, legalComments: 'none' })),
  );
  if (asIs.code === for2015.code) {
    console.log(`  ok  ${name}`);
    continue;
  }
  const kept = new Set(for2015.code.split('\n'));
  const changed = asIs.code.split('\n').filter((line) => !kept.has(line));
  const example =
    changed.find((line) => /\?\.|\?\?|\*\*|async |\.\.\./.test(line)) ?? changed[0] ?? '';
  problems.push(`${name} : syntaxe trop récente, par exemple « ${example.trim().slice(0, 120)} »`);
}

if (problems.length > 0) {
  for (const problem of problems) console.error(`✗ ${problem}`);
  process.exit(1);
}
console.log('Lisible par les vieux navigateurs (Chrome 53, Safari 11).');
