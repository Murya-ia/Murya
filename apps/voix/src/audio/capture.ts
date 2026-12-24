// Le son brut du micro, par paquets. Deux façons, selon le navigateur :
//   - AudioWorklet (Chrome 66, Safari 14.1) : dans un fil séparé, le son n'est jamais coupé, même
//     quand l'écran travaille ;
//   - ScriptProcessor, son ancêtre : partout ailleurs, et quand la première façon échoue.

import processorUrl from './capture-processor.ts?worker&url';

export interface CaptureEvents {
  /** Échantillons, seulement entre `start` et `stop`. */
  onChunk: (samples: Float32Array) => void;
  /** Niveau du micro, en continu. */
  onLevel: (rms: number) => void;
}

export interface Capture {
  readonly kind: 'worklet' | 'script';
  start(): void;
  /** Se termine quand les derniers échantillons sont arrivés. */
  stop(): Promise<void>;
}

type ProcessorMessage =
  { type: 'level'; rms: number } | { type: 'chunk'; samples: Float32Array } | { type: 'stopped' };

/**
 * Paquets du ScriptProcessor, les plus gros possibles (0,34 s à 48 kHz). Il partage le fil de
 * l'écran : mesuré sur un téléphone simulé six fois plus lent, le son se coupe avec de petits
 * paquets (2048 : 10 coupures en 6 s), plus du tout avec ceux-ci.
 */
const SCRIPT_BUFFER = 16_384;

export async function startCapture(
  context: AudioContext,
  source: AudioNode,
  events: CaptureEvents,
): Promise<Capture> {
  if (typeof AudioWorkletNode !== 'undefined') {
    try {
      return await workletCapture(context, source, events);
    } catch {
      // Processeur pas téléchargé (réseau coupé) ou refusé par le navigateur : l'autre façon.
    }
  }
  return scriptCapture(context, source, events);
}

async function workletCapture(
  context: AudioContext,
  source: AudioNode,
  events: CaptureEvents,
): Promise<Capture> {
  await context.audioWorklet.addModule(processorUrl);
  const node = new AudioWorkletNode(context, 'murya-capture', {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    channelCount: 1,
    channelCountMode: 'explicit', // un micro stéréo est ramené en mono
  });
  let stopped: (() => void) | null = null;
  node.port.onmessage = (event: MessageEvent<ProcessorMessage>) => {
    const message = event.data;
    if (message.type === 'level') events.onLevel(message.rms);
    else if (message.type === 'chunk') events.onChunk(message.samples);
    else stopped?.();
  };
  connectSilently(context, source, node);
  return {
    kind: 'worklet',
    start: () => node.port.postMessage('start'),
    stop: () =>
      new Promise((resolve) => {
        stopped = resolve;
        node.port.postMessage('stop');
      }),
  };
}

function scriptCapture(context: AudioContext, source: AudioNode, events: CaptureEvents): Capture {
  const node = context.createScriptProcessor(SCRIPT_BUFFER, 1, 1);
  let recording = false;
  let stopped: (() => void) | null = null;
  node.onaudioprocess = (event) => {
    const input = event.inputBuffer.getChannelData(0);
    let sum = 0;
    for (let i = 0; i < input.length; i++) sum += input[i]! * input[i]!;
    events.onLevel(Math.sqrt(sum / input.length));
    if (!recording) return;
    events.onChunk(input.slice()); // le navigateur réutilise ce tableau
    if (!stopped) return;
    // Paquet en cours au moment de « Stop » : c'était le dernier.
    recording = false;
    stopped();
    stopped = null;
  };
  connectSilently(context, source, node);
  return {
    kind: 'script',
    start: () => {
      stopped = null;
      recording = true;
    },
    stop: () => new Promise((resolve) => (stopped = resolve)),
  };
}

/**
 * Certains navigateurs ne font tourner la capture que si elle est reliée à la sortie : on la relie
 * à travers un volume nul, pour ne rien entendre dans le haut-parleur.
 */
function connectSilently(context: AudioContext, source: AudioNode, node: AudioNode): void {
  const mute = context.createGain();
  mute.gain.value = 0;
  source.connect(node);
  node.connect(mute);
  mute.connect(context.destination);
}
