// Après consentement, fiche et tutoriel : choisit entre série de phrases, phrases à refaire,
// vérification (voix principale) et fin, selon la réponse du serveur (ou la dernière connue, sans
// réseau). Pas de phrases d'essai : une nouvelle personne enregistre tout de suite.

import { useCallback, useEffect, useRef, useState } from 'react';
import { isConsentRequired, type Api } from '../data/api';
import type { QueueState, UploadQueue } from '../data/queue';
import {
  cache,
  invitePath,
  isOffline,
  recordedCount,
  type Group,
  type Sentences,
  type Session,
} from '../data/session';
import { useT } from '../i18n/i18n';
import { useOnline } from '../ui/Banner';
import { Classement } from '../ui/Classement';
import { Confettis } from '../ui/Confettis';
import { CountUp } from '../ui/CountUp';
import { ErrorMessage } from '../ui/ErrorMessage';
import { GroupProgress } from '../ui/GroupProgress';
import { InviteSomeone } from '../ui/InviteSomeone';
import { KeepPlaceToggle } from '../ui/KeepPlace';
import { ListenButton } from '../ui/ListenButton';
import { Collection } from '../ui/Objets';
import { MessageScreen } from './MessageScreen';
import { RecordScreen } from './RecordScreen';
import { useScrollToTop } from '../ui/useScrollToTop';

/** Relances automatiques, au plus, quand une série est finie (le bouton reste là). */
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

  // Série finie : dès que le dernier audio est parti, on demande la suite tout seul, sans que la
  // personne ait à toucher un bouton. (Voix principale : la séance finie attend la vérification
  // de l'équipe.)
  const seriesDone = data?.etape === 'lot' && !data.seance && finishedLocally;
  const autoTries = useRef({ step: '', count: 0 });
  useEffect(() => {
    if (!seriesDone || sending > 0) return;
    if (autoTries.current.step !== step) autoTries.current = { step, count: 0 };
    if (autoTries.current.count >= AUTO_ADVANCE_TRIES) return;
    autoTries.current.count += 1;
    void load();
  }, [seriesDone, sending, step, load]);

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

  if (data.etape === 'sans_modele') {
    return (
      <MessageScreen
        mascotte="salut"
        title={t('repetition.sans_modele_titre')}
        action={{ label: t('commun.verifier'), onClick: () => void load() }}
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
        action={{ label: t('commun.verifier'), onClick: () => void load() }}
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
        api={api}
        total={recordedCount(data, queue.recordedSentenceIds(token))}
        next={principal ? undefined : data.encore}
        group={data.groupe}
        invite={invitePath(data.groupe, session.langue)}
        sending={sending > 0}
        token={token}
        onMore={openNextSeries}
      />
    );
  }
  // Série : les phrases à refaire d'abord, puis celles de la série (sans doublon).
  const redoIds = new Set(redo.map((s) => s.id));
  const sentences = [...redo, ...data.phrases.filter((p) => !redoIds.has(p.id))];
  return <RecordScreen key={`lot-${step}`} mode="lot" sentences={sentences} {...common} />;
}

/**
 * Série finie : on remercie, et la personne choisit. S'arrêter là, continuer (« Encore 20
 * phrases »), voir sa place, inviter un proche, ou garder la sienne pour plus tard.
 */
function EndScreen({
  api,
  total,
  next,
  group,
  invite,
  sending,
  token,
  onMore,
}: {
  api: Api;
  total: number;
  /** Taille de la série suivante ; 0 : plus rien à enregistrer ; absente : on n'en parle pas. */
  next: number | undefined;
  group: Group | null | undefined;
  /** Adresse à partager à un proche ; null : aucune. */
  invite: string | null;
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

  // Le nombre en très grand, au milieu de sa phrase.
  const [before, after] = t('fin.texte', { n: '|' }).split('|');
  return (
    <MessageScreen
      mascotte="bravo"
      decor={<Confettis />}
      title={t('fin.titre')}
      action={
        next
          ? {
              label: busy
                ? t('enregistrement.traitement')
                : t(next === 1 ? 'fin.encore_une' : 'fin.encore', { n: next }),
              onClick: () => void more(),
              disabled: busy || sending,
              icon: 'micro',
            }
          : undefined
      }
      footer={
        <>
          <ErrorMessage error={error} />
          {/* La voix principale (`next` absent) a ses séances : elle n'est pas dans le classement. */}
          {next !== undefined && total > 0 && (
            <Classement api={api} refresh={`${total}-${sending}`} />
          )}
          {group && <GroupProgress group={group} />}
          {total > 0 && <Collection total={total} />}
          {invite && <InviteSomeone path={invite} />}
          <KeepPlaceToggle token={token} />
        </>
      }
    >
      {total > 1 && (
        <p className="total">
          {before}
          <strong>
            <CountUp value={total} />
          </strong>
          {after}
        </p>
      )}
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
