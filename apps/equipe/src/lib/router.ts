// Navigation entre les pages de l'espace équipe, sans bibliothèque : l'adresse change
// (on peut partager un lien ou utiliser « retour »), la page s'affiche sans rechargement.

import { useEffect, useLayoutEffect, useState } from 'react';

/** Vraie juste après un lien ou un menu ; fausse pour « retour », où le navigateur remet la page
 *  là où elle était. */
let toTop = false;

export function navigate(path: string): void {
  if (path === location.pathname) return;
  history.pushState(null, '', path);
  toTop = true;
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/** Comme navigate, sans ajouter d'étape à « retour » (ex. page interdite → accueil). */
export function replace(path: string): void {
  if (path === location.pathname) return;
  history.replaceState(null, '', path);
  toTop = true;
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/** Une nouvelle page s'ouvre en haut, pas là où on avait défilé la précédente. */
export function useOpenAtTop(path: string): void {
  useLayoutEffect(() => {
    if (toTop) window.scrollTo(0, 0);
    toTop = false;
  }, [path]);
}

/** Remonte doucement (vieux navigateurs : d'un coup). */
export function scrollToTop(): void {
  const smooth = 'scrollBehavior' in document.documentElement.style;
  if (smooth) window.scrollTo({ top: 0, behavior: 'smooth' });
  else window.scrollTo(0, 0);
}

export function usePath(): string {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const update = () => setPath(location.pathname);
    window.addEventListener('popstate', update);
    return () => window.removeEventListener('popstate', update);
  }, []);
  return path;
}
