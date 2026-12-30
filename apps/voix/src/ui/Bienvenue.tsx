// La page de bienvenue, reprise d'e-citoyen communauté : la photo du téléphone en main (l'écran de
// Murya en couleurs), le choix de la langue, un seul grand bouton. La même page pour tout le
// monde, à chaque visite : adresse du site, lien de groupe, lien personnel, retour après une pause.
//
// La photo n'est téléchargée qu'ici, et le texte ne l'attend pas : elle apparaît en fondu.

import { Logo } from '@murya/commun/logo';
import { useState, type ReactNode } from 'react';
import { isTranslated, useT, type UiLanguage } from '../i18n/i18n';
import { Choix } from './Choix';
import { Icon } from './icons';
import { Pastille } from './Pastille';

const NOMS: Record<UiLanguage, string> = { dje: 'Zarma', fr: 'Français' };

export function Bienvenue({
  langues,
  langue,
  onLangue,
  bouton,
  onContinue,
  occupe = false,
  retour,
  message,
  children,
}: {
  langues: UiLanguage[];
  langue: UiLanguage;
  onLangue: (langue: UiLanguage) => void;
  bouton: string;
  onContinue: () => void;
  occupe?: boolean;
  /** Pour qui revient, à la place de l'explication : ce qu'il lui reste à faire. */
  retour?: ReactNode;
  /** Juste au-dessus du bouton (une erreur). */
  message?: ReactNode;
  /** Plus bas dans la page, pour qui veut en savoir plus. */
  children?: ReactNode;
}) {
  const t = useT();
  const [prete, setPrete] = useState(false);
  return (
    <main className="bienvenue">
      <div className="bienvenue-haut">
        <div className="photo">
          <picture>
            <source
              type="image/webp"
              srcSet="/bienvenue-480.webp 480w, /bienvenue-828.webp 828w"
              sizes="(min-width: 600px) 560px, 100vw"
            />
            <img
              src="/bienvenue-480.jpg"
              alt=""
              draggable={false}
              className={prete ? 'prete' : ''}
              onLoad={() => setPrete(true)}
            />
          </picture>
        </div>
        <div className="panneau">
          <Logo size={34} />
          <h1>{t('accueil.bienvenue')}</h1>
          {retour ? <div className="retour">{retour}</div> : <p>{t('accueil.explication')}</p>}
          {langues.length > 1 && (
            <Choix
              pilules
              name="langue"
              title={t('langue.titre')}
              options={langues.map((value) => ({ value, label: NOMS[value] }))}
              value={langue}
              onChange={onLangue}
            />
          )}
          <p className="aide" aria-live="polite">
            {langues.length > 1 && !isTranslated(langue) && t('langue.bientot')}
          </p>
          {message}
          <button onClick={onContinue} disabled={occupe}>
            {occupe ? t('enregistrement.traitement') : bouton} <Pastille />
          </button>
          {!retour && <p className="aide centre-texte">{t('accueil.facile')}</p>}
        </div>
      </div>
      {children}
    </main>
  );
}
