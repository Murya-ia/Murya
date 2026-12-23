import { useState } from 'react';
import { Logo } from '@murya/commun/logo';
import { ApiError, selfRegister } from './data/api';
import { readLanguage } from './data/session';
import { LanguageProvider, useT } from './i18n/i18n';
import { ErrorMessage } from './ui/ErrorMessage';
import { Mascotte } from './ui/Mascotte';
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
      <main className="page centre-vertical">
        <Logo size={56} />
        <Mascotte humeur="bravo" taille={120} />
        <h1>{t('accueil.complet_titre')}</h1>
        <p>{t('accueil.complet_texte')}</p>
      </main>
    );
  }

  return (
    <main className="page centre-vertical">
      <Logo size={56} />
      <Mascotte humeur="salut" taille={120} />
      <p className="devise">{t('accueil.devise').replace(/\. /g, '.\n')}</p>
      <p>{t('accueil.explication')}</p>
      <ErrorMessage error={error} />
      <button onClick={() => void participate()} disabled={busy}>
        {t(busy ? 'enregistrement.traitement' : 'accueil.participer')}
      </button>
      <p className="gris">{t('accueil.facile')}</p>
      {!group && <p className="gris">{t('accueil.langue')}</p>}
      <p className="gris">{t('accueil.deja_commence')}</p>
    </main>
  );
}
