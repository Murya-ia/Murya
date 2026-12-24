// Forme d'onde d'un audio (spec §5.4) : la partie déjà lue est en vert, et un clic déplace la
// lecture. Elle suit l'élément <audio> image par image, sans redessiner le reste de la page.

import { useCallback, useEffect, useRef, type MouseEvent, type RefObject } from 'react';
import { BARS } from '../lib/audio';

export function Onde({
  peaks,
  audio,
  playing,
  height = 96,
}: {
  peaks: Float32Array;
  audio: RefObject<HTMLAudioElement | null>;
  playing: boolean;
  /** Finesse verticale du dessin ; la taille affichée vient du style. */
  height?: number;
}) {
  const canvas = useRef<HTMLCanvasElement | null>(null);

  const draw = useCallback(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!element || !context) return;
    const a = audio.current;
    const progress = !a?.duration ? 0 : a.ended ? 1 : a.currentTime / a.duration;
    const { width } = element;
    const style = getComputedStyle(element);
    const read = style.getPropertyValue('--vert');
    const unread = style.getPropertyValue('--bordure');
    context.clearRect(0, 0, width, height);
    const barWidth = width / BARS;
    for (let i = 0; i < BARS; i++) {
      const h = Math.max(2, peaks[i]! * height * 0.95);
      context.fillStyle = i / BARS < progress ? read : unread;
      context.fillRect(i * barWidth, (height - h) / 2, Math.max(1, barWidth - 1), h);
    }
  }, [peaks, audio, height]);

  useEffect(() => {
    draw();
    if (!playing) return;
    let frame = requestAnimationFrame(function follow() {
      draw();
      frame = requestAnimationFrame(follow);
    });
    return () => cancelAnimationFrame(frame);
  }, [draw, playing]);

  function seek(event: MouseEvent<HTMLCanvasElement>) {
    const a = audio.current;
    if (!a?.duration) return;
    const rect = event.currentTarget.getBoundingClientRect();
    a.currentTime = ((event.clientX - rect.left) / rect.width) * a.duration;
    draw();
  }

  return <canvas ref={canvas} width={800} height={height} onClick={seek} className="onde" />;
}
