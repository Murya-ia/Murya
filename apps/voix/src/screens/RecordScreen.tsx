// Écran d'enregistrement (spec §3.6), utilisé pour une série et pour les phrases à refaire.
//   - en haut, toujours visible : combien de phrases il reste ;
//   - la gazelle tient la phrase, en très gros ; un gros bouton Enregistrer / Stop, et la voix qui
//     se voit de chaque côté ;
//   - arrêt automatique à 20 s (plus tard pour « Parler librement ») ;
//   - après Stop : Réécouter, Recommencer, Valider ; vérifications instantanées (§6.1) ;
//   - Valider range l'audio dans le téléphone et passe tout de suite à la phrase suivante :
//     l'envoi se fait en arrière-plan (file d'envoi), pendant que la gazelle encourage ;
//   - pause conseillée toutes les 50 phrases.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  amplify,
  analyzeSamples,
  clientProblems,
  DEFAULT_CLIENT_CHECKS,
  encodeWav,
  newUuid,
  speechGain,
  trimBlanks,
  type AudioMetrics,
  type ClientProblem,
} from '@murya/commun';
import {
  isDeadSilence,
  MicrophoneError,
  Recorder,
  type MicrophoneProblem,
} from '../audio/recorder';
import { resample } from '../audio/resample';
import { useReplay } from '../audio/useReplay';
import type { Api } from '../data/api';
import type { UploadQueue } from '../data/queue';
import { cache, isOffline, type Sentence, type Session } from '../data/session';
import { useT, type TextKey } from '../i18n/i18n';
import { inLanguage } from '../i18n/langues';
import { hostApp, iphoneBrowser, isChrome, phoneKind } from '../phone';
import { Confettis } from '../ui/Confettis';
import { Icon } from '../ui/icons';
import { KeepPlaceToggle } from '../ui/KeepPlace';
import { LevelMeter, type ShowLevel } from '../ui/LevelMeter';
import { Mascotte, type HumeurMascotte } from '../ui/Mascotte';
import { ModelButton } from '../ui/ModelButton';
import { OpenElsewhere } from '../ui/OpenElsewhere';
import { Pastille } from '../ui/Pastille';
import { useGlideToTop } from '../ui/useScrollToTop';
import { vibrate } from '../ui/press';
import { QuestionImage } from '../ui/QuestionImage';
import { Remaining } from '../ui/Remaining';
import { Scene } from '../ui/Scene';

/** Fréquence des voix variées (spec §4.1). La voix principale garde celle du téléphone (§4.2). */
const VARIED_RATE = 16_000;
/** Après ce nombre d'essais refusés sur une phrase, on propose « Valider quand même ». */
const ATTEMPTS_BEFORE_OVERRIDE = 2;
/** Le micro ne s'ouvre pas : après ce délai, on rappelle que le téléphone pose une question. */
const PERMISSION_HINT_MS = 3000;
/** Le mot d'encouragement après « Valider » : il passe, sans jamais faire attendre. */
const CHEER_MS = 1900;
const CHEERS = 5;

type Phase = 'pret' | 'ouverture' | 'enregistrement' | 'traitement' | 'resultat' | 'pause';
export type RecordMode = 'lot' | 'refaire';

interface Take {
  /** Le fichier envoyé : le son brut du micro, sans les blancs trop longs. */
  wav: Uint8Array<ArrayBuffer>;
  /** Le même, amplifié, pour « Réécouter » : tel quel, on ne l'entendrait presque pas. */
  url: string;
  metrics: AudioMetrics;
  /** Blanc retiré avant et après la voix. */
  cutMs: number;
  problems: ClientProblem[];
  /** Réglages du micro pour cette prise (il peut être libéré avant « Valider »). */
  mic: Record<string, unknown>;
}

export function RecordScreen({
  token,
  api,
  queue,
  mode,
  sentences,
  settings,
  principal,
  voiceLanguage,
  repetition = false,
  queuePending,
  onFinished,
}: {
  token: string;
  api: Api;
  queue: UploadQueue;
  mode: RecordMode;
  sentences: Sentence[];
  settings: Session['reglages'];
  principal: boolean;
  /** Langue des phrases (ex. « kby ») : pour la bonne prononciation des lecteurs d'écran. */
  voiceLanguage: string;
  /** Mode « écouter puis répéter » : un bouton fait entendre la phrase avant de la dire. */
  repetition?: boolean;
  /** Nombre d'audios en attente : recalcule les phrases faites quand la file se recharge. */
  queuePending: number;
  onFinished: () => void;
}) {
  const t = useT();
  const pauseEvery = settings.pause_toutes ?? 50;
  const thresholds = settings.verifications ?? DEFAULT_CLIENT_CHECKS;

  // Phrases faites ou sautées sur cet écran depuis son ouverture.
  const [localDone, setLocalDone] = useState<Set<number>>(() => new Set());
  // Phrases déjà faites : selon le serveur (la réponse peut arriver après l'affichage, quand
  // l'app s'ouvre d'abord avec la dernière réponse connue), en attente d'envoi, ou faites ici.
  const done = useMemo(() => {
    const recorded = queue.recordedSentenceIds(token);
    const ids = sentences
      .filter((s) => s.enregistree || s.sautee || recorded.has(s.id))
      .map((s) => s.id);
    return new Set([...ids, ...localDone]);
    // queuePending : la file d'envoi se recharge depuis le téléphone après le premier affichage.
  }, [sentences, localDone, queue, token, queuePending]);
  const current = useMemo(() => sentences.find((s) => !done.has(s.id)), [sentences, done]);
  useGlideToTop(current?.id);
  const maxSeconds = current?.duree_max_s ?? settings.duree_max_s ?? 20;

  const [phase, setPhase] = useState<Phase>('pret');
  const [take, setTake] = useState<Take | null>(null);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [micProblem, setMicProblem] = useState<MicrophoneProblem | null>(null);
  const [skipError, setSkipError] = useState<string | null>(null);
  const [hint, setHint] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [validatedHere, setValidatedHere] = useState(0);
  // Prise coupée par un appel, l'écran éteint ou une autre application.
  const [interrupted, setInterrupted] = useState(false);
  const [cheer, setCheer] = useState<string | null>(null);

  const meter = useRef<ShowLevel>(null);
  const gazelle = useRef<HTMLDivElement>(null);
  const recorder = useRef<Recorder | null>(null);
  const saving = useRef(false);
  const recording = useRef(false);
  const startedAt = useRef(0);
  const replay = useReplay(take?.url, releaseMicrophone);

  // Tout est fait : on prévient l'écran parent, avant d'afficher quoi que ce soit (pas d'écran vide).
  useLayoutEffect(() => {
    if (!current && phase !== 'pause') onFinished();
  }, [current, phase, onFinished]);

  // Libère le micro en quittant l'écran ; garde l'écran allumé pendant la séance.
  useEffect(() => {
    let wakeLock: { release(): Promise<void> } | undefined;
    const keepAwake = () =>
      void (
        navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<typeof wakeLock> } }
      ).wakeLock
        ?.request('screen')
        .then((lock) => (wakeLock = lock))
        .catch(() => {});
    // Appel, écran éteint, autre application : le téléphone coupe le micro sans prévenir, et ne
    // le rend pas toujours. On le libère, et on le rouvrira au prochain enregistrement.
    const onVisibility = () => {
      if (document.visibilityState === 'visible') return keepAwake();
      if (recording.current) {
        recording.current = false;
        setInterrupted(true);
        setPhase('pret');
      }
      releaseMicrophone();
    };
    keepAwake();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      releaseMicrophone();
      void wakeLock?.release();
    };
  }, []);

  useEffect(() => {
    if (phase !== 'enregistrement') return;
    const timer = setInterval(
      () => setElapsed(Math.floor((performance.now() - startedAt.current) / 1000)),
      100,
    );
    return () => clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    if (!cheer) return;
    const timer = setTimeout(() => setCheer(null), CHEER_MS);
    return () => clearTimeout(timer);
  }, [cheer]);

  useEffect(() => {
    if (phase !== 'ouverture') return;
    const timer = setTimeout(() => setHint(true), PERMISSION_HINT_MS);
    return () => {
      clearTimeout(timer);
      setHint(false);
    };
  }, [phase]);

  useEffect(
    () => () => {
      if (take) URL.revokeObjectURL(take.url);
    },
    [take],
  );

  async function start() {
    setMicProblem(null);
    setSkipError(null);
    setInterrupted(false);
    setTake(null);
    setCheer(null);
    try {
      if (!recorder.current?.usable) {
        releaseMicrophone();
        setPhase('ouverture');
        recorder.current = await Recorder.open((rms) => meter.current?.(rms));
      }
      startedAt.current = performance.now();
      setElapsed(0);
      recording.current = true;
      recorder.current.start(maxSeconds, () => void stop());
      setPhase('enregistrement');
    } catch (error) {
      setMicProblem(error instanceof MicrophoneError ? error.problem : 'autre');
      setPhase('pret');
    }
  }

  async function stop() {
    const rec = recorder.current;
    // Évite un double arrêt (bouton Stop pile au moment de l'arrêt automatique).
    if (!rec || !recording.current) return;
    recording.current = false;
    setPhase('traitement');
    try {
      await prepare(rec);
    } catch {
      // Mémoire pleine, moteur audio en panne : on ne reste jamais bloqué sur « Un instant… ».
      releaseMicrophone();
      setMicProblem('autre');
      setPhase('pret');
    }
  }

  /** Du son brut à la prise à réécouter et valider. */
  async function prepare(rec: Recorder) {
    const raw = await rec.stop();
    if (isDeadSilence(raw)) {
      // Le micro n'a rien donné : ce n'est pas la voix de la personne. On le rouvrira.
      releaseMicrophone();
      setMicProblem('muet');
      setPhase('pret');
      return;
    }
    const rate = principal ? rec.sampleRate : VARIED_RATE;
    const whole = await resample(raw, rec.sampleRate, rate);
    const samples = trimBlanks(whole, rate);
    const metrics = analyzeSamples(samples, rate);
    const problems = clientProblems(metrics, thresholds);
    const wav = encodeWav(samples, rate);
    if (problems.length > 0) setFailedAttempts((n) => n + 1);
    setTake({
      wav,
      url: URL.createObjectURL(
        new Blob([encodeWav(amplify(samples, speechGain(metrics.speechRmsDbfs)), rate)], {
          type: 'audio/wav',
        }),
      ),
      metrics,
      cutMs: ((whole.length - samples.length) / rate) * 1000,
      problems,
      mic: rec.micSettings,
    });
    setPhase('resultat');
  }

  /** Le micro se rouvre tout seul au prochain enregistrement. */
  function releaseMicrophone() {
    recorder.current?.close();
    recorder.current = null;
  }

  async function validate(override = false) {
    // Deux touchers rapides sur un téléphone lent : une seule prise.
    if (!take || !current || saving.current) return;
    saving.current = true;
    const m = take.metrics;
    await queue.add({
      id: newUuid(),
      token,
      sentenceId: current.id,
      wav: new Blob([take.wav], { type: 'audio/wav' }),
      metrics: {
        duree_ms: Math.round(m.durationMs),
        voix_dbfs: round(m.speechRmsDbfs),
        bruit_dbfs: round(m.noiseDbfs),
        saturation: m.clippedRatio,
        silence_avant_ms: Math.round(m.leadingSilenceMs),
        silence_apres_ms: Math.round(m.trailingSilenceMs),
        blanc_retire_ms: Math.round(take.cutMs),
        problemes: take.problems,
        valide_quand_meme: override,
      },
      mic: take.mic,
      createdAt: Date.now(),
    });
    saving.current = false;
    vibrate(18);
    setCheer(cheerFor(done.size + 1));
    next(current.id, validatedHere + 1);
  }

  /** Le mot de la gazelle : les moments importants d'abord, sinon chacun son tour. */
  function cheerFor(doneCount: number): string {
    const total = sentences.length;
    if (total >= 6 && doneCount === Math.ceil(total / 2)) return t('encouragement.moitie');
    if (total >= 8 && total - doneCount === 3) return t('encouragement.presque', { n: 3 });
    return t(`encouragement.${(validatedHere % CHEERS) + 1}` as TextKey);
  }

  async function skip() {
    if (!current) return;
    try {
      await api.post('/voix/sauter', { phrase_id: current.id });
      cache.markDone(token, current.id, 'sautee');
      next(current.id, validatedHere);
    } catch (error) {
      setSkipError(isOffline(error) ? t('enregistrement.sauter_hors_ligne') : t('erreur.interne'));
    }
  }

  function next(sentenceId: number, validatedCount: number) {
    setLocalDone((previous) => new Set(previous).add(sentenceId));
    setTake(null);
    setFailedAttempts(0);
    setValidatedHere(validatedCount);
    const pause = mode === 'lot' && validatedCount > 0 && validatedCount % pauseEvery === 0;
    setPhase(pause ? 'pause' : 'pret');
  }

  const remaining = sentences.length - done.size;

  if (phase === 'pause') {
    return (
      <main className="page centre-vertical">
        <Scene humeur="repos" />
        <h1>{t('enregistrement.pause_titre')}</h1>
        <p>{t('enregistrement.pause_texte')}</p>
        {remaining > 0 && <Remaining count={remaining} badge />}
        <button className="principal" onClick={() => setPhase('pret')}>
          {t('commun.continuer')} <Pastille />
        </button>
      </main>
    );
  }
  if (!current) return null;

  const position = done.size + 1;
  const canOverride =
    (take?.problems.length ?? 0) > 0 && failedAttempts >= ATTEMPTS_BEFORE_OVERRIDE;
  // Prompt oral : la phrase montrée est en français, la personne la dit dans sa langue.
  const isPrompt = current.mode === 'traduction_orale';
  // Parler librement : une question (ou une image), et la personne répond avec ses mots.
  const isFree = current.mode === 'libre';
  const consigne: TextKey = isFree
    ? 'libre.consigne'
    : isPrompt
      ? 'traduction.consigne'
      : repetition
        ? 'repetition.consigne'
        : 'enregistrement.lisez';

  const percent = (100 * (position - 1)) / sentences.length;
  const speaking = phase === 'enregistrement';
  // La première seconde sert de silence avant la voix : on le dit, au lieu de le reprocher après.
  const waiting = speaking && elapsed < 1;
  const good = take?.problems.length === 0;
  const humeur: HumeurMascotte = cheer
    ? 'bravo'
    : speaking
      ? 'ecoute'
      : phase === 'resultat'
        ? good
          ? 'bravo'
          : 'oups'
        : 'pret';

  return (
    <main className="page ecran-enregistrement">
      <header className="bandeau-vert">
        <div className="progression-texte">
          <Remaining count={remaining} />
          <span className="jeton">
            {t(mode === 'refaire' ? 'enregistrement.a_refaire' : 'enregistrement.progression', {
              n: position,
              total: sentences.length,
            })}
          </span>
        </div>
        <div className="piste">
          <progress max={sentences.length} value={position - 1} />
          <div className="piste-fond" />
          <div className="piste-course">
            <div className="piste-remplie" style={{ width: `calc(${percent}% + 22px)` }} />
            <div className="piste-gazelle" style={{ left: `${percent}%` }}>
              <Mascotte cadre="tete" humeur={cheer ? 'bravo' : 'pret'} taille={44} />
            </div>
          </div>
          <span className="piste-but">
            <Icon name="drapeau" size={18} />
          </span>
        </div>
      </header>

      <div className="pancarte">
        <div className="pancarte-gazelle" ref={gazelle}>
          <Mascotte cadre="buste" humeur={humeur} taille={104} />
        </div>
        <div className="pancarte-carte" key={current.id}>
          {isFree && <h1 className="titre-libre">{t('libre.titre')}</h1>}
          <p className="consigne">{t(consigne, { langue: inLanguage(voiceLanguage) })}</p>
          {isFree && current.image && <QuestionImage api={api} sentenceId={current.id} />}
          <p
            className={`phrase${isFree ? ' question' : ''}`}
            lang={isPrompt || isFree ? 'fr' : voiceLanguage}
          >
            {current.texte}
          </p>
          {isPrompt && <p className="aide">{t('traduction.rappel')}</p>}
          {isFree && <p className="aide">{t('libre.rappel')}</p>}
        </div>
        <Sabots />
        {cheer && (
          <>
            <Confettis nombre={12} y="64px" />
            <p className="encouragement" role="status">
              {cheer}
            </p>
          </>
        )}
      </div>
      {repetition && !isPrompt && !isFree && <ModelButton api={api} sentenceId={current.id} />}

      {phase !== 'resultat' ? (
        <div className="micro">
          <div className="micro-zone">
            <LevelMeter ref={meter} active={speaking} dancer={gazelle} />
            {phase === 'pret' && (
              <>
                <span className="vague" />
                <span className="vague" />
              </>
            )}
            {speaking && <TimeRing ratio={elapsed / maxSeconds} />}
            {speaking ? (
              <button
                className="bouton-rond stop"
                onClick={() => void stop()}
                aria-label={t('enregistrement.en_cours')}
              >
                <Icon name="stop" size={46} />
              </button>
            ) : (
              <button
                className="bouton-rond"
                onClick={() => void start()}
                disabled={phase !== 'pret'}
                aria-label={t('enregistrement.toucher')}
              >
                <Icon name="micro" size={54} />
              </button>
            )}
          </div>
          <p className="chrono">
            {speaking && <span className="point-rouge" />}
            {waiting
              ? t('enregistrement.attendre')
              : speaking
                ? `${t('enregistrement.en_cours')} ${elapsed} / ${maxSeconds} s`
                : phase === 'ouverture'
                  ? t('enregistrement.ouverture_micro')
                  : phase === 'traitement'
                    ? t('enregistrement.traitement')
                    : t('enregistrement.toucher')}
          </p>
          {hint && <p className="aide centre-texte">{t('micro.autoriser')}</p>}
        </div>
      ) : (
        take && (
          <div className={`resultat${good ? ' bon' : ''}`}>
            {good ? (
              <p className="verdict">
                <DrawnCheck /> {t('enregistrement.correct')}
              </p>
            ) : (
              <p className="verdict a-revoir">
                <Icon name="attention" size={30} />
                {t(`enregistrement.probleme.${take.problems[0]!}` as TextKey)}
              </p>
            )}
            <div className="boutons-resultat">
              <button className="secondaire avec-icone" onClick={replay.toggle}>
                {replay.state === 'lecture' ? <Equalizer /> : <Icon name="lecture" size={24} />}
                {t(replay.state === 'lecture' ? 'commun.arreter' : 'enregistrement.reecouter')}
              </button>
              <button
                className={`${good ? 'secondaire' : 'principal grand'} avec-icone`}
                onClick={() => void start()}
              >
                <Icon name="recommencer" size={24} /> {t('enregistrement.recommencer')}
              </button>
              {good && (
                <button className="grand" onClick={() => void validate()}>
                  {t('enregistrement.valider')} <Pastille icone="valider" />
                </button>
              )}
            </div>
            {replay.state === 'lecture' && (
              <p className="aide centre-texte">{t('enregistrement.monter_le_son')}</p>
            )}
            {replay.state === 'echec' && (
              <p className="message alerte">{t('enregistrement.reecouter_echec')}</p>
            )}
            {canOverride && (
              <button className="lien" onClick={() => void validate(true)}>
                {t('enregistrement.valider_quand_meme')}
              </button>
            )}
          </div>
        )
      )}

      {interrupted && <p className="message alerte">{t('enregistrement.interrompu')}</p>}
      {micProblem && <MicHelp problem={micProblem} token={token} />}
      {skipError && <p className="message erreur">{skipError}</p>}

      <div className={`petites-actions${speaking ? ' cachees' : ''}`}>
        {mode === 'lot' && (
          <button className="lien" onClick={() => void skip()}>
            <Icon name="passer" size={20} />
            {t(
              isFree
                ? 'libre.passer'
                : isPrompt
                  ? 'enregistrement.passer'
                  : 'enregistrement.ne_peux_pas_lire',
            )}
          </button>
        )}
        <KeepPlaceToggle token={token} />
      </div>
    </main>
  );
}

/** Les sabots de la gazelle, sur le bord de la pancarte. */
function Sabots() {
  return (
    <svg
      className="pancarte-sabots"
      width="150"
      height="26"
      viewBox="0 0 150 26"
      aria-hidden="true"
    >
      {[2, 122].map((x) => (
        <g key={x} transform={`translate(${x} 0)`}>
          <path d="M1 14C1 5 6 0 13 0S25 5 25 14V19C25 26 1 26 1 19Z" fill="#4A2A17" />
          <path d="M13 13v11" stroke="#2C170D" strokeWidth="2" strokeLinecap="round" />
        </g>
      ))}
    </svg>
  );
}

const RING = 2 * Math.PI * 70;

/** Le temps qui passe, autour du bouton. Avance une fois par seconde, comme le compteur. */
function TimeRing({ ratio }: { ratio: number }) {
  return (
    <svg className="anneau" viewBox="0 0 152 152" fill="none" strokeWidth="9" aria-hidden="true">
      <circle cx="76" cy="76" r="70" stroke="#F3D9D6" />
      <circle
        cx="76"
        cy="76"
        r="70"
        stroke="#C62828"
        strokeLinecap="round"
        strokeDasharray={RING}
        strokeDashoffset={RING * (1 - Math.min(1, ratio))}
      />
    </svg>
  );
}

/** Une coche qui se dessine dans son rond : la phrase est bonne. */
function DrawnCheck() {
  return (
    <svg width="40" height="40" viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <circle cx="24" cy="24" r="24" fill="#0F8A3C" />
      <path
        className="trace"
        d="m14 25 7 7 14-15"
        stroke="#fff"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Equalizer() {
  return (
    <span className="egaliseur" aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}

/** Marche à suivre quand le micro est bloqué ou absent (spec §10). */
function MicHelp({ problem, token }: { problem: MicrophoneProblem; token: string }) {
  const t = useT();
  const kind = phoneKind();
  const app = hostApp();
  return (
    <>
      <div className="message erreur" role="alert">
        {problem !== 'refuse' ? (
          <p>{t(`micro.${problem}` as TextKey)}</p>
        ) : (
          <>
            <p>
              <strong>{t('micro.refuse_titre')}</strong>
            </p>
            {app ? (
              <p>{t('micro.refuse_application', { application: app })}</p>
            ) : kind === 'iphone' ? (
              <p>{t('micro.refuse_iphone', { navigateur: iphoneBrowser() })}</p>
            ) : (
              <>
                <p>{t('micro.refuse_android')}</p>
                <p>{t('micro.refuse_android_reglages')}</p>
              </>
            )}
          </>
        )}
      </div>
      {/* Rien n'y fait ? Le même lien, dans un navigateur où le micro marche. */}
      {(app || (kind === 'android' && !isChrome())) && problem !== 'absent' && (
        <OpenElsewhere link={`${location.origin}/i/${token}`} />
      )}
    </>
  );
}

function round(n: number): number {
  return Math.round(n * 10) / 10;
}
