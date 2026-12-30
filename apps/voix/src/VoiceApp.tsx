// Parcours complet d'une voix (spec §3) : page de bienvenue (à chaque visite) → consentement →
// fiche → tutoriel → enregistrement. Chaque étape est décidée par la réponse du serveur ;
// sans réseau, l'app reprend la dernière réponse connue.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createApi, isLinkRefused } from './data/api';
import {
  cache,
  forgetToken,
  isOffline,
  readLanguage,
  remainingCount,
  saveLanguage,
  type Sentences,
  type Session,
} from './data/session';
import { useUploadQueue } from './data/useUploadQueue';
import { LanguageProvider, translate, uiLanguagesFor, type UiLanguage } from './i18n/i18n';
import { ConsentScreen } from './screens/ConsentScreen';
import { MessageScreen } from './screens/MessageScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { RecordingFlow } from './screens/RecordingFlow';
import { TutorialScreen } from './screens/TutorialScreen';
import { WelcomeScreen } from './screens/WelcomeScreen';
import { Banner } from './ui/Banner';
import { ErrorMessage } from './ui/ErrorMessage';
import { useScrollToTop } from './ui/useScrollToTop';

/** Page restée ouverte sans être regardée aussi longtemps : c'est une nouvelle visite. */
const NEW_VISIT_MS = 30 * 60_000;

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
  // La page de bienvenue ouvre chaque visite, sauf si la personne en vient à l'instant.
  const [welcome, setWelcome] = useState(!justChosen);
  // Déjà entrée une fois : son écran reste en place derrière la page de bienvenue.
  const [entered, setEntered] = useState(Boolean(justChosen));

  const welcoming = useRef(welcome);
  welcoming.current = welcome;

  const load = useCallback(async () => {
    try {
      const fresh = await api.get<Session>('/voix/session');
      const first = !cache.session();
      cache.saveSession(fresh);
      if (first) setSession(fresh);
      // Ses phrases aussi, avant de quitter l'écran en cours : le bon nombre sur la page de
      // bienvenue, et pas d'écran « Chargement… » qui clignote entre les deux. En cas d'échec,
      // l'écran suivant s'en charge.
      if (readyToRecord(fresh) && (welcoming.current || !cache.sentences())) {
        await api.get<Sentences>('/voix/phrases').then(cache.saveSentences, () => {});
      }
      setSession(first ? { ...fresh } : fresh);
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

  // De retour sur une page restée ouverte (l'onglet n'a pas été fermé) : la page de bienvenue aussi.
  useEffect(() => {
    let hiddenAt = Infinity;
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') hiddenAt = Date.now();
      else if (Date.now() - hiddenAt > NEW_VISIT_MS) {
        setWelcome(true);
        void load();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [load]);

  // Nouvelle version de l'accord publiée pendant que la personne enregistre : le serveur refuse
  // ses audios (ils restent dans le téléphone). On lui montre l'accord tout de suite, sans
  // attendre qu'elle rouvre l'app.
  const consentOutdated = queue.pausedFor(token) === 'consentement_requis';
  useEffect(() => {
    if (consentOutdated) void load();
  }, [consentOutdated, load]);

  // Langues d'interface proposées à cette voix (sa langue si elle est traduite, et le
  // français). Un choix fait pour une autre voix sur ce téléphone ne compte pas.
  const options = session ? uiLanguagesFor(session.langue) : null;
  // Avant la première réponse du serveur (chargement, erreur) : en français.
  const language: UiLanguage = chosen && options?.includes(chosen) ? chosen : 'fr';
  const showWelcome = welcome && session?.consentement != null && !isLinkRefused(error);

  useScrollToTop(showWelcome ? 'bienvenue' : currentStep(session, error));

  return (
    <LanguageProvider language={language}>
      <Banner queue={queueState} />
      {showWelcome && (
        <WelcomeScreen
          api={api}
          session={session}
          options={options!}
          initial={language}
          remaining={remainingCount(cache.sentences(), queue.recordedSentenceIds(token))}
          onContinue={(l) => {
            saveLanguage(l);
            setChosen(l);
            setWelcome(false);
            setEntered(true);
          }}
        />
      )}
      {(!showWelcome || entered) && (
        <div className="fondu" hidden={showWelcome}>
          {renderStep()}
        </div>
      )}
    </LanguageProvider>
  );

  function renderStep() {
    const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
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
    if (!voice || !voice.consentement_a_jour) {
      return (
        <ConsentScreen
          api={api}
          session={session}
          onDone={() => {
            // Les audios que le serveur refusait en attendant ce nouvel accord repartent.
            queue.retryNow();
            return load();
          }}
        />
      );
    }
    if (!voice.fiche_remplie) return <ProfileScreen api={api} onDone={load} />;
    if (!voice.tutoriel_vu) return <TutorialScreen api={api} onDone={load} />;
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

/** Accord, fiche et conseils sont faits : l'écran suivant est celui des phrases. */
function readyToRecord({ voix }: Session): boolean {
  return Boolean(voix?.consentement_a_jour && voix.fiche_remplie && voix.tutoriel_vu);
}

/** Repart de l'accueil. Page rechargée : la file d'envoi de l'ancien lien s'arrête avec elle. */
function startOver(): void {
  forgetToken();
  location.replace('/');
}

/** Nom de l'écran affiché (même logique que `renderStep`), pour remonter en haut à chaque
 * changement d'écran. */
function currentStep(session: Session | null, error: unknown): string {
  if (isLinkRefused(error)) return 'lien-refuse';
  if (!session) return error ? 'erreur' : 'chargement';
  const voice = session.voix;
  if (!session.consentement) return 'indisponible';
  if (!voice || !voice.consentement_a_jour) return 'consentement';
  if (!voice.fiche_remplie) return 'fiche';
  if (!voice.tutoriel_vu) return 'tutoriel';
  return 'enregistrement';
}
