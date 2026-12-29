import { useEffect } from 'react';

/** Le temps que le logo s'anime une fois (index.html). Sur un téléphone lent, il est déjà passé. */
const DUREE_MS = 1000;

/** Retire l'écran d'ouverture une fois la première page affichée. */
export function Ouverture() {
  useEffect(() => {
    const ouverture = document.getElementById('ouverture');
    if (!ouverture) return;
    const calme = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(
      () => {
        ouverture.className += ' ouverture-fin';
        setTimeout(() => ouverture.parentNode?.removeChild(ouverture), 400);
      },
      calme ? 0 : Math.max(0, DUREE_MS - performance.now()),
    );
  }, []);
  return null;
}
