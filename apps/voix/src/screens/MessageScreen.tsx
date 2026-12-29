// Écran simple : la gazelle dans sa scène, un message, éventuellement un bouton (erreurs, fin,
// attente). Sans rien d'autre qu'un message, c'est un chargement : le logo et
// quelques points qui sautent, comme à l'ouverture (index.html).

import { Logo } from '@murya/commun/logo';
import type { ReactNode } from 'react';
import { Pastille } from '../ui/Pastille';
import type { IconName } from '../ui/icons';
import type { HumeurMascotte } from '../ui/Mascotte';
import { Scene } from '../ui/Scene';

export function MessageScreen({
  icon,
  mascotte = icon === 'attention' ? 'oups' : icon && 'ecoute',
  title,
  children,
  action,
  footer,
  decor,
}: {
  icon?: IconName;
  /** L'humeur de la gazelle ; par défaut, elle suit l'icône. */
  mascotte?: HumeurMascotte;
  title?: string;
  children?: ReactNode;
  action?: { label: string; onClick: () => void; disabled?: boolean; icon?: IconName };
  /** Sous le bouton : ce qui est utile mais moins important que lui. */
  footer?: ReactNode;
  /** Par-dessus la scène (confettis). */
  decor?: ReactNode;
}) {
  if (!mascotte && !title && !action) {
    return (
      <main className="page centre-vertical attente">
        <Logo size={56} />
        <span className="points" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <p className="gris">{children}</p>
      </main>
    );
  }
  return (
    <main className="page centre-vertical">
      <Scene humeur={mascotte ?? 'pret'}>{decor}</Scene>
      {title && <h1>{title}</h1>}
      {children}
      {action && (
        <button className="principal" onClick={action.onClick} disabled={action.disabled}>
          {action.label} <Pastille icone={action.icon} />
        </button>
      )}
      {footer}
    </main>
  );
}
