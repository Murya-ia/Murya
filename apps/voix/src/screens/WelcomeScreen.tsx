// La page de bienvenue, à chaque visite, pour qui a déjà un lien : première arrivée par un lien
// personnel, ou retour après une pause. Au retour, le bouton dit « Continuer », avec le nombre de
// phrases qui restent et le rappel de l'accord (décision du 27/10/2026).

import { useState } from 'react';
import { isConsentRequired, type Api } from '../data/api';
import { consentAudio, consentText } from '../data/consent';
import { isOffline, type Session } from '../data/session';
import { LanguageProvider, useT, type UiLanguage } from '../i18n/i18n';
import { Bienvenue } from '../ui/Bienvenue';
import { ErrorMessage } from '../ui/ErrorMessage';
import { ListenButton } from '../ui/ListenButton';
import { Remaining } from '../ui/Remaining';

interface WelcomeProps {
  api: Api;
  session: Session;
  /** Langues d'interface proposées à cette voix (spec §3.1) : la sienne, puis le français. */
  options: UiLanguage[];
  /** Phrases qu'il lui reste dans sa série (0 : on n'en parle pas). */
  remaining: number;
  onContinue: (language: UiLanguage) => void;
}

export function WelcomeScreen({ initial, ...props }: WelcomeProps & { initial: UiLanguage }) {
  const [language, setLanguage] = useState(initial);
  return (
    <LanguageProvider language={language}>
      <Welcome {...props} language={language} onLanguage={setLanguage} />
    </LanguageProvider>
  );
}

function Welcome({
  api,
  session,
  options,
  remaining,
  onContinue,
  language,
  onLanguage,
}: WelcomeProps & { language: UiLanguage; onLanguage: (language: UiLanguage) => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const voice = session.voix;
  const reminder = voice?.consentement_a_jour && voice.rappel_requis;

  async function next() {
    if (reminder) {
      setBusy(true);
      try {
        await api.post('/voix/rappel', { langue_interface: language });
      } catch (e) {
        // Sans réseau, la voix peut continuer : son consentement complet est déjà enregistré, et le
        // rappel sera de nouveau proposé au prochain retour. Si l'accord vient de changer, elle
        // continue aussi : l'écran suivant lui demande la nouvelle version.
        if (!isOffline(e) && !isConsentRequired(e)) {
          setError(e);
          return setBusy(false);
        }
      }
    }
    onContinue(language);
  }

  return (
    <Bienvenue
      langues={options}
      langue={language}
      onLangue={onLanguage}
      bouton={t('commun.continuer')}
      onContinue={() => void next()}
      occupe={busy}
      retour={
        (reminder || (voice && remaining > 0)) && (
          <>
            {remaining > 0 && <Remaining count={remaining} badge />}
            {reminder && (
              <>
                <p className="aide">{consentText(session, language).rappel ?? t('rappel.texte')}</p>
                <ListenButton src={consentAudio(session, language, 'rappel')} />
              </>
            )}
          </>
        )
      }
      message={<ErrorMessage error={error} />}
    />
  );
}
