import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/** Fichiers à garder en cache hors ligne en plus des fichiers JS/CSS du build. */
// index.html est ajoutée ici car Vite la produit après notre plugin : c'est elle qui permet
// d'ouvrir l'app sans réseau.
const EXTRA_PRECACHE = [
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icons/icon-192.png',
];

/**
 * Génère `sw.js` au moment du build, avec la liste exacte des fichiers à mettre en cache.
 * (Petit plugin maison plutôt qu'une bibliothèque : moins de dépendances à maintenir.)
 */
function serviceWorker(): Plugin {
  return {
    name: 'murya-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle)
        .filter((f) => !f.endsWith('.map'))
        .map((f) => `/${f}`);
      const precache = [...new Set([...files, ...EXTRA_PRECACHE])].sort();
      const version = createHash('sha256').update(precache.join('\n')).digest('hex').slice(0, 12);
      const source = readFileSync(new URL('./sw-template.js', import.meta.url), 'utf8')
        .replaceAll('__VERSION__', version)
        .replaceAll('__PRECACHE__', JSON.stringify(precache));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

/**
 * Script « classique » dans la page, au lieu d'un module : les navigateurs d'avant 2017 ignorent
 * les modules (page blanche). `defer` : il attend, comme un module, que la page soit lue.
 */
function classicScript(): Plugin {
  return {
    name: 'murya-script-classique',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html) => html.replace('<script type="module" crossorigin', '<script defer'),
    },
  };
}

export default defineConfig({
  plugins: [react(), classicScript(), serviceWorker()],
  // Un seul fichier .env.local à la racine du dépôt pour toutes les apps (modèle : .env.example).
  envDir: '../..',
  build: {
    // Vieux téléphones : la syntaxe de 2015, que lisent tous les navigateurs capables d'ouvrir un
    // micro (Chrome 53, Safari 11). `scripts/vieux-telephones.mjs` le vérifie après chaque build.
    target: 'es2015',
    cssTarget: ['chrome53', 'safari11'],
    // Un seul fichier classique (pas de « module », inconnu avant Chrome 61). Voir classicScript.
    rolldownOptions: { output: { format: 'iife', codeSplitting: false } },
    cssCodeSplit: false,
    // Pas de fichiers .map publiés : ils doubleraient le poids téléchargeable.
    sourcemap: false,
  },
  server: { port: 5173 },
});
