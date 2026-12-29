// Parcours complet d'une voix (spec §3) : langue → consentement (ou rappel) → fiche →
// tutoriel → enregistrement. Chaque étape est décidée par la réponse du serveur ;
// sans réseau, l'app reprend la dernière réponse connue.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createApi, isLinkRefused } from './data/api';
import {
  cache,
  forgetToken,
  isOffline,
  readLanguage,
  remainingCount,
  saveLanguage,
  type Session,
} from './data/session';
import { useUploadQueue } from './data/useUploadQueue';
import { LanguageProvider, translate, uiLanguagesFor, type UiLanguage } from './i18n/i18n';
import { ConsentScreen } from './screens/ConsentScreen';
import { LanguageScreen } from './screens/LanguageScreen';
import { MessageScreen } from './screens/MessageScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { RecordingFlow } from './screens/RecordingFlow';
import { ReminderScreen } from './screens/ReminderScreen';
import { TutorialScreen } from './screens/TutorialScreen';
import { Banner } from './ui/Banner';
import { ErrorMessage } from './ui/ErrorMessage';
import { useScrollToTop } from './ui/useScrollToTop';

export function VoiceApp({
  token,
  language: justChosen,
}: {
  token: string;
  /** Langue choisie à l'instant sur l'accueil : on ne la redemande pas. */
  language: UiLanguage | null;
}) {
  const [chosen, setChosen] = useState(() => justChosen ?? readLanguage());
  const api = useMemo(() => createApi(token), [token]);
  const [session, setSession] = useState<Session | null>(() => cache.session());
  const [error, setError] = useState<unknown>(null);
  // Le rappel du consentement est montré une fois par ouverture de l'app.
  const [reminderSeen, setReminderSeen] = useState(false);

  const load = useCallback(async () => {
    try {
      const fresh = await api.get<Session>('/voix/session');
      cache.saveSession(fresh);
      setSession(fresh);
      setError(null);
    } catch (e) {
      // Sans réseau, on garde la dernière session connue (si elle existe).
      if (!isOffline(e) || !cache.session()) setError(e);
    }
  }, [api]);

  // Le statut de la voix change quand le serveur confirme un envoi (ex. série terminée).
  const { queue, state: queueState } = useUploadQueue(
    useCallback(
      (status: string) => {
        if (session?.voix && status !== session.voix.statut) void load();
      },
      [session, load],
    ),
  );

  useEffect(() => {
    void load();
  }, [load]);

  // Nouvelle version de l'accord publiée pendant que la personne enregistre : le serveur refuse
  // ses audios (ils restent dans le téléphone). On lui montre l'accord tout de suite, sans
  // attendre qu'elle rouvre l'app.
  const consentOutdated = queue.pausedFor(token) === 'consentement_requis';
  useEffect(() => {
    if (consentOutdated) void load();
  }, [consentOutdated, load]);

  // Langues d'interface proposées à cette voix (sa langue si elle est traduite, et le
  // français). Un choix fait pour une autre voix sur ce téléphone ne compte pas ; une seule
  // langue possible : pas de question.
  const options = session ? uiLanguagesFor(session.langue) : null;
  const language: UiLanguage | null = !options
    ? null
    : chosen && options.includes(chosen)
      ? chosen
      : options.length === 1
        ? options[0]!
        : null;

  useScrollToTop(currentStep(language, session, error, reminderSeen));

  if (options && !language) {
    return (
      <LanguageScreen
        options={options}
        onChoose={(l) => {
          saveLanguage(l);
          setChosen(l);
        }}
      />
    );
  }

  // Avant la première réponse du serveur (chargement, erreur) : en français.
  return (
    <LanguageProvider language={language ?? 'fr'}>
      <Banner queue={queueState} />
      {renderStep()}
    </LanguageProvider>
  );

  function renderStep() {
    const t = (key: Parameters<typeof translate>[1]) => translate(language ?? 'fr', key);
    // Lien refusé (expiré, retiré) : les dernières réponses connues ne servent plus à rien, les
    // audios ne partiraient pas. La personne peut repartir de l'accueil.
    if (isLinkRefused(error)) {
      return (
        <MessageScreen
          icon="attention"
          action={{ label: t('erreur.sans_ce_lien'), onClick: startOver }}
        >
          <ErrorMessage error={error} />
        </MessageScreen>
      );
    }
    if (error && !session) {
      return (
        <MessageScreen
          icon="attention"
          action={{ label: t('commun.reessayer'), onClick: () => void load() }}
        >
          <ErrorMessage error={error} />
        </MessageScreen>
      );
    }
    if (!session) return <MessageScreen>{t('commun.chargement')}</MessageScreen>;
    if (!session.consentement) {
      return (
        <MessageScreen icon="attention">{t('erreur.consentement_indisponible')}</MessageScreen>
      );
    }
    const voice = session.voix;
    const reload = () => void load();
    if (!voice || !voice.consentement_a_jour) {
      return (
        <ConsentScreen
          api={api}
          session={session}
          onDone={() => {
            // Les audios que le serveur refusait en attendant ce nouvel accord repartent.
            queue.retryNow();
            reload();
          }}
        />
      );
    }
    if (voice.rappel_requis && !reminderSeen) {
      return (
        <ReminderScreen
          api={api}
          session={session}
          remaining={remainingCount(cache.sentences(), queue.recordedSentenceIds(token))}
          onDone={() => setReminderSeen(true)}
        />
      );
    }
    if (!voice.fiche_remplie) return <ProfileScreen api={api} onDone={reload} />;
    if (!voice.tutoriel_vu) return <TutorialScreen api={api} onDone={reload} />;
    return (
      <RecordingFlow
        token={token}
        api={api}
        queue={queue}
        queueState={queueState}
        session={session}
        onVoiceChanged={load}
      />
    );
  }
}

/** Repart de l'accueil. Page rechargée : la file d'envoi de l'ancien lien s'arrête avec elle. */
function startOver(): void {
  forgetToken();
  location.replace('/');
}

/** Nom de l'écran affiché (même logique que `renderStep`), pour remonter en haut à chaque
 * changement d'écran. */
function currentStep(
  language: UiLanguage | null,
  session: Session | null,
  error: unknown,
  reminderSeen: boolean,
): string {
  if (isLinkRefused(error)) return 'lien-refuse';
  if (!session) return error ? 'erreur' : 'chargement';
  if (!language) return 'langue';
  const voice = session.voix;
  if (!session.consentement) return 'indisponible';
  if (!voice || !voice.consentement_a_jour) return 'consentement';
  if (voice.rappel_requis && !reminderSeen) return 'rappel';
  if (!voice.fiche_remplie) return 'fiche';
  if (!voice.tutoriel_vu) return 'tutoriel';
  return 'enregistrement';
}
