// Enregistrement du micro en PCM brut via la Web Audio API (spec §4.1).
// On capture à la fréquence native du téléphone (souvent 48 kHz) ; la conversion
// éventuelle en 16 kHz se fait ensuite (voir resample.ts).

import { canRecord } from '../phone';
import { startCapture, type Capture } from './capture';

/** Son « réel », sans traitement du téléphone (spec §4.1). Certains téléphones ignorent ces demandes :
 * on enregistre donc les réglages réellement appliqués avec chaque audio. */
export const MIC_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
  channelCount: 1,
};

/** Un micro qui marche donne au moins un peu de souffle dans ce délai. */
const FIRST_SOUND_MS = 2000;
/** Le moteur audio de certains téléphones ne répond jamais : on n'attend pas plus. */
const ENGINE_TIMEOUT_MS = 1500;

/** `muet` : le micro est ouvert mais ne donne rien (pris par un appel, coupé dans les réglages). */
export type MicrophoneProblem = 'refuse' | 'absent' | 'non_supporte' | 'muet' | 'autre';

export class MicrophoneError extends Error {
  constructor(readonly problem: MicrophoneProblem) {
    super(`Micro indisponible : ${problem}`);
  }
}

/**
 * Ce téléphone ne donne pas de son « réel » (micro muet ou erreur) : jusqu'à la fermeture de l'app,
 * on prend le micro avec les réglages du téléphone. Mieux vaut un son traité que pas de son.
 */
let phoneSettingsOnly = false;

export class Recorder {
  private capture!: Capture;
  private chunks: Float32Array[] = [];
  private autoStopTimer: ReturnType<typeof setTimeout> | undefined;
  private maxSamples = Infinity;
  private firstSound: (() => void) | null = null;

  private constructor(
    private readonly context: AudioContext,
    private readonly stream: MediaStream,
  ) {}

  /** Demande l'accès au micro et prépare la capture. À appeler après un geste de l'utilisateur (iPhone). */
  static async open(onLevel: (rms: number) => void): Promise<Recorder> {
    if (!canRecord()) throw new MicrophoneError('non_supporte');
    if (!phoneSettingsOnly) {
      try {
        const recorder = await Recorder.connect(MIC_CONSTRAINTS, onLevel);
        if (await recorder.hearsSomething()) return recorder;
        recorder.close();
      } catch (error) {
        // Refusé, ou pas de micro du tout : d'autres réglages n'y changeraient rien.
        const { problem } = error as MicrophoneError;
        if (problem === 'refuse' || problem === 'absent') throw error;
      }
    }
    const recorder = await Recorder.connect(true, onLevel);
    phoneSettingsOnly = true;
    await recorder.hearsSomething();
    return recorder;
  }

  private static async connect(
    audio: MediaTrackConstraints | true,
    onLevel: (rms: number) => void,
  ): Promise<Recorder> {
    // Vieux iPhone : le moteur audio ne démarre que pendant le toucher, donc avant la question
    // « Autoriser le micro ? ». Ailleurs, après : il prend alors la bonne fréquence du micro.
    let context = typeof AudioWorkletNode === 'undefined' ? newContext() : null;
    void context?.resume();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio });
    } catch (error) {
      if (context) closeContext(context);
      throw new MicrophoneError(problemOf(error));
    }
    try {
      context = context ?? newContext();
      const recorder = new Recorder(context, stream);
      recorder.capture = await startCapture(context, context.createMediaStreamSource(stream), {
        onChunk: (samples) => recorder.chunks.push(samples),
        onLevel: (rms) => {
          if (rms > 0) recorder.firstSound?.();
          onLevel(rms);
        },
      });
      await atMost(context.resume(), ENGINE_TIMEOUT_MS);
      return recorder;
    } catch {
      // Ne jamais laisser le micro ouvert derrière une erreur.
      stream.getTracks().forEach((track) => track.stop());
      if (context) closeContext(context);
      throw new MicrophoneError('autre');
    }
  }

  /** Attend le premier son : on ne dit « Parlez » que quand le micro entend vraiment. */
  private async hearsSomething(): Promise<boolean> {
    let heard = false;
    await atMost(
      new Promise<void>((resolve) => {
        this.firstSound = () => {
          heard = true;
          resolve();
        };
      }),
      FIRST_SOUND_MS,
    );
    this.firstSound = null;
    return heard;
  }

  get sampleRate(): number {
    return this.context.sampleRate;
  }

  /** Faux après un appel ou un passage dans une autre appli : il faut rouvrir le micro. */
  get usable(): boolean {
    const track = this.stream.getAudioTracks()[0];
    return track?.readyState === 'live' && !track.muted && this.context.state === 'running';
  }

  /** Réglages réellement appliqués par le téléphone, sans les identifiants d'appareil. */
  get micSettings(): Record<string, unknown> {
    const {
      deviceId: _d,
      groupId: _g,
      ...settings
    } = this.stream.getAudioTracks()[0]?.getSettings?.() ?? {};
    // Capture de secours, ou réglages du téléphone : on le dit à l'équipe, qui jugera le son.
    return {
      ...settings,
      ...(this.capture.kind === 'script' ? { capture: 'script' } : {}),
      ...(phoneSettingsOnly ? { reglages_du_telephone: true } : {}),
    };
  }

  /** Démarre l'enregistrement ; `onAutoStop` est appelé si la durée maximale est atteinte. */
  start(maxSeconds: number, onAutoStop: () => void): void {
    this.chunks = [];
    this.maxSamples = Math.round(maxSeconds * this.context.sampleRate);
    this.capture.start();
    this.autoStopTimer = setTimeout(onAutoStop, maxSeconds * 1000);
  }

  /** Arrête l'enregistrement et renvoie les échantillons (fréquence : `sampleRate`). */
  async stop(): Promise<Float32Array> {
    clearTimeout(this.autoStopTimer);
    await atMost(this.capture.stop(), ENGINE_TIMEOUT_MS);
    return concat(this.chunks, this.maxSamples);
  }

  /** Libère le micro (le voyant d'enregistrement du téléphone s'éteint). */
  close(): void {
    clearTimeout(this.autoStopTimer);
    this.stream.getTracks().forEach((track) => track.stop());
    closeContext(this.context);
  }
}

/** Aucun son du tout (même pas de souffle) : le micro n'a rien donné, la voix n'y est pour rien. */
export function isDeadSilence(samples: Float32Array): boolean {
  for (let i = 0; i < samples.length; i++) if (Math.abs(samples[i]!) >= 1 / 32_768) return false;
  return true;
}

function problemOf(error: unknown): MicrophoneProblem {
  switch ((error as DOMException).name) {
    case 'NotAllowedError':
    case 'SecurityError':
    case 'PermissionDeniedError': // ancien nom, vieux Chrome
      return 'refuse';
    case 'NotFoundError':
    case 'DevicesNotFoundError': // ancien nom, vieux Chrome
      return 'absent';
    default:
      return 'autre';
  }
}

/** Safari d'avant 2021 ne connaît que l'ancien nom. */
function newContext(): AudioContext {
  const legacy = (window as unknown as { webkitAudioContext: typeof AudioContext })
    .webkitAudioContext;
  return new (window.AudioContext ?? legacy)();
}

function closeContext(context: AudioContext): void {
  if (context.state !== 'closed') context.close().catch(() => {});
}

/** Attend une promesse, mais pas plus de `ms` : certains téléphones ne répondent jamais. */
function atMost(promise: Promise<unknown>, ms: number): Promise<unknown> {
  return Promise.race([promise, new Promise((resolve) => setTimeout(resolve, ms))]);
}

function concat(chunks: Float32Array[], maxSamples: number): Float32Array {
  const total = Math.min(
    maxSamples,
    chunks.reduce((sum, c) => sum + c.length, 0),
  );
  const out = new Float32Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    if (offset >= total) break;
    const part = chunk.subarray(0, total - offset);
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
