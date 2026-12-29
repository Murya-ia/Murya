// Écran de rappel du consentement, à chaque retour de la voix (décision du 27/10/2026).

import { useState } from 'react';
import { isConsentRequired, type Api } from '../data/api';
import { consentAudio, consentText } from '../data/consent';
import { isOffline, type Session } from '../data/session';
import { useLanguage, useT } from '../i18n/i18n';
import { ErrorMessage } from '../ui/ErrorMessage';
import { ListenButton } from '../ui/ListenButton';
import { Pastille } from '../ui/Pastille';
import { Remaining } from '../ui/Remaining';
import { Scene } from '../ui/Scene';

export function ReminderScreen({
  api,
  session,
  remaining,
  onDone,
}: {
  api: Api;
  session: Session;
  /** Phrases qu'il lui reste dans sa série (0 : on n'en parle pas). */
  remaining: number;
  onDone: () => void;
}) {
  const t = useT();
  const language = useLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function confirm() {
    setBusy(true);
    try {
      await api.post('/voix/rappel', { langue_interface: language });
      onDone();
    } catch (e) {
      // Sans réseau, la voix peut continuer : son consentement complet est déjà enregistré,
      // et le rappel sera de nouveau proposé au prochain retour. Si l'accord vient de changer,
      // elle continue aussi : l'écran suivant lui demande la nouvelle version.
      if (isOffline(e) || isConsentRequired(e)) onDone();
      else {
        setError(e);
        setBusy(false);
      }
    }
  }

  return (
    <main className="page centre-vertical">
      <Scene humeur="salut" />
      <h1>{t('rappel.titre')}</h1>
      {remaining > 0 && <Remaining count={remaining} badge />}
      <ListenButton src={consentAudio(session, language, 'rappel')} />
      <p className="texte-long">{consentText(session, language).rappel ?? t('rappel.texte')}</p>
      <ErrorMessage error={error} />
      <button className="principal" onClick={() => void confirm()} disabled={busy}>
        {t('rappel.continuer')} <Pastille />
      </button>
    </main>
  );
}
