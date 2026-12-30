// Les blancs avant et après la voix : beaucoup de personnes attendent 4 ou 5 secondes avant de
// lire, et autant avant de toucher « Stop ». On en garde une seconde de chaque côté, sans le choc
// du doigt sur le bouton (il s'entend dans l'audio, et passait pour une voix coupée).
//
// Dans le doute, on garde : un blanc de trop ne gêne pas, un mot coupé est perdu. Les pauses entre
// les mots ne sont jamais touchées. Le même calcul existe à l'export (worker/murya_worker/blancs.py) ;
// les deux sont vérifiés sur la même liste d'exemples (blancs.cas.json).

import { FRAME_MS, frameLevels, percentile } from './analysis';

// Durées, en trames de 20 ms.
/** Ce qu'on garde avant et après la voix. */
const MARGIN = 1000 / FRAME_MS;
/** Une syllabe dure au moins 100 ms sans s'arrêter ; le choc du doigt, bien moins. */
const MIN_VOICE = 100 / FRAME_MS;
/** On ne coupe jamais plus près de la voix. */
const MIN_MARGIN = 100 / FRAME_MS;
/** L'audio ne commence ni ne finit sur un choc : la coupe se déplace, d'une demi-seconde au plus. */
const CALM_EDGE = 240 / FRAME_MS;
const MAX_SHIFT = 500 / FRAME_MS;
/** On ne retire pas plus de sons que cela, même faibles : assez pour les chocs du doigt, trop peu
 * pour un mot (une voix normale paraît faible à côté d'une toux ou d'une moto). */
const MAX_LOST = 200 / FRAME_MS;

// Niveaux, en dB.
/** Un son dépasse le bruit de fond d'au moins cela : plus sensible que la vérification « on vous
 * entend » (15 dB), pour ne pas perdre un mot dit tout bas… */
const ABOVE_NOISE = 10;
/** …et il dépasse ce niveau absolu. */
const MIN_DBFS = -65;
/** La voix est au plus à cela sous les sons forts de l'audio. Plus bas : un petit bruit, au loin. */
const BELOW_LOUD = 28;
/** Voix à peine plus forte que le bruit : on ne sait pas où elle commence, on ne coupe rien. */
const MIN_CONTRAST = 15;

/** Trames à garder, de la première à la dernière exclue, d'après le niveau de chacune. */
export function keptFrames(levels: Float64Array): [number, number] {
  const count = levels.length;
  const whole: [number, number] = [0, count];
  if (count === 0) return whole;
  const noise = percentile(levels, 0.1);
  const audible = Math.max(noise + ABOVE_NOISE, MIN_DBFS);
  const sounds = levels.filter((level) => level >= audible);
  if (sounds.length === 0) return whole;
  const loud = percentile(sounds, 0.75);
  if (loud - noise < MIN_CONTRAST) return whole;
  const voice = voiceBounds(levels, Math.max(audible, loud - BELOW_LOUD));
  if (!voice) return whole;
  let [first, last] = voice;
  const widest = voiceBounds(levels, audible) ?? voice;
  const lost = (from: number, to: number) =>
    levels.subarray(from, to).filter((level) => level >= audible).length > MAX_LOST;
  if (lost(0, Math.max(0, first - MARGIN))) first = widest[0];
  if (lost(Math.min(count, last + MARGIN), count)) last = widest[1];
  // Le début et la fin d'un mot sont plus faibles que son milieu.
  while (first > 0 && levels[first - 1]! >= audible) first--;
  while (last < count && levels[last]! >= audible) last++;

  const calm = (from: number, to: number) => {
    for (let i = from; i < to; i++) if (levels[i]! >= audible) return false;
    return true;
  };
  return [
    nearest(
      Math.max(0, first - MARGIN),
      (at) => at >= 0 && at <= first - MIN_MARGIN && calm(at, Math.min(first, at + CALM_EDGE)),
    ),
    nearest(
      Math.min(count, last + MARGIN),
      (at) => at <= count && at >= last + MIN_MARGIN && calm(Math.max(last, at - CALM_EDGE), at),
    ),
  ];
}

/** L'audio sans ses blancs trop longs. Rien à couper, ou aucune voix trouvée : rendu tel quel. */
export function trimBlanks(samples: Float32Array, sampleRate: number): Float32Array {
  const levels = frameLevels(samples, sampleRate);
  const [start, end] = keptFrames(levels);
  if (start === 0 && end === levels.length) return samples;
  const frame = Math.round((sampleRate * FRAME_MS) / 1000);
  return samples.subarray(start * frame, end === levels.length ? samples.length : end * frame);
}

/** Début de la première syllabe et fin de la dernière. */
function voiceBounds(levels: Float64Array, threshold: number): [number, number] | null {
  let bounds: [number, number] | null = null;
  let start = -1;
  let last = -1;
  for (let i = 0; i <= levels.length; i++) {
    if (i < levels.length && levels[i]! >= threshold) {
      if (start < 0) start = i;
      last = i;
    } else if (start >= 0 && (i - last > 1 || i === levels.length)) {
      // Deux trames calmes de suite : ce son est fini.
      if (last + 1 - start >= MIN_VOICE) bounds = [bounds ? bounds[0] : start, last + 1];
      start = -1;
    }
  }
  return bounds;
}

/** La bonne place la plus proche de `at` ; à défaut, `at`. */
function nearest(at: number, isGood: (at: number) => boolean): number {
  for (let shift = 0; shift <= MAX_SHIFT; shift++) {
    if (isGood(at - shift)) return at - shift;
    if (isGood(at + shift)) return at + shift;
  }
  return at;
}
