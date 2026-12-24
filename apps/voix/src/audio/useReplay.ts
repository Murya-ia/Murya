// « Réécouter » : rejoue la prise qu'on vient de faire, et dit ce qui se passe (lecture, échec).

import { useEffect, useRef, useState } from 'react';

export type ReplayState = 'arret' | 'lecture' | 'echec';

/**
 * `beforePlay` libère le micro : tant qu'il est ouvert, certains téléphones (iPhone surtout)
 * gardent le haut-parleur presque muet.
 */
export function useReplay(
  src: string | undefined,
  beforePlay: () => void,
): { state: ReplayState; toggle: () => void } {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [state, setState] = useState<ReplayState>('arret');

  // Autre prise, ou écran quitté : l'ancienne se tait.
  useEffect(
    () => () => {
      audio.current?.pause();
      audio.current = null;
      setState('arret');
    },
    [src],
  );

  function toggle() {
    if (!src) return;
    if (state === 'lecture') {
      audio.current?.pause();
      return;
    }
    beforePlay();
    // Un lecteur neuf à chaque fois : la prise repart du début, même arrêtée au milieu.
    const player = new Audio(src);
    audio.current = player;
    const update = (next: ReplayState) => {
      if (audio.current === player) setState(next);
    };
    player.onpause = () => update('arret');
    setState('lecture');
    // Lancé pendant le toucher : l'iPhone refuse un son qui part tout seul.
    player.play().catch((error: DOMException) => {
      if (error.name !== 'AbortError') update('echec');
    });
  }

  return { state, toggle };
}
