// La voix qui se voit : des barres de chaque côté du micro, qui bougent quand on parle, pour montrer
// que le micro fonctionne. La gazelle bouge avec elles.
// Le niveau change 25 fois par seconde : on bouge les barres directement, sans redessiner l'écran
// à chaque fois (un vieux téléphone n'y arriverait pas, et couperait le son enregistré).

import { useEffect, useImperativeHandle, useRef, type Ref, type RefObject } from 'react';

/** Niveau (en dB) en dessous duquel les barres sont à plat. */
const MIN_DB = -60;
/** Barres de chaque côté : la première montre le niveau d'à présent, les suivantes ceux d'avant. */
const BARS = 6;
/** Du bord de l'anneau vers l'extérieur, en pixels. */
const position = (i: number) => 88 + i * 13;

/** Montre un niveau : `meter.current?.(rms)`. */
export type ShowLevel = (rms: number) => void;

export function LevelMeter({
  ref,
  active,
  dancer,
}: {
  ref: Ref<ShowLevel>;
  active: boolean;
  /** Ce qui bouge avec la voix (la gazelle). */
  dancer?: RefObject<HTMLElement | null>;
}) {
  const meter = useRef<HTMLDivElement>(null);
  const levels = useRef<number[]>([]);
  useImperativeHandle(
    ref,
    () => (rms) => {
      const db = rms > 0 ? 20 * Math.log10(rms) : MIN_DB;
      const level = Math.max(0, Math.min(1, (db - MIN_DB) / -MIN_DB));
      levels.current = [level, ...levels.current].slice(0, BARS);
      const element = meter.current;
      if (!element) return;
      for (let i = 0; i < element.children.length; i++) {
        const side = i % BARS;
        // Une voix normale est vers la moitié de l'échelle : on l'étire pour bien la voir.
        const tall = Math.min(1, (levels.current[side] ?? 0) ** 1.5 * 2.4 * (1 - side * 0.09));
        (element.children[i] as HTMLElement).style.transform = `scaleY(${Math.max(0.1, tall)})`;
      }
      element.setAttribute('aria-valuenow', String(Math.round(level * 100)));
      if (dancer?.current) dancer.current.style.transform = `translateY(${-level * 9}px)`;
    },
    [dancer],
  );
  // Micro fermé : tout retombe.
  useEffect(() => {
    if (active) return;
    levels.current = [];
    for (const bar of Array.from(meter.current?.children ?? [])) {
      (bar as HTMLElement).style.transform = '';
    }
    if (dancer?.current) dancer.current.style.transform = '';
  }, [active, dancer]);
  return (
    <div
      ref={meter}
      className={`niveau ${active ? 'actif' : ''}`}
      role="meter"
      aria-label="Niveau du micro"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={0}
    >
      {[-1, 1].map((side) =>
        Array.from({ length: BARS }, (_, i) => (
          <span key={side * (i + 1)} style={{ marginLeft: side * position(i) - 3 }} />
        )),
      )}
    </div>
  );
}
