// Un audio de la collecte, prêt à écouter : téléchargé une seule fois (adresse signée de 15 min),
// décodé avec notre propre lecteur WAV (packages/commun), puis lu depuis la mémoire du
// navigateur. Pour l'écoute seulement, il est amplifié et ses blancs trop longs sont coupés (l'app
// des voix le fait avant l'envoi, mais pas les plus anciens audios) : le fichier du stockage ne
// change pas.

import type { Session } from '@supabase/supabase-js';
import { amplify, decodeWavPcm16, encodeWav, listeningGain, trimBlanks } from '@murya/commun';
import { audioUrl } from './api';

/** Nombre de traits d'une forme d'onde. */
export const BARS = 400;

export interface Sound {
  /** Adresse en mémoire (`blob:`), à libérer avec `URL.revokeObjectURL`. */
  url: string;
  /** Hauteur de chaque trait de la forme d'onde, entre 0 et 1. */
  peaks: Float32Array;
  /** Amplification appliquée pour l'écoute. */
  gain: number;
  /** Blanc retiré pour l'écoute, avant et après la voix, en secondes. */
  cutSeconds: number;
}

export async function loadSound(session: Session, recordingId: string): Promise<Sound> {
  const response = await fetch(await audioUrl(session, recordingId));
  const bytes = new Uint8Array(await response.arrayBuffer());
  const { samples: whole, info } = decodeWavPcm16(bytes);
  const samples = trimBlanks(whole, info.sampleRate);
  const gain = listeningGain(samples);
  const changed = gain > 1.05 || samples.length < whole.length;
  const playable = changed ? encodeWav(amplify(samples, gain), info.sampleRate) : bytes;
  return {
    url: URL.createObjectURL(new Blob([playable], { type: 'audio/wav' })),
    peaks: computePeaks(samples),
    gain,
    cutSeconds: (whole.length - samples.length) / info.sampleRate,
  };
}

/** Amplitude maximale de chaque tranche du son, entre 0 et 1. */
function computePeaks(samples: Float32Array): Float32Array {
  const peaks = new Float32Array(BARS);
  const size = Math.max(1, Math.floor(samples.length / BARS));
  let max = 0;
  for (let i = 0; i < BARS; i++) {
    let peak = 0;
    for (let j = i * size; j < Math.min((i + 1) * size, samples.length); j++) {
      peak = Math.max(peak, Math.abs(samples[j]!));
    }
    peaks[i] = peak;
    max = Math.max(max, peak);
  }
  // Mise à l'échelle : les micros « bruts » enregistrent bas, la forme doit rester lisible.
  if (max > 0) for (let i = 0; i < BARS; i++) peaks[i] = peaks[i]! / max;
  return peaks;
}
