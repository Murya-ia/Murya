// Le micro simulé des essais : un fichier WAV que Chrome joue en boucle à la place du micro.

import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeWav } from '../packages/commun/src/audio/wav';

const RATE = 48_000;
/** Aussi bas que sur un vrai iPhone (-41 dBFS, voir docs/appareils.md). */
const VOICE = 0.0126;
/** Le choc du doigt sur le bouton : bref, et bien plus fort que la voix. */
const TAP = 0.05;
const TAP_SECONDS = 0.03;

/** Réglages de Chrome pour ce micro. Durées en secondes ; `taps` : l'instant de chaque choc. */
export function microphone(sound: {
  before: number;
  voice: number;
  after: number;
  taps?: number[];
}): string[] {
  const { before, voice, after, taps = [] } = sound;
  const samples = Float32Array.from({ length: (before + voice + after) * RATE }, (_, i) => {
    const t = i / RATE;
    if (taps.some((tap) => t >= tap && t < tap + TAP_SECONDS))
      return (Math.random() - 0.5) * 2 * TAP;
    if (t > before && t < before + voice) return VOICE * Math.sin(2 * Math.PI * 220 * t);
    return (Math.random() - 0.5) * 0.0005;
  });
  const path = join(tmpdir(), `murya-micro-${before}-${voice}-${after}.wav`);
  writeFileSync(path, encodeWav(samples, RATE));
  return [
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    `--use-file-for-fake-audio-capture=${path}`,
  ];
}
