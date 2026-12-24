import { describe, expect, it } from 'vitest';
import { resampleInJs } from './resample';

const tone = (hz: number, rate: number, seconds = 0.5) =>
  Float32Array.from({ length: rate * seconds }, (_, i) => Math.sin((2 * Math.PI * hz * i) / rate));
/** Niveau au milieu du son (les bords du filtre ne comptent pas). */
const level = (s: Float32Array) => {
  const middle = s.subarray(s.length / 4, (3 * s.length) / 4);
  return Math.sqrt(middle.reduce((sum, v) => sum + v * v, 0) / middle.length);
};

describe('resampleInJs', () => {
  it.each([48_000, 44_100])('garde la voix intacte (%i Hz → 16 kHz)', (rate) => {
    for (const hz of [120, 1000, 3500, 6000]) {
      const out = resampleInJs(tone(hz, rate), rate, 16_000);
      expect(out.length).toBe(8000);
      const expected = tone(hz, 16_000);
      let worst = 0;
      for (let i = 2000; i < 6000; i++) worst = Math.max(worst, Math.abs(out[i]! - expected[i]!));
      expect(worst).toBeLessThan(0.02);
    }
  });

  it('retire les sons trop aigus au lieu de les replier en sifflements', () => {
    expect(level(resampleInJs(tone(9500, 48_000), 48_000, 16_000))).toBeLessThan(0.002);
    expect(level(resampleInJs(tone(12_000, 48_000), 48_000, 16_000))).toBeLessThan(0.002);
  });

  it('ne change rien si la fréquence est déjà la bonne', () => {
    const samples = tone(440, 16_000);
    expect(resampleInJs(samples, 16_000, 16_000)).toBe(samples);
  });
});
