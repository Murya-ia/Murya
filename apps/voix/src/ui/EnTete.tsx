// Le haut des écrans avant les phrases : bandeau vert, titre, gazelle, et où on en est.

import { Logo } from '@murya/commun/logo';
import { useT } from '../i18n/i18n';
import { Mascotte, type HumeurMascotte } from './Mascotte';

const ETAPES = 3;

export function EnTete({
  titre,
  etape,
  humeur = 'pret',
}: {
  titre: string;
  /** 1 : accord, 2 : questions, 3 : conseils. */
  etape: number;
  humeur?: HumeurMascotte;
}) {
  const t = useT();
  return (
    <>
      <header className="bandeau-vert">
        <div className="bandeau-ligne">
          <Logo size={34} color="#fff" />
          <span className="jeton">{t('etape.numero', { n: etape, total: ETAPES })}</span>
        </div>
        <div className="bandeau-titre">
          <h1>{titre}</h1>
          <Mascotte cadre="buste" humeur={humeur} taille={96} />
        </div>
      </header>
      <div className="etapes" aria-hidden="true">
        {Array.from({ length: ETAPES }, (_, i) => (
          <span key={i} className={i < etape ? 'faite' : ''} />
        ))}
      </div>
    </>
  );
}
