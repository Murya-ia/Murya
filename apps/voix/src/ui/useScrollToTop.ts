import { useLayoutEffect, useRef } from 'react';

/**
 * Remonte en haut de la page quand l'écran change. Sans cela, après un long écran (le
 * consentement, qu'on lit jusqu'en bas pour trouver le bouton), l'écran suivant s'ouvrait
 * déjà défilé tout en bas. Avant l'affichage : on ne voit pas la page sauter.
 */
export function useScrollToTop(screen: string): void {
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [screen]);
}

/** Phrase suivante, même écran : on y remonte en douceur (vieux navigateurs : d'un coup). */
export function useGlideToTop(item: number | undefined): void {
  const last = useRef(item);
  useLayoutEffect(() => {
    if (last.current === item) return;
    last.current = item;
    if ('scrollBehavior' in document.documentElement.style) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else window.scrollTo(0, 0);
  }, [item]);
}
