import { describe, expect, it } from 'vitest';
import { analyzeSamples } from './analysis';
import { keptFrames, trimBlanks } from './blancs';
import cases from './blancs.cas.json';
import { clientProblems } from './checks';

const RATE = 16_000;
const FRAME = 320; // 20 ms

/** Niveau de chaque trame, à partir de suites [nombre de trames, dB]. */
const levelsOf = (runs: number[][]) =>
  Float64Array.from(runs.flatMap(([count, db]) => Array<number>(count!).fill(db!)));

/** Un son qui a ces niveaux. */
const soundOf = (runs: number[][]) =>
  Float32Array.from(
    runs.flatMap(([count, db]) =>
      Array.from({ length: count! * FRAME }, (_, i) => (i % 2 ? 1 : -1) * 10 ** (db! / 20)),
    ),
  );

// Les mêmes exemples sont vérifiés côté export (worker/tests/test_blancs.py).
describe("blancs avant et après la voix (exemples communs avec l'export)", () => {
  it.each(cases)('$cas', ({ trames, garde }) => {
    expect(keptFrames(levelsOf(trames))).toEqual(garde);
  });
});

describe('trimBlanks', () => {
  const long = [[2, -8], [250, -70], [100, -20], [250, -70], [3, -8]]; // prettier-ignore

  it('garde une seconde de chaque côté, et le son de la voix tel quel', () => {
    const sound = soundOf(long);
    const kept = trimBlanks(sound, RATE);
    expect(kept.length / RATE).toBe(4);
    expect(kept).toEqual(sound.slice(202 * FRAME, 402 * FRAME));
  });

  it('marche aussi à la fréquence du téléphone (voix principale)', () => {
    const rate = 48_000;
    const sound = Float32Array.from({ length: 12 * rate }, (_, i) =>
      i > 5 * rate && i < 7 * rate ? 0.1 * Math.sin(i / 20) : 0.0001 * Math.sin(i),
    );
    expect(trimBlanks(sound, rate).length / rate).toBeCloseTo(4, 1);
  });

  it('rend le même audio quand il n’y a rien à couper', () => {
    const sound = soundOf([[40, -70], [100, -20], [40, -70]]); // prettier-ignore
    expect(trimBlanks(sound, RATE)).toBe(sound);
  });

  it('le choc du doigt sur « Stop » ne passe plus pour une voix coupée', () => {
    const sound = soundOf([[60, -70], [100, -20], [30, -70], [3, -8]]); // prettier-ignore
    expect(clientProblems(analyzeSamples(sound, RATE))).toContain('coupe');
    expect(clientProblems(analyzeSamples(trimBlanks(sound, RATE), RATE))).toEqual([]);
  });
});
