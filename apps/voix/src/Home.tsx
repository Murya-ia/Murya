import { useState } from 'react';
import { ApiError, selfRegister } from './data/api';
import { readLanguage } from './data/session';
import { LanguageProvider, useT } from './i18n/i18n';
import { MessageScreen } from './screens/MessageScreen';
import { Decor } from './ui/Decor';
import { ErrorMessage } from './ui/ErrorMessage';
import { Icon } from './ui/icons';
import { Pastille, Tuile } from './ui/Pastille';
import { useScrollToTop } from './ui/useScrollToTop';

interface HomeProps {
  /** Code du lien de groupe ouvert (`/g/<code>`), sinon null : inscription libre. */
  groupCode: string | null;
  onRegistered: (token: string) => void;
}

/**
 * Accueil d'une personne qui n'a pas encore de participation sur ce téléphone : elle commence
 * tout de suite, sans compte. (La langue de la collecte est le zarma en ce moment ; un lien de
 * groupe donne la sienne.)
 */
export function Home(props: HomeProps) {
  return (
    <LanguageProvider language={readLanguage() ?? 'fr'}>
      <Welcome {...props} />
    </LanguageProvider>
  );
}

function Welcome({ groupCode, onRegistered }: HomeProps) {
  const t = useT();
  const [group, setGroup] = useState(groupCode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const code = error instanceof ApiError ? error.code : null;
  useScrollToTop('accueil');

  async function participate() {
    setBusy(true);
    setError(null);
    try {
      onRegistered(await selfRegister(group));
    } catch (e) {
      // Lien de groupe fermé ou mal recopié : on le dit, et le bouton inscrit librement.
      if (e instanceof ApiError && ['groupe_inconnu', 'groupe_ferme'].includes(e.code)) {
        setGroup(null);
      }
      setError(e);
      setBusy(false);
    }
  }

  // Toutes les phrases ont assez de voix : un remerciement, pas une erreur.
  if (code === 'plus_de_phrases') {
    return (
      <MessageScreen mascotte="bravo" title={t('accueil.complet_titre')}>
        <p>{t('accueil.complet_texte')}</p>
      </MessageScreen>
    );
  }

  // La devise : de courtes phrases, la dernière mise en valeur.
  const devise = t('accueil.devise').split('. ');
  return (
    <main className="accueil">
      <Decor />
      <div className="panneau">
        <h1 className="devise">
          {devise.map((part, i) => (
            <span key={part} className={i === devise.length - 1 ? 'fort' : ''}>
              {i === devise.length - 1 ? part : `${part}. `}
            </span>
          ))}
        </h1>
        <p>{t('accueil.explication')}</p>
        <ErrorMessage error={error} />
        <button className="principal" onClick={() => void participate()} disabled={busy}>
          {t(busy ? 'enregistrement.traitement' : 'accueil.participer')} <Pastille icone="micro" />
        </button>
        <p className="aide centre-texte">{t('accueil.facile')}</p>

        <h2 className="surtitre">{t('accueil.comment')}</h2>
        <ol className="fil">
          <li>
            <Tuile icone="parole" /> <span>{t('accueil.etape_1')}</span>
          </li>
          <li>
            <Tuile icone="micro" orange /> <span>{t('accueil.etape_2')}</span>
          </li>
          <li>
            <Tuile icone="etincelles" /> <span>{t('accueil.etape_3')}</span>
          </li>
        </ol>
        {!group && (
          <p className="note">
            <Icon name="langue" /> <span>{t('accueil.langue')}</span>
          </p>
        )}
        <p className="note">
          <Icon name="place" /> <span>{t('accueil.deja_commence')}</span>
        </p>
      </div>
    </main>
  );
}
