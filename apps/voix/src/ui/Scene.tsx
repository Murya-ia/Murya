import type { ReactNode } from 'react';
import { Logo } from '@murya/commun/logo';
import { Mascotte, type HumeurMascotte } from './Mascotte';

/** La gazelle devant le soleil, en haut d'un écran : accueil au retour, pause, merci, souci. */
export function Scene({ humeur, children }: { humeur: HumeurMascotte; children?: ReactNode }) {
  return (
    <div className="scene">
      <div className="scene-logo">
        <Logo size={32} color="#fff" />
      </div>
      <Mascotte humeur={humeur} taille={176} />
      {children}
    </div>
  );
}
