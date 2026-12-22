// Film de présentation de Murya (vertical 1080 × 1920). Tout dépend du temps : window.aller(t).
// Le minutage vient de la voix (calage.json) : chaque mot affiché arrive quand il est dit.
import * as THREE from 'three';
import { creerIphone, creerPortable, creerStudio } from './appareils.js';
import { creerRendu } from './rendu.js';

const L = 1080;
const H = 1920;
const $ = (id) => document.getElementById(id);
const json = (u) => fetch(u).then((r) => r.json());
const image = (u) =>
  new Promise((ok, ko) => {
    const i = new Image();
    i.onload = () => i.decode().then(() => ok(i), ko);
    i.onerror = () => ko(new Error('image absente : ' + u));
    i.src = u;
  });

const [cal, carte, traces] = await Promise.all([
  json('calage.json'),
  json('carte.json'),
  fetch('projet/packages/commun/src/logo-paths.ts').then((r) => r.text()),
]);
// Logo officiel, lu dans le projet : [grand arc, arc moyen, petit arc, point] et le mot « murya ».
const trace = (nom) => traces.match(new RegExp(`${nom}\\s*=\\s*'([^']+)'`))[1];
const logo = { symbole: trace('SYMBOL_PATH').match(/M[^M]+/g), mot: trace('WORDMARK_PATH') };
const inter = new FontFace(
  'InterV',
  'url(node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2)',
  { weight: '100 900' },
);
document.fonts.add(await inter.load());
await Promise.all([
  document.fonts.load('700 40px Manrope', 'aéŋ'),
  document.fonts.load('800 40px Manrope', 'aé'),
]);

// ------------------------------------------------------------------ outils
const borne = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const av = (t, a, b) => borne((t - a) / (b - a));
const mix = (a, b, k) => a + (b - a) * k;
const E = {
  lin: (x) => x,
  sortie: (x) => 1 - (1 - x) ** 3,
  expo: (x) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x)),
  entree: (x) => x ** 3,
  io: (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2),
  doux: (x) => x * x * (3 - 2 * x),
  rebond: (x) => 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2,
  ressort: (x) => (x >= 1 ? 1 : 1 - Math.exp(-7 * x) * Math.cos(9 * x)),
};
/** Interpolation entre étapes : [[temps, valeur, accélération], …]. */
function cle(t, k) {
  if (t <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++)
    if (t < k[i][0]) {
      const [a, va] = k[i - 1];
      const [b, vb, e = E.io] = k[i];
      return mix(va, vb, e((t - a) / (b - a)));
    }
  return k.at(-1)[1];
}
let graine = 11;
const alea = () => (graine = (graine * 48271) % 2147483647) / 2147483647;

const mots = {};
for (const m of cal.mots) (mots[m.s] ??= []).push(m);
/** Moment où le i-ème mot de la phrase s est prononcé. */
const M = (s, i = 0) => mots[s][i].t;
const FM = (s, i) => (i === undefined ? cal.phrases[s][1] : mots[s][i].f);
const S = cal.scenes;
const FIN = cal.fin;
const env = (t) => {
  let s = 0;
  for (let k = -2; k <= 2; k++) s += cal.env[Math.round(t * 30) + k] ?? 0;
  return Math.min(1, (s / 5) ** 0.75 * 1.25);
};

const a = $('c2a').getContext('2d');
const b = $('c2b').getContext('2d');
const racine = $('textes');
const NOMS = [
  'Zarma',
  'Haoussa',
  'Peul',
  'Tamasheq',
  'Kanouri',
  'Gourmantché',
  'Toubou',
  'Wolof',
  'Bambara',
  'Swahili',
  'Yoruba',
  'Lingala',
  'Amharique',
  'Zoulou',
  'Mooré',
  'Igbo',
  'Somali',
  'Kinyarwanda',
  'Shona',
  'Éwé',
  'Malgache',
  'Oromo',
  'Sango',
  'Kikongo',
  'Twi',
  'Tamazight',
  'Boudouma',
  'Tasawaq',
  'Fang',
  'Tswana',
];

// ------------------------------------------------------------------ textes animés
const textes = [];
/** l : lignes ; t : moment de chaque mot, ou [début, écart] ; *mot* = en couleur ; ~ = espace insécable. */
function texte({
  l,
  y,
  t,
  out,
  taille = 100,
  coul = 'var(--ivoire)',
  poids,
  haut = 1.06,
  dur = 0.26,
  id,
}) {
  const d = document.createElement('div');
  d.className = 't';
  Object.assign(d.style, { top: y + 'px', fontSize: taille + 'px', color: coul, lineHeight: haut });
  if (poids) d.style.fontWeight = poids;
  const ms = [];
  for (const ligne of l) {
    const div = document.createElement('div');
    ligne.split(' ').forEach((w, i) => {
      if (i) div.append(' ');
      const m = document.createElement('span');
      m.className = 'm';
      const n = document.createElement('i');
      n.innerHTML = w
        .replaceAll("'", '’')
        .replaceAll('~', ' ')
        .replace(/\*([^*]+)\*/g, '<em>$1</em>');
      m.append(n);
      div.append(m);
      ms.push(n);
    });
    d.append(div);
  }
  const tps = ms.map((_, i) => (t.length === ms.length ? t[i] : t[0] + i * (t[1] ?? 0.07)));
  racine.append(d);
  textes.push({ d, ms, tps, out, dur, id });
  return d;
}
function majTextes(t) {
  for (const x of textes) {
    const vis = t > x.tps[0] - 0.12 && t < x.out + 0.3;
    x.d.style.display = vis ? '' : 'none';
    if (!vis) continue;
    x.ms.forEach((n, i) => {
      const k = E.expo(av(t, x.tps[i] - 0.08, x.tps[i] + 0.5));
      n.style.transform = `translateY(${((1 - k) * 140).toFixed(2)}%) rotate(${((1 - k) * 5).toFixed(2)}deg)`;
    });
    const e = E.entree(av(t, x.out, x.out + x.dur));
    x.d.style.opacity = 1 - e;
    x.d.style.transform = `translateY(${(-46 * e).toFixed(1)}px)`;
  }
}

// ------------------------------------------------------------------ fonds et ondes
function fond(c, type, t) {
  const dx = Math.sin(t * 0.55) * 70;
  const dy = Math.cos(t * 0.41) * 60;
  const [y, r, s] = {
    nuit: [
      900,
      1350,
      [
        [0, '#15402f'],
        [0.4, '#0a271c'],
        [1, '#030d0a'],
      ],
    ],
    vert: [
      820,
      1450,
      [
        [0, '#2a7056'],
        [0.34, '#174c39'],
        [0.6, '#0f3d2e'],
        [1, '#061c14'],
      ],
    ],
    ivoire: [
      800,
      1500,
      [
        [0, '#ffffff'],
        [0.42, '#f7f4ea'],
        [1, '#e2dbc4'],
      ],
    ],
  }[type];
  const g = c.createRadialGradient(540 + dx, y + dy, 0, 540 + dx, y + dy, r);
  for (const [p, k] of s) g.addColorStop(p, k);
  c.fillStyle = g;
  c.fillRect(0, 0, L, H);
}
/** Changement de décor : le nouveau fond arrive en ondes, comme les arcs du logo. */
function volet(c, k, cx, cy, type, t) {
  if (k <= 0) return;
  if (k >= 1) return fond(c, type, t);
  const R = E.io(k) * 2250;
  c.save();
  for (let i = 3; i >= 1; i--) {
    c.globalAlpha = 0.62 - i * 0.15;
    c.beginPath();
    c.arc(cx, cy, Math.max(1, R + i * 120 * Math.min(1, k * 4) - 30), 0, Math.PI * 2);
    c.lineWidth = 60 - i * 8;
    c.strokeStyle = type === 'ivoire' ? '#f7f4ea' : type === 'nuit' ? '#0f3d2e' : '#14493a';
    c.stroke();
  }
  c.globalAlpha = 1;
  c.beginPath();
  c.arc(cx, cy, R, 0, 7);
  c.clip();
  fond(c, type, t);
  c.restore();
}
const bruit = (i, t) =>
  Math.abs(
    Math.sin(i * 0.71 + t * 9.1) * Math.sin(i * 0.29 - t * 6.3) +
      0.4 * Math.sin(i * 1.93 + t * 12.7),
  );
function onde(
  c,
  { t, x, y, l, n, amp, h, coul, ep = 7, forme = (u) => Math.sin(Math.PI * u) ** 0.8, k = 1 },
) {
  c.fillStyle = coul;
  const pas = l / (n - 1);
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const v = Math.max(ep, amp * forme(u) * (0.2 + bruit(i, t)) * h);
    c.beginPath();
    c.roundRect(x + (i * pas - l / 2) * k - ep / 2, y - v / 2, ep, v, ep / 2);
    c.fill();
  }
}

// ------------------------------------------------------------------ logo
const NS = 'http://www.w3.org/2000/svg';
const svg = $('logo');
const gLogo = document.createElementNS(NS, 'g');
svg.append(gLogo);
const formes = logo.symbole.map((d) => {
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  gLogo.append(p);
  return p;
}); // 0 : grand arc, 1 : arc moyen, 2 : petit arc, 3 : le point
const mot = document.createElementNS(NS, 'path');
mot.setAttribute('d', logo.mot);
mot.setAttribute('fill-rule', 'evenodd');
const clip = document.createElementNS(NS, 'clipPath');
clip.id = 'cm';
const rc = document.createElementNS(NS, 'rect');
for (const [k, v] of [
  ['x', 150],
  ['y', 630],
  ['width', 830],
  ['height', 235],
])
  rc.setAttribute(k, v);
clip.append(rc);
svg.append(clip);
const gMot = document.createElementNS(NS, 'g');
gMot.setAttribute('clip-path', 'url(#cm)');
gMot.append(mot);
gLogo.append(gMot);
const PT = [364.5, 419]; // centre du point, dans le repère du logo
/** Place le logo : centre (X, Y), échelle s ; ap = apparition [point, arc1, arc2, arc3, mot]. */
function poserLogo({ X, Y, s, ap, coul = '#f7f4ea', point = coul, op = 1, arcs = 1 }) {
  svg.style.display = op > 0 ? '' : 'none';
  if (op <= 0) return;
  svg.style.opacity = op;
  gLogo.setAttribute('transform', `translate(${X} ${Y}) scale(${s}) translate(-563.5 -473)`);
  [
    [3, 0],
    [2, 1],
    [1, 2],
    [0, 3],
  ].forEach(([i, j]) => {
    const k = ap[j];
    const e = Math.max(0.001, j === 0 ? k : 0.55 + 0.45 * k);
    formes[i].setAttribute(
      'transform',
      `translate(${PT[0]} ${PT[1]}) scale(${e}) translate(${-PT[0]} ${-PT[1]})`,
    );
    formes[i].setAttribute(
      'opacity',
      (j === 0 ? (k > 0.01 ? 1 : 0) : borne(k * 1.6)) * (j ? arcs : 1),
    );
    formes[i].setAttribute('fill', j === 0 ? point : coul);
  });
  mot.setAttribute('transform', `translate(0 ${(1 - ap[4]) * 250})`);
  mot.setAttribute('fill', coul);
}
const posPoint = (X, Y, s) => [X + (PT[0] - 563.5) * s, Y + (PT[1] - 473) * s];

const T_POINT = S.s04; // le point du logo naît ici
const T_MONTE = M('s05') - 0.42; // le logo monte et laisse la place au titre
// ================================================================== scène 1 : le constat
texte({
  l: ["L'intelligence artificielle", 'parle'],
  y: 470,
  t: [-0.6, -0.5, M('s01', 2)],
  out: M('s02') - 0.24,
  dur: 0.2,
  taille: 74,
  poids: 640,
  haut: 1.16,
});
[
  ['Hello.', 3],
  ['Bonjour.', 4],
  ['你好。', 5],
].forEach(([w, i]) =>
  texte({
    l: [w],
    y: 690,
    t: [M('s01', i)],
    out: i < 5 ? M('s01', i + 1) - 0.2 : M('s02') - 0.24,
    dur: i < 5 ? 0.13 : 0.2,
    taille: 236,
    poids: 780,
  }),
);
texte({
  l: ['Mais nos langues', 'à nous~?'],
  y: 660,
  t: [0, 1, 2, 3, 4].map((i) => M('s02', i)),
  out: M('s03') - 0.34,
  dur: 0.18,
  taille: 122,
  poids: 780,
});
texte({
  l: ['Presque pas.'],
  y: 730,
  t: [M('s03', 0), M('s03', 1)],
  out: T_POINT - 0.44,
  dur: 0.18,
  taille: 160,
  poids: 780,
});
const nuage = [];
{
  const lignes = [170, 270, 370, 470, 1400, 1500, 1600, 1700, 1800];
  let n = 0;
  for (const y of lignes)
    for (let k = 0; k < 3; k++)
      nuage.push({
        n: NOMS[n % NOMS.length],
        x: 180 + k * 360 + (alea() - 0.5) * 120,
        y: y + (alea() - 0.5) * 36,
        d: alea() * 0.7,
        v: 0.5 + alea(),
        s: [34, 40, 48][Math.floor(alea() * 3)],
        i: n++,
      });
}
const LOGO1 = [540, 850, 0.84];
function scene1(t) {
  fond(a, 'nuit', t);
  const muet = E.doux(av(t, M('s02', 0) - 0.15, M('s02', 0) + 0.5));
  const plat = E.sortie(av(t, M('s03', 0) - 0.05, FM('s03')));
  const amp = Math.max(env(t), 0.62 * Math.exp(-t / 0.16)) * mix(1, 0.32, muet) * (1 - plat);
  // Noms de langues, en silence.
  a.textAlign = 'center';
  a.textBaseline = 'middle';
  for (const m of nuage) {
    const k = E.sortie(av(t, M('s02', 0) - 0.1 + m.d, M('s02', 0) + 0.5 + m.d));
    const f = mix(1, 0.2, plat) * (1 - av(t, T_POINT - 0.4, T_POINT - 0.05));
    if (k <= 0 || f <= 0) continue;
    a.globalAlpha = 0.5 * k * f;
    a.font = `620 ${m.s}px Manrope`;
    a.fillStyle = '#f7f4ea';
    a.fillText(m.n, m.x + Math.sin(t * m.v + m.i) * 12, m.y + (1 - k) * 40 + plat * 26);
  }
  a.globalAlpha = 1;
  // L'onde de la voix ; à la fin, la ligne se referme sur le point du logo.
  const nait = mix(0.9, 1, E.expo(av(t, 0, 0.7)));
  const ferme = E.io(av(t, T_POINT - 0.38, T_POINT + 0.02));
  const [px, py] = posPoint(...LOGO1);
  const x = mix(540, px, ferme);
  const y = mix(1180, py, ferme);
  onde(a, {
    t,
    x,
    y,
    l: 900,
    n: 65,
    amp,
    h: 330,
    ep: 8,
    k: nait * (1 - ferme),
    coul: `rgba(247,244,234,${mix(1, 0.6, plat) * (ferme > 0 ? 1 : 1)})`,
  });
}

// ================================================================== scène 2 : Murya
texte({
  l: ['« la voix », en haoussa'],
  y: 1236,
  t: [M('s04', 1) + 0.12, 0.05],
  out: T_MONTE + 0.05,
  taille: 50,
  poids: 560,
  coul: 'rgba(247,244,234,.78)',
});
texte({
  l: ['Une IA', 'qui comprend', 'et qui parle', 'les langues', 'africaines.'],
  y: 742,
  t: mots.s05.map((m) => m.t),
  out: M('s06') - 0.3,
  dur: 0.17,
  taille: 142,
  poids: 780,
  haut: 1.05,
});
texte({ l: ['Toutes.'], y: 780, t: [M('s06')], out: S.s07 - 0.05, taille: 284, poids: 800 });
const anneaux = [];
{
  a.font = '640 40px Manrope';
  let n = 0;
  const ecart = a.measureText('  ·  ').width;
  for (let i = 0; i < 13; i++) {
    const R = 262 + i * 108;
    const ms = [];
    let w = 0;
    while (w < Math.PI * 2 * R - 150) {
      const nom = NOMS[n++ % NOMS.length];
      const l = a.measureText(nom).width;
      let x = 0;
      const car = [...nom].map((c) => {
        const lc = a.measureText(c).width;
        const o = [c, x + lc / 2 - l / 2];
        x += lc;
        return o;
      });
      ms.push({ c: w + l / 2, car }, { c: w + l + ecart / 2, car: [['·', 0]] });
      w += l + ecart;
    }
    anneaux.push({ R, ms, w, sens: i % 2 ? -1 : 1 });
  }
}
/** Dessine les anneaux de noms autour de (px, py) ; `force(R, x, y)` donne l'opacité. */
function dessinerAnneaux(px, py, t, rayon, force) {
  a.textAlign = 'center';
  a.textBaseline = 'middle';
  a.fillStyle = '#f7f4ea';
  a.font = '640 40px Manrope';
  for (const an of anneaux) {
    const R = rayon(an.R);
    if (!R) continue;
    const rot = an.sens * (t * 0.055 + an.R * 0.01);
    for (const m of an.ms) {
      const gm = rot + (m.c / an.w) * Math.PI * 2;
      const bas = Math.sin(gm) > 0 ? -1 : 1; // en bas, on retourne le mot
      const bord = borne((Math.abs(Math.sin(gm)) - 0.03) / 0.1);
      if (bord <= 0) continue;
      for (const [c, o] of m.car) {
        const g = gm + (bas * o) / an.R;
        const x = px + Math.cos(g) * R;
        const y = py + Math.sin(g) * R;
        if (x < -30 || x > L + 30 || y < -30 || y > H + 30) continue;
        const al = force(an.R, x, y) * bord;
        if (al < 0.012) continue;
        a.globalAlpha = Math.min(1, al);
        a.setTransform(
          -Math.sin(g) * bas,
          Math.cos(g) * bas,
          -Math.cos(g) * bas,
          -Math.sin(g) * bas,
          x,
          y,
        );
        a.fillText(c, 0, 0);
      }
    }
  }
  a.setTransform(1, 0, 0, 1, 0, 0);
  a.globalAlpha = 1;
}
function scene2(t) {
  const [X1, Y1, s1] = LOGO1;
  const m = E.io(av(t, T_MONTE, T_MONTE + 0.6));
  const X = 540;
  const Y = mix(Y1, 408, m);
  const s =
    mix(s1, 0.53, m) *
    (1 + 0.03 * Math.exp(-6 * Math.max(0, t - T_POINT - 0.6)) * (t > T_POINT + 0.6 ? 1 : 0));
  const [px, py] = posPoint(X, Y, s);
  if (t < T_POINT + 0.62) {
    scene1(Math.min(t, T_POINT));
    volet(a, av(t, T_POINT - 0.02, T_POINT + 0.62), px, py, 'vert', t);
  } else fond(a, 'vert', t);

  // Ondes faites de noms de langues, qui partent du point.
  const tout = E.sortie(av(t, M('s06') - 0.12, M('s06') + 0.3));
  const naiss = (R) => E.sortie(av(t, T_MONTE + 0.13 + R / 1500, T_MONTE + 0.68 + R / 1500));
  const vagues = [
    [M('s05', 3), 0.3],
    [M('s05', 6), 0.34],
    [M('s05', 8), 0.4],
  ];
  dessinerAnneaux(
    px,
    py,
    t,
    (R) => (naiss(R) > 0 ? R * (1 + 0.05 * tout) * mix(0.85, 1, naiss(R)) : 0),
    (R, x, y) => {
      let al = 0.13;
      for (const [d, f] of vagues)
        if (t > d) al += f * Math.exp(-(((R - (t - d) * 1500) / 170) ** 2));
      al =
        mix(al, 0.62 + 0.38 * Math.exp(-(((R - (t - M('s06')) * 2100) / 260) ** 2)), tout) *
        naiss(R);
      // On dégage la place du titre et du logo.
      const gene =
        tout > 0
          ? borne(1.35 - Math.max(Math.abs(x - 540) / 520, Math.abs(y - 950) / 175))
          : borne(1.25 - Math.max(Math.abs(x - 540) / 470, Math.abs(y - 1120) / 420));
      return (
        al * (1 - 0.88 * gene) * (1 - borne(1.5 - Math.hypot((x - 540) / 250, (y - 408) / 220)))
      );
    },
  );
  const pop = (d, l = 0.42) => E.rebond(av(t, d, d + l));
  poserLogo({
    X,
    Y,
    s,
    ap: [
      pop(T_POINT - 0.06, 0.34),
      pop(T_POINT + 0.12),
      pop(T_POINT + 0.25),
      pop(T_POINT + 0.38),
      E.expo(av(t, T_POINT + 0.4, T_POINT + 1.1)),
    ],
    op: t > T_POINT - 0.04 ? 1 : 0,
  });
}

// ================================================================== scène 3 : à quoi ça sert
texte({
  l: ['Demain, vous lui parlerez', 'dans votre langue,'],
  y: 250,
  t: [0, 1, 2, 3, 4, 5, 6].map((i) => M('s07', i)),
  out: M('s08') - 0.32,
  taille: 82,
  coul: 'var(--vert)',
  poids: 780,
});
texte({
  l: ['et elle vous répondra.'],
  y: 426,
  t: [7, 8, 9, 10].map((i) => M('s07', i)),
  out: M('s08') - 0.32,
  taille: 82,
  coul: 'var(--vert)',
  poids: 780,
});
texte({
  l: ['Par une application,'],
  y: 410,
  t: [0, 1, 2].map((i) => M('s08', i)),
  out: M('s09') - 0.3,
  taille: 100,
  coul: 'var(--vert)',
  poids: 780,
});
texte({
  l: ['ou par un simple appel.'],
  y: 522,
  t: [3, 4, 5, 6, 7].map((i) => M('s08', i)),
  out: M('s09') - 0.3,
  taille: 86,
  coul: 'var(--vert)',
  poids: 780,
});
texte({
  l: ['Même sans savoir'],
  y: 560,
  t: [0, 1, 2].map((i) => M('s09', i)),
  out: S.s10 - 0.12,
  taille: 108,
  coul: 'var(--vert)',
  poids: 780,
});
const lettres = texte({
  l: ['lire, ni écrire.'],
  y: 690,
  t: [3, 4, 5].map((i) => M('s09', i)),
  out: S.s10 - 0.12,
  taille: 164,
  coul: 'var(--vert)',
  poids: 800,
});

const el = (cl, html, st = {}) => {
  const d = document.createElement('div');
  d.className = cl;
  d.innerHTML = html;
  Object.assign(d.style, st);
  racine.append(d);
  return d;
};
const micro =
  '<svg width="34" height="34" viewBox="0 0 24 24" fill="currentColor"><path d="M12 14.5a3.5 3.5 0 0 0 3.5-3.5V5.5a3.5 3.5 0 0 0-7 0V11a3.5 3.5 0 0 0 3.5 3.5Zm6-3.5a6 6 0 0 1-12 0H4a8 8 0 0 0 7 7.93V22h2v-3.07A8 8 0 0 0 20 11h-2Z"/></svg>';
const symbole = (taille, coul) =>
  `<svg width="${taille}" height="${taille}" viewBox="315 97 501 489" fill="${coul}">${logo.symbole.map((d) => `<path d="${d}"/>`).join('')}</svg>`;
const barres = (n) => `<span class="onde">${'<b></b>'.repeat(n)}</span>`;
const bulles = [
  {
    h: ['en zarma', 'Où est le centre de santé<br>le plus proche ?'],
    y: 610,
    x: 'd',
    t: M('s07', 1),
    n: 24,
  },
  {
    h: ['en haoussa', "Quel est le prix du mil<br>aujourd'hui ?"],
    y: 858,
    x: 'd',
    t: M('s07', 3) + 0.12,
    n: 24,
  },
  {
    h: ['en peul', "Quels papiers pour inscrire<br>mon enfant à l'école ?"],
    y: 1106,
    x: 'd',
    t: M('s07', 5) + 0.1,
    n: 24,
  },
  {
    h: ['Murya', 'Murya répond à voix haute,<br>dans la même langue.'],
    y: 1386,
    x: 'g',
    t: M('s07', 8) - 0.02,
    n: 24,
  },
].map((o) => {
  const d = el(
    `bulle ${o.x === 'd' ? 'moi' : 'elle'}`,
    `<div class="tete">${o.x === 'd' ? micro : ''}<span>${o.h[0]}</span>${barres(o.n)}</div><p>${o.h[1].replaceAll("'", '’')}</p>`,
    {
      top: o.y + 'px',
      [o.x === 'd' ? 'right' : 'left']: o.x === 'd' ? '66px' : '190px',
      transformOrigin: o.x === 'd' ? '100% 100%' : '0% 100%',
    },
  );
  if (o.x === 'g') d.querySelector('.onde').style.color = '#1f5c47';
  return { ...o, d, b: [...d.querySelectorAll('b')] };
});
const avatar = el('avatar', symbole(66, '#f7f4ea'), { left: '62px', top: '1500px' });
const cApp = el(
  'carte app',
  `<div class="rond">${symbole(150, '#0f3d2e')}</div><span>Une application</span>`,
  { left: '70px', top: '800px' },
);
const cTel = el(
  'carte appel',
  `<div class="rond"><svg width="124" height="124" viewBox="0 0 24 24" fill="#fff"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1.02l-2.22 2.2Z"/></svg></div><span>Un simple appel</span>`,
  { left: '560px', top: '800px' },
);
const ou = el('ou', 'ou', { left: '484px', top: '1039px' });

function scene3(t) {
  if (t < S.s07 + 0.62) {
    scene2(Math.min(t, S.s07 - 0.001));
    svg.style.opacity = 1 - av(t, S.s07 - 0.1, S.s07 + 0.12);
    volet(a, av(t, S.s07 - 0.06, S.s07 + 0.6), 540, 940, 'ivoire', t);
  } else {
    fond(a, 'ivoire', t);
    svg.style.display = 'none';
  }
  // Conversation.
  const sort = E.entree(av(t, M('s08') - 0.34, M('s08') - 0.04));
  for (const o of bulles) {
    const k = E.ressort(av(t, o.t - 0.05, o.t + 0.75));
    const vis = t > o.t - 0.05 && sort < 1;
    o.d.style.display = vis ? '' : 'none';
    if (!vis) continue;
    o.d.style.transform = `translateY(${(1 - k) * 70 - sort * 160}px) scale(${mix(0.72, 1, k) * (1 - 0.06 * sort)})`;
    o.d.style.opacity = borne(k * 2) * (1 - sort);
    const parle =
      o.x === 'g'
        ? av(t, o.t, o.t + 0.2) * (1 - av(t, M('s08') - 0.5, M('s08') - 0.3))
        : av(t, o.t, o.t + 0.15) * (1 - av(t, o.t + 0.95, o.t + 1.25));
    o.b.forEach(
      (x, i) =>
        (x.style.transform = `scaleY(${borne(0.12 + parle * 0.95 * bruit(i * 1.3 + o.y, t * 1.1), 0.12, 1).toFixed(3)})`),
    );
  }
  const ka = E.ressort(av(t, bulles[3].t - 0.12, bulles[3].t + 0.6));
  avatar.style.display = t > bulles[3].t - 0.12 && sort < 1 ? '' : 'none';
  avatar.style.transform = `translateY(${-sort * 160}px) scale(${ka})`;
  avatar.style.opacity = 1 - sort;
  // Deux façons de lui parler.
  const s2 = E.entree(av(t, M('s09') - 0.32, M('s09') - 0.02));
  [
    [cApp, M('s08', 2) - 0.12, -1],
    [cTel, M('s08', 6) - 0.1, 1],
    [ou, M('s08', 3) - 0.02, 0],
  ].forEach(([d, d0, c]) => {
    const vis = t > d0 && s2 < 1;
    d.style.display = vis ? '' : 'none';
    if (!vis) return;
    const k = E.ressort(av(t, d0, d0 + 0.85));
    const flotte = Math.sin(t * 1.7 + c) * 7;
    d.style.transform = `translateY(${(1 - k) * 190 + flotte - s2 * 200}px) rotate(${c * (1 - k) * 9}deg) scale(${mix(0.7, 1, k)})`;
    d.style.opacity = borne(k * 2.2) * (1 - s2);
  });
  // Ondes autour du combiné.
  const kr = av(t, M('s08', 6), M('s08', 6) + 0.2) * (1 - s2);
  if (kr > 0)
    for (let i = 0; i < 3; i++) {
      const u = (t * 0.9 + i / 3) % 1;
      b.strokeStyle = `rgba(245,130,56,${0.5 * (1 - u) * kr})`;
      b.lineWidth = 7;
      b.beginPath();
      b.arc(785, 1030 + Math.sin(t * 1.7 + 1) * 7, 128 + u * 84, 0, 7);
      b.stroke();
    }
  const aplat = av(t, S.s10 - 0.34, S.s10 - 0.09);
  if (aplat > 0) {
    a.globalAlpha = aplat;
    a.fillStyle = '#f7f4ea';
    a.fillRect(0, 0, L, H);
    a.globalAlpha = 1;
  }
  // « lire », « écrire » : les lettres s'effacent, l'onde de la voix prend leur place.
  const kv =
    E.sortie(av(t, M('s09', 0) - 0.05, M('s09', 0) + 0.55)) *
    (1 - av(t, S.s10 - 0.32, S.s10 - 0.1));
  if (kv > 0) {
    const g = a.createLinearGradient(100, 0, 980, 0);
    g.addColorStop(0, '#2b7a5c');
    g.addColorStop(0.5, '#0f3d2e');
    g.addColorStop(1, '#f58238');
    a.globalAlpha = kv;
    onde(a, {
      t,
      x: 540,
      y: 1150,
      l: 880,
      n: 57,
      amp: mix(0.2, 1, env(t)),
      h: 330,
      ep: 9,
      k: kv,
      coul: g,
    });
    a.globalAlpha = 1;
  }
}

// ================================================================== scène 4 : la carte
const pNiger = new Path2D(carte.niger);
const pCote = new Path2D(carte.cote);
const [[nx0, ny0], [nx1, ny1]] = carte.boiteNiger;
const CN = [(nx0 + nx1) / 2, (ny0 + ny1) / 2];
texte({
  l: ['On commence chez nous,', 'au *Niger,* avec le *zarma.*'],
  y: 262,
  t: mots.s10.map((m) => m.t),
  out: M('s11') - 0.3,
  taille: 83,
  poids: 780,
});
texte({
  l: ['Ensuite, les autres', 'langues du pays.'],
  y: 262,
  t: mots.s11.map((m) => m.t),
  out: M('s12') - 0.36,
  dur: 0.2,
  taille: 98,
  poids: 780,
});
texte({
  l: ['Et ensuite,', "toute l'Afrique."],
  y: 190,
  t: mots.s12.map((m) => m.t),
  out: S.s13 - 0.1,
  taille: 122,
  poids: 790,
});
texte({
  l: ['Aucun pays laissé de côté.'],
  y: 468,
  t: [FM('s12') - 0.42, 0.06],
  out: S.s13 - 0.1,
  taille: 58,
  poids: 640,
  coul: 'var(--orange)',
});
const DEC = {
  zarma: [-6, 34],
  haoussa: [-2, 26],
  peul: [34, 122],
  tamasheq: [0, 0],
  kanouri: [-40, 26],
  gourmantché: [78, -54],
  toubou: [-40, 0],
  arabe: [-16, 0],
  tasawaq: [10, 6],
  tagdal: [72, 34],
  boudouma: [34, 138],
};
const maj1 = (s) => s[0].toUpperCase() + s.slice(1);
const T_ZOOM = M('s12') - 0.12;
function camCarte(t) {
  const k = E.io(av(t, T_ZOOM, T_ZOOM + 1.15));
  const z = Math.exp(mix(Math.log(4.25), Math.log(1.0), k)) * (1 + 0.015 * (t - S.s10));
  const kk = (4.25 - z) / (4.25 - 1.0);
  return {
    z,
    cx: mix(CN[0], 500, borne(kk)),
    cy: mix(CN[1], 560, borne(kk)),
    Y: mix(1070, 1195, borne(kk)),
    k,
  };
}
const pastille = (
  c,
  x,
  y,
  txt,
  { k = 1, taille = 34, fondP = '#f7f4ea', coul = '#0f3d2e', al = 1 } = {},
) => {
  if (k <= 0 || al <= 0) return;
  c.save();
  c.globalAlpha = al * borne(k * 2);
  c.translate(x, y);
  c.scale(k, k);
  c.font = `720 ${taille}px Manrope`;
  const w = c.measureText(txt).width + taille * 1.25;
  const h = taille * 1.72;
  c.shadowColor = 'rgba(3,13,10,.45)';
  c.shadowBlur = 24;
  c.shadowOffsetY = 10;
  c.fillStyle = fondP;
  c.beginPath();
  c.roundRect(-w / 2, -h / 2, w, h, h / 2);
  c.fill();
  c.shadowColor = 'transparent';
  c.fillStyle = coul;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(txt, 0, taille * 0.05);
  c.restore();
};
// Étiquettes du continent : on garde celles qui ne se chevauchent pas.
const enAfrique = [];
{
  a.font = '720 25px Manrope';
  const prises = [];
  const ordre = [
    'haoussa',
    'swahili',
    'wolof',
    'yoruba',
    'amharique',
    'zoulou',
    'tamazight',
    'lingala',
    'bambara',
    'malgache',
    'somali',
    'shona',
    'arabe',
    'sango',
    'kikongo',
    'twi',
    'oromo',
    'umbundu',
    'tswana',
    'bemba',
    'kinyarwanda',
    'nubien',
    'fang',
    'tigrinya',
    'khoekhoe',
    'xhosa',
  ];
  for (const n of ordre) {
    const e = carte.enAfrique.find((q) => q[0] === n);
    if (!e) continue;
    const w = a.measureText(maj1(n)).width + 34;
    const x0 = 540 + (e[1] - 500);
    const y0 = 1195 + (e[2] - 560);
    const borneX = (v) => borne(v, w / 2 + 16, L - w / 2 - 16);
    const libre = ([dx, dy]) =>
      !prises.some(
        (q) =>
          Math.abs(q[0] - borneX(x0 + dx)) < (q[2] + w) / 2 + 8 && Math.abs(q[1] - y0 - dy) < 50,
      );
    const o = [
      [0, 0],
      [0, 30],
      [0, -30],
      [-14, 34],
      [14, 34],
      [-26, 32],
      [0, 46],
      [-10, 60],
    ].find(libre);
    if (!o) continue;
    const x = borneX(x0 + o[0]);
    const y = y0 + o[1];
    prises.push([x, y, w]);
    enAfrique.push({
      n: maj1(n),
      x: x - 540,
      y: y - 1195,
      d: Math.hypot(e[1] - carte.niamey[0], e[2] - carte.niamey[1]),
    });
  }
}
const dist = carte.pts.map(([x, y]) => Math.hypot(x - carte.niamey[0], y - carte.niamey[1]));
function scene4(t) {
  const { z, cx, cy, Y, k } = camCarte(t);
  // L'ivoire se resserre et devient le Niger.
  const entree = E.io(av(t, S.s10 - 0.08, S.s10 + 0.7));
  fond(a, 'vert', t);
  svg.style.display = 'none';
  const X = (x) => 540 + (x - cx) * z;
  const W = (y) => Y + (y - cy) * z;
  const front = (t - (T_ZOOM + 0.34)) * 620;
  // Trait de côte, très discret.
  a.save();
  a.setTransform(z, 0, 0, z, 540 - cx * z, Y - cy * z);
  a.lineWidth = 1.6 / z;
  a.strokeStyle = `rgba(247,244,234,${0.1 + 0.22 * k})`;
  a.stroke(pCote);
  a.restore();
  const r0 = 3.5 * z ** 0.72;
  carte.pts.forEach(([x, y, ni], i) => {
    const px = X(x);
    const py = W(y);
    if (px < -20 || px > L + 20 || py < -20 || py > H + 20) return;
    const d = front - dist[i];
    const lit = ni ? 0 : borne(d / 60);
    const flash = d > 0 ? Math.exp(-d / 90) : 0;
    if (ni) return;
    const r = r0 * (1 + 0.9 * flash);
    a.fillStyle =
      flash > 0.04
        ? `rgba(${Math.round(mix(247, 245, flash))},${Math.round(mix(244, 130, flash))},${Math.round(mix(234, 56, flash))},${mix(0.16, 0.95, lit)})`
        : `rgba(247,244,234,${mix(0.16, 0.9, lit)})`;
    a.beginPath();
    a.arc(px, py, r, 0, 7);
    a.fill();
  });
  // Anneaux de l'onde, sur le continent.
  if (front > 0)
    for (let i = 0; i < 3; i++) {
      const R = (front - i * 60) * z;
      if (R <= 0 || R > 1500) continue;
      a.strokeStyle = `rgba(245,130,56,${0.4 * (1 - R / 1500) * (1 - i * 0.28)})`;
      a.lineWidth = 9 - i * 2.4;
      a.beginPath();
      a.arc(X(carte.niamey[0]), W(carte.niamey[1]), R, 0, 7);
      a.stroke();
    }
  // Le Niger.
  const gros = mix(16, 1, entree);
  a.save();
  a.translate(X(CN[0]), W(CN[1]));
  a.scale(gros, gros);
  a.scale(z, z);
  a.translate(-CN[0], -CN[1]);
  const or = av(t, S.s10 + 0.05, S.s10 + 0.5);
  const g = a.createLinearGradient(nx0, ny0, nx1, ny1);
  g.addColorStop(0, `rgb(${mix(247, 255, or)},${mix(244, 158, or)},${mix(234, 88, or)})`);
  g.addColorStop(1, `rgb(${mix(247, 236, or)},${mix(244, 104, or)},${mix(234, 34, or)})`);
  a.shadowColor = `rgba(245,130,56,${0.75 * or})`;
  a.shadowBlur = 70 * or;
  a.fillStyle = g;
  a.fill(pNiger);
  a.shadowColor = 'transparent';
  a.lineWidth = 2.6 / z;
  a.strokeStyle = `rgba(255,255,255,${0.75 * or})`;
  a.stroke(pNiger);
  a.restore();
  // Niamey et le zarma.
  const nX = X(carte.niamey[0]);
  const nY = W(carte.niamey[1]);
  const kz = av(t, M('s10', 8) - 0.15, M('s10', 8) + 0.1) * (1 - av(t, T_ZOOM, T_ZOOM + 0.3));
  if (kz > 0)
    for (let i = 0; i < 3; i++) {
      const u = ((t - M('s10', 8)) * 0.8 + i / 3) % 1;
      a.strokeStyle = `rgba(255,255,255,${0.75 * (1 - u) * kz})`;
      a.lineWidth = 6;
      a.beginPath();
      a.arc(nX, nY, 14 + u * 120, 0, 7);
      a.stroke();
    }
  a.fillStyle = '#fff';
  a.globalAlpha = av(t, S.s10 + 0.7, S.s10 + 0.9);
  a.beginPath();
  a.arc(nX, nY, 6 + 3 * z ** 0.4, 0, 7);
  a.fill();
  a.globalAlpha = 1;
  // Langues du Niger, puis du continent.
  const part = 1 - av(t, T_ZOOM - 0.05, T_ZOOM + 0.28);
  carte.auNiger.forEach(([n, x, y], i) => {
    const d0 = i === 0 ? M('s10', 8) - 0.06 : M('s11', 1) - 0.06 + (i - 1) * 0.105;
    const kk = E.ressort(av(t, d0, d0 + 0.7)) * (t > d0 ? 1 : 0);
    const [dx, dy] = DEC[n] ?? [0, 0];
    pastille(b, X(x) + dx, W(y) + dy, maj1(n), {
      k: kk,
      taille: i === 0 ? 46 : 35,
      fondP: i === 0 ? '#0f3d2e' : '#f7f4ea',
      coul: i === 0 ? '#f7f4ea' : '#0f3d2e',
      al: part,
    });
  });
  for (const e of enAfrique) {
    const d = (front - e.d) / 620;
    if (d < 0.04) continue;
    pastille(b, 540 + e.x * z, Y + e.y * z, e.n, {
      k: E.ressort(borne((d - 0.04) / 0.7)),
      taille: 25,
      al: 1 - av(t, S.s13 - 0.28, S.s13 - 0.05),
    });
  }
}

// ================================================================== scènes 5 à 7 : la 3D
const R3 = creerRendu($('c3d'), L, H);
const s3 = new THREE.Scene();
const studio = creerStudio(R3.rendu);
s3.environment = studio;
const cam = new THREE.PerspectiveCamera(24, L / H, 1, 600);
const Y1 = 2 * Math.tan((12 * Math.PI) / 180); // hauteur visible à une distance de 1
/** Place un objet pour que son centre tombe au pixel (x, y), à la distance d de la caméra. */
const placer = (o, x, y, d) =>
  o.position.set(((x - 540) / H) * Y1 * d, (-(y - 960) / H) * Y1 * d, -d);

const imgs = {};
await Promise.all(
  [
    'tel-accueil',
    'tel-accord0',
    'tel-accord1',
    'tel-accord2',
    'tel-accord3',
    'tel-accord4',
    'tel-phrase1',
    'tel-enreg0',
    'tel-enreg1',
    'tel-enreg2',
    'tel-correct',
    'tel-phrase2',
    'tel-phrase25',
    'tel-phrase58',
    'equipe-ecoute',
    'pc-phrase1',
    'pc-enreg0',
    'pc-enreg1',
    'pc-enreg2',
  ].map(async (n) => (imgs[n] = await image(`captures/${n}.png`))),
);
const zones = await json('captures/zones-tel.json');
const zonesPc = await json('captures/zones-pc.json');
const zonesEq = await json('captures/zones-equipe.json');

const toile = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return { c, x: c.getContext('2d'), t };
};
const eT = toile(1320, 2868);
const eP = toile(2560, 1600);
const iphone = creerIphone(eT.t, studio);
const portable = creerPortable(eP.t, studio);
const gTel = new THREE.Group();
gTel.add(iphone);
s3.add(gTel, portable);

// La carte de la phrase, qui sort de l'écran.
const Q = iphone.userData;
const zp = zones.phrase;
const cartePhrase = (() => {
  const { c, x, t } = toile(Math.round(zp.width * 3), Math.round(zp.height * 3));
  x.beginPath();
  x.roundRect(0, 0, c.width, c.height, 28 * 3);
  x.clip();
  x.drawImage(
    imgs['tel-phrase1'],
    zp.x * 3,
    zp.y * 3,
    zp.width * 3,
    zp.height * 3,
    0,
    0,
    c.width,
    c.height,
  );
  t.needsUpdate = true;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(zp.width * Q.pt, zp.height * Q.pt),
    new THREE.MeshBasicMaterial({ map: t, transparent: true, toneMapped: false }),
  );
  const o = toile(512, 256);
  o.x.filter = 'blur(26px)';
  o.x.fillStyle = 'rgba(4,20,14,1)';
  o.x.beginPath();
  o.x.roundRect(70, 60, 372, 136, 40);
  o.x.fill();
  o.t.needsUpdate = true;
  const ombre = new THREE.Mesh(
    new THREE.PlaneGeometry(zp.width * Q.pt * 1.36, zp.height * Q.pt * 1.75),
    new THREE.MeshBasicMaterial({
      map: o.t,
      transparent: true,
      toneMapped: false,
      depthWrite: false,
    }),
  );
  const y = Q.eH / 2 - (59 + zp.y + zp.height / 2) * Q.pt;
  m.renderOrder = 9;
  ombre.renderOrder = 8;
  gTel.add(ombre, m);
  return { m, ombre, y };
})();

/** Dégradé des boutons de l'appli, pour la barre de niveau du micro. */
const degrade = (x, x0, x1) => {
  const g = x.createLinearGradient(x0, 0, x1, 0);
  g.addColorStop(0, '#2b7a5c');
  g.addColorStop(0.45, '#1f5c47');
  g.addColorStop(1, '#0f3d2e');
  return g;
};
const T = {
  lien: M('s15', 2) + 0.42,
  accord: M('s15', 2) + 0.5,
  cases: [0, 1, 2, 3].map((i) => M('s16', 0) + 0.1 + i * 0.2),
  phrase: FM('s16') + 0.3,
  micro: M('s18', 0) + 0.1,
  stop: M('s19') - 0.24,
  valider: M('s19') + 0.36,
};
T.enreg = T.micro + 0.12;
T.correct = T.stop + 0.12;
T.suite = T.valider + 0.12;
T.p25 = M('s20', 0) + 0.14;
T.p58 = T.p25 + 0.26;
/** Voix de la personne qui enregistre : enveloppe inventée, comme une phrase dite calmement. */
const parole = (t) => {
  const u = t - (T.enreg + 0.5);
  if (u < 0 || t > T.stop - 0.12) return 0;
  return (
    borne(0.52 + 0.34 * Math.sin(u * 15.5) * Math.sin(u * 5.1 + 0.6) + 0.2 * Math.sin(u * 31)) *
    borne(u / 0.12)
  );
};
const etats = [
  [-1, 'tel-accueil'],
  [T.accord, 'tel-accord0', 'pousse'],
  ...T.cases.map((c, i) => [c + 0.06, `tel-accord${i + 1}`]),
  [T.phrase, 'tel-phrase1', 'pousse'],
  [T.enreg, 'tel-enreg0'],
  [T.enreg + 1, 'tel-enreg1'],
  [T.enreg + 2, 'tel-enreg2'],
  [T.correct, 'tel-correct'],
  [T.suite, 'tel-phrase2', 'pousse'],
  [T.p25, 'tel-phrase25', 'pousse'],
  [T.p58, 'tel-phrase58', 'pousse'],
];
const touches = [
  [T.lien, 220, zones.participer.y + 28],
  ...T.cases.map((c, i) => [c, zones.cases[i].x + 14, zones.cases[i].y + 14]),
  [T.micro, 220, zones.micro.y + 64],
  [T.stop, 220, zones.micro.y + 64],
  [T.valider, 220, zones.valider.y + 36],
];
function dessinerTel(t) {
  const { x } = eT;
  let i = etats.length - 1;
  while (i > 0 && etats[i][0] > t) i--;
  const [d0, nom, mode] = etats[i];
  const h = 177;
  x.fillStyle = '#f7f4ea';
  x.fillRect(0, 0, 1320, 2868);
  const k = mode === 'pousse' ? E.expo(av(t, d0, d0 + (d0 >= T.suite ? 0.3 : 0.46))) : 1;
  if (k < 1) {
    x.drawImage(imgs[etats[i - 1][1]], -1320 * 0.3 * k, h, 1320, 2691);
    x.fillStyle = `rgba(15,40,30,${0.12 * k})`;
    x.fillRect(0, h, 1320, 2691);
    x.shadowColor = 'rgba(7,29,22,.3)';
    x.shadowBlur = 60;
    x.fillStyle = '#f7f4ea';
    x.fillRect(1320 * (1 - k), h, 1320, 2691);
    x.shadowColor = 'transparent';
  }
  x.drawImage(imgs[nom], 1320 * (1 - k), h, 1320, 2691);
  if (nom.startsWith('tel-enreg')) {
    const n = zones.niveau;
    const v = parole(t) * n.width;
    if (v > 1) {
      x.save();
      x.beginPath();
      x.roundRect(n.x * 3, h + n.y * 3, n.width * 3, n.height * 3, 24);
      x.clip();
      x.fillStyle = degrade(x, n.x * 3, (n.x + v) * 3);
      x.fillRect(n.x * 3, h + n.y * 3, v * 3, n.height * 3);
      x.restore();
    }
  }
  // La phrase est « sortie » de l'écran : sa place reste en creux.
  const sortie = levee(t);
  if (sortie > 0.01 && nom === 'tel-phrase1') {
    x.fillStyle = `rgba(233,227,208,${borne(sortie * 3)})`;
    x.beginPath();
    x.roundRect(zp.x * 3 + 3, h + zp.y * 3 + 3, zp.width * 3 - 6, zp.height * 3 - 6, 80);
    x.fill();
  }
  for (const [d, px, py] of touches) {
    const u = t - (d - 0.16);
    if (u < 0 || u > 0.46) continue;
    const p = E.sortie(borne(u / 0.16));
    const f = 1 - av(u, 0.2, 0.44);
    x.fillStyle = `rgba(17,17,17,${0.24 * p * f})`;
    x.beginPath();
    x.arc(px * 3, h + py * 3, mix(44, 30, p) * 3, 0, 7);
    x.fill();
    x.strokeStyle = `rgba(255,255,255,${0.9 * p * f})`;
    x.lineWidth = 8;
    x.beginPath();
    x.arc(px * 3, h + py * 3, mix(30, 62, E.sortie(av(u, 0.14, 0.44))) * 3, 0, 7);
    x.stroke();
  }
  // Barre d'état de l'iPhone et trait du bas.
  x.fillStyle = '#0b0b0b';
  x.font = '600 51px InterV';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText('9:41', 207, 98);
  for (let j = 0; j < 4; j++) {
    x.beginPath();
    x.roundRect(1040 + j * 15, 112 - 9 - j * 7.5, 10, 10 + j * 7.5, 3);
    x.fill();
  }
  x.lineWidth = 8.5;
  x.strokeStyle = '#0b0b0b';
  x.lineCap = 'butt';
  for (const r of [36, 23]) {
    x.beginPath();
    x.arc(1141, 116, r, -Math.PI * 0.75, -Math.PI * 0.25);
    x.stroke();
  }
  x.beginPath();
  x.moveTo(1141, 116);
  x.arc(1141, 116, 13, -Math.PI * 0.75, -Math.PI * 0.25);
  x.fill();
  x.lineWidth = 3.4;
  x.strokeStyle = 'rgba(11,11,11,.4)';
  x.beginPath();
  x.roundRect(1190, 80, 72, 36, 12);
  x.stroke();
  x.beginPath();
  x.roundRect(1195, 85, 62, 26, 7.5);
  x.fill();
  x.beginPath();
  x.roundRect(1266, 91, 5, 14, 3);
  x.fill();
  x.beginPath();
  x.roundRect(660 - 216, 2868 - 39, 432, 15, 8);
  x.fill();
  // Reprise : l'écran s'éteint, puis revient au même endroit.
  const nuit = cle(t, [
    [M('s23', 1), 0],
    [M('s23', 1) + 0.16, 1, E.lin],
    [M('s23', 3) - 0.05, 1],
    [M('s23', 3) + 0.2, 0, E.sortie],
  ]);
  if (nuit > 0) {
    x.fillStyle = `rgba(3,4,4,${nuit})`;
    x.fillRect(0, 0, 1320, 2868);
  }
  const rep = av(t, M('s23', 3) + 0.05, M('s23', 3) + 0.4);
  if (rep > 0) {
    const pu = 1 + 0.05 * Math.sin(t * 9) * (1 - av(t, M('s23', 5), M('s23', 5) + 0.5));
    x.strokeStyle = `rgba(245,130,56,${rep})`;
    x.lineWidth = 11;
    x.beginPath();
    x.roundRect(660 - 640 * pu, h + 2, 1280 * pu, 124, 50);
    x.stroke();
  }
  eT.t.needsUpdate = true;
}
/** Hauteur de la phrase au-dessus de l'écran (0 : posée, 1 : sortie). */
const levee = (t) =>
  cle(t, [
    [M('s17', 1) - 0.12, 0],
    [M('s17', 2) + 0.42, 1, E.rebond],
    [FM('s17') + 0.05, 1],
    [M('s18', 0) - 0.1, 0, E.io],
  ]);

function dessinerPc(t) {
  const { x } = eP;
  if (t < S.s15 + 1) {
    x.drawImage(imgs['equipe-ecoute'], 0, 0, 2560, 1600);
    // Lecture en cours : les barres déjà écoutées passent au vert, comme dans l'appli.
    const [, , ox, oy, ow, oh] = zonesEq.enfants[1];
    const p = av(t, M('s13', 1), S.s15 - 0.4);
    if (p > 0) {
      onde2 ??= lue(ox, oy, ow, oh);
      x.save();
      x.beginPath();
      x.rect(ox * 2, oy * 2, ow * 2 * p, oh * 2);
      x.clip();
      x.drawImage(onde2, ox * 2, oy * 2);
      x.restore();
      x.fillStyle = '#f58238';
      x.fillRect((ox + ow * p) * 2 - 3, oy * 2, 6, oh * 2);
      // Bouton « pause » pendant la lecture.
      const [, , jx, jy, jw] = zonesEq.enfants[0];
      x.fillStyle = '#0f3d2e';
      x.beginPath();
      x.arc((jx + jw / 2) * 2, (jy + jw / 2) * 2, jw - 1, 0, 7);
      x.fill();
      x.fillStyle = '#fff';
      for (const s of [-1, 1]) {
        x.beginPath();
        x.roundRect((jx + jw / 2) * 2 + s * 10 - 5, (jy + jw / 2) * 2 - 17, 10, 34, 3);
        x.fill();
      }
    }
  } else {
    const clic = M('s21', 4) + 0.02;
    const e = t - clic;
    x.drawImage(
      imgs[e < 0 ? 'pc-phrase1' : `pc-enreg${Math.min(2, Math.floor(e))}`],
      0,
      0,
      2560,
      1600,
    );
    const n = zonesPc.niveau;
    if (e > 0.35) {
      const v =
        borne(0.5 + 0.32 * Math.sin(e * 14) * Math.sin(e * 4.3 + 0.5) + 0.2 * Math.sin(e * 27)) *
        n.width;
      x.save();
      x.beginPath();
      x.roundRect(n.x * 2, n.y * 2, n.width * 2, n.height * 2, 16);
      x.clip();
      x.fillStyle = degrade(x, n.x * 2, (n.x + v) * 2);
      x.fillRect(n.x * 2, n.y * 2, v * 2, n.height * 2);
      x.restore();
    }
    // Curseur de souris.
    const k = E.io(av(t, clic - 0.75, clic - 0.06));
    const mx = mix(2050, (zonesPc.micro.x + 74) * 2, k);
    const my = mix(1350, (zonesPc.micro.y + 78) * 2, k);
    x.save();
    x.translate(mx, my);
    const q = 3.5 * (1 - 0.16 * Math.exp(-(((e - 0.02) / 0.07) ** 2)));
    x.scale(q, q);
    x.shadowColor = 'rgba(0,0,0,.35)';
    x.shadowBlur = 8;
    x.fillStyle = '#111';
    x.strokeStyle = '#fff';
    x.lineWidth = 2;
    x.beginPath();
    x.moveTo(0, 0);
    x.lineTo(0, 22);
    x.lineTo(5.4, 17);
    x.lineTo(9, 25);
    x.lineTo(12.6, 23.4);
    x.lineTo(9.2, 15.6);
    x.lineTo(16, 15.6);
    x.closePath();
    x.fill();
    x.stroke();
    x.restore();
  }
  eP.t.needsUpdate = true;
}
let onde2 = null;
function lue(ox, oy, ow, oh) {
  const c = document.createElement('canvas');
  c.width = ow * 2;
  c.height = oh * 2;
  const x = c.getContext('2d');
  x.drawImage(imgs['equipe-ecoute'], ox * 2, oy * 2, ow * 2, oh * 2, 0, 0, c.width, c.height);
  const im = x.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < im.data.length; i += 4) {
    const k = borne((im.data[i + 2] - 196) / (228 - 196));
    im.data[i] = mix(15, 247, k);
    im.data[i + 1] = mix(61, 244, k);
    im.data[i + 2] = mix(46, 234, k);
  }
  x.putImageData(im, 0, 0);
  return c;
}

// Textes de ces scènes.
texte({
  l: ['Mais pour apprendre', 'nos langues,'],
  y: 236,
  t: [0, 1, 2, 3, 4].map((i) => M('s13', i)),
  out: M('s14') - 0.32,
  dur: 0.2,
  taille: 96,
  coul: 'var(--vert)',
  poids: 780,
});
texte({
  l: ['Murya doit les entendre.'],
  y: 448,
  t: [5, 6, 7, 8].map((i) => M('s13', i)),
  out: M('s14') - 0.32,
  dur: 0.2,
  taille: 80,
  coul: 'var(--vert2)',
  poids: 700,
});
texte({
  l: ['Elle a besoin', 'de *vos* *voix.*'],
  y: 236,
  t: mots.s14.map((m) => m.t),
  out: S.s15 - 0.36,
  taille: 142,
  coul: 'var(--vert)',
  poids: 800,
});

const etapes = [
  ['Ouvrez le lien', M('s15'), M('s16') - 0.33],
  ['Donnez votre accord', M('s16'), M('s17') - 0.33],
  ['Lisez la phrase', M('s17'), M('s18') - 0.33],
  ['Dites-la en zarma', M('s18'), M('s19') - 0.33],
  ['Validez', M('s19'), M('s20') - 0.28],
].map(([w, d, f], i) => ({
  d: el('etape', `<span class="n">${i + 1}</span><span>${w}</span>`, { top: '196px' }),
  t0: d,
  t1: f,
}));
const tout = texte({
  l: ["C'est tout~!"],
  y: 168,
  t: [M('s20', 0), M('s20', 1)],
  out: S.s21 - 0.14,
  taille: 142,
  poids: 800,
});
void tout;
const coche =
  '<svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="#f7f4ea" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.8 9.6 18 19.5 7"/></svg>';
const atouts = [
  ['Sur téléphone ou ordinateur', M('s21', 1) - 0.1],
  ['Sans créer de compte', M('s22', 0) - 0.05],
  ['Reprenez quand vous voulez', M('s23', 2) - 0.1],
].map(([w, d], i) => ({
  d: el('atout', `<span class="v">${coche}</span><span>${w}</span>`, { top: `${148 + i * 112}px` }),
  t0: d,
}));

// Petites voix qui rejoignent Murya.
const voix = Array.from({ length: 22 }, (_, i) => {
  const g = -0.12 + (i / 21) * (Math.PI + 0.24) + (alea() - 0.5) * 0.12; // côtés et bas, jamais devant le titre
  return {
    x: 540 + Math.cos(g) * (820 + alea() * 200),
    y: 1120 + Math.sin(g) * (1050 + alea() * 200),
    d: M('s14', 0) - 0.12 + alea() * 0.6,
    l: 96 + alea() * 70,
    o: i % 4 === 0,
    r: (alea() - 0.5) * 0.7,
  };
});

const portT = {
  x: [
    [S.s13 - 0.1, 540],
    [S.s15 - 0.1, 540],
    [S.s21 - 0.35, 1500],
    [S.s21 + 0.75, 556, E.expo],
    [S.s24, 566, E.lin],
  ],
  y: [
    [S.s13 - 0.15, 2700],
    [S.s13 + 0.85, 1135, E.expo],
    [M('s13', 5) + 0.2, 1205],
    [M('s14') - 0.1, 1200],
    [M('s14', 2), 1160],
    [S.s15 - 0.62, 1160],
    [S.s15 - 0.02, -900, E.entree],
    [S.s15, 1150, E.lin],
    [S.s21 - 0.36, 1140],
    [S.s21 + 0.75, 1062, E.expo],
    [S.s24 - 0.2, 1054, E.lin],
    [S.s24 + 0.22, 2900, E.entree],
  ],
  d: [
    [S.s13 - 0.15, 190],
    [S.s13 + 0.9, 166, E.expo],
    [M('s13', 5) + 0.3, 149],
    [M('s14') - 0.1, 146],
    [M('s14', 2), 166],
    [S.s15, 170],
    [S.s21 - 0.36, 195],
    [S.s21 + 0.75, 172, E.expo],
    [S.s24, 167, E.lin],
  ],
  ry: [
    [S.s13 - 0.15, 0.75],
    [S.s13 + 1.0, -0.17, E.expo],
    [M('s13', 5) + 0.3, 0.09],
    [M('s14', 2), -0.12],
    [S.s15, -0.3],
    [S.s21 - 0.36, -0.95],
    [S.s21 + 0.85, -0.27, E.expo],
    [S.s24, -0.18, E.lin],
  ],
  rx: [
    [S.s13 - 0.15, 0.5],
    [S.s13 + 0.9, 0.16, E.expo],
    [M('s13', 5) + 0.2, 0.12],
    [S.s15, 0.2],
    [S.s21, 0.2],
    [S.s24, 0.17],
  ],
  o: [
    [S.s13 + 0.02, 4],
    [S.s13 + 0.95, 108, E.io],
    [S.s15, 108],
    [S.s21 - 0.3, 70],
    [S.s21 + 0.8, 109, E.expo],
  ],
};
const telT = {
  x: [
    [S.s15 - 0.6, 540],
    [S.s21 - 0.1, 540],
    [S.s21 + 0.75, 292, E.expo],
    [S.s24, 284, E.lin],
  ],
  y: [
    [S.s15 - 0.62, 2750],
    [S.s15 + 0.42, 1130, E.expo],
    [S.s21 - 0.1, 1130],
    [S.s21 + 0.75, 1394, E.expo],
    [S.s24 - 0.2, 1386, E.lin],
    [S.s24 + 0.22, 2700, E.entree],
  ],
  d: [
    [S.s15 - 0.62, 44],
    [S.s15 + 0.5, 53.5, E.expo],
    [M('s16'), 53],
    [M('s17'), 53],
    [M('s18') + 0.2, 52],
    [T.stop - 0.2, 47.5, E.doux],
    [T.valider, 52],
    [S.s21 - 0.1, 54],
    [S.s21 + 0.75, 79, E.expo],
    [S.s24, 77.5, E.lin],
  ],
  ry: [
    [S.s15 - 0.62, 3.75],
    [S.s15 - 0.2, 3.5, E.lin],
    [S.s15 + 0.72, -0.34, E.io],
    [M('s16'), -0.27, E.lin],
    [T.phrase + 0.1, -0.12],
    [M('s17', 2) + 0.3, 0.3],
    [FM('s17'), 0.26],
    [T.micro, -0.05],
    [T.stop, -0.2, E.doux],
    [T.valider + 0.1, 0.1],
    [S.s21 - 0.1, 0.02],
    [S.s21 + 0.8, 0.36, E.expo],
    [S.s24, 0.28, E.lin],
  ],
  rx: [
    [S.s15 - 0.62, -0.22],
    [S.s15 + 0.7, 0.02],
    [M('s17', 1), -0.02],
    [M('s17', 2) + 0.3, -0.16],
    [FM('s17') + 0.2, -0.12],
    [T.micro, 0.03],
    [T.stop, 0.08],
    [S.s21, 0],
    [S.s24, -0.03],
  ],
  rz: [
    [S.s15 - 0.62, -0.42],
    [S.s15 + 0.75, 0.03, E.expo],
    [M('s17', 2), -0.035],
    [T.micro, 0.02],
    [S.s21, 0],
    [S.s21 + 0.8, -0.03, E.expo],
  ],
};
function poser3d(t) {
  cam.position.set(0, 0, 0);
  cam.rotation.set(0, 0, 0);
  const vPc = (t > S.s13 - 0.12 && t < S.s15) || (t > S.s21 - 0.34 && t < S.s24 + 0.24);
  const vTel = t > S.s15 - 0.62 && t < S.s24 + 0.24;
  portable.visible = vPc;
  gTel.visible = vTel;
  if (vPc) {
    placer(portable, cle(t, portT.x), cle(t, portT.y), cle(t, portT.d));
    portable.rotation.set(cle(t, portT.rx), cle(t, portT.ry), 0);
    portable.userData.ouvrir(cle(t, portT.o));
    const f = 0.1 * Math.sin(t * 1.3);
    portable.position.y += f - 4.2;
  }
  if (vTel) {
    placer(gTel, cle(t, telT.x), cle(t, telT.y), cle(t, telT.d));
    gTel.position.y += 0.09 * Math.sin(t * 1.6);
    gTel.rotation.set(
      cle(t, telT.rx) + 0.012 * Math.sin(t * 1.1),
      cle(t, telT.ry) + 0.016 * Math.sin(t * 0.9),
      cle(t, telT.rz),
    );
    // Appuis : le téléphone recule à peine sous le doigt.
    for (const [d] of touches) gTel.position.z -= 0.22 * Math.exp(-(((t - d) / 0.075) ** 2));
    const l = levee(t);
    cartePhrase.m.visible = cartePhrase.ombre.visible = l > 0.004;
    const e = 1 + 0.17 * l;
    cartePhrase.m.position.set(0, cartePhrase.y + 0.25 * l, Q.D / 2 + 0.02 + 3.1 * l);
    cartePhrase.m.scale.set(e, e, 1);
    cartePhrase.ombre.position.set(0.1 * l, cartePhrase.y - 0.55 * l, Q.D / 2 + 0.018);
    cartePhrase.ombre.scale.set(1 + 0.06 * l, 1 + 0.1 * l, 1);
    cartePhrase.ombre.material.opacity = 0.5 * borne(l);
  }
}
let actif3d = false;
function scenes3d(t) {
  svg.style.display = 'none';
  // Décors.
  if (t < S.s15 - 0.5) {
    if (t < S.s13 + 0.6) {
      scene4(t);
      b.save();
      const kf = av(t, S.s13 - 0.04, S.s13 + 0.2);
      if (kf > 0) b.clearRect(0, 0, L, H);
      b.restore();
      const cc = camCarte(t);
      volet(
        a,
        av(t, S.s13 - 0.06, S.s13 + 0.58),
        540 + (carte.niamey[0] - cc.cx) * cc.z,
        cc.Y + (carte.niamey[1] - cc.cy) * cc.z,
        'ivoire',
        t,
      );
    } else fond(a, 'ivoire', t);
  } else if (t < S.s21 - 0.1) {
    fond(a, 'ivoire', t);
    volet(a, av(t, S.s15 - 0.46, S.s15 + 0.3), 540, 1980, 'vert', t);
    // Ondes derrière le téléphone pendant que la personne parle.
    const p = av(t, T.enreg, T.enreg + 0.3) * (1 - av(t, T.stop - 0.1, T.stop + 0.35));
    const lueur = E.sortie(av(t, S.s15 + 0.1, S.s15 + 0.8));
    const g = a.createRadialGradient(540, 1100, 100, 540, 1100, 900);
    g.addColorStop(0, `rgba(122,205,166,${0.34 * lueur})`);
    g.addColorStop(1, 'rgba(122,205,166,0)');
    a.fillStyle = g;
    a.fillRect(0, 0, L, H);
    if (p > 0)
      for (let i = 0; i < 6; i++) {
        const u = (t * 0.62 + i / 6) % 1;
        a.strokeStyle = `rgba(247,244,234,${0.42 * (1 - u) ** 1.4 * p * (0.45 + 0.55 * parole(t))})`;
        a.lineWidth = 20 * (1 - u) + 4;
        a.beginPath();
        a.arc(540, 1130, 380 + u * 860, 0, 7);
        a.stroke();
      }
  } else if (t < S.s24 - 0.06) {
    fond(a, 'vert', t);
    volet(a, av(t, S.s21 - 0.08, S.s21 + 0.56), 540, 1130, 'ivoire', t);
  }
  dessinerTel(t);
  dessinerPc(t);
  const vite =
    t < S.s13 + 1.1 ||
    (t > S.s15 - 0.7 && t < S.s15 + 0.9) ||
    (t > S.s21 - 0.4 && t < S.s21 + 0.9) ||
    t > S.s24 - 0.1;
  R3.image(s3, cam, t, poser3d, { n: window.QUALITE ?? (vite ? 48 : 12), obturateur: 1 / 60 });
  actif3d = true;

  // Petites voix qui filent vers l'ordinateur.
  for (const v of voix) {
    const u = av(t, v.d, v.d + 0.86);
    if (u <= 0 || u >= 1) continue;
    const k = E.entree(u) * 0.55 + E.io(u) * 0.45;
    const e = mix(1.15, 0.2, k);
    b.save();
    b.globalAlpha = borne(u * 6) * (1 - av(u, 0.86, 1));
    b.translate(mix(v.x, 540, k), mix(v.y, 960, k));
    b.rotate(v.r * (1 - k));
    b.scale(e, e);
    b.shadowColor = 'rgba(7,29,22,.3)';
    b.shadowBlur = 26;
    b.shadowOffsetY = 12;
    b.fillStyle = v.o ? '#f58238' : '#0f3d2e';
    b.beginPath();
    b.roundRect(-v.l - 34, -48, v.l * 2 + 68, 96, 48);
    b.fill();
    b.shadowColor = 'transparent';
    onde(b, {
      t: t + v.d * 7,
      x: 0,
      y: 0,
      l: v.l * 2,
      n: Math.round(v.l / 7),
      amp: 0.9,
      h: 60,
      ep: 6,
      coul: '#f7f4ea',
      forme: () => 1,
    });
    b.restore();
  }
  // Étapes et atouts.
  for (const e of etapes) {
    const k = E.expo(av(t, e.t0 - 0.12, e.t0 + 0.42));
    const f = E.entree(av(t, e.t1, e.t1 + 0.18));
    const vis = t > e.t0 - 0.12 && f < 1;
    e.d.style.display = vis ? '' : 'none';
    if (!vis) continue;
    e.d.style.opacity = borne(k * 1.6) * (1 - f);
    e.d.style.transform = `translateY(${(1 - k) * 80 - f * 60}px)`;
    e.d.firstChild.style.transform = `scale(${E.rebond(av(t, e.t0 - 0.05, e.t0 + 0.4))})`;
  }
  const fin = E.entree(av(t, S.s24 - 0.24, S.s24 + 0.02));
  for (const e of atouts) {
    const vis = t > e.t0 - 0.02 && fin < 1;
    e.d.style.display = vis ? '' : 'none';
    if (!vis) continue;
    const k = E.expo(av(t, e.t0, e.t0 + 0.55));
    e.d.style.opacity = borne(k * 1.8) * (1 - fin);
    e.d.style.transform = `translate(${(1 - k) * -110}px, ${-fin * 60}px)`;
    e.d.firstChild.style.transform = `scale(${E.ressort(av(t, e.t0 + 0.06, e.t0 + 0.8))})`;
    e.d.querySelector('path').setAttribute('stroke-dasharray', '24');
    e.d
      .querySelector('path')
      .setAttribute('stroke-dashoffset', 24 * (1 - E.sortie(av(t, e.t0 + 0.18, e.t0 + 0.5))));
  }
}

// ================================================================== scènes 8 et 9 : l'appel et la signature
texte({
  l: ["C'est bénévole,"],
  y: 236,
  t: [0, 1].map((i) => M('s24', i)),
  out: M('s25') - 0.3,
  taille: 116,
  poids: 790,
});
texte({
  l: ['et chaque voix compte.'],
  y: 370,
  t: [2, 3, 4, 5].map((i) => M('s24', i)),
  out: M('s25') - 0.3,
  taille: 92,
  poids: 780,
});
texte({
  l: ['Prêtez la *vôtre.*'],
  y: 270,
  t: mots.s25.map((m) => m.t),
  out: S.s26 - 0.12,
  taille: 142,
  poids: 800,
});
const SY = [540, 1090, 1.62]; // grand symbole fait de voix
const grains = [];
{
  const p = logo.symbole.slice(0, 3).map((d) => new Path2D(d));
  const pas = 15.2;
  for (let y = 97, j = 0; y < 590; y += pas * 0.866, j++)
    for (let x = 315 + (j % 2) * (pas / 2); x < 820; x += pas)
      if (p.some((q) => a.isPointInPath(q, x, y))) {
        const g = alea() * Math.PI * 2;
        const r = 1000 + alea() * 700;
        grains.push({
          x,
          y,
          ox: Math.cos(g) * r,
          oy: Math.sin(g) * r,
          d: (Math.hypot(x - PT[0], y - PT[1]) / 480) * 1.05 + alea() * 0.55,
          ph: alea() * 9,
          c: alea() < 0.14,
        });
      }
}
texte({
  l: ['Une voix.'],
  y: 1088,
  t: [0, 1].map((i) => M('s27', i)),
  out: 99,
  taille: 92,
  poids: 760,
});
texte({
  l: ['Des langues.'],
  y: 1196,
  t: [0, 1].map((i) => M('s28', i)),
  out: 99,
  taille: 92,
  poids: 760,
});
texte({
  l: ['Un même avenir.'],
  y: 1304,
  t: [0, 1, 2].map((i) => M('s29', i)),
  out: 99,
  taille: 92,
  poids: 760,
});
const bouton = el('appel-final', 'Ouvrez le lien, prêtez votre voix', { top: '1556px' });
function scene8(t) {
  if (t < S.s24 + 0.5) {
    fond(a, 'ivoire', t);
    volet(a, av(t, S.s24 - 0.08, S.s24 + 0.5), 540, 1090, 'nuit', t);
    if (t < S.s24 + 0.24) {
      dessinerTel(t);
      dessinerPc(t);
      R3.image(s3, cam, t, poser3d, { n: window.QUALITE ?? 48, obturateur: 1 / 60 });
      actif3d = true;
    }
  } else fond(a, 'nuit', t);
  for (const e of atouts) e.d.style.display = 'none';
  // Le symbole : des centaines de voix.
  const [cx, cy, s] = SY;
  const X = (x) => cx + (x - 565.5) * s;
  const Y = (y) => cy + (y - 341.5) * s;
  const pose = M('s25', 2) + 0.16; // le point orange (« la vôtre ») se pose
  const plein = E.doux(av(t, pose + 0.02, pose + 0.42));
  const choc = t > pose ? t - pose : -1;
  const vaguelette = t > pose ? 1 : 0;
  const signature = E.io(av(t, S.s26 - 0.12, S.s26 + 0.55));
  if (plein < 1)
    for (const g of grains) {
      const k = E.expo(av(t, S.s24 + 0.05 + g.d, S.s24 + 1.05 + g.d));
      if (k <= 0) continue;
      const scint = 0.72 + 0.28 * Math.sin(t * 7 + g.ph);
      a.globalAlpha =
        borne(k * 1.4) * scint * (1 - plein) * borne((Y(g.y) + g.oy * (1 - k) - 500) / 120);
      a.fillStyle = g.c ? '#f9a56c' : '#f7f4ea';
      a.beginPath();
      a.arc(X(g.x) + g.ox * (1 - k), Y(g.y) + g.oy * (1 - k), 7.6 * mix(0.6, 1, k), 0, 7);
      a.fill();
    }
  a.globalAlpha = 1;
  // Votre voix : le point qui manquait.
  const v = E.io(av(t, M('s25', 0) - 0.05, pose));
  if (v > 0 && choc < 0) {
    const [ex, ey] = [X(PT[0]), Y(PT[1])];
    const qx = mix(mix(900, 760, v), mix(760, ex, v), v);
    const qy = mix(mix(1990, 1500, v), mix(1500, ey, v), v);
    a.shadowColor = 'rgba(245,130,56,.9)';
    a.shadowBlur = 70;
    a.fillStyle = '#f58238';
    a.beginPath();
    a.ellipse(qx, qy, mix(34, 48 * s, v), mix(34, 73 * s, v), -0.05, 0, 7);
    a.fill();
    a.shadowColor = 'transparent';
  }
  if (vaguelette && choc < 1.1)
    for (let i = 0; i < 3; i++) {
      const R = 90 + (choc - i * 0.09) * 1300;
      if (R < 90) continue;
      a.strokeStyle = `rgba(245,130,56,${0.55 * Math.exp(-choc * 3.4)})`;
      a.lineWidth = 14 - i * 3;
      a.beginPath();
      a.arc(X(PT[0]), Y(PT[1]), R, 0, 7);
      a.stroke();
    }
  if (signature > 0)
    dessinerAnneaux(
      ...posPoint(540, 690, 0.86),
      t,
      (R) => R * mix(0.8, 1, signature),
      (R, x, y) =>
        0.15 * signature * borne(Math.hypot((x - 540) / 420, (y - 960) / 760) * 2.4 - 1.5),
    );
  // Du grand symbole au logo officiel.
  const s2 = mix(s, 0.86, signature);
  const cX = mix(cx + (563.5 - 565.5) * s, 540, signature);
  const cY = mix(cy + (473 - 341.5) * s, 690, signature);
  const saut = t > pose ? 0.05 * Math.exp(-9 * choc) * Math.cos(26 * choc) : 0;
  const teinte = E.doux(av(t, S.s26 - 0.05, S.s26 + 0.6));
  const c = `rgb(${Math.round(mix(245, 247, teinte))},${Math.round(mix(130, 244, teinte))},${Math.round(mix(56, 234, teinte))})`;
  poserLogo({
    X: cX,
    Y: cY,
    s: s2 * (1 + saut),
    ap: [t > pose - 0.001 ? 1 : 0, 1, 1, 1, E.expo(av(t, S.s26 + 0.3, S.s26 + 0.95))],
    point: c,
    op: t > pose - 0.001 ? 1 : 0,
    arcs: plein,
  });
  const kb = E.ressort(av(t, M('s29') + 0.1, M('s29') + 1.0));
  bouton.style.display = t > M('s29') + 0.1 ? '' : 'none';
  bouton.style.transform = `translateX(-50%) translateY(${(1 - kb) * 90}px) scale(${mix(0.8, 1, kb) * (1 + 0.012 * Math.sin((t - FM('s29')) * 5))})`;
  bouton.style.opacity = borne(kb * 2);
}

// ------------------------------------------------------------------ grain très léger (évite les bandes)
{
  const g = $('grain').getContext('2d');
  const im = g.createImageData(600, 1020);
  for (let i = 0; i < im.data.length; i += 4) {
    const v = alea() * 255;
    im.data[i] = im.data[i + 1] = im.data[i + 2] = v;
    im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
}

const elsScene3 = [...bulles.map((o) => o.d), avatar, cApp, cTel, ou];
const els3d = [...etapes.map((e) => e.d), ...atouts.map((e) => e.d)];
function aller(t) {
  t = Math.min(t, FIN);
  a.setTransform(1, 0, 0, 1, 0, 0);
  a.globalAlpha = 1;
  b.clearRect(0, 0, L, H);
  const avant3d = actif3d;
  actif3d = false;
  if (t < T_POINT - 0.03) {
    svg.style.display = 'none';
    scene1(t);
  } else if (t < S.s07 - 0.06) scene2(t);
  else if (t < S.s10 - 0.08) scene3(t);
  else if (t < S.s13 - 0.15) scene4(t);
  else if (t < S.s24 - 0.08) scenes3d(t);
  else scene8(t);
  if (t < S.s07 - 0.06 || t >= S.s10 - 0.08) for (const e of elsScene3) e.style.display = 'none';
  if (t < S.s13 - 0.15 || t >= S.s24 - 0.08) for (const e of els3d) e.style.display = 'none';
  if (t < S.s24 - 0.08) bouton.style.display = 'none';
  if (avant3d && !actif3d) R3.vider();
  $('c3d').style.display = actif3d ? '' : 'none';
  majTextes(t);
  $('grain').style.transform = `translate(${-((t * 977) % 60)}px, ${-((t * 1361) % 60)}px)`;
}
window.aller = aller;
window.FIN = FIN;
window.REPERES = {
  S,
  T,
  M: Object.fromEntries(Object.entries(mots).map(([k, v]) => [k, v.map((m) => [m.m, m.t])])),
};
aller(0);
window.pret = true;
