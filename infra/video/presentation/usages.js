// Scène 3 : ce que Murya fera demain.
//   3a  une application, ou une conversation WhatsApp : on lui parle, on lui écrit, elle répond
//   3b  quelqu'un parle en français : Murya le répète dans la langue choisie
//   3c  une affiche à la banque : une photo, et Murya la lit à voix haute
// Ces écrans sont des maquettes, car l'IA n'existe pas encore. Ceux de la collecte (scènes 5 à 7) sont les vrais.
import * as THREE from 'three';

export function creerUsages(o) {
  const {
    a,
    b,
    S,
    M,
    FM,
    E,
    av,
    mix,
    borne,
    cle,
    env,
    bruit,
    texte,
    el,
    fond,
    volet,
    dessinerAnneaux,
    pastille,
    logo,
    symbole,
    toile,
    eT,
    cam,
    gTel,
    portable,
    Q,
    placer,
    cartePhrase,
    rendre,
    barreEtat,
    scene2,
    svg,
  } = o;
  const x = eT.x;
  const PI2 = Math.PI * 2;

  // ---------------------------------------------------------------- moments
  const T = {
    flip1: [M('s07', 4) - 0.1, M('s07', 4) + 0.84],
    vocal: M('s08', 2) - 0.03,
    ecrit: M('s08', 6) - 0.03,
    rep: M('s09', 3) - 0.05,
    flip2: [S.t1 - 0.1, S.t1 + 0.86],
    brouille: M('t1', 7),
    langues: [M('t2', 5), M('t2', 7), M('t2', 9)].map((v) => v - 0.05),
    volet: M('t3', 0) - 0.16,
    choix: M('t3', 3) + 0.06,
    illisible: M('p1', 7) - 0.05,
    photo: S.p1 + 5 * 0.6, // sur un temps de la musique, pendant le mot « photo »
    vocal2: M('p3', 0) + 0.02,
    lit: M('p3', 3) - 0.05,
  };
  const mi = ([p, q]) => (p + q) / 2;

  // ---------------------------------------------------------------- trajectoire du téléphone
  const t2 = PI2;
  const t4 = PI2 * 2;
  const pose = {
    y: [
      [S.s07 - 0.12, 2800],
      [S.s07 + 0.85, 1290, E.expo],
      [T.flip1[0], 1284, E.lin],
      [T.flip1[1], 1318],
      [S.t1 - 0.1, 1306, E.lin],
      [T.flip2[1], 1652],
      [FM('t1') + 0.06, 1644, E.lin],
      [M('t2') + 0.52, 1316],
      [S.p1 - 0.2, 1306, E.lin],
      [S.p1 + 0.2, 2900, E.entree],
      [M('p2') - 0.3, 2900, E.lin],
      [M('p2') + 0.36, 1240, E.expo],
      [T.photo + 0.12, 1236, E.lin],
      [T.photo + 0.98, 1366],
      [FM('p3') + 0.03, 1350, E.lin],
      [S.s10 - 0.09, 2950, E.entree],
    ],
    d: [
      [S.s07 - 0.12, 40],
      [S.s07 + 0.95, 49, E.expo],
      [T.flip1[0], 48.4, E.lin],
      [mi(T.flip1), 52, E.sortie],
      [T.flip1[1], 45.6, E.doux],
      [S.t1 - 0.1, 44.4, E.lin],
      [mi(T.flip2), 51, E.sortie],
      [T.flip2[1], 46, E.doux],
      [FM('t1'), 45.6, E.lin],
      [M('t2') + 0.55, 45.6],
      [S.p1 - 0.2, 44.6, E.lin],
      [S.p1 + 0.2, 50],
      [M('p2') - 0.3, 46, E.lin],
      [M('p2') + 0.4, 50, E.expo],
      [T.photo + 0.12, 49.6, E.lin],
      [T.photo + 1, 45.4],
      [FM('p3'), 44.2, E.lin],
      [S.s10 - 0.1, 42],
    ],
    ry: [
      [S.s07 - 0.12, -1.7],
      [S.s07 + 1.0, -0.24, E.expo],
      [T.flip1[0], -0.16, E.lin],
      [T.flip1[1], t2 + 0.16, E.doux],
      [S.t1 - 0.1, t2 - 0.1, E.lin],
      [T.flip2[1], t4 + 0.1, E.doux],
      [FM('t1'), t4 + 0.04, E.lin],
      [M('t2') + 0.6, t4 - 0.13],
      [S.p1 - 0.2, t4 + 0.1, E.lin],
      [S.p1 + 0.2, t4 + 0.6],
      [M('p2') - 0.3, t4 - 0.7, E.lin],
      [M('p2') + 0.5, t4 + 0.05, E.expo],
      [T.photo + 0.12, t4 + 0.03, E.lin],
      [T.photo + 1.05, t4 - 0.15],
      [FM('p3'), t4 + 0.04, E.lin],
      [S.s10 - 0.09, t4 + 0.5, E.entree],
    ],
    rx: [
      [S.s07 - 0.12, -0.3],
      [S.s07 + 0.9, 0.03, E.expo],
      [mi(T.flip1), 0.1],
      [T.flip1[1], 0.02],
      [S.t1, 0],
      [mi(T.flip2), 0.1],
      [T.flip2[1], -0.02],
      [S.p1, 0.01],
      [M('p2') - 0.3, -0.25],
      [M('p2') + 0.4, 0, E.expo],
      [FM('p3'), 0.02],
    ],
    rz: [
      [S.s07 - 0.12, -0.35],
      [S.s07 + 0.95, 0.025, E.expo],
      [mi(T.flip1), -0.09],
      [T.flip1[1], -0.015],
      [S.t1, 0.015],
      [mi(T.flip2), 0.09],
      [T.flip2[1], 0.01],
      [S.p1, -0.01],
      [M('p2') - 0.3, 0.3],
      [M('p2') + 0.45, -0.012, E.expo],
      [FM('p3'), 0.014],
    ],
  };
  const visible = (t) =>
    (t > S.s07 - 0.1 && t < S.p1 + 0.22) || (t > M('p2') - 0.3 && t < S.s10 - 0.04);

  // ---------------------------------------------------------------- petits outils de dessin (unité : le point d'iPhone)
  let graine = 77;
  const alea = () => (graine = (graine * 48271) % 2147483647) / 2147483647;
  const ecrire = (
    c,
    s,
    X,
    Y,
    {
      t = 17,
      p = 400,
      coul = '#111b21',
      al = 'left',
      f = 'InterV',
      ls = 0,
      base = 'alphabetic',
    } = {},
  ) => {
    c.font = `${p} ${t}px ${f}`;
    c.letterSpacing = `${ls}px`;
    c.fillStyle = coul;
    c.textAlign = al;
    c.textBaseline = base;
    c.fillText(s.replaceAll("'", '’'), X, Y);
    c.letterSpacing = '0px';
  };
  const boite = (c, X, Y, W, Hh, R, coul, ombre) => {
    if (ombre) [c.shadowColor, c.shadowBlur, c.shadowOffsetY] = ombre;
    c.fillStyle = coul;
    c.beginPath();
    c.roundRect(X, Y, W, Hh, R);
    c.fill();
    c.shadowColor = 'transparent';
  };
  const rond = (c, X, Y, r, coul) => {
    c.fillStyle = coul;
    c.beginPath();
    c.arc(X, Y, r, 0, 7);
    c.fill();
  };
  const trait = (c, d, X, Y, taille, coul, ep = 2, plein = false) => {
    c.save();
    c.translate(X - taille / 2, Y - taille / 2);
    c.scale(taille / 24, taille / 24);
    c.lineWidth = (ep * 24) / taille;
    c.lineCap = c.lineJoin = 'round';
    c.strokeStyle = c.fillStyle = coul;
    const p = new Path2D(d);
    if (plein) c.fill(p);
    else c.stroke(p);
    c.restore();
  };
  const pSymb = logo.symbole.map((d) => new Path2D(d));
  const signe = (c, X, Y, taille, coul) => {
    c.save();
    c.translate(X - taille / 2, Y - taille / 2);
    c.scale(taille / 501, taille / 501);
    c.translate(-315, -91);
    c.fillStyle = coul;
    pSymb.forEach((p) => c.fill(p));
    c.restore();
  };
  const vert = (c, x0, y0, x1, y1) => {
    const g = c.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, '#2b7a5c');
    g.addColorStop(0.42, '#1f5c47');
    g.addColorStop(1, '#0f3d2e');
    return g;
  };
  const MICRO =
    'M12 14.5a3.5 3.5 0 0 0 3.5-3.5V5.5a3.5 3.5 0 0 0-7 0V11a3.5 3.5 0 0 0 3.5 3.5Zm6-3.5a6 6 0 0 1-12 0H4a8 8 0 0 0 7 7.93V22h2v-3.07A8 8 0 0 0 20 11h-2Z';
  const APPAREIL =
    'M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0z';
  const WA =
    'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z';

  /** Onde sonore dessinée en barres dans un écran. `v(i)` : hauteur de 0 à 1. */
  const barres = (c, X, Y, W, Hh, n, ep, v, coul) => {
    for (let i = 0; i < n; i++) {
      const h = Math.max(ep, Hh * borne(v(i)));
      c.fillStyle = typeof coul === 'function' ? coul(i) : coul;
      c.beginPath();
      c.roundRect(X + (i * (W - ep)) / (n - 1), Y - h / 2, ep, h, ep / 2);
      c.fill();
    }
  };
  const forme = (g, n) =>
    Array.from({ length: n }, (_, i) =>
      borne(
        0.16 +
          0.84 *
            Math.abs(Math.sin(i * 1.7 + g) * Math.sin(i * 0.53 + g * 2.1)) *
            (0.6 + 0.4 * Math.sin((Math.PI * i) / n)),
        0.12,
        1,
      ),
    );

  // ---------------------------------------------------------------- écran 1 : l'application de demain
  function ecranAppli(t) {
    const g = x.createLinearGradient(0, 0, 0, 956);
    g.addColorStop(0, '#fdfcf7');
    g.addColorStop(1, '#efe9d8');
    x.fillStyle = g;
    x.fillRect(0, 0, 440, 956);
    signe(x, 40, 98, 38, '#0f3d2e');
    ecrire(x, 'Murya', 66, 107, { t: 28, p: 800, coul: '#0f3d2e', f: 'Manrope', ls: -1 });
    boite(x, 296, 76, 122, 46, 23, '#fff', ['rgba(60,45,15,.16)', 40, 10]);
    ecrire(x, 'Zarma', 316, 106, { t: 20, p: 700, coul: '#0f3d2e', f: 'Manrope', ls: -0.4 });
    trait(x, 'M6 9l6 6 6-6', 396, 100, 20, '#1f5c47', 2.6);
    ecrire(x, 'Bonjour !', 220, 226, {
      t: 54,
      p: 800,
      coul: '#0f3d2e',
      al: 'center',
      f: 'Manrope',
      ls: -2.2,
    });
    ecrire(x, 'Je vous écoute.', 220, 272, {
      t: 29,
      p: 600,
      coul: '#1f5c47',
      al: 'center',
      f: 'Manrope',
      ls: -0.9,
    });
    const cy = 470;
    for (let i = 0; i < 3; i++) {
      const u = (t * 0.8 + i / 3) % 1;
      x.strokeStyle = `rgba(31,92,71,${0.34 * (1 - u)})`;
      x.lineWidth = 7 * (1 - u) + 1;
      x.beginPath();
      x.arc(220, cy, 96 + u * 74, 0, 7);
      x.stroke();
    }
    boite(x, 220 - 94, cy - 94, 188, 188, 94, vert(x, 140, cy - 80, 300, cy + 90), [
      'rgba(7,29,22,.4)',
      90,
      40,
    ]);
    trait(x, MICRO, 220, cy, 96, '#f7f4ea', 1, true);
    ecrire(x, 'Parlez', 220, 632, {
      t: 32,
      p: 780,
      coul: '#0f3d2e',
      al: 'center',
      f: 'Manrope',
      ls: -1,
    });
    boite(x, 24, 704, 306, 74, 37, '#fff', ['rgba(60,45,15,.16)', 50, 14]);
    ecrire(x, 'Ou écrivez ici…', 52, 750, {
      t: 24,
      p: 560,
      coul: '#7d8a80',
      f: 'Manrope',
      ls: -0.6,
    });
    boite(x, 344, 704, 74, 74, 37, '#fff', ['rgba(60,45,15,.16)', 50, 14]);
    trait(x, APPAREIL, 381, 741, 34, '#0f3d2e', 2.4);
  }

  // ---------------------------------------------------------------- écran 2 : la conversation WhatsApp
  const papier = document.createElement('canvas');
  papier.width = 1320;
  papier.height = 2868;
  {
    const c = papier.getContext('2d');
    c.fillStyle = '#f1eae0';
    c.fillRect(0, 0, 1320, 2868);
    c.scale(3, 3);
    const D = [
      'M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z',
      'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z',
      APPAREIL,
      'M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
      'M18 8h1a4 4 0 0 1 0 8h-1M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8zM6 1v3M10 1v3M14 1v3',
      'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM22 6l-10 7L2 6',
      'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0zM12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42',
      'M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z',
      'M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0zM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
      'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z',
      'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zM8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01',
    ];
    let n = 0;
    for (let j = 0; j < 20; j++)
      for (let i = 0; i < 9; i++) {
        c.save();
        c.translate(i * 54 + (j % 2) * 27 - 6 + (alea() - 0.5) * 12, j * 50 + (alea() - 0.5) * 12);
        c.rotate((alea() - 0.5) * 1.5);
        trait(
          c,
          D[(n += 1 + Math.floor(alea() * 4)) % D.length],
          0,
          0,
          24 + alea() * 8,
          'rgba(120,98,62,.17)',
          1.5,
        );
        c.restore();
      }
  }
  const coches = (c, X, Y, coul) => {
    c.lineWidth = 1.7;
    c.lineCap = c.lineJoin = 'round';
    c.strokeStyle = coul;
    c.stroke(new Path2D(`M${X} ${Y - 4}l3.6 3.7 7.4-8.2M${X + 6.6} ${Y - 0.9}l.9.6 7.4-8.2`));
  };
  function entete(c, statut, actif = 0) {
    c.fillStyle = 'rgba(251,250,248,.98)';
    c.fillRect(0, 0, 440, 124);
    c.fillStyle = 'rgba(0,0,0,.13)';
    c.fillRect(0, 123.4, 440, 0.6);
    trait(c, 'M15 19l-7-7 7-7', 22, 92, 30, '#111b21', 2.6);
    c.save();
    c.beginPath();
    c.arc(68, 92, 23, 0, 7);
    c.clip();
    c.fillStyle = vert(c, 48, 68, 90, 116);
    c.fillRect(40, 60, 60, 60);
    c.restore();
    signe(c, 68, 92, 27, '#f7f4ea');
    ecrire(c, 'Murya', 102, 89, { t: 22, p: 680, ls: -0.4 });
    ecrire(c, statut, 102, 110, {
      t: 16,
      coul: actif ? '#1a8f55' : '#667781',
      p: actif ? 520 : 400,
      ls: -0.2,
    });
  }
  function saisie(c, dy = 0) {
    c.save();
    c.translate(0, dy);
    c.fillStyle = 'rgba(247,246,243,.98)';
    c.fillRect(0, 862, 440, 100);
    trait(c, 'M12 5v14M5 12h14', 28, 894, 30, '#111b21', 2.2);
    boite(c, 54, 872, 280, 44, 22, '#fff');
    c.strokeStyle = 'rgba(0,0,0,.1)';
    c.lineWidth = 0.8;
    c.stroke();
    ecrire(c, 'Message', 74, 901, { t: 20, coul: '#8c979d' });
    trait(c, APPAREIL, 362, 894, 28, '#111b21', 2.1);
    trait(c, MICRO, 408, 894, 30, '#111b21', 1, true);
    c.restore();
  }
  /** Fond d'une bulle, avec sa petite pointe. */
  function bulle(c, X, Y, W, Hh, moi) {
    c.shadowColor = 'rgba(40,30,10,.2)';
    c.shadowBlur = 7;
    c.shadowOffsetY = 3;
    c.fillStyle = moi ? '#d9fdd3' : '#fff';
    c.beginPath();
    c.roundRect(X, Y, W, Hh, 18);
    c.fill();
    c.shadowColor = 'transparent';
    const bx = moi ? X + W : X;
    c.beginPath();
    const s = moi ? 1 : -1;
    c.moveTo(bx - s * 22, Y + Hh);
    c.quadraticCurveTo(bx - s * 2, Y + Hh + 1, bx + s * 7, Y + Hh + 1);
    c.quadraticCurveTo(bx - s * 1, Y + Hh - 7, bx, Y + Hh - 20);
    c.lineTo(bx - s * 22, Y + Hh - 20);
    c.closePath();
    c.fill();
  }
  /** Apparition d'une bulle : elle grandit depuis son coin. */
  function pop(c, k, X, Y, f) {
    if (k <= 0) return;
    c.save();
    c.globalAlpha = borne(k * 3);
    c.translate(X, Y);
    c.scale(mix(0.5, 1, k), mix(0.5, 1, k));
    c.translate(-X, -Y);
    f();
    c.restore();
  }
  function bulleTexte(c, lignes, Y, W, moi, heure = '9:41') {
    const Hh = 22 + lignes.length * 29 + (moi ? 16 : 14);
    const X = moi ? 440 - 16 - W : 16;
    bulle(c, X, Y, W, Hh, moi);
    lignes.forEach((l, i) => ecrire(c, l, X + 17, Y + 34 + i * 29, { t: 23, ls: -0.5 }));
    ecrire(c, heure, X + W - (moi ? 34 : 14), Y + Hh - 9, {
      t: 13.5,
      coul: '#667781',
      al: 'right',
    });
    if (moi) coches(c, X + W - 30, Y + Hh - 10, '#4fb6ec');
    return Hh;
  }
  const VW = 338;
  const VH = 100;
  /** Message vocal : avancée p de la lecture (0 à 1). */
  function bulleVoix(c, X, Y, { moi, p, duree, g, joue }) {
    bulle(c, X, Y, VW, VH, moi);
    const cx = moi ? X + 40 : X + VW - 40;
    c.save();
    c.beginPath();
    c.arc(cx, Y + 45, 27, 0, 7);
    c.clip();
    if (moi) {
      c.fillStyle = '#c7cfd3';
      c.fillRect(cx - 30, Y, 60, 90);
      rond(c, cx, Y + 38, 10.5, '#fff');
      c.beginPath();
      c.ellipse(cx, Y + 68, 19, 16, 0, 0, 7);
      c.fill();
    } else {
      c.fillStyle = vert(c, cx - 24, Y + 18, cx + 24, Y + 72);
      c.fillRect(cx - 30, Y, 60, 90);
    }
    c.restore();
    if (!moi) signe(c, cx, Y + 45, 31, '#f7f4ea');
    trait(c, MICRO, moi ? cx + 21 : cx - 21, Y + 64, 25, '#fff', 1, true);
    trait(c, MICRO, moi ? cx + 21 : cx - 21, Y + 64, 21, moi ? '#4fb6ec' : '#1daa61', 1, true);
    const bx = moi ? X + 86 : X + 26;
    if (joue) {
      boite(c, bx - 9, Y + 32, 7, 25, 2.5, '#54656f');
      boite(c, bx + 3, Y + 32, 7, 25, 2.5, '#54656f');
    } else
      trait(
        c,
        'M7 4.5v15a.8.8 0 0 0 1.2.7l12-7.5a.8.8 0 0 0 0-1.4l-12-7.5A.8.8 0 0 0 7 4.5z',
        bx,
        Y + 45,
        32,
        '#54656f',
        1,
        true,
      );
    const ox = bx + 22;
    const ow = moi ? VW - 126 : VW - 128;
    const f = forme(g, 34);
    barres(
      c,
      ox,
      Y + 45,
      ow,
      42,
      34,
      3.4,
      (i) => f[i],
      (i) => (i / 34 < p ? '#3f5a50' : moi ? '#9cc4a0' : '#b9c4c8'),
    );
    rond(c, ox + ow * p, Y + 45, 8, moi ? '#4fb6ec' : '#1daa61');
    ecrire(c, duree, ox, Y + 87, { t: 14.5, coul: '#667781' });
    ecrire(c, '9:41', moi ? X + VW - 34 : ox + ow, Y + 87, {
      t: 14.5,
      coul: '#667781',
      al: 'right',
    });
    if (moi) coches(c, X + VW - 30, Y + 86, '#4fb6ec');
  }
  const ressort = (t, d) => (t < d ? 0 : E.ressort(av(t, d, d + 0.7)));
  const Y_REP = 548; // réponse de Murya, première conversation
  function ecranChat1(t) {
    x.drawImage(papier, 0, 0, 440, 956);
    boite(x, 158, 140, 124, 32, 11, 'rgba(255,255,255,.92)', ['rgba(40,30,10,.12)', 5, 2]);
    ecrire(x, "Aujourd'hui", 220, 162, { t: 16, p: 500, coul: '#54656f', al: 'center' });
    bulleTexte(x, ['Bonjour, je suis Murya.', 'Je parle votre langue.'], 190, 286, false);
    pop(x, ressort(t, T.vocal), 424, 412, () =>
      bulleVoix(x, 440 - 16 - VW, 312, { moi: true, p: 0, duree: '0:06', g: 3.1 }),
    );
    pop(x, ressort(t, T.ecrit), 424, 526, () =>
      bulleTexte(x, ["Où refaire ma carte d'identité ?"], 428, 366, true),
    );
    const ecrit = t > T.ecrit + 0.35 && t < T.rep + 0.1;
    entete(x, ecrit ? 'enregistre un message vocal…' : 'en ligne', ecrit);
    saisie(x);
  }

  // ---------------------------------------------------------------- écran 3 : on vous parle français, Murya répète
  const NOMS3 = ['Kanouri', 'Wolof', 'Tamasheq', 'Haoussa'];
  function ecranTraduire(t) {
    const g = x.createLinearGradient(0, 0, 0, 956);
    g.addColorStop(0, '#fdfcf7');
    g.addColorStop(1, '#efe9d8');
    x.fillStyle = g;
    x.fillRect(0, 0, 440, 956);
    signe(x, 40, 98, 38, '#0f3d2e');
    ecrire(x, 'Murya', 66, 107, { t: 28, p: 800, coul: '#0f3d2e', f: 'Manrope', ls: -1 });
    // Ce qu'on vous dit.
    const ecoute =
      av(t, M('t1', 1), M('t1', 1) + 0.2) * (1 - av(t, FM('t1') - 0.05, FM('t1') + 0.2));
    boite(x, 20, 136, 400, 224, 38, '#fff', ['rgba(60,45,15,.16)', 60, 16]);
    ecrire(x, 'On vous parle en', 50, 184, {
      t: 24,
      p: 600,
      coul: '#6d776f',
      f: 'Manrope',
      ls: -0.6,
    });
    ecrire(x, 'Français', 48, 238, { t: 54, p: 800, coul: '#17356b', f: 'Manrope', ls: -2.2 });
    barres(
      x,
      50,
      304,
      340,
      74,
      40,
      4.6,
      (i) =>
        0.08 + 0.92 * ecoute * bruit(i * 1.1, t * 1.15) * Math.sin((Math.PI * (i + 1)) / 41) ** 0.5,
      '#17356b',
    );
    // Ce que Murya répète.
    const j = T.langues.findIndex((d, i) => t < (T.langues[i + 1] ?? 1e9));
    const debut = T.langues[0] - 0.24;
    const choisi = t > T.choix + 0.12;
    const i1 = choisi ? 3 : t < T.langues[0] ? -1 : j;
    const d1 = choisi ? T.choix + 0.12 : (T.langues[i1] ?? 0);
    boite(x, 20, 378, 400, 296, 38, vert(x, 40, 380, 400, 680), ['rgba(7,29,22,.42)', 80, 30]);
    ecrire(x, t < debut ? 'Murya écoute…' : 'Murya répète en', 50, 430, {
      t: 24,
      p: 600,
      coul: 'rgba(247,244,234,.78)',
      f: 'Manrope',
      ls: -0.6,
    });
    x.save();
    x.beginPath();
    x.rect(20, 440, 400, 92);
    x.clip();
    if (i1 >= 0) {
      const k = E.expo(av(t, d1, d1 + 0.36));
      if (k < 1 && (i1 > 0 || choisi))
        ecrire(x, NOMS3[choisi ? 2 : i1 - 1], 47, 508 - 90 * k, {
          t: 72,
          p: 800,
          coul: `rgba(247,244,234,${1 - k})`,
          f: 'Manrope',
          ls: -3,
        });
      ecrire(x, NOMS3[i1], 47, 508 + 92 * (1 - k), {
        t: 72,
        p: 800,
        coul: '#f9a56c',
        f: 'Manrope',
        ls: -3,
      });
    }
    x.restore();
    const att = 1 - av(t, debut - 0.05, debut + 0.15);
    for (let i = 0; i < 3 && att > 0; i++)
      rond(
        x,
        62 + i * 34,
        488 - 9 * Math.max(0, Math.sin(t * 7 - i * 0.9)),
        9.5,
        `rgba(249,165,108,${att * (0.55 + 0.45 * Math.max(0, Math.sin(t * 7 - i * 0.9)))})`,
      );
    const parle =
      av(t, T.langues[0] - 0.1, T.langues[0] + 0.1) * (1 - 0.75 * av(t, FM('t2'), FM('t2') + 0.25));
    barres(
      x,
      50,
      600,
      340,
      96,
      40,
      4.6,
      (i) =>
        0.07 +
        0.93 *
          parle *
          mix(0.35, 1, env(t)) *
          bruit(i * 1.3, t * 1.05) *
          Math.sin((Math.PI * (i + 1)) / 41) ** 0.5,
      'rgba(247,244,234,.95)',
    );
    boite(x, 306, 324, 90, 90, 45, '#f58238', ['rgba(60,30,5,.35)', 40, 14]);
    trait(x, 'M12 5v14M5 12l7 7 7-7', 351, 369, 46, '#fff', 4);
    boite(x, 74, 704, 292, 70, 35, '#fff', ['rgba(60,45,15,.16)', 50, 14]);
    ecrire(x, 'Changer de langue', 220, 748, {
      t: 25,
      p: 720,
      coul: '#0f3d2e',
      al: 'center',
      f: 'Manrope',
      ls: -0.7,
    });
    // Le choix de la langue.
    const kf = E.expo(av(t, T.volet, T.volet + 0.45));
    if (kf > 0) {
      x.fillStyle = `rgba(5,20,14,${0.42 * kf})`;
      x.fillRect(0, 0, 440, 956);
      x.save();
      x.translate(0, 560 * (1 - kf));
      boite(x, 0, 392, 440, 620, 44, '#fbf9f1', ['rgba(0,0,0,.35)', 90, -14]);
      boite(x, 192, 406, 56, 6, 3, 'rgba(15,61,46,.25)');
      ecrire(x, 'Votre langue', 220, 456, {
        t: 32,
        p: 800,
        coul: '#0f3d2e',
        al: 'center',
        f: 'Manrope',
        ls: -1.2,
      });
      [
        'Zarma',
        'Haoussa',
        'Kanouri',
        'Tamasheq',
        'Peul',
        'Wolof',
        'Bambara',
        'Swahili',
        'Yoruba',
        'Lingala',
      ].forEach((n, i) => {
        const X = 22 + (i % 2) * 202;
        const Y = 482 + Math.floor(i / 2) * 82;
        const s = n === 'Haoussa' && choisi;
        const kk = s ? E.ressort(av(t, T.choix + 0.12, T.choix + 0.7)) : 1;
        x.save();
        x.translate(X + 97, Y + 35);
        x.scale(s ? mix(0.93, 1, kk) : 1, s ? mix(0.93, 1, kk) : 1);
        boite(x, -97, -35, 194, 70, 24, s ? vert(x, -90, -35, 90, 35) : '#fff', [
          'rgba(60,45,15,.13)',
          26,
          8,
        ]);
        ecrire(x, n, s ? -14 : 0, 9, {
          t: 27,
          p: 740,
          coul: s ? '#f7f4ea' : '#0f3d2e',
          al: 'center',
          f: 'Manrope',
          ls: -0.8,
        });
        if (s) trait(x, 'M4.5 12.8 9.6 18 19.5 7', 70, 0, 28, '#f9a56c', 3.6);
        x.restore();
      });
      x.restore();
    }
    appui(t, T.choix, 22 + 202 + 97, 482 + 35);
  }
  /** Le doigt touche l'écran. */
  function appui(t, d, X, Y) {
    const u = t - (d - 0.16);
    if (u < 0 || u > 0.5) return;
    const p = E.sortie(borne(u / 0.16));
    const f = 1 - av(u, 0.24, 0.5);
    rond(x, X, Y, mix(44, 30, p), `rgba(17,17,17,${0.26 * p * f})`);
    x.strokeStyle = `rgba(255,255,255,${0.95 * p * f})`;
    x.lineWidth = 3;
    x.beginPath();
    x.arc(X, Y, mix(30, 62, E.sortie(av(u, 0.14, 0.48))), 0, 7);
    x.stroke();
  }

  // ---------------------------------------------------------------- l'affiche de la banque (900 × 1180)
  const AF = [
    ['BANQUE', 262, 130, 104, 800, '#ffffff', 'left', 8],
    ['Agence centrale', 264, 184, 42, 600, '#c9d6f2', 'left', 0],
    ['AVIS', 450, 432, 196, 800, '#17356b', 'center', 6],
    ['À LA CLIENTÈLE', 450, 516, 64, 780, '#17356b', 'center', 4],
    ["L'agence sera fermée", 450, 668, 72, 740, '#1c2230', 'center', -2],
    ['vendredi, toute la journée.', 450, 758, 60, 740, '#1c2230', 'center', -2],
    ['Elle ouvrira lundi,', 450, 890, 72, 740, '#1c2230', 'center', -2],
    ['à partir de 8 heures.', 450, 980, 72, 740, '#1c2230', 'center', -2],
    ['Merci de votre compréhension.', 450, 1098, 42, 600, '#6a7385', 'center', -0.5],
  ];
  const mesures = (() => {
    const c = document.createElement('canvas').getContext('2d');
    return AF.map(([s, X, , t, p, , al, ls]) => {
      c.font = `${p} ${t}px Manrope`;
      c.letterSpacing = `${ls}px`;
      const tot = c.measureText(s.replaceAll("'", '’')).width;
      const x0 = al === 'left' ? X : X - tot / 2;
      let i = 0;
      return {
        x0,
        tot,
        ms: s.split(' ').map((w) => {
          const d = c.measureText(s.slice(0, i).replaceAll("'", '’')).width;
          i += w.length + 1;
          return [w, x0 + d, c.measureText(w.replaceAll("'", '’')).width - ls];
        }),
      };
    });
  })();
  /** `ill(i, j)` : part illisible du mot j de la ligne i ; `lu(i)` : avancée de la lecture de la ligne i (−1 : pas encore). */
  function affiche(c, X, Y, W, ill, lu = () => -1, ombre = true) {
    c.save();
    c.translate(X, Y);
    c.scale(W / 900, W / 900);
    c.translate(-450, -590);
    if (ombre) {
      c.shadowColor = 'rgba(70,52,18,.34)';
      c.shadowBlur = 90 * (W / 900) * (ombre === 3 ? 3 : 1);
      c.shadowOffsetY = 42 * (W / 900) * (ombre === 3 ? 3 : 1);
    }
    c.fillStyle = '#fdfdfb';
    c.fillRect(0, 0, 900, 1180);
    c.shadowColor = 'transparent';
    c.fillStyle = '#17356b';
    c.fillRect(0, 0, 900, 236);
    c.fillStyle = '#e0a63a';
    c.fillRect(0, 236, 900, 10);
    // Pictogramme : une banque.
    c.fillStyle = '#fff';
    c.beginPath();
    c.moveTo(54, 96);
    c.lineTo(144, 44);
    c.lineTo(234, 96);
    c.lineTo(234, 110);
    c.lineTo(54, 110);
    c.closePath();
    c.fill();
    for (let i = 0; i < 4; i++) c.fillRect(70 + i * 41, 120, 24, 56);
    c.fillRect(54, 184, 180, 16);
    c.strokeStyle = 'rgba(23,53,107,.25)';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(150, 1030);
    c.lineTo(750, 1030);
    c.stroke();
    AF.forEach(([, , y, t, p, coul, , ls], i) => {
      const { x0, tot, ms } = mesures[i];
      const l = lu(i);
      if (l >= 0) {
        c.fillStyle = `rgba(245,130,56,${0.34 * (l < 1 ? 1 : 0.55)})`;
        c.beginPath();
        c.roundRect(x0 - 16, y - t * 0.88, (tot + 32) * borne(l), t * 1.2, 14);
        c.fill();
      }
      ms.forEach(([w, wx, ww], j) => {
        const k = l >= 0 ? borne(1 - (l * tot - (wx - x0)) / 60) * ill(i, j) : ill(i, j);
        if (k < 1) {
          c.globalAlpha = 1 - k;
          ecrire(c, w, wx, y, { t, p, coul, f: 'Manrope', ls });
        }
        if (k > 0) {
          c.globalAlpha = 0.42 * k;
          boite(c, wx, y - t * 0.6, ww, t * 0.5, t * 0.25, coul);
        }
        c.globalAlpha = 1;
      });
    });
    // Deux morceaux de ruban adhésif.
    for (const s of [-1, 1]) {
      c.save();
      c.translate(450 + s * 418, 22);
      c.rotate(s * 0.72);
      c.fillStyle = 'rgba(236,214,160,.88)';
      c.fillRect(-92, -29, 184, 58);
      c.restore();
    }
    c.restore();
  }
  const brouille = (t) => (i, j) =>
    E.doux(av(t, T.illisible + i * 0.045 + j * 0.03, T.illisible + 0.24 + i * 0.045 + j * 0.03));

  // ---------------------------------------------------------------- écrans 4 et 5 : la photo, puis la réponse
  const MUR = [540, 1150, 900]; // l'affiche sur le mur : centre et largeur, en pixels de la vidéo
  /** Ce que voit l'appareil photo, dessiné dans un cadre (X, Y, W, H) de l'écran. */
  function vue(t, X, Y, W, Hh, lu) {
    const tp = Math.min(t, T.photo + 0.02);
    const d = cle(tp, pose.d);
    const py = cle(tp, pose.y);
    const ppp = (1920 / (2 * Math.tan((12 * Math.PI) / 180) * d)) * Q.pt; // pixels de la vidéo par point d'écran
    const s = W / 440;
    const m = 0.66;
    x.save();
    x.beginPath();
    x.roundRect(X, Y, W, Hh, mix(0, 14, borne((440 - W) / 60)));
    x.clip();
    const g = x.createLinearGradient(0, Y, 0, Y + Hh);
    g.addColorStop(0, '#f6f1e2');
    g.addColorStop(1, '#e6dec6');
    x.fillStyle = g;
    x.fillRect(X, Y, W, Hh);
    affiche(
      x,
      X + W / 2 + (((MUR[0] - 540) * m) / ppp) * s,
      Y + Hh / 2 + (((MUR[1] - (py + (413 - 478) * ppp)) * m) / ppp) * s,
      ((MUR[2] * m) / ppp) * s,
      brouille(1e9 > t ? Math.max(t, T.illisible + 1) : t),
      lu,
      3,
    );
    x.restore();
  }
  const [PX, PY, PW, PH] = [118, 140, 304, 392]; // la photo dans la conversation
  const Y_REP2 = 556;
  function ecranPhoto(t) {
    const k = E.io(av(t, T.photo + 0.16, T.photo + 0.72));
    if (k <= 0) {
      x.fillStyle = '#000';
      x.fillRect(0, 0, 440, 956);
      vue(t, 0, 120, 440, 587);
      // Repères jaunes : le téléphone a trouvé le texte.
      const c = E.sortie(av(t, M('p2') + 0.2, M('p2') + 0.42));
      x.strokeStyle = `rgba(255,214,10,${c})`;
      x.lineWidth = 4.5;
      x.lineCap = 'round';
      const [cx, cy, w, h] = [220, 420, mix(214, 194, c), mix(280, 256, c)];
      for (const sx of [-1, 1])
        for (const sy of [-1, 1]) {
          x.beginPath();
          x.moveTo(cx + sx * w, cy + sy * (h - 34));
          x.lineTo(cx + sx * w, cy + sy * h);
          x.lineTo(cx + sx * (w - 34), cy + sy * h);
          x.stroke();
        }
      ecrire(x, 'VIDÉO', 118, 746, { t: 17, p: 560, coul: '#fff', al: 'center' });
      ecrire(x, 'PHOTO', 220, 746, { t: 17, p: 650, coul: '#ffd60a', al: 'center' });
      ecrire(x, 'PORTRAIT', 336, 746, { t: 17, p: 560, coul: '#fff', al: 'center' });
      x.strokeStyle = '#fff';
      x.lineWidth = 5;
      x.beginPath();
      x.arc(220, 824, 46, 0, 7);
      x.stroke();
      rond(x, 220, 824, 38 * (1 - 0.14 * Math.exp(-(((t - T.photo) / 0.07) ** 2))), '#fff');
      boite(x, 44, 796, 56, 56, 12, '#2b2f31');
      rond(x, 368, 824, 28, '#2b2f31');
      trait(
        x,
        'M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4',
        368,
        824,
        30,
        '#fff',
        2.2,
      );
      appui(t, T.photo - 0.02, 220, 824);
    } else {
      // La photo part dans la conversation.
      x.fillStyle = '#000';
      x.fillRect(0, 0, 440, 956);
      x.globalAlpha = E.doux(borne(k * 1.8));
      x.drawImage(papier, 0, 0, 440, 956);
      x.globalAlpha = 1;
      const W = mix(440, PW, k);
      const X = mix(0, PX, k);
      const Y = mix(120, PY, k);
      const Hh = mix(587, PH, k);
      if (k > 0.5) {
        x.globalAlpha = av(k, 0.6, 1);
        bulle(x, PX - 6, PY - 6, PW + 12, PH + 12, true);
        x.globalAlpha = 1;
      }
      const lire = (i) =>
        i < 2 || i > 7 || t < T.lit + (i - 2) * 0.235
          ? -1
          : av(t, T.lit + (i - 2) * 0.235, T.lit + 0.24 + (i - 2) * 0.235);
      vue(t, X, Y, W, Hh, lire);
      const kb = av(k, 0.8, 1);
      if (kb > 0) {
        x.globalAlpha = kb;
        boite(x, PX + PW - 92, PY + PH - 34, 84, 26, 13, 'rgba(20,24,26,.5)');
        ecrire(x, '9:41', PX + PW - 40, PY + PH - 15.5, { t: 14.5, coul: '#fff', al: 'right' });
        coches(x, PX + PW - 34, PY + PH - 16.5, '#9fdcff');
        x.globalAlpha = 1;
      }
      x.save();
      x.translate(0, -124 * (1 - E.sortie(k)));
      entete(x, t < T.vocal2 ? 'enregistre un message vocal…' : 'en ligne', t < T.vocal2);
      x.restore();
      saisie(x, 110 * (1 - E.sortie(k)));
    }
    const e = t - T.photo;
    if (e > 0 && e < 0.34) {
      x.fillStyle = `rgba(255,255,255,${0.95 * (1 - E.doux(av(e, 0.04, 0.34)))})`;
      x.fillRect(0, 0, 440, 956);
    }
  }

  // ---------------------------------------------------------------- la réponse vocale, qui sort de l'écran
  const vx = toile(1140, 390); // 380 × 130 points
  const plan = new THREE.Mesh(
    new THREE.PlaneGeometry(380 * Q.pt, 130 * Q.pt),
    new THREE.MeshBasicMaterial({ map: vx.t, transparent: true, toneMapped: false }),
  );
  const om = toile(512, 256);
  om.x.filter = 'blur(24px)';
  om.x.fillStyle = 'rgba(4,20,14,1)';
  om.x.beginPath();
  om.x.roundRect(66, 70, 380, 116, 36);
  om.x.fill();
  om.t.needsUpdate = true;
  const ombre = new THREE.Mesh(
    new THREE.PlaneGeometry(VW * Q.pt * 1.35, VH * Q.pt * 2.2),
    new THREE.MeshBasicMaterial({
      map: om.t,
      transparent: true,
      toneMapped: false,
      depthWrite: false,
    }),
  );
  plan.renderOrder = 9;
  ombre.renderOrder = 8;
  gTel.add(ombre, plan);
  function dessinerReponse(t) {
    const deux = t > S.p1;
    const d = deux ? T.vocal2 : T.rep;
    if (t < d) return;
    const c = vx.x;
    c.setTransform(3, 0, 0, 3, 0, 0);
    c.clearRect(0, 0, 380, 130);
    bulleVoix(c, 21, 12, {
      moi: false,
      p: deux ? av(t, d + 0.3, d + 2.9) : av(t, d + 0.25, d + 3.4),
      duree: deux ? '0:09' : '0:14',
      g: deux ? 5.2 : 1.4,
      joue: t > d + 0.22,
    });
    vx.t.needsUpdate = true;
  }

  function poser(t) {
    portable.visible = false;
    cartePhrase.m.visible = cartePhrase.ombre.visible = false;
    gTel.visible = visible(t);
    placer(gTel, 540, cle(t, pose.y), cle(t, pose.d));
    gTel.position.y += 0.08 * Math.sin(t * 1.6);
    gTel.rotation.set(
      cle(t, pose.rx) + 0.012 * Math.sin(t * 1.1),
      cle(t, pose.ry) + 0.014 * Math.sin(t * 0.9),
      cle(t, pose.rz),
    );
    for (const d of [T.choix, T.photo])
      gTel.position.z -= 0.22 * Math.exp(-(((t - d) / 0.075) ** 2));
    const deux = t > S.p1;
    const d = deux ? T.vocal2 : T.rep;
    const f = deux ? S.s10 : mi(T.flip2);
    const la = t > d && t < f;
    plan.visible = ombre.visible = la;
    if (!la) return;
    const k = E.ressort(av(t, d, d + 0.8));
    const l = k * (deux ? 1 : 1 - E.io(av(t, S.t1 - 0.5, S.t1 - 0.08)));
    const Y = Q.eH / 2 - ((deux ? Y_REP2 : Y_REP) + VH / 2) * Q.pt;
    const X = (16 + VW / 2 - 220) * Q.pt;
    const e = mix(0.45, 1, k) * (1 + 0.13 * l);
    plan.position.set(X + 0.32 * l, Y + 0.1 * l, Q.D / 2 + 0.03 + 2.7 * l);
    plan.scale.set(e, e, 1);
    plan.material.opacity = borne(k * 3);
    ombre.position.set(X + 0.32 * l, Y - 0.35 * l, Q.D / 2 + 0.02);
    ombre.scale.set(e, e, 1);
    ombre.material.opacity = 0.46 * borne(l);
  }
  const v3 = new THREE.Vector3();
  /** Pixel de la vidéo où tombe un point de l'écran du téléphone (z : hauteur au-dessus de l'écran). */
  function proj(t, X, Y, z = 0) {
    poser(t);
    gTel.updateMatrixWorld(true);
    cam.updateMatrixWorld(true);
    v3.set((X - 220) * Q.pt, Q.eH / 2 - Y * Q.pt, Q.D / 2 + z);
    gTel.localToWorld(v3).project(cam);
    return [(v3.x * 0.5 + 0.5) * 1080, (0.5 - v3.y * 0.5) * 1920];
  }

  function dessinerEcran(t) {
    x.setTransform(3, 0, 0, 3, 0, 0);
    x.globalAlpha = 1;
    let clair = false;
    if (t < mi(T.flip1)) ecranAppli(t);
    else if (t < mi(T.flip2)) ecranChat1(t);
    else if (t < S.p1 + 0.5) ecranTraduire(t);
    else {
      ecranPhoto(t);
      clair = t < T.photo + 0.3;
    }
    x.setTransform(1, 0, 0, 1, 0, 0);
    barreEtat(x, clair ? '#ffffff' : '#0b0b0b');
    eT.t.needsUpdate = true;
    dessinerReponse(t);
  }

  // ---------------------------------------------------------------- textes
  const G = { coul: 'var(--vert)', poids: 780 };
  const w = (s, i0, n) => Array.from({ length: n }, (_, i) => M(s, i0 + i));
  texte({
    l: ['Demain,'],
    y: 150,
    t: [M('s07', 0)],
    out: M('s07', 4) - 0.2,
    dur: 0.15,
    taille: 92,
    coul: 'var(--vert2)',
    poids: 700,
  });
  texte({
    l: ['dans une *application,*'],
    y: 262,
    t: w('s07', 1, 3),
    out: M('s07', 4) - 0.2,
    dur: 0.15,
    taille: 97,
    ...G,
  });
  texte({
    l: ['ou directement'],
    y: 150,
    t: w('s07', 4, 2),
    out: M('s08') - 0.2,
    dur: 0.15,
    taille: 92,
    coul: 'var(--vert2)',
    poids: 700,
  });
  texte({
    l: ['sur {wa} *WhatsApp,*'],
    y: 258,
    t: [M('s07', 6), M('s07', 7) - 0.04, M('s07', 7)],
    out: M('s08') - 0.2,
    dur: 0.15,
    taille: 122,
    ...G,
  });
  texte({
    l: ['vous lui *parlez,*'],
    y: 146,
    t: w('s08', 0, 3),
    out: M('s09') - 0.2,
    dur: 0.15,
    taille: 108,
    ...G,
  });
  texte({
    l: ['ou vous lui *écrivez…*'],
    y: 276,
    t: w('s08', 3, 4),
    out: M('s09') - 0.2,
    dur: 0.15,
    taille: 95,
    ...G,
  });
  texte({
    l: ['et elle vous *répond*'],
    y: 146,
    t: w('s09', 0, 4),
    out: S.t1 - 0.12,
    taille: 100,
    ...G,
  });
  texte({
    l: ['dans votre langue.'],
    y: 270,
    t: w('s09', 4, 3),
    out: S.t1 - 0.12,
    taille: 110,
    ...G,
  });

  texte({
    l: ["Quelqu'un vous parle"],
    y: 140,
    t: w('t1', 0, 3),
    out: M('t2') - 0.22,
    dur: 0.15,
    taille: 96,
    poids: 780,
  });
  texte({
    l: ['en *français,*'],
    y: 250,
    t: w('t1', 3, 2),
    out: M('t2') - 0.22,
    dur: 0.15,
    taille: 124,
    poids: 790,
  });
  texte({
    l: ['et vous ne comprenez pas~?'],
    y: 398,
    t: w('t1', 5, 5),
    out: M('t2') - 0.22,
    dur: 0.15,
    taille: 74,
    poids: 740,
  });
  texte({
    l: ['Murya vous le répète'],
    y: 146,
    t: w('t2', 0, 4),
    out: M('t3') - 0.2,
    dur: 0.15,
    taille: 96,
    poids: 780,
  });
  [
    [4, 'kanouri,'],
    [6, 'wolof,'],
    [8, 'tamasheq…'],
  ].forEach(([i, n], k) =>
    texte({
      l: [`en *${n}*`],
      y: 262,
      t: w('t2', i, 2),
      out: k < 2 ? M('t2', i + 2) - 0.13 : M('t3') - 0.2,
      dur: k < 2 ? 0.12 : 0.15,
      taille: 142,
      poids: 800,
    }),
  );
  texte({
    l: ["C'est *vous*"],
    y: 146,
    t: w('t3', 0, 2),
    out: S.p1 - 0.14,
    taille: 124,
    poids: 790,
  });
  texte({
    l: ['qui choisissez.'],
    y: 284,
    t: w('t3', 2, 2),
    out: S.p1 - 0.14,
    taille: 124,
    poids: 790,
  });

  texte({
    l: ['Une affiche à la *banque,*'],
    y: 136,
    t: w('p1', 0, 5),
    out: M('p2') - 0.22,
    dur: 0.15,
    taille: 84,
    ...G,
  });
  texte({
    l: ['et vous ne savez', 'pas *lire~?*'],
    y: 250,
    t: w('p1', 5, 6),
    out: M('p2') - 0.22,
    dur: 0.15,
    taille: 112,
    ...G,
  });
  texte({
    l: ['Prenez-la', 'en *photo.*'],
    y: 136,
    t: w('p2', 0, 3),
    out: M('p3') - 0.2,
    dur: 0.15,
    taille: 132,
    coul: 'var(--vert)',
    poids: 800,
  });
  texte({
    l: ['Murya vous la lit'],
    y: 100,
    t: w('p3', 0, 4),
    out: FM('p3') + 0.26,
    dur: 0.22,
    taille: 100,
    ...G,
  });
  texte({
    l: ['à *voix* *haute,*'],
    y: 210,
    t: w('p3', 4, 3),
    out: FM('p3') + 0.26,
    dur: 0.22,
    taille: 128,
    coul: 'var(--vert)',
    poids: 800,
  });
  texte({
    l: ['dans votre langue.'],
    y: 350,
    t: w('p3', 7, 3),
    out: FM('p3') + 0.26,
    dur: 0.22,
    taille: 80,
    coul: 'var(--vert2)',
    poids: 740,
  });

  // ---------------------------------------------------------------- la personne qui parle français
  const agent = el(
    'agent',
    `<svg viewBox="0 0 240 240" width="252" height="252">
    <defs><clipPath id="ca"><circle cx="120" cy="120" r="118"/></clipPath>
    <linearGradient id="fa" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe3c7"/><stop offset="1" stop-color="#f7ae74"/></linearGradient>
    <linearGradient id="pe" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8a5638"/><stop offset="1" stop-color="#6d4029"/></linearGradient></defs>
    <g clip-path="url(#ca)"><rect width="240" height="240" fill="url(#fa)"/>
    <path d="M18 250c2-46 34-64 78-70h48c44 6 76 24 78 70z" fill="#1d3f7c"/>
    <path d="M86 181l34 40 34-40-12-12H98z" fill="#fff"/>
    <path d="M112 213l8-9 8 9-3.4 12 6 36h-21.200l6-36z" fill="#d95f2b"/>
    <path d="M99 146h42v34c0 11-10 19-21 19s-21-8-21-19z" fill="#5f3622"/>
    <ellipse cx="73" cy="117" rx="9" ry="14" fill="#6d4029"/><ellipse cx="167" cy="117" rx="9" ry="14" fill="#5f3622"/>
    <path d="M75 100c0-36 18-58 45-58s45 22 45 58c0 42-20 70-45 70S75 142 75 100z" fill="url(#pe)"/>
    <path d="M71 106c-5-44 16-72 49-72s54 28 49 72c-3-13-7-22-13-29-20 7-52 7-72 0-6 7-10 16-13 29z" fill="#1b1310"/>
    <g fill="none" stroke="#1b1310" stroke-width="4.200" stroke-linecap="round"><rect x="80" y="98" width="33" height="25" rx="10"/><rect x="127" y="98" width="33" height="25" rx="10"/><path d="M113 106c4-3 10-3 14 0"/></g>
    <circle cx="97" cy="111" r="4.200" fill="#1b1310"/><circle cx="143" cy="111" r="4.200" fill="#1b1310"/>
    <path d="M118 118c-2 7-5 11-3 14 2 2 7 2 9 0" fill="none" stroke="#4f2c1b" stroke-width="3.400" stroke-linecap="round"/>
    <ellipse class="bouche" cx="120" cy="147" rx="13" ry="5" fill="#3a1512"/></g></svg>`,
    { left: '58px', top: '560px' },
  );
  const bouche = agent.querySelector('.bouche');
  const PHRASE = "Il manque un papier. Revenez lundi avec l'acte de naissance.";
  const parole = el(
    'bulle elle parole',
    `<p>${PHRASE.replaceAll("'", '’')
      .split(' ')
      .map((m) => `<span><i>${m}</i><b></b></span>`)
      .join(' ')}</p>`,
    { left: '344px', top: '552px', width: '676px', transformOrigin: '0% 70%' },
  );
  const motsP = [...parole.querySelectorAll('span')].map((s) => [
    s.querySelector('i'),
    s.querySelector('b'),
  ]);
  const els = [agent, parole];

  // ---------------------------------------------------------------- la scène
  function ondes(t, y, coul, force) {
    if (force <= 0) return;
    for (let i = 0; i < 6; i++) {
      const u = (t * 0.62 + i / 6) % 1;
      a.strokeStyle = `rgba(${coul},${0.42 * (1 - u) ** 1.4 * force * (0.4 + 0.6 * env(t))})`;
      a.lineWidth = 20 * (1 - u) + 4;
      a.beginPath();
      a.arc(540, y, 400 + u * 860, 0, 7);
      a.stroke();
    }
  }
  function scene3(t) {
    const py = cle(t, pose.y);
    if (t < S.t1 - 0.14) {
      if (t < S.s07 + 0.62) {
        scene2(Math.min(t, S.s07 - 0.001));
        svg.style.opacity = 1 - av(t, S.s07 - 0.1, S.s07 + 0.12);
        volet(a, av(t, S.s07 - 0.14, S.s07 + 0.52), 540, 640, 'ivoire', t);
      } else {
        fond(a, 'ivoire', t);
        svg.style.display = 'none';
      }
      // « dans votre langue » : les noms des langues tournent autour du téléphone.
      const k = E.sortie(av(t, M('s09', 4) - 0.15, M('s09', 4) + 0.5));
      if (k > 0)
        dessinerAnneaux(
          540,
          py,
          t,
          (R) => (R > 380 ? R * mix(0.82, 1.02, k) : 0),
          (R, X, Y) =>
            k *
            (0.2 + 0.5 * Math.exp(-(((R - 380 - (t - M('s09', 4)) * 900) / 200) ** 2))) *
            borne((Y - 440) / 90),
          '#0f3d2e',
        );
      ondes(t, py, '15,61,46', av(t, T.rep, T.rep + 0.3) * 0.6);
    } else if (t < S.p1 - 0.14) {
      svg.style.display = 'none';
      if (t < S.t1 + 0.6) fond(a, 'ivoire', t);
      volet(a, av(t, S.t1 - 0.14, S.t1 + 0.5), 540, 600, 'vert', t);
      ondes(
        t,
        py,
        '247,244,234',
        av(t, T.langues[0] - 0.2, T.langues[0] + 0.1) * (1 - av(t, FM('t2'), FM('t2') + 0.4)),
      );
    } else {
      svg.style.display = 'none';
      if (t < S.p1 + 0.6) fond(a, 'vert', t);
      volet(a, av(t, S.p1 - 0.14, S.p1 + 0.48), 540, 620, 'ivoire', t);
      ondes(
        t,
        py,
        '15,61,46',
        av(t, T.lit - 0.2, T.lit + 0.1) * 0.75 * (1 - av(t, S.s10 - 0.36, S.s10 - 0.14)),
      );
      // L'affiche au mur.
      const k = E.ressort(av(t, S.p1 + 0.04, S.p1 + 0.95));
      const loin = E.doux(av(t, M('p2') - 0.12, M('p2') + 0.3));
      const part = E.io(av(t, T.photo + 0.14, T.photo + 0.7));
      if (k > 0 && part < 1) {
        a.save();
        a.globalAlpha = borne(k * 2.5) * (1 - part);
        if (loin > 0) a.filter = `blur(${(9 * loin).toFixed(1)}px)`;
        const s =
          mix(0.6, 1, k) * (1 + 0.012 * (t - S.p1)) * mix(1, 0.97, loin) * mix(1, 1.12, part);
        a.translate(MUR[0], MUR[1] + (1 - k) * 260);
        a.rotate((1 - k) * -0.12 - 0.012);
        affiche(a, 0, 0, MUR[2] * s * 0.86, brouille(t));
        a.restore();
      }
      // Le mur devient l'ivoire uni d'où naîtra la carte.
      const aplat = av(t, S.s10 - 0.34, S.s10 - 0.09);
      if (aplat > 0) {
        a.globalAlpha = aplat;
        a.fillStyle = '#f7f4ea';
        a.fillRect(0, 0, 1080, 1920);
        a.globalAlpha = 1;
      }
    }
    if (visible(t)) {
      dessinerEcran(t);
      const vite =
        t < S.s07 + 1.1 ||
        (t > T.flip1[0] - 0.05 && t < T.flip1[1] + 0.05) ||
        (t > T.flip2[0] - 0.05 && t < T.flip2[1] + 0.05) ||
        (t > M('t2') - 0.1 && t < M('t2') + 0.6) ||
        (t > S.p1 - 0.25 && t < S.p1 + 0.25) ||
        (t > M('p2') - 0.35 && t < M('p2') + 0.45) ||
        t > FM('p3');
      rendre(t, vite ? 48 : 12);
    }
    // Dans quelle langue Murya répond.
    if (t > T.rep + 0.2 && t < S.t1 + 0.1) {
      const [X, Y] = proj(t, 366, Y_REP - 34, 2.7);
      pastille(b, X, Y, 'en zarma', {
        k: E.ressort(av(t, T.rep + 0.2, T.rep + 0.95)),
        taille: 44,
        fondP: '#f58238',
        coul: '#fff',
        al: 1 - av(t, S.t1 - 0.22, S.t1 - 0.06),
      });
    }
    if (t > T.vocal2 + 0.2 && t < S.s10) {
      const [X, Y] = proj(t, 352, Y_REP2 - 30, 2.7);
      pastille(b, X, Y, 'en haoussa', {
        k: E.ressort(av(t, T.vocal2 + 0.2, T.vocal2 + 0.95)),
        taille: 44,
        fondP: '#f58238',
        coul: '#fff',
        al: 1 - av(t, FM('p3') + 0.02, FM('p3') + 0.16),
      });
    }
    // Éclair de l'appareil photo.
    const e = t - T.photo;
    if (e > 0 && e < 0.3) {
      b.fillStyle = `rgba(255,255,255,${0.55 * (1 - E.sortie(e / 0.3))})`;
      b.fillRect(0, 0, 1080, 1920);
    }
    // La personne qui parle français.
    const da = S.t1 + 0.1;
    const fin = E.entree(av(t, M('t2') - 0.24, M('t2') + 0.02));
    const la = t > da && fin < 1;
    agent.style.display = parole.style.display = la ? '' : 'none';
    if (la) {
      const k = E.ressort(av(t, da, da + 0.8));
      agent.style.transform = `translate(${(1 - k) * -260 - fin * 320}px, 0) scale(${mix(0.7, 1, k)})`;
      const cause = av(t, M('t1', 1), M('t1', 1) + 0.1) * (1 - av(t, FM('t1') - 0.1, FM('t1')));
      bouche.setAttribute('ry', (2.6 + 7.5 * cause * borne(bruit(3, t * 1.35))).toFixed(2));
      bouche.setAttribute('rx', (13 - 3 * cause * borne(bruit(8, t * 1.1))).toFixed(2));
      const kb = E.ressort(av(t, M('t1', 0) + 0.08, M('t1', 0) + 0.85));
      parole.style.opacity = borne(kb * 2.5) * (1 - fin);
      parole.style.transform = `translate(${fin * 320}px, 0) scale(${mix(0.5, 1, kb)})`;
      motsP.forEach(([i, bb], j) => {
        const v = av(t, M('t1', 1) + j * 0.085, M('t1', 1) + 0.12 + j * 0.085);
        const q = E.doux(av(t, T.brouille + j * 0.03, T.brouille + 0.26 + j * 0.03));
        i.style.opacity = v * (1 - q);
        bb.style.opacity = 0.34 * q;
      });
    }
  }
  const cacher = () => {
    plan.visible = ombre.visible = false;
  };
  return { scene3, poser, cacher, els, T };
}
export const ICONE_WA =
  '<svg class="ic" viewBox="0 0 48 48"><defs><linearGradient id="wa" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5bf675"/><stop offset="1" stop-color="#13bf2d"/></linearGradient></defs><rect width="48" height="48" rx="11" fill="url(#wa)"/><path fill="#fff" transform="translate(8.400 8.200) scale(1.300)" d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>';
