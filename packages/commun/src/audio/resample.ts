// Conversion de fréquence en JavaScript pur (ex. 48 kHz → 16 kHz), pour les navigateurs dont le
// moteur audio ne sait pas le faire (Safari d'avant 2021). Filtre « sinus cardinal » fenêtré : les
// sons trop aigus pour la nouvelle fréquence sont retirés, sinon ils reviendraient en sifflements.

/** Largeur du filtre, en passages par zéro de chaque côté : net, et rapide sur un vieux téléphone. */
const ZERO_CROSSINGS = 16;
/** Finesse de la table du filtre, entre deux passages par zéro. */
const STEPS = 256;
/** Coupure un peu sous la limite : le filtre a besoin de cette marge pour tomber à zéro. */
const ROLLOFF = 0.94;

function buildFilter(): Float32Array {
  const table = new Float32Array(ZERO_CROSSINGS * STEPS + 2);
  table[0] = 1;
  for (let i = 1; i < ZERO_CROSSINGS * STEPS; i++) {
    const x = i / STEPS;
    const w = x / ZERO_CROSSINGS;
    const blackman = 0.42 + 0.5 * Math.cos(Math.PI * w) + 0.08 * Math.cos(2 * Math.PI * w);
    table[i] = (Math.sin(Math.PI * x) / (Math.PI * x)) * blackman;
  }
  return table;
}

let filter: Float32Array | null = null;

export function resampleInJs(samples: Float32Array, fromRate: number, toRate: number) {
  if (fromRate === toRate || samples.length === 0) return samples;
  const table = (filter = filter ?? buildFilter());
  const out = new Float32Array(Math.ceil((samples.length * toRate) / fromRate));
  // Passages par zéro du filtre, par échantillon d'origine.
  const scale = Math.min(1, toRate / fromRate) * ROLLOFF;
  const reach = ZERO_CROSSINGS / scale;
  for (let i = 0; i < out.length; i++) {
    const center = (i * fromRate) / toRate;
    const first = Math.max(0, Math.ceil(center - reach));
    const last = Math.min(samples.length - 1, Math.floor(center + reach));
    let sum = 0;
    for (let j = first; j <= last; j++) {
      const position = Math.abs(j - center) * scale * STEPS;
      const step = position | 0;
      const low = table[step]!;
      sum += samples[j]! * (low + (table[step + 1]! - low) * (position - step));
    }
    out[i] = sum * scale;
  }
  return out;
}
