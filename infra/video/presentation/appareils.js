// Appareils en 3D, aux vraies dimensions (1 unité = 10 mm).
//   creerIphone()   iPhone 17 Pro Max : 163,4 × 78,0 × 8,75 mm, écran 6,9 pouces (2868 × 1320)
//   creerPortable() ordinateur portable 14 pouces, écran 16:10, capot qui s'ouvre
import * as THREE from 'three';

const mm = (v) => v / 10;

/** Contour d'un rectangle aux coins « continus » (comme ceux d'Apple), sens antihoraire. */
function contour(w, h, r, n = 22, m = 2.45) {
  const R = Math.min(r * 1.18, w / 2, h / 2);
  const coins = [
    [w / 2 - R, h / 2 - R, 0],
    [-w / 2 + R, h / 2 - R, 1],
    [-w / 2 + R, -h / 2 + R, 2],
    [w / 2 - R, -h / 2 + R, 3],
  ];
  const pts = [];
  for (const [cx, cy, q] of coins) {
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * (Math.PI / 2);
      const c = Math.pow(Math.cos(a), 2 / m) * R;
      const s = Math.pow(Math.sin(a), 2 / m) * R;
      const [x, y] = [
        [c, s],
        [-s, c],
        [-c, -s],
        [s, -c],
      ][q];
      pts.push(new THREE.Vector2(cx + x, cy + y));
    }
  }
  return pts;
}

/** Normales sortantes d'un contour fermé. */
function normales(pts) {
  const N = pts.length;
  return pts.map((_, i) => {
    let a = i;
    let b = i;
    do a = (a - 1 + N) % N;
    while (pts[a].distanceToSquared(pts[i]) < 1e-12 && a !== i);
    do b = (b + 1) % N;
    while (pts[b].distanceToSquared(pts[i]) < 1e-12 && b !== i);
    const t = pts[b].clone().sub(pts[a]).normalize();
    return new THREE.Vector2(t.y, -t.x);
  });
}

/** Tranche : relie des anneaux du contour, chacun rentré de `d` et placé à la profondeur `z`. */
function tranche(pts, profil) {
  const nor = normales(pts);
  const N = pts.length;
  const pos = [];
  const nrm = [];
  const idx = [];
  // Normale du profil dans le plan (vers l'extérieur, z).
  const np = profil.map((_, k) => {
    const p = profil[Math.max(0, k - 1)];
    const q = profil[Math.min(profil.length - 1, k + 1)];
    const dx = -(q[0] - p[0]);
    const dz = q[1] - p[1];
    const v = new THREE.Vector2(-dz, dx).normalize();
    return v;
  });
  profil.forEach(([d, z], k) => {
    for (let i = 0; i < N; i++) {
      pos.push(pts[i].x - nor[i].x * d, pts[i].y - nor[i].y * d, z);
      const v = new THREE.Vector3(nor[i].x * np[k].x, nor[i].y * np[k].x, np[k].y).normalize();
      nrm.push(v.x, v.y, v.z);
    }
  });
  for (let k = 0; k < profil.length - 1; k++)
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      const a = k * N + i;
      const b = k * N + j;
      const c = (k + 1) * N + i;
      const d = (k + 1) * N + j;
      idx.push(a, c, b, b, c, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

/** Face plane au contour donné (rentré de `d`), avec coordonnées de texture de 0 à 1. */
function face(pts, d, z, dos = false) {
  const nor = normales(pts);
  const forme = new THREE.Shape(
    pts.map((p, i) => new THREE.Vector2(p.x - nor[i].x * d, p.y - nor[i].y * d)),
  );
  const g = new THREE.ShapeGeometry(forme, 1);
  g.computeBoundingBox();
  const { min, max } = g.boundingBox;
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++)
    uv.setXY(i, (p.getX(i) - min.x) / (max.x - min.x), (p.getY(i) - min.y) / (max.y - min.y));
  if (dos) {
    // Vue de derrière : on retourne les triangles.
    const ix = g.index.array;
    for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]];
    g.attributes.normal.array.forEach((v, i, a) => (a[i] = -v));
  }
  g.translate(0, 0, z);
  return g;
}

/** Arrondi de bord : quart d'ellipse de (a, 0) à (0, b). */
function bord(a, b, z0, sens, n = 10) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * (Math.PI / 2);
    out.push([a * (1 - Math.sin(t)), z0 - sens * b * (1 - Math.cos(t))]);
  }
  return out;
}

/** Bloc aux bords adoucis (boutons, touches, plateau). */
function bloc(w, h, d, r, a = 0.03, n = 10) {
  const pts = contour(w, h, r, n, 2.2);
  const profil = [...bord(a, a, d / 2, 1, 5), ...bord(a, a, -d / 2, -1, 5).reverse()];
  const g = tranche(pts, profil);
  return [g, face(pts, a, d / 2), face(pts, a, -d / 2, true)];
}
function mailleBloc(w, h, d, r, mat, a, n) {
  const gr = new THREE.Group();
  for (const g of bloc(w, h, d, r, a, n)) gr.add(new THREE.Mesh(g, mat));
  return gr;
}

const POMME =
  'M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701';

/** Texture de grain très fin (aluminium microbillé). */
function grain(taille = 256, force = 26) {
  const c = document.createElement('canvas');
  c.width = c.height = taille;
  const x = c.getContext('2d');
  const im = x.createImageData(taille, taille);
  let s = 7;
  const alea = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < im.data.length; i += 4) {
    const v = 128 + (alea() - 0.5) * force;
    im.data[i] = im.data[i + 1] = im.data[i + 2] = v;
    im.data[i + 3] = 255;
  }
  x.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function creerIphone(textureEcran, env) {
  const W = mm(78.0);
  const H = mm(163.4);
  const D = mm(8.75);
  const g = new THREE.Group();

  // Aluminium anodisé orange (« Cosmic Orange »), mat, et version polie pour les arêtes d'objectifs.
  const alu = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#f27c36'),
    metalness: 0.9,
    roughness: 0.37,
    clearcoat: 0.25,
    clearcoatRoughness: 0.45,
  });
  const aluPoli = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#f8904c'),
    metalness: 1,
    roughness: 0.2,
  });
  const verreNoir = new THREE.MeshPhysicalMaterial({
    color: 0x030304,
    metalness: 0,
    roughness: 0.06,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    envMap: env,
    envMapIntensity: 0.16,
  });
  const joint = new THREE.MeshStandardMaterial({ color: 0x14100d, metalness: 0.2, roughness: 0.6 });

  // ------------------------------------------------------------------ châssis monobloc
  const pts = contour(W, H, mm(12.9), 30);
  const av = D / 2;
  const ar = -D / 2;
  const profil = [
    ...bord(mm(1.05), mm(1.5), av, 1, 12),
    [0, mm(0.6)],
    [0, -mm(0.6)],
    ...bord(mm(1.9), mm(2.3), ar, -1, 14).reverse(),
  ];
  g.add(new THREE.Mesh(tranche(pts, profil), alu));
  g.add(new THREE.Mesh(face(pts, mm(1.85), ar, true), alu));

  // ------------------------------------------------------------------ façade
  g.add(new THREE.Mesh(face(pts, mm(0.98), av - 0.002), joint));
  g.add(new THREE.Mesh(face(pts, mm(1.18), av + 0.004), verreNoir));
  const eW = mm(72.89);
  const eH = mm(158.36);
  const ptsE = contour(eW, eH, mm(10.3), 26);
  const ecran = new THREE.Mesh(
    face(ptsE, 0, av + 0.007),
    new THREE.MeshBasicMaterial({ map: textureEcran, toneMapped: false }),
  );
  g.add(ecran);
  // Dynamic Island (126 × 37 points, à 14 points du haut, sur un écran de 440 × 956 points).
  const pt = eW / 440;
  const iw = 124 * pt;
  const ih = 36.5 * pt;
  const iy = eH / 2 - (14 + 18.25) * pt;
  const ile = new THREE.Mesh(
    face(contour(iw, ih, ih / 2 / 1.18, 16, 2), 0, av + 0.009),
    new THREE.MeshBasicMaterial({ color: 0x000000 }),
  );
  ile.position.y = iy;
  g.add(ile);
  const oeil = new THREE.Mesh(
    new THREE.CircleGeometry(ih * 0.27, 40),
    new THREE.MeshPhysicalMaterial({
      color: 0x0a1230,
      roughness: 0.08,
      metalness: 0.3,
      clearcoat: 1,
    }),
  );
  oeil.position.set(iw / 2 - ih * 0.52, iy, av + 0.0095);
  g.add(oeil);
  // Reflets du verre, ajoutés par-dessus l'écran.
  const reflets = new THREE.Mesh(
    face(pts, mm(1.18), av + 0.012),
    new THREE.MeshPhysicalMaterial({
      color: 0x000000,
      metalness: 0,
      roughness: 0.045,
      ior: 1.5,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      envMap: env,
      envMapIntensity: 0.1,
    }),
  );
  reflets.renderOrder = 5;
  g.add(reflets);

  // ------------------------------------------------------------------ dos
  const plW = W - mm(4.6);
  const plH = mm(41.5);
  const plY = H / 2 - mm(2.3) - plH / 2;
  const plD = mm(2.35);
  const ptsP = contour(plW, plH, mm(12.6), 26);
  const plateau = new THREE.Group();
  const zP = ar - plD;
  plateau.add(
    new THREE.Mesh(
      tranche(ptsP, [
        [-mm(0.9), ar + 0.001],
        [-mm(0.42), ar - mm(0.16)],
        [-mm(0.12), ar - mm(0.5)],
        [0, ar - mm(1.0)],
        ...bord(mm(1.15), mm(1.15), zP, -1, 10).reverse(),
      ]),
      alu,
    ),
  );
  plateau.add(new THREE.Mesh(face(ptsP, mm(1.13), zP, true), alu));
  plateau.position.y = plY;
  g.add(plateau);

  // Vitre « Ceramic Shield » du dos, mate, avec la pomme.
  const vW = W - mm(7.4);
  const vH = H - plH - mm(2.3) - mm(3.7) - mm(3.4);
  const vY = -H / 2 + mm(3.7) + vH / 2;
  const vitre = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#ff9a58'),
    metalness: 0.3,
    roughness: 0.5,
    clearcoat: 0.3,
    clearcoatRoughness: 0.4,
  });
  const ptsV = contour(vW, vH, mm(10.2), 24);
  const pv = new THREE.Mesh(face(ptsV, 0, ar - 0.004, true), vitre);
  pv.position.y = vY;
  g.add(pv);
  const filet = new THREE.Mesh(
    tranche(ptsV, [
      [-0.012, ar - 0.003],
      [0.0, ar - 0.0055],
      [0.012, ar - 0.0045],
    ]),
    new THREE.MeshStandardMaterial({ color: 0x8c3a12, metalness: 0.6, roughness: 0.5 }),
  );
  filet.position.y = vY;
  g.add(filet);
  {
    const formes = [];
    const chemin = new THREE.ShapePath();
    tracer(chemin, POMME);
    formes.push(...chemin.toShapes(false));
    const gp = new THREE.ShapeGeometry(formes, 16);
    gp.translate(-12, -12, 0);
    const s = mm(13.2) / 24;
    gp.scale(s, -s, 1);
    const pomme = new THREE.Mesh(
      gp,
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#ffa468'),
        metalness: 0.55,
        roughness: 0.22,
        side: THREE.DoubleSide,
        emissive: new THREE.Color('#7a2c08'),
        emissiveIntensity: 0.3,
      }),
    );
    pomme.rotation.y = Math.PI;
    pomme.position.set(0, vY, ar - 0.006);
    g.add(pomme);
  }

  // Trois objectifs, flash, micro et LiDAR (x inversé : on les voit de derrière).
  const objectif = (x, y) => {
    const o = new THREE.Group();
    const R = mm(8.75);
    const cyl = (r1, r2, h, z, mat, seg = 72) => {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg, 1, false), mat);
      c.rotation.x = -Math.PI / 2;
      c.position.z = z - h / 2;
      o.add(c);
      return c;
    };
    cyl(R, R + mm(0.35), mm(1.5), 0, alu);
    const tore = new THREE.Mesh(new THREE.TorusGeometry(R - mm(0.62), mm(0.66), 18, 90), aluPoli);
    tore.position.z = -mm(1.5);
    o.add(tore);
    const noir = new THREE.MeshPhysicalMaterial({
      color: 0x030304,
      roughness: 0.12,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      envMap: env,
      envMapIntensity: 0.22,
    });
    cyl(R - mm(1.15), R - mm(1.15), mm(0.2), -mm(1.45), noir);
    for (const [r, e, c, ru] of [
      [5.7, 0.28, 0x1a1b1f, 0.35],
      [4.55, 0.22, 0x0d0e12, 0.25],
      [3.5, 0.2, 0x1c1d24, 0.3],
    ]) {
      const a = new THREE.Mesh(
        new THREE.TorusGeometry(mm(r), mm(e), 10, 72),
        new THREE.MeshStandardMaterial({
          color: c,
          metalness: 0.7,
          roughness: ru,
          envMap: env,
          envMapIntensity: 0.55,
        }),
      );
      a.position.z = -mm(1.62);
      o.add(a);
    }
    const lentille = new THREE.Mesh(
      new THREE.SphereGeometry(mm(4.6), 48, 24, 0, Math.PI * 2, 0, 0.78),
      new THREE.MeshPhysicalMaterial({
        color: 0x05060d,
        roughness: 0.03,
        metalness: 0.1,
        clearcoat: 1,
        clearcoatRoughness: 0.01,
        iridescence: 1,
        iridescenceIOR: 1.9,
        iridescenceThicknessRange: [180, 420],
      }),
    );
    lentille.rotation.x = -Math.PI / 2;
    lentille.scale.y = 0.42;
    lentille.position.z = mm(-1.62) + mm(4.6) * 0.42 * Math.cos(0.78);
    o.add(lentille);
    const iris = new THREE.Mesh(
      new THREE.CircleGeometry(mm(1.5), 40),
      new THREE.MeshBasicMaterial({ color: 0x000000 }),
    );
    iris.rotation.y = Math.PI;
    iris.position.z = -mm(2.06);
    o.add(iris);
    o.position.set(x, y, zP + 0.004);
    g.add(o);
  };
  const xg = W / 2 - mm(16.2);
  objectif(xg, plY + mm(9.75));
  objectif(xg, plY - mm(9.75));
  objectif(xg - mm(17.6), plY);
  const xd = -(W / 2 - mm(14.2));
  const pastille = (x, y, r, mat, z = 0.006) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 48), mat);
    m.rotation.y = Math.PI;
    m.position.set(x, y, zP - z);
    g.add(m);
  };
  pastille(xd, plY + mm(10.4), mm(3.75), aluPoli, 0.004);
  pastille(
    xd,
    plY + mm(10.4),
    mm(3.3),
    new THREE.MeshPhysicalMaterial({
      color: 0xfff1cf,
      roughness: 0.35,
      clearcoat: 1,
      emissive: 0x2a2116,
    }),
    0.007,
  );
  pastille(
    xd,
    plY + mm(10.4),
    mm(1.7),
    new THREE.MeshPhysicalMaterial({ color: 0xffd98c, roughness: 0.3, emissive: 0x3a2a10 }),
    0.009,
  );
  pastille(xd, plY - mm(10.4), mm(3.75), aluPoli, 0.004);
  pastille(
    xd,
    plY - mm(10.4),
    mm(3.35),
    new THREE.MeshPhysicalMaterial({
      color: 0x07070a,
      roughness: 0.08,
      clearcoat: 1,
      envMap: env,
      envMapIntensity: 0.3,
    }),
    0.007,
  );
  pastille(xd, plY, mm(0.75), new THREE.MeshBasicMaterial({ color: 0x1a0d06 }), 0.005);

  // ------------------------------------------------------------------ boutons et antennes
  const bouton = (cote, y, long, dep = 0.42, large = 3.0) => {
    const b = mailleBloc(mm(large), mm(long), mm(1.4), mm(large) / 2.45, alu, mm(0.35), 10);
    b.rotation.y = cote * (Math.PI / 2);
    b.position.set(cote * (W / 2 + mm(dep) - mm(0.7)), y, -mm(0.2));
    g.add(b);
  };
  bouton(-1, mm(46.5), 7.8); // bouton Action
  bouton(-1, mm(31.5), 12.4); // volume +
  bouton(-1, mm(16.2), 12.4); // volume −
  bouton(1, mm(25.5), 20.5); // bouton latéral
  bouton(1, -mm(28.5), 18.5, 0.1, 3.4); // commande de l'appareil photo
  const bande = new THREE.MeshStandardMaterial({ color: 0xc9683a, metalness: 0.1, roughness: 0.6 });
  for (const [x, y, rz] of [
    [-1, H / 2 - mm(20), 0],
    [1, H / 2 - mm(20), 0],
    [-1, -H / 2 + mm(20), 0],
    [1, -H / 2 + mm(20), 0],
  ]) {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(D - mm(3.9), mm(0.75)), bande);
    b.rotation.y = x * (Math.PI / 2);
    b.rotation.z = rz;
    b.position.set(x * (W / 2 + 0.0015), y, -mm(0.35));
    g.add(b);
  }
  // Prise USB-C et haut-parleurs, visibles par-dessous.
  const usb = new THREE.Mesh(
    new THREE.ShapeGeometry(new THREE.Shape(contour(mm(9), mm(3), mm(1.25), 10, 2)), 1),
    new THREE.MeshBasicMaterial({ color: 0x050302 }),
  );
  usb.rotation.x = Math.PI / 2;
  usb.position.set(0, -H / 2 - 0.002, -mm(0.2));
  g.add(usb);
  for (let i = 0; i < 5; i++)
    for (const c of [-1, 1]) {
      const t = new THREE.Mesh(
        new THREE.CircleGeometry(mm(0.75), 20),
        new THREE.MeshBasicMaterial({ color: 0x050302 }),
      );
      t.rotation.x = Math.PI / 2;
      t.position.set(c * mm(11 + i * 2.7), -H / 2 - 0.002, -mm(0.2));
      g.add(t);
    }
  g.userData = { W, H, D, eW, eH, pt };
  return g;
}

/** Petit lecteur de chemin SVG (commandes M, m, c, s, z) suffisant pour la pomme. */
function tracer(sp, d) {
  const j = d.match(/[a-zA-Z]|-?(?:\d+\.\d+|\.\d+|\d+)/g);
  let i = 0;
  let x = 0;
  let y = 0;
  let cx = 0;
  let cy = 0;
  let cmd = '';
  const n = () => Number(j[i++]);
  while (i < j.length) {
    if (/[a-zA-Z]/.test(j[i])) cmd = j[i++];
    if (cmd === 'M' || cmd === 'm') {
      const [a, b] = [n(), n()];
      x = cmd === 'm' ? x + a : a;
      y = cmd === 'm' ? y + b : b;
      sp.moveTo(x, y);
      cmd = cmd === 'm' ? 'l' : 'L';
    } else if (cmd === 'c' || cmd === 's') {
      let x1;
      let y1;
      if (cmd === 'c') {
        x1 = x + n();
        y1 = y + n();
      } else {
        x1 = 2 * x - cx;
        y1 = 2 * y - cy;
      }
      const x2 = x + n();
      const y2 = y + n();
      const x3 = x + n();
      const y3 = y + n();
      sp.bezierCurveTo(x1, y1, x2, y2, x3, y3);
      cx = x2;
      cy = y2;
      x = x3;
      y = y3;
    } else if (cmd === 'l' || cmd === 'L') {
      const [a, b] = [n(), n()];
      x = cmd === 'l' ? x + a : a;
      y = cmd === 'l' ? y + b : b;
      sp.lineTo(x, y);
    } else if (cmd === 'z' || cmd === 'Z') {
      sp.currentPath?.closePath();
      cmd = '';
    } else i++;
  }
}

export function creerPortable(textureEcran, env) {
  const L = 31.4;
  const P = 22.0;
  const E = 0.95; // épaisseur du socle
  const C = 0.42; // épaisseur du capot
  const g = new THREE.Group();
  const alu = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#b9bcbd'),
    metalness: 0.95,
    roughness: 0.34,
    clearcoat: 0.1,
    clearcoatRoughness: 0.5,
  });
  const sombre = new THREE.MeshStandardMaterial({
    color: 0x0b0c0d,
    metalness: 0.1,
    roughness: 0.55,
  });

  // Socle : contour dans le plan (x, y), épaisseur en z, puis couché à plat.
  const socle = new THREE.Group();
  const ptsS = contour(L, P, 1.05, 16);
  socle.add(
    new THREE.Mesh(
      tranche(ptsS, [
        ...bord(0.09, 0.09, E / 2, 1, 6),
        ...bord(0.42, 0.55, -E / 2, -1, 10).reverse(),
      ]),
      alu,
    ),
  );
  socle.add(new THREE.Mesh(face(ptsS, 0.088, E / 2), alu));
  socle.add(new THREE.Mesh(face(ptsS, 0.42, -E / 2, true), alu));
  // Encoche d'ouverture.
  const enc = new THREE.Mesh(
    new THREE.ShapeGeometry(new THREE.Shape(contour(4.6, 0.34, 0.15, 8, 2))),
    new THREE.MeshStandardMaterial({ color: 0x6d7071, metalness: 0.8, roughness: 0.5 }),
  );
  enc.position.set(0, -P / 2 + 0.2, E / 2 + 0.002);
  socle.add(enc);
  // Puits du clavier et touches.
  const puits = new THREE.Mesh(face(contour(27.4, 10.9, 0.5, 10), 0, E / 2 + 0.003), sombre);
  puits.position.y = 3.6;
  socle.add(puits);
  const rangees = [
    { h: 0.92, t: [1.45, ...Array(12).fill(1), 1.45] },
    { h: 1.6, t: [...Array(13).fill(1), 1.7] },
    { h: 1.6, t: [1.5, ...Array(12).fill(1), 1.2] },
    { h: 1.6, t: [1.8, ...Array(11).fill(1), 1.9] },
    { h: 1.6, t: [2.4, ...Array(10).fill(1), 2.3] },
    { h: 1.6, t: [1, 1, 1, 1.25, 5.4, 1.25, 1, 1, 1, 1] },
  ];
  const touche = new THREE.MeshStandardMaterial({
    color: 0x1b1d1f,
    metalness: 0.05,
    roughness: 0.62,
  });
  let y = 3.6 + 10.9 / 2 - 0.2;
  for (const { h, t } of rangees) {
    const jeu = 0.2;
    const total = 27.4 - 0.4 - jeu * (t.length - 1);
    const u = total / t.reduce((a, b) => a + b, 0);
    let x = -27.4 / 2 + 0.2;
    for (const k of t) {
      const w = u * k;
      const b = mailleBloc(w, h, 0.14, 0.18, touche, 0.03, 4);
      b.position.set(x + w / 2, y - h / 2, E / 2 + 0.05);
      socle.add(b);
      x += w + jeu;
    }
    y -= h + jeu;
  }
  // Pavé tactile.
  const ptsT = contour(13.2, 7.6, 0.4, 10);
  const pave = new THREE.Mesh(
    face(ptsT, 0, E / 2 + 0.004),
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#adb0b1'),
      metalness: 0.75,
      roughness: 0.38,
    }),
  );
  pave.position.y = -6.55;
  socle.add(pave);
  const filet = new THREE.Mesh(
    tranche(ptsT, [
      [-0.02, E / 2 + 0.003],
      [0, E / 2 + 0.006],
      [0.02, E / 2 + 0.003],
    ]),
    new THREE.MeshStandardMaterial({ color: 0x7b7e80, metalness: 0.6, roughness: 0.5 }),
  );
  filet.position.y = -6.55;
  socle.add(filet);
  socle.rotation.x = -Math.PI / 2;
  g.add(socle);

  // Capot, articulé à l'arrière du socle. angle = 0 : fermé ; 110° : ouvert.
  const charniere = new THREE.Group();
  charniere.position.set(0, E / 2 + 0.02, -P / 2 + 0.25);
  const capot = new THREE.Group();
  const HC = P - 0.35;
  const ptsC = contour(L, HC, 1.05, 16);
  capot.add(
    new THREE.Mesh(
      tranche(ptsC, [
        ...bord(0.07, 0.07, C / 2, 1, 6),
        ...bord(0.22, 0.26, -C / 2, -1, 8).reverse(),
      ]),
      alu,
    ),
  );
  capot.add(new THREE.Mesh(face(ptsC, 0.21, -C / 2, true), alu));
  const verre = new THREE.Mesh(
    face(ptsC, 0.068, C / 2 + 0.001),
    new THREE.MeshPhysicalMaterial({
      color: 0x040405,
      roughness: 0.08,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
      envMap: env,
      envMapIntensity: 0.2,
    }),
  );
  capot.add(verre);
  const eW = L - 1.0;
  const eH = eW * 0.625;
  const dalle = new THREE.Mesh(
    face(contour(eW, eH, 0.42, 12), 0, C / 2 + 0.006),
    new THREE.MeshBasicMaterial({ map: textureEcran, toneMapped: false }),
  );
  const yE = HC / 2 - 0.62 - eH / 2;
  dalle.position.y = yE;
  capot.add(dalle);
  const cam = new THREE.Mesh(
    new THREE.CircleGeometry(0.075, 24),
    new THREE.MeshPhysicalMaterial({ color: 0x131a33, roughness: 0.1, clearcoat: 1 }),
  );
  cam.position.set(0, HC / 2 - 0.32, C / 2 + 0.007);
  capot.add(cam);
  const reflets = new THREE.Mesh(
    face(ptsC, 0.068, C / 2 + 0.01),
    new THREE.MeshPhysicalMaterial({
      color: 0x000000,
      metalness: 0,
      roughness: 0.09,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      envMap: env,
      envMapIntensity: 0.06,
    }),
  );
  reflets.renderOrder = 5;
  capot.add(reflets);
  capot.position.set(0, HC / 2, C / 2);
  charniere.add(capot);
  const axe = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, L - 6, 24), sombre);
  axe.rotation.z = Math.PI / 2;
  axe.position.set(0, E / 2 - 0.12, -P / 2 + 0.3);
  g.add(axe);
  g.add(charniere);
  g.userData = {
    L,
    P,
    eW,
    eH,
    /** Ouverture du capot, en degrés. */
    ouvrir(deg) {
      charniere.rotation.x = Math.PI / 2 - (deg * Math.PI) / 180;
    },
  };
  g.userData.ouvrir(108);
  return g;
}

/** Studio photo : grandes boîtes à lumière, pour des reflets nets sur le métal et le verre. */
export function creerStudio(rendu, { chaud = 0 } = {}) {
  const s = new THREE.Scene();
  const fond = new THREE.Mesh(
    new THREE.SphereGeometry(60, 40, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader:
        'varying vec3 p; void main(){p=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:
        'varying vec3 p; void main(){float h=p.y*.5+.5; vec3 c=mix(vec3(.05,.055,.055),vec3(.34,.35,.35),smoothstep(.1,.95,h)); gl_FragColor=vec4(c,1.);}',
    }),
  );
  s.add(fond);
  const boite = (x, y, z, w, h, i, c = 0xffffff) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(c).multiplyScalar(i),
        side: THREE.DoubleSide,
      }),
    );
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  boite(0, 30, 8, 34, 16, 7.5); // grande source au-dessus
  boite(-30, 8, 14, 9, 38, 8.5); // bande latérale gauche
  boite(32, 4, 6, 6, 40, 10, chaud ? 0xffe2c4 : 0xffffff); // bande latérale droite
  boite(16, 14, 34, 16, 10, 2.2); // débouchage avant
  boite(0, 27, 32, 52, 20, 2.0); // grande source avant, haute : éclaire le dos du téléphone
  boite(-24, -4, 32, 10, 30, 1.5); // débouchage avant gauche
  boite(-14, -6, -34, 10, 34, 6.5); // contre-jour gauche
  boite(20, 10, -32, 8, 34, 7.5); // contre-jour droit
  boite(0, -30, 10, 40, 14, 0.6, 0xf7f4ea); // retour du sol
  const pm = new THREE.PMREMGenerator(rendu);
  const t = pm.fromScene(s, 0.012, 0.1, 200).texture;
  pm.dispose();
  return t;
}
