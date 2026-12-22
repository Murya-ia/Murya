// Vrais écrans de Murya, avec des données d'exemple.   node capturer.cjs tel|pc|equipe
const { createRequire } = require('node:module');
const path = require('node:path');
const fs = require('node:fs');
const ROOT = path.join(__dirname, '../../..');
const { chromium } = createRequire(ROOT + '/package.json')('@playwright/test');
const OUT = path.join(__dirname, 'captures');
fs.mkdirSync(OUT, { recursive: true });
// Son d'exemple de la page « Écoute » : un extrait de la voix off, en 16 kHz.
require('node:child_process').execFileSync('ffmpeg', [
  '-v',
  'error',
  '-y',
  '-ss',
  '13.4',
  '-t',
  '3.2',
  '-i',
  path.join(__dirname, 'voix/tony.mp3'),
  '-ar',
  '16000',
  '-ac',
  '1',
  path.join(__dirname, `ecoute-${process.argv[2]}.wav`),
]);
const nom = process.argv[2];
const TOKEN = 'E2eJetonDessai_0123456789abcdefghijklmnopqr';

// Texte réel des points de l'accord, lu dans le fichier du projet.
const seed = fs.readFileSync(ROOT + '/supabase/seed/consentement_dje.sql', 'utf8');
const bloc = seed.slice(seed.indexOf("'points', jsonb_build_object("));
function texte(cle) {
  let i = bloc.indexOf(`'${cle}',`) + cle.length + 3;
  let out = '';
  for (;;) {
    while (/[\s|]/.test(bloc[i])) i++;
    if (bloc[i] !== "'") break;
    i++;
    for (;;) {
      if (bloc[i] === "'" && bloc[i + 1] === "'") {
        out += "'";
        i += 2;
      } else if (bloc[i] === "'") {
        i++;
        break;
      } else out += bloc[i++];
    }
  }
  return out;
}
// Le point « paiement » va être remplacé (participation bénévole) : on ne le montre pas.
const POINTS = [
  'enregistrement',
  'entrainement_ia',
  'usage_commercial',
  'cession',
  'retrait',
  'majeur',
];
const points = Object.fromEntries(POINTS.map((p) => [p, texte(p)]));
const PHRASES = [
  'Ma grand-mère raconte des histoires le soir.',
  'On sème le mil dès les premières pluies.',
  'Où se trouve le dispensaire le plus proche ?',
  'Combien coûte tout cela ensemble ?',
  'La première pluie est enfin tombée.',
];
const lot = Array.from({ length: 100 }, (_, i) => ({
  id: i + 1,
  code: 'P' + i,
  texte: PHRASES[i % PHRASES.length],
  version: 1,
  mode: 'traduction_orale',
}));

async function mock(page, { voix = true, faites = 0 } = {}) {
  await page.route(
    (u) => /^\/(voix|inscription)(\/|$)/.test(u.pathname) && u.port !== '5173',
    (route) => {
      const p = new URL(route.request().url()).pathname;
      const h = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Methods': '*',
      };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h });
      const j = (b) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: h,
          body: JSON.stringify(b),
        });
      if (p === '/voix/session')
        return j({
          langue: 'dje',
          consentement: {
            id: 1,
            version: 1,
            points: POINTS,
            textes: { fr: { intro: '', points } },
            audios: {},
          },
          reglages: { verifications: null, duree_max_s: 20, pause_toutes: 50 },
          voix: voix
            ? {
                numero: 'V042',
                statut: 'active',
                consentement_a_jour: true,
                rappel_requis: false,
                fiche_remplie: true,
                tutoriel_vu: true,
                message_test: null,
                principale: false,
              }
            : null,
        });
      if (p === '/voix/phrases')
        return j({
          etape: 'lot',
          a_refaire: [],
          phrases: lot.map((s, i) => ({ ...s, enregistree: i < faites })),
        });
      if (p === '/voix/envoi/preparer') return j({ deja_recu: true, cle: 'x', prise: 1 });
      return j({ ok: true, statut_voix: 'active' });
    },
  );
}

const inter = fs
  .readFileSync(
    path.join(
      __dirname,
      'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
    ),
  )
  .toString('base64');
// Sur iPhone, l'appli prend la police du téléphone (San Francisco) ; Inter en est très proche.
const POLICE =
  nom === 'tel'
    ? `@font-face{font-family:InterV;src:url(data:font/woff2;base64,${inter}) format('woff2');font-weight:100 900}
       :root{--police:InterV,sans-serif!important}`
    : '';
// Micro simulé : 1 s de silence, 1,4 s de « voix », puis silence.
const MICRO = () => {
  localStorage.setItem('murya-langue', 'fr');
  navigator.mediaDevices.getUserMedia = async () => {
    const c = new AudioContext();
    await c.resume();
    const d = c.createMediaStreamDestination();
    const g = c.createGain();
    g.gain.value = 0.0002;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = 150;
    o.connect(g).connect(d);
    o.start();
    // Une « phrase » de 1,4 s, une seconde après l'appel.
    window.parler = () => {
      const t = c.currentTime;
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(0.0002, t + 1.05);
      for (let k = 0; k < 7; k++) {
        g.gain.linearRampToValueAtTime(0.22, t + 1.15 + k * 0.2);
        g.gain.linearRampToValueAtTime(0.08, t + 1.25 + k * 0.2);
      }
      g.gain.linearRampToValueAtTime(0.0002, t + 2.6);
    };
    window.parler();
    return d.stream;
  };
};

(async () => {
  const browser = await chromium.launch({
    channel: 'chrome',
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });

  if (nom === 'equipe') {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 2,
      locale: 'fr-FR',
      timezoneId: 'Africa/Niamey',
    });
    ctx.setDefaultTimeout(9000);
    const p = await ctx.newPage();
    await p.route('**/src/demo/fixtures.ts*', async (r) => {
      const x = await r.fetch();
      let b = await x.text();
      b = b
        .replace(
          'texte: sentence.text,',
          'texte: "Ma grand-mère raconte des histoires le soir.", mode: "traduction_orale",',
        )
        .replace('traduction: sentence.translation_fr,', 'traduction: null,');
      await r.fulfill({ response: x, body: b });
    });
    await p.route('**/src/demo/audio.ts*', (r) =>
      r.fulfill({
        contentType: 'text/javascript',
        body: "export function demoAudioUrl(){return '/ecoute.wav'}",
      }),
    );
    await p.route('**/ecoute.wav', (r) =>
      r.fulfill({ contentType: 'audio/wav', path: path.join(__dirname, 'ecoute-equipe.wav') }),
    );
    await p.goto('http://localhost:5174/?demo');
    await p.waitForTimeout(1800);
    await p.evaluate(() => {
      history.pushState({}, '', '/ecoute');
      dispatchEvent(new PopStateEvent('popstate'));
    });
    await p.locator('.texte-attendu').waitFor();
    await p.waitForTimeout(1500);
    const z = {};
    for (const [k, s] of [
      ['carte', '.verification'],
      ['lecteur', '.lecteur'],
      ['jouer', '.lecteur button'],
    ])
      z[k] = await p
        .locator(s)
        .first()
        .boundingBox()
        .catch(() => null);
    z.enfants = await p
      .locator('.lecteur')
      .first()
      .evaluate((e) =>
        [...e.querySelectorAll('*')].map((x) => {
          const r = x.getBoundingClientRect();
          return [
            x.tagName,
            x.className?.baseVal ?? x.className,
            Math.round(r.x),
            Math.round(r.y),
            Math.round(r.width),
            Math.round(r.height),
          ];
        }),
      );
    await p.screenshot({ path: path.join(OUT, 'equipe-ecoute.png') });
    fs.writeFileSync(path.join(OUT, 'zones-equipe.json'), JSON.stringify(z, null, 1));
    console.log('equipe', JSON.stringify(z).slice(0, 700));
    return browser.close();
  }

  const fmt = {
    tel: {
      viewport: { width: 440, height: 897 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
    },
    pc: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 },
  }[nom];
  const ctx = await browser.newContext({ ...fmt, permissions: ['microphone'], locale: 'fr-FR' });
  ctx.setDefaultTimeout(9000);
  const zones = {};
  const ouvrir = async (url, o) => {
    const p = await ctx.newPage();
    if (o) await mock(p, o);
    await p.addInitScript(MICRO);
    await p.goto('http://localhost:5173' + url);
    if (POLICE) await p.addStyleTag({ content: POLICE });
    return p;
  };
  const shot = async (p, f) => {
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(250);
    await p.screenshot({ path: path.join(OUT, `${nom}-${f}.png`) });
  };
  const zone = async (p, k, s) => {
    zones[k] = await p.locator(s).first().boundingBox();
  };

  // Accueil d'abord : après, un jeton d'essai reste en mémoire et l'accueil ne s'affiche plus.
  {
    const p = await ouvrir('/', null);
    await p.getByText('Participer maintenant').waitFor();
    await shot(p, 'accueil');
    await zone(p, 'participer', 'main button');
    await p.close();
  }
  const accord = async () => {
    const p = await ouvrir('/i/' + TOKEN, { voix: false });
    await p.getByRole('heading', { name: 'Votre accord' }).waitFor();
    await shot(p, 'accord0');
    const b = await p.getByRole('checkbox').all();
    zones.cases = [];
    for (let i = 0; i < 5; i++) {
      zones.cases.push(await b[i].boundingBox());
      await b[i].check();
      await p.evaluate(() => {
        document.activeElement.blur();
        scrollTo(0, 0);
      });
      await shot(p, 'accord' + (i + 1));
    }
    await p.close();
  };
  const enregistrement = async () => {
    const p = await ouvrir('/i/' + TOKEN, {});
    await p.getByText(PHRASES[0]).waitFor();
    await shot(p, 'phrase1');
    await zone(p, 'micro', '.bouton-rond');
    await zone(p, 'phrase', '.phrase');
    await zone(p, 'barre', '.progression');
    await p.locator('.bouton-rond').click();
    await p.getByText(/Parlez maintenant… [1-9]/).waitFor();
    await zone(p, 'niveau', '.niveau');
    await zone(p, 'chrono', '.chrono');
    // Image figée de l'écran réel : seuls le niveau et les secondes changent.
    await p.evaluate(() => {
      const a = document.getElementById('app');
      a.replaceWith(a.cloneNode(true));
      document.querySelector('.niveau-barre').style.width = '0%';
    });
    for (const s of [0, 1, 2, 3]) {
      await p.evaluate((n) => {
        document.querySelector('.chrono').textContent = `Parlez maintenant… ${n} / 20 s`;
      }, s);
      await shot(p, 'enreg' + s);
    }
    await p.close();
  };
  const correct = async () => {
    const p = await ouvrir('/i/' + TOKEN, {});
    await p.getByText(PHRASES[0]).waitFor();
    const valider = p.getByRole('button', { name: 'Valider', exact: true });
    for (let essai = 0; essai < 4; essai++) {
      if (essai) await p.evaluate(() => window.parler());
      await (
        essai ? p.getByRole('button', { name: 'Recommencer' }) : p.locator('.bouton-rond')
      ).click();
      await p.getByText(/Parlez maintenant… 3/).waitFor();
      await p.waitForTimeout(500);
      await p.locator('.bouton-rond.stop').click();
      await p.locator('.resultat').waitFor();
      if (await valider.isVisible()) break;
    }
    await zone(p, 'valider', '.boutons-resultat button:last-child');
    await shot(p, 'correct');
    await p.getByRole('button', { name: 'Valider', exact: true }).click();
    await p.getByText(PHRASES[1]).waitFor();
    await p.waitForTimeout(400);
    await shot(p, 'phrase2');
    await p.close();
  };
  const avancement = async (f, n) => {
    const p = await ouvrir('/i/' + TOKEN, { faites: n });
    await p.locator('.phrase').waitFor();
    await shot(p, f);
    await p.close();
  };
  const r = await Promise.allSettled([
    accord(),
    enregistrement(),
    correct(),
    avancement('phrase25', 24),
    avancement('phrase58', 57),
    avancement('phrase99', 98),
  ]);
  for (const x of r)
    if (x.status === 'rejected') console.log('ÉCHEC', String(x.reason).split('\n')[0]);
  fs.writeFileSync(path.join(OUT, `zones-${nom}.json`), JSON.stringify(zones, null, 1));
  console.log(nom, JSON.stringify(zones).slice(0, 900));
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
