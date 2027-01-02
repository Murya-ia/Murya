// Afrique en points + contour du Niger, à partir de Natural Earth (domaine public).
import fs from 'node:fs';
import { geoAzimuthalEqualArea, geoPath, geoContains, geoCentroid } from 'd3-geo';
import { feature, merge } from 'topojson-client';
const monde = JSON.parse(fs.readFileSync('node_modules/world-atlas/countries-50m.json'));
const ISO = {
  '012': 'Algérie',
  '024': 'Angola',
  204: 'Bénin',
  '072': 'Botswana',
  854: 'Burkina Faso',
  108: 'Burundi',
  120: 'Cameroun',
  132: 'Cap-Vert',
  140: 'Centrafrique',
  148: 'Tchad',
  174: 'Comores',
  178: 'Congo',
  180: 'RD Congo',
  384: "Côte d'Ivoire",
  262: 'Djibouti',
  818: 'Égypte',
  226: 'Guinée équatoriale',
  232: 'Érythrée',
  231: 'Éthiopie',
  266: 'Gabon',
  270: 'Gambie',
  288: 'Ghana',
  324: 'Guinée',
  624: 'Guinée-Bissau',
  404: 'Kenya',
  426: 'Lesotho',
  430: 'Liberia',
  434: 'Libye',
  450: 'Madagascar',
  454: 'Malawi',
  466: 'Mali',
  478: 'Mauritanie',
  480: 'Maurice',
  504: 'Maroc',
  508: 'Mozambique',
  516: 'Namibie',
  562: 'Niger',
  566: 'Nigeria',
  646: 'Rwanda',
  678: 'São Tomé-et-Príncipe',
  686: 'Sénégal',
  690: 'Seychelles',
  694: 'Sierra Leone',
  706: 'Somalie',
  710: 'Afrique du Sud',
  728: 'Soudan du Sud',
  729: 'Soudan',
  748: 'Eswatini',
  834: 'Tanzanie',
  768: 'Togo',
  788: 'Tunisie',
  800: 'Ouganda',
  894: 'Zambie',
  716: 'Zimbabwe',
};
const objs = monde.objects.countries.geometries.filter(
  (g) =>
    ISO[String(g.id).padStart(3, '0')] ||
    g.properties.name === 'Somaliland' ||
    g.properties.name === 'W. Sahara',
);
console.log(
  'territoires',
  objs.length,
  '| pays de la liste',
  Object.keys(ISO).length,
  '| manquants',
  Object.keys(ISO).filter((k) => !objs.some((g) => String(g.id).padStart(3, '0') === k)),
);
const L = 1000,
  H = 1120;
const tout = { type: 'FeatureCollection', features: objs.map((g) => feature(monde, g)) };
const continent = {
  type: 'FeatureCollection',
  features: tout.features.filter(
    (f) => !['132', '480', '690'].includes(String(f.id).padStart(3, '0')),
  ),
};
const proj = geoAzimuthalEqualArea()
  .rotate([-17, -2])
  .fitExtent(
    [
      [8, 8],
      [L - 8, H - 8],
    ],
    continent,
  );
const chemin = geoPath(proj).digits(2);
const pas = 11.2,
  pts = [];
const vus = new Set();
const boites = tout.features.map((f) => ({
  f,
  b: chemin.bounds(f),
  id: String(f.id ?? f.properties.name).padStart(3, '0'),
}));
for (let j = 0, y = 6; y < H; y += pas * 0.866, j++)
  for (let x = 6 + ((j % 2) * pas) / 2; x < L; x += pas) {
    const ll = proj.invert([x, y]);
    for (const { f, b, id } of boites) {
      if (x < b[0][0] || x > b[1][0] || y < b[0][1] || y > b[1][1]) continue;
      if (geoContains(f, ll)) {
        pts.push([+x.toFixed(1), +y.toFixed(1), id === '562' ? 1 : 0]);
        vus.add(id);
        break;
      }
    }
  }
for (const { f, id } of boites)
  if (!vus.has(id)) {
    const c = proj(geoCentroid(f));
    pts.push([+c[0].toFixed(1), +c[1].toFixed(1), 0]);
    vus.add(id);
  } // aucun pays oublié
const niger = tout.features.find((f) => String(f.id) === '562');
const cote = merge(monde, objs);
const P = (lon, lat) => proj([lon, lat]).map((v) => +v.toFixed(1));
// Où l'on parle ces langues (repères approximatifs).
const auNiger = [
  ['zarma', 2.9, 13.35],
  ['haoussa', 7.6, 13.55],
  ['peul', 1.55, 12.75],
  ['tamasheq', 7.9, 18.3],
  ['kanouri', 12.2, 13.75],
  ['gourmantché', 1.15, 13.6],
  ['toubou', 13.1, 19.2],
  ['arabe', 13.3, 15.6],
  ['tasawaq', 6.6, 16.75],
  ['tagdal', 4.9, 15.6],
  ['boudouma', 13.6, 14.2],
].map(([n, a, b]) => [n, ...P(a, b)]);
const enAfrique = [
  ['wolof', -15.6, 14.9],
  ['bambara', -6.6, 12.9],
  ['mooré', -1.6, 12.3],
  ['baoulé', -5, 7.2],
  ['twi', -1.4, 6.7],
  ['éwé', 1.0, 7.0],
  ['yoruba', 4.2, 7.6],
  ['igbo', 7.4, 5.9],
  ['tamazight', -5.6, 32.2],
  ['kabyle', 4.3, 36.3],
  ['arabe', 28.5, 27.5],
  ['nubien', 31.5, 20.6],
  ['sango', 20.6, 6.6],
  ['amharique', 38.2, 10.6],
  ['tigrinya', 38.9, 15.2],
  ['oromo', 40.2, 7.3],
  ['somali', 46.0, 5.4],
  ['luganda', 32.4, 1.2],
  ['kikuyu', 37.0, -0.6],
  ['kinyarwanda', 30.0, -2.0],
  ['swahili', 36.0, -6.2],
  ['lingala', 18.6, 0.6],
  ['kikongo', 14.7, -5.6],
  ['tshiluba', 22.6, -6.4],
  ['bemba', 29.6, -11.2],
  ['chichewa', 34.0, -13.6],
  ['umbundu', 15.8, -12.6],
  ['shona', 30.6, -18.4],
  ['tswana', 24.4, -22.6],
  ['khoekhoe', 17.4, -22.8],
  ['sotho', 28.4, -29.4],
  ['zoulou', 30.8, -27.6],
  ['xhosa', 26.6, -32.2],
  ['malgache', 46.8, -19.2],
  ['fang', 11.4, 1.9],
  ['kanouri', 14.6, 11.6],
  ['haoussa', 8.6, 11.6],
].map(([n, a, b]) => [n, ...P(a, b)]);
fs.writeFileSync(
  'carte.json',
  JSON.stringify({
    L,
    H,
    pts,
    niger: chemin(niger),
    boiteNiger: chemin.bounds(niger),
    cote: chemin(cote),
    niamey: P(2.11, 13.51),
    auNiger,
    enAfrique,
  }),
);
console.log(
  'points',
  pts.length,
  '| Niger',
  pts.filter((p) => p[2]).length,
  '| boîte Niger',
  JSON.stringify(chemin.bounds(niger).map((a) => a.map(Math.round))),
  '| fichier',
  (fs.statSync('carte.json').size / 1024).toFixed(0) + ' Ko',
);
