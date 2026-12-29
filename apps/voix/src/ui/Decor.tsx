// L'accueil : Niamey au coucher du soleil (le décor d'e-citoyen communauté, recomposé), la gazelle
// devant, et nos langues autour d'elle.

import { Logo } from '@murya/commun/logo';
import decor from '../decor.svg';
import { useT, type TextKey } from '../i18n/i18n';
import { Mascotte } from './Mascotte';

/** Quelques langues, et leur place autour de la gazelle (en % du décor). */
const PAROLES: { langue: TextKey; droite?: boolean; left?: string; right?: string; top: string }[] =
  [
    { langue: 'langues.zarma', left: '5%', top: '26%' },
    { langue: 'langues.haoussa', droite: true, right: '6%', top: '19%' },
    { langue: 'langues.tamasheq', left: '3%', top: '64%' },
    { langue: 'langues.kanouri', droite: true, right: '3%', top: '66%' },
  ];

export function Decor({ grand = false }: { grand?: boolean }) {
  const t = useT();
  return (
    <div className={`decor${grand ? ' grand' : ''}`}>
      <img src={decor} alt="" />
      <div className="decor-logo">
        <Logo size={40} color="#fff" />
      </div>
      <div aria-hidden="true">
        {PAROLES.map(({ langue, droite, ...place }, i) => (
          <span
            key={langue}
            className={`parole${droite ? ' droite' : ''}`}
            style={{ ...place, animationDelay: `${i * -1.3}s` }}
          >
            {t(langue)}
          </span>
        ))}
      </div>
      <div className="decor-gazelle">
        <Mascotte humeur="salut" taille={240} />
      </div>
    </div>
  );
}
