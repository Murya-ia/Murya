// Au toucher, une onde part du doigt sur tous les boutons (styles.css : « data-presse »), et le
// téléphone vibre à peine quand une phrase est validée. Rien n'est ajouté dans la page : on dit
// seulement au bouton où est le doigt.

export function startPressFeedback(): void {
  const onPress = (event: Event) => {
    const button = (event.target as Element | null)?.closest?.<HTMLElement>('button, a.bouton');
    if (!button || button.matches(':disabled')) return;
    const point = 'touches' in event ? (event as TouchEvent).touches[0] : (event as MouseEvent);
    if (!point) return;
    const box = button.getBoundingClientRect();
    button.style.setProperty('--x', `${point.clientX - box.left}px`);
    button.style.setProperty('--y', `${point.clientY - box.top}px`);
    button.setAttribute('data-presse', '');
    setTimeout(() => button.removeAttribute('data-presse'), 550);
  };
  const press = 'ontouchstart' in window ? 'touchstart' : 'mousedown';
  document.addEventListener(press, onPress, { passive: true, capture: true });
}

/** Petite vibration (Android ; l'iPhone n'en a pas, et ce n'est pas grave). */
export function vibrate(pattern: number | number[]): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Refusé par le navigateur : décoratif, on continue.
  }
}
