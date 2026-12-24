// Barre de niveau sonore : elle bouge quand on parle, pour montrer que le micro fonctionne.
// Le niveau change 25 fois par seconde : on bouge la barre directement, sans redessiner l'écran à
// chaque fois (un vieux téléphone n'y arriverait pas, et couperait le son enregistré).

import { useImperativeHandle, useRef, type Ref } from 'react';

/** Niveau (en dB) en dessous duquel la barre est vide. */
const MIN_DB = -60;

/** Montre un niveau : `meter.current?.(rms)`. */
export type ShowLevel = (rms: number) => void;

export function LevelMeter({ ref, active }: { ref: Ref<ShowLevel>; active: boolean }) {
  const meter = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  useImperativeHandle(
    ref,
    () => (rms) => {
      const db = rms > 0 ? 20 * Math.log10(rms) : MIN_DB;
      const percent = Math.max(0, Math.min(100, ((db - MIN_DB) / -MIN_DB) * 100));
      if (bar.current) bar.current.style.width = `${percent}%`;
      meter.current?.setAttribute('aria-valuenow', String(Math.round(percent)));
    },
    [],
  );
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
      <div ref={bar} className="niveau-barre" style={{ width: 0 }} />
    </div>
  );
}
