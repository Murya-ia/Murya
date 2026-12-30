// Un formulaire incomplet : le bouton reste touchable, et montre ce qui manque au lieu de se taire.

import { useEffect, useRef, useState } from 'react';

/**
 * `form` : à poser sur le formulaire. `tried` : on a déjà essayé de l'envoyer, les questions vides
 * (classe `manque`) se colorent. `check` : dit si tout y est, sinon descend à la première vide.
 */
export function useMissing(complete: boolean) {
  const form = useRef<HTMLFormElement>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (tries === 0) return;
    const first = form.current?.querySelector<HTMLElement>('.manque');
    if (!first) return;
    first.querySelector<HTMLElement>('input, select')?.focus();
    first.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [tries]);
  function check(): boolean {
    if (!complete) setTries((n) => n + 1);
    return complete;
  }
  return { form, tried: tries > 0, check };
}
