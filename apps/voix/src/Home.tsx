import { useState } from 'react';
import { ApiError, selfRegister } from './data/api';
import { PUBLIC_LANGUAGE, readLanguage, saveLanguage } from './data/session';
import { LanguageProvider, uiLanguagesFor, useT, type UiLanguage } from './i18n/i18n';
import { MessageScreen } from './screens/MessageScreen';
import { Bienvenue } from './ui/Bienvenue';
import { ErrorMessage } from './ui/ErrorMessage';
import { Icon } from './ui/icons';
import { Tuile } from './ui/Pastille';
import { useScrollToTop } from './ui/useScrollToTop';

interface HomeProps {
  /** Code du lien de groupe ouvert (`/g/<code>`), sinon null : inscription libre. */
  groupCode: string | null;
  /** Rend la main quand la suite est prête à s'afficher. */
  onRegistered: (token: string, language: UiLanguage) => Promise<void>;
}

/**
 * Accueil d'une personne qui n'a pas encore de participation sur ce téléphone : elle choisit la
 * langue des textes et commence tout de suite, sans compte. (La langue de la collecte est le zarma
 * en ce moment ; un lien de groupe donne la sienne. Si les textes n'existent pas dans la langue
 * choisie pour cette voix-là, elle aura le français : voir VoiceApp.)
 */
export function Home(props: HomeProps) {
  const [language, setLanguage] = useState<UiLanguage>(() => readLanguage() ?? 'fr');
  return (
    <LanguageProvider language={language}>
      <Welcome {...props} language={language} onLanguage={setLanguage} />
    </LanguageProvider>
  );
}

function Welcome({
  groupCode,
  onRegistered,
  language,
  onLanguage,
}: HomeProps & { language: UiLanguage; onLanguage: (language: UiLanguage) => void }) {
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
      const token = await selfRegister(group);
      saveLanguage(language);
      await onRegistered(token, language);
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

  return (
    <Bienvenue
      langues={uiLanguagesFor(PUBLIC_LANGUAGE)}
      langue={language}
      onLangue={onLanguage}
      bouton={t('accueil.participer')}
      onContinue={() => void participate()}
      occupe={busy}
      message={<ErrorMessage error={error} />}
    >
      <section className="suite">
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
        <p className="devise">{t('accueil.devise')}</p>
      </section>
    </Bienvenue>
  );
}
