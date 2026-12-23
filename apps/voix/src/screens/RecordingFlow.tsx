// Après consentement, fiche et tutoriel : choisit entre test, attente, série de phrases, phrases à
// refaire et fin, selon la réponse du serveur (ou la dernière connue, sans réseau).

import { useCallback, useEffect, useRef, useState } from 'react';
import { isConsentRequired, type Api } from '../data/api';
import type { QueueState, UploadQueue } from '../data/queue';
import { cache, isOffline, recordedCount, type Sentences, type Session } from '../data/session';
import { useT } from '../i18n/i18n';
import { useOnline } from '../ui/Banner';
import { ErrorMessage } from '../ui/ErrorMessage';
import { KeepPlace } from '../ui/KeepPlace';
import { ListenButton } from '../ui/ListenButton';
import { MessageScreen } from './MessageScreen';
import { RecordScreen } from './RecordScreen';
import { useScrollToTop } from '../ui/useScrollToTop';

/** Relances automatiques, au plus, quand un test ou une série est fini (le bouton reste là). */
const AUTO_ADVANCE_TRIES = 3;

export function RecordingFlow({
  token,
  api,
  queue,
  queueState,
  session,
  onVoiceChanged,
}: {
  token: string;
  api: Api;
  queue: UploadQueue;
  queueState: QueueState;
  session: Session;
  /** L'état de la voix a changé sur le serveur (série suivante ouverte, accord à relire). */
  onVoiceChanged: () => Promise<void>;
}) {
  const t = useT();
  const [data, setData] = useState<Sentences | null>(() => cache.sentences());
  const [error, setError] = useState<unknown>(null);
  // Fini sur ce téléphone, même si des audios attendent encore leur envoi.
  const [finishedLocally, setFinishedLocally] = useState(false);
  const step = `${data?.etape ?? 'chargement'}-${data?.serie ?? ''}`;
  useScrollToTop(`${step}-${finishedLocally}`);
  // Audios de cette voix encore en route.
  const sending = queue.sendingFor(token);

  // Une seule réponse compte : la dernière demandée (« Encore » pendant un rechargement).
  const lastRequest = useRef(0);
  const show = useCallback(
    async (request: Promise<Sentences>) => {
      const id = ++lastRequest.current;
      try {
        const fresh = await request;
        if (id !== lastRequest.current) return;
        cache.saveSentences(fresh);
        setData(fresh);
        setError(null);
        setFinishedLocally(false);
      } catch (e) {
        // Nouvelle version de l'accord : la session rechargée affiche l'écran pour l'accepter.
        if (isConsentRequired(e)) await onVoiceChanged();
        throw e;
      }
    },
    [onVoiceChanged],
  );

  const load = useCallback(async () => {
    try {
      await show(api.get<Sentences>('/voix/phrases'));
    } catch (e) {
      // Sans réseau, on garde le dernier lot connu : la voix peut continuer à enregistrer.
      if (!isOffline(e) || !cache.sentences()) setError(e);
    }
  }, [api, show]);

  useEffect(() => {
    void load();
  }, [load]);

  /** « Encore » : le serveur ouvre la série suivante et répond avec ses phrases. */
  const openNextSeries = useCallback(async () => {
    await show(api.post<Sentences>('/voix/encore'));
    await onVoiceChanged();
  }, [api, show, onVoiceChanged]);

  const finished = useCallback(() => setFinishedLocally(true), []);

  // Test ou série finis : dès que le dernier audio est parti, on demande la suite tout seul, sans
  // que la personne ait à attendre quelqu'un ou à toucher un bouton. (Voix principale : la séance
  // finie attend la vérification de l'équipe.)
  const testDone = data?.etape === 'test' && finishedLocally;
  const seriesDone = data?.etape === 'lot' && !data.seance && finishedLocally;
  const autoTries = useRef({ step: '', count: 0 });
  useEffect(() => {
    if (!(testDone || seriesDone) || sending > 0) return;
    if (autoTries.current.step !== step) autoTries.current = { step, count: 0 };
    if (autoTries.current.count >= AUTO_ADVANCE_TRIES) return;
    autoTries.current.count += 1;
    void load();
  }, [testDone, seriesDone, sending, step, load]);

  // Voix principale : audio de référence écouté pour cette séance (mémorisé dans le téléphone).
  const [, setReferenceHeard] = useState(0);

  if (!data) {
    return error ? (
      <MessageScreen
        icon="attention"
        action={{ label: t('commun.reessayer'), onClick: () => void load() }}
      >
        <ErrorMessage error={error} />
      </MessageScreen>
    ) : (
      <MessageScreen>{t('commun.chargement')}</MessageScreen>
    );
  }

  const redo = data.a_refaire ?? [];
  const settings = session.reglages;
  const principal = session.voix?.principale ?? false;
  const common = {
    token,
    api,
    queue,
    settings,
    principal,
    voiceLanguage: session.langue,
    repetition: session.voix?.repetition ?? false,
    queuePending: queueState.pending,
    onFinished: finished,
  };

  if (testDone) {
    return (
      <MessageScreen
        mascotte="bravo"
        title={t('suite.titre')}
        action={
          sending > 0 ? undefined : { label: t('commun.continuer'), onClick: () => void load() }
        }
      >
        <p>{t(sending > 0 ? 'suite.envoi' : 'suite.texte')}</p>
      </MessageScreen>
    );
  }
  // Voix principale : l'équipe écoute le test avant d'ouvrir les séances.
  if (data.etape === 'attente') {
    return <WaitingScreen onRefresh={() => void load()} />;
  }
  if (data.etape === 'sans_modele') {
    return (
      <MessageScreen
        mascotte="salut"
        title={t('repetition.sans_modele_titre')}
        action={{ label: t('attente.verifier'), onClick: () => void load() }}
      >
        <p>{t('repetition.sans_modele')}</p>
      </MessageScreen>
    );
  }
  // Voix principale : séance finie, l'équipe vérifie avant d'ouvrir la suivante.
  const sessionNumber = data.seance?.numero;
  if (
    data.etape === 'verification' ||
    (finishedLocally && data.etape === 'lot' && sessionNumber !== undefined)
  ) {
    return (
      <MessageScreen
        mascotte="bravo"
        title={t('verification.titre', { n: sessionNumber ?? '' })}
        action={{ label: t('attente.verifier'), onClick: () => void load() }}
      >
        <p>{t('verification.texte')}</p>
        {sending > 0 && <p className="message alerte">{t('fin.envois_restants')}</p>}
      </MessageScreen>
    );
  }
  if (
    data.etape === 'lot' &&
    sessionNumber !== undefined &&
    data.seance?.reference_url &&
    !referenceHeard(sessionNumber)
  ) {
    return (
      <MessageScreen
        icon="ecouter"
        title={t('seance.titre', { n: sessionNumber })}
        action={{
          label: t('seance.commencer'),
          onClick: () => {
            markReferenceHeard(sessionNumber);
            setReferenceHeard((n) => n + 1);
          },
        }}
      >
        <p className="texte-long">{t('seance.reference')}</p>
        <ListenButton src={data.seance.reference_url} />
      </MessageScreen>
    );
  }
  if (data.etape === 'fin' || (finishedLocally && data.etape === 'lot')) {
    if (redo.length > 0 && !finishedLocally) {
      return <RecordScreen key="refaire" mode="refaire" sentences={redo} {...common} />;
    }
    return (
      <EndScreen
        total={recordedCount(data, queue.recordedSentenceIds(token))}
        next={principal ? undefined : data.encore}
        sending={sending > 0}
        token={token}
        onMore={openNextSeries}
      />
    );
  }
  if (data.etape === 'test') {
    return (
      <>
        {session.voix?.statut === 'test_a_refaire' && (
          <TestFeedback message={session.voix.message_test} />
        )}
        <RecordScreen key="test" mode="test" sentences={data.phrases} {...common} />
      </>
    );
  }
  // Série : les phrases à refaire d'abord, puis celles de la série (sans doublon).
  const redoIds = new Set(redo.map((s) => s.id));
  const sentences = [...redo, ...data.phrases.filter((p) => !redoIds.has(p.id))];
  return <RecordScreen key={`lot-${step}`} mode="lot" sentences={sentences} {...common} />;
}

/**
 * Série finie : on remercie, et la personne choisit. S'arrêter là, continuer (« Encore 20
 * phrases »), ou garder sa place pour plus tard.
 */
function EndScreen({
  total,
  next,
  sending,
  token,
  onMore,
}: {
  total: number;
  /** Taille de la série suivante ; 0 : plus rien à enregistrer ; absente : on n'en parle pas. */
  next: number | undefined;
  sending: boolean;
  token: string;
  onMore: () => Promise<void>;
}) {
  const t = useT();
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function more() {
    setBusy(true);
    setError(null);
    try {
      await onMore();
    } catch (e) {
      setError(e);
    }
    setBusy(false);
  }

  return (
    <MessageScreen
      mascotte="bravo"
      title={t('fin.titre')}
      action={
        next
          ? {
              label: busy
                ? t('enregistrement.traitement')
                : t(next === 1 ? 'fin.encore_une' : 'fin.encore', { n: next }),
              onClick: () => void more(),
              disabled: busy || sending,
            }
          : undefined
      }
      footer={
        <>
          <ErrorMessage error={error} />
          <h2>{t('place.titre')}</h2>
          <KeepPlace token={token} />
        </>
      }
    >
      {total > 1 && <p>{t('fin.texte', { n: total })}</p>}
      {next === 0 && !sending && <p>{t('fin.plus_de_phrases')}</p>}
      {next !== undefined && next > 0 && !sending && <p>{t('fin.choix')}</p>}
      {sending && (
        <p className="message alerte">{t(online ? 'fin.envoi_en_cours' : 'fin.envois_restants')}</p>
      )}
    </MessageScreen>
  );
}

const referenceKey = (session: number) => `murya-reference-seance-${session}`;

function referenceHeard(session: number): boolean {
  try {
    return localStorage.getItem(referenceKey(session)) === '1';
  } catch {
    return false;
  }
}

function markReferenceHeard(session: number): void {
  try {
    localStorage.setItem(referenceKey(session), '1');
  } catch {
    // Stockage indisponible : l'écran de référence reviendra à la prochaine ouverture.
  }
}

function WaitingScreen({ onRefresh }: { onRefresh: () => void }) {
  const t = useT();
  return (
    <MessageScreen
      mascotte="bravo"
      title={t('attente.titre')}
      action={{ label: t('attente.verifier'), onClick: onRefresh }}
    >
      <p>{t('attente.texte')}</p>
    </MessageScreen>
  );
}

function TestFeedback({ message }: { message: string | null }) {
  const t = useT();
  return (
    <div className="message alerte">
      <p>
        <strong>{t('attente.refaire')}</strong>
      </p>
      {message && (
        <p>
          {t('attente.message')} {message}
        </p>
      )}
    </div>
  );
}
