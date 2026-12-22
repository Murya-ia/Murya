// Écran simple : un logo, un message, éventuellement un bouton (erreurs, fin, attente).

import type { ReactNode } from 'react';
import { Logo } from '@murya/commun/logo';
import { Icon, type IconName } from '../ui/icons';
import { Mascotte, type HumeurMascotte } from '../ui/Mascotte';

export function MessageScreen({
  icon,
  mascotte,
  title,
  children,
  action,
  footer,
}: {
  icon?: IconName;
  /** Affiche la gazelle (à la place de l'icône) sur les écrans d'encouragement et d'attente. */
  mascotte?: HumeurMascotte;
  title?: string;
  children?: ReactNode;
  action?: { label: string; onClick: () => void; disabled?: boolean };
  /** Sous le bouton : ce qui est utile mais moins important que lui. */
  footer?: ReactNode;
}) {
  return (
    <main className="page centre-vertical">
      <Logo size={44} />
      {mascotte ? (
        <Mascotte humeur={mascotte} taille={120} />
      ) : (
        icon && (
          <span className="grande-icone">
            <Icon name={icon} size={56} />
          </span>
        )
      )}
      {title && <h1>{title}</h1>}
      {children}
      {action && (
        <button onClick={action.onClick} disabled={action.disabled}>
          {action.label}
        </button>
      )}
      {footer}
    </main>
  );
}
