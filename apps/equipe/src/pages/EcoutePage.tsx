// Écoute et vérification (spec §5.4) : un audio à la fois, réservé quelques minutes.
// Raccourcis : Espace = lecture, 1 = Validé, 2 = À corriger, 3 = Rejeté, D = Doute,
// flèche droite = Passer. Aucun ne compte pendant l'ajout d'un mot. Le responsable qualité a aussi la file des « Doutes », celle de la
// « Double écoute » (spec §5.5), à l'aveugle, et les « Textes validés », à corriger après coup.

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import { adviseSpelling, correctOrthography } from '@murya/commun';
import { AudioPlayer, type PlayerControl } from '../components/AudioPlayer';
import { isAddingWord } from '../components/AjoutMot';
import { ImageQuestion } from '../components/ImageQuestion';
import { TitreAvecAjout } from '../components/MotsSignales';
import { Squelette } from '../components/Squelette';
import { TexteForm } from '../components/TexteForm';
import { useDecidedWords, usePreparedWords, type Decision as MotDecide } from '../lib/motsDecides';
import { errorText, useTeam } from '../lib/team';
import { ownRecruits, type ReviewCounts } from './AccueilPage';
import { TextesValides } from './TextesValides';

interface Item {
  id: string;
  statut: 'a_verifier' | 'doute';
  type: 'varie' | 'principale';
  prise: number;
  duree_ms: number | null;
  suspect: boolean | null;
  verifications_serveur: ServerChecks | null;
  mesures_navigateur: {
    voix_dbfs?: number;
    bruit_dbfs?: number;
    saturation?: number;
    silence_avant_ms?: number;
    silence_apres_ms?: number;
    problemes?: string[];
    valide_quand_meme?: boolean;
  } | null;
  reserve_jusqua: string;
  phrase: {
    code: string;
    texte: string;
    traduction: string | null;
    mots: number;
    mode?: 'lecture' | 'traduction_orale' | 'libre';
    /** Question avec une image : son numéro, pour l'afficher. */
    id_image?: number | null;
  };
  voix: string;
  /** Texte proposé par une IA (worker/murya_worker/brouillon.py), à corriger. */
  brouillon?: string | null;
  avis: { decision: string; motif: string | null; commentaire: string | null }[];
  double_ecoute?: boolean;
}

/** Résultat du worker Python (worker/murya_worker/checks.py). */
interface ServerChecks {
  format?: { frequence?: number; canaux?: number; bits?: number; ok: boolean };
  rsb_db?: number;
  mots_par_seconde?: number | null;
  alertes: string[];
}

const SERVER_ALERTS: Record<string, string> = {
  format_invalide: 'Format invalide',
  frequence_inattendue: 'Fréquence inattendue',
  trop_court: 'Trop court',
  trop_long: 'Trop long',
  silence: 'Silence',
  bruit: 'Bruit',
  sature: 'Saturé',
  coupe: 'Coupé au début ou à la fin',
  debit_anormal: 'Débit de lecture anormal',
  doublon: 'Doublon d’un autre audio',
};

type Queue = 'premiere' | 'doute' | 'double';
type Mode = Queue | 'valides';

const MODES: [Mode, string][] = [
  ['premiere', 'À vérifier'],
  ['doute', 'Doutes'],
  ['double', 'Double écoute'],
  ['valides', 'Textes validés'],
];
type Decision = 'valide' | 'corrige' | 'rejete' | 'doute';

const REASONS: Record<string, string> = {
  inaudible: 'Inaudible',
  bruit_fort: 'Bruit fort',
  autre_voix: 'Autre voix',
  coupe: 'Coupé',
  mauvaise_phrase: 'Mauvaise phrase',
  rire_toux: 'Rire / toux',
  infos_personnelles: 'Nom, numéro ou adresse dit dans l’audio',
  autre: 'Autre',
};

/** Toujours la même liste vide, le temps que les mots décidés arrivent. */
const NONE: MotDecide[] = [];

export function EcoutePage() {
  const { has } = useTeam();
  const canArbitrate = has('qualite') || has('admin');
  // `/ecoute?file=doutes` ou `?file=double` ouvre directement cette file (liens de l'accueil).
  const [mode, setMode] = useState<Mode>(() => {
    const file = new URLSearchParams(location.search).get('file');
    if (!canArbitrate) return 'premiere';
    return file === 'doutes' ? 'doute' : file === 'double' ? 'double' : 'premiere';
  });
  // Audios passés pendant cette séance : la file ne les repropose pas.
  const skipped = useRef<Record<Queue, string[]>>({ premiere: [], doute: [], double: [] });
  const { decisions, reload } = useDecidedWords();
  usePreparedWords();
  // Un texte s'écrit : « + Ajouter un mot » est alors sous la case, et connaît le mot touché.
  const [writing, setWriting] = useState(false);

  return (
    <>
      <TitreAvecAjout
        titre="Écoute"
        bouton={!writing}
        decisions={decisions ?? NONE}
        onDecided={reload}
      />
      {canArbitrate && (
        <div className="segments quatre" role="tablist" aria-label="Files d’écoute">
          {MODES.map(([value, label]) => (
            <button
              key={value}
              role="tab"
              aria-selected={mode === value}
              className={mode === value ? 'actif' : ''}
              onClick={() => setMode(value)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {mode === 'valides' ? (
        <TextesValides
          decisions={decisions ?? NONE}
          ready={decisions !== null}
          onDecided={reload}
          onWriting={setWriting}
        />
      ) : (
        <FileEcoute
          mode={mode}
          skipped={skipped}
          decisions={decisions ?? NONE}
          onDecided={reload}
          onWriting={setWriting}
        />
      )}
    </>
  );
}

/** Une file d'écoute : l'audio réservé, les décisions, puis le suivant. */
function FileEcoute({
  mode,
  skipped,
  decisions,
  onDecided,
  onWriting,
}: {
  mode: Queue;
  skipped: MutableRefObject<Record<Queue, string[]>>;
  decisions: MotDecide[];
  onDecided: () => Promise<void>;
  onWriting: (writing: boolean) => void;
}) {
  const { client, langue } = useTeam();
  const [counts, setCounts] = useState<ReviewCounts | null>(null);
  const [item, setItem] = useState<Item | null | undefined>(undefined);
  const [pending, setPending] = useState<Decision | null>(null);
  const [corrected, setCorrected] = useState('');
  const [reason, setReason] = useState('');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(0);
  const [outcome, setOutcome] = useState<string | null>(null);
  const player = useRef<PlayerControl | null>(null);
  const textArea = useRef<HTMLTextAreaElement | null>(null);

  /** Demande l'audio suivant. Celui d'avant reste affiché, pâle, jusqu'à son arrivée : si la page
   *  se vidait entre les deux, elle sauterait. `arrived` : ce qui change en même temps que lui. */
  const claim = useCallback(
    async (arrived?: () => void) => {
      setBusy(true);
      setError(null);
      const p_skip = skipped.current[mode];
      const { data, error: rpcError } =
        mode === 'double'
          ? await client.rpc('double_review_claim', { p_language: langue.code, p_skip })
          : await client.rpc('review_claim', {
              p_language: langue.code,
              p_mode: mode,
              p_skip,
            });
      void client
        .rpc('review_counts', { p_language: langue.code })
        .then(({ data: c }) => setCounts(c as ReviewCounts));
      setBusy(false);
      arrived?.();
      setPending(null);
      setComment('');
      setReason('');
      if (rpcError) {
        setError(errorText(rpcError));
        setItem(null);
      } else {
        const claimed = data as Item | null;
        setItem(claimed);
        // Le texte montré est en français : la transcription part de zéro.
        setCorrected(claimed && !toTranscribe(claimed) ? claimed.phrase.texte : '');
      }
    },
    [client, langue.code, mode, skipped],
  );

  useEffect(() => {
    setOutcome(null);
    setItem(undefined);
    void claim();
  }, [claim]);

  // Audio suivant : la page repart du haut, là où on lit la phrase et où on écoute.
  const opened = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (item === undefined) return;
    if (opened.current) window.scrollTo(0, 0);
    opened.current = item?.id ?? null;
  }, [item]);

  const submit = useCallback(
    async (decision: Decision, text: string | null = null) => {
      if (!item || busy) return;
      setBusy(true);
      setError(null);
      const args = {
        p_recording_id: item.id,
        p_decision: decision,
        p_corrected_text: decision === 'corrige' ? text : null,
        p_reject_reason: decision === 'rejete' ? reason || null : null,
        p_comment: comment || null,
      };
      const { data, error: rpcError } = await client.rpc(
        item.double_ecoute ? 'double_review_submit' : 'review_submit',
        args,
      );
      if (rpcError) {
        setBusy(false);
        return setError(errorText(rpcError));
      }
      void claim(() => {
        setDone((n) => n + 1);
        setOutcome(
          !item.double_ecoute
            ? null
            : data
              ? 'Même décision que la première écoute.'
              : 'Désaccord enregistré : votre décision s’applique à l’audio.',
        );
      });
    },
    [item, busy, client, reason, comment, claim],
  );

  const skip = useCallback(async () => {
    if (!item || busy) return;
    setBusy(true);
    skipped.current[mode] = [...skipped.current[mode], item.id];
    await client.rpc('review_release', { p_recording_id: item.id });
    void claim(() => setOutcome(null));
  }, [item, busy, client, claim, mode, skipped]);

  // Proposition de l'IA, déjà remise selon nos règles d'écriture et le dictionnaire.
  const proposal = useMemo(() => {
    if (!item?.brouillon || !toTranscribe(item)) return null;
    const french = item.phrase.mode === 'libre' ? null : item.phrase.texte;
    const { texte } = correctOrthography(item.brouillon, langue.code, { decisions, french });
    return adviseSpelling(texte, langue.code, { decisions, french, oser: true }).texte;
  }, [item, langue.code, decisions]);

  function saveText(text: string) {
    const question =
      'Vous n’avez rien changé au texte proposé par l’IA, et elle se trompe souvent. ' +
      'Avez-vous écouté l’audio jusqu’au bout, et dit-il exactement cela ?';
    if (proposal && text === proposal && !confirm(question)) return;
    void submit('corrige', text);
  }

  // « Validé » part tout de suite ; les autres décisions demandent un complément.
  const choose = useCallback(
    (decision: Decision) => {
      if (decision === 'valide') return void submit('valide');
      setPending(decision);
      if (decision === 'corrige') setTimeout(() => textArea.current?.focus(), 0);
    },
    [submit],
  );

  const writing = !!item && pending === 'corrige';
  useLayoutEffect(() => {
    onWriting(writing);
    return () => onWriting(false);
  }, [writing, onWriting]);

  // Raccourcis clavier (sauf pendant la saisie d'un texte ou l'ajout d'un mot).
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || !item || busy) return;
      if (isAddingWord()) return;
      if (event.key === ' ') {
        event.preventDefault();
        player.current?.toggle();
      } else if (event.key === '1') choose(toTranscribe(item) ? 'corrige' : 'valide');
      else if (event.key === '2') choose('corrige');
      else if (event.key === '3') choose('rejete');
      else if (event.key.toLowerCase() === 'd' && canDoubt(item)) choose('doute');
      else if (event.key === 'ArrowRight') void skip();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, busy, choose, skip]);

  return (
    <>
      {mode === 'double' && (
        <p className="aide">
          Double écoute à l’aveugle : la décision de la première écoute n’est pas montrée. En cas de
          désaccord, votre décision remplace la sienne.
        </p>
      )}
      {done > 0 && <p className="aide">{done} audio(s) vérifié(s) pendant cette séance.</p>}
      {outcome && <p className="message succes">{outcome}</p>}
      {error && <p className="message erreur">{error}</p>}

      {item === undefined && (
        <section className="carte verification" aria-label="Chargement de l’audio">
          <Squelette largeur="45%" />
          <br />
          <Squelette largeur="90%" hauteur="5rem" />
          <br />
          <Squelette largeur="70%" />
        </section>
      )}
      {item === null && (
        <section className="carte">
          <p>
            {mode === 'double'
              ? 'Rien à réécouter pour le moment : le tirage a lieu chaque lundi.'
              : 'Rien à écouter pour le moment.'}
          </p>
          {skipped.current[mode].length > 0 && (
            <p className="aide">
              {skipped.current[mode].length} audio(s) passé(s) pendant cette séance.{' '}
              <button
                className="lien"
                onClick={() => {
                  skipped.current[mode] = [];
                  void claim();
                }}
              >
                Les reprendre
              </button>
            </p>
          )}
          {mode !== 'double' &&
            ownRecruits(
              mode === 'doute' ? counts?.doutes_vos_recrues : counts?.a_verifier_vos_recrues,
            ) && (
              <p className="aide">
                {ownRecruits(
                  mode === 'doute' ? counts?.doutes_vos_recrues : counts?.a_verifier_vos_recrues,
                )}
              </p>
            )}
          <button className="secondaire" onClick={() => void claim()}>
            Vérifier à nouveau
          </button>
        </section>
      )}

      {item && (
        <section className="carte verification" key={item.id} aria-busy={busy}>
          <div className="entete-audio">
            <span>
              Voix <strong>{item.voix}</strong> · phrase <strong>{item.phrase.code}</strong> · prise{' '}
              {item.prise}
              {item.type === 'principale' && ' · voix principale'}
            </span>
            {item.suspect && <span className="etape alerte">Suspect</span>}
            <span className="aide">
              Réservé jusqu’à {new Date(item.reserve_jusqua).toLocaleTimeString('fr-FR')}
            </span>
          </div>

          {toTranscribe(item) && (
            <p className="etape alerte">
              {item.phrase.mode === 'libre' ? 'Réponse libre' : 'Phrase dite à l’oral'} · à
              transcrire en {langue.name_fr.toLowerCase()}
            </p>
          )}
          <p className="texte-attendu" lang={toTranscribe(item) ? 'fr' : langue.code}>
            {item.phrase.texte}
          </p>
          {item.phrase.id_image && <ImageQuestion sentenceId={item.phrase.id_image} />}
          {!toTranscribe(item) && item.phrase.traduction && (
            <p className="aide">{item.phrase.traduction}</p>
          )}

          <AudioPlayer key={item.id} recordingId={item.id} controlRef={player} />
          <Indicators item={item} />

          {item.avis.length > 0 && (
            <div className="message alerte">
              {item.avis.map((a, i) => (
                <p key={i}>
                  Avis précédent : <strong>{a.decision}</strong>
                  {a.motif && ` (${REASONS[a.motif] ?? a.motif})`}
                  {a.commentaire && ` — « ${a.commentaire} »`}
                </p>
              ))}
            </div>
          )}

          <div className="decisions">
            {toTranscribe(item) ? (
              <button onClick={() => choose('corrige')} disabled={busy}>
                Transcrire <kbd>1</kbd>
              </button>
            ) : (
              <>
                <button onClick={() => choose('valide')} disabled={busy}>
                  Validé <kbd>1</kbd>
                </button>
                <button className="secondaire" onClick={() => choose('corrige')} disabled={busy}>
                  À corriger <kbd>2</kbd>
                </button>
              </>
            )}
            <button
              className="secondaire danger-texte"
              onClick={() => choose('rejete')}
              disabled={busy}
            >
              Rejeté <kbd>3</kbd>
            </button>
            {canDoubt(item) && (
              <button className="secondaire" onClick={() => choose('doute')} disabled={busy}>
                Doute <kbd>D</kbd>
              </button>
            )}
            <button className="lien" onClick={() => void skip()} disabled={busy}>
              Passer <kbd>→</kbd>
            </button>
          </div>

          {pending === 'corrige' && proposal && (
            <div className="proposition-ia">
              <p className="aide">
                <strong>Proposition de l’IA</strong> · elle se trompe souvent : écoutez, puis
                corrigez chaque mot.
              </p>
              <p lang={langue.code} className="texte-valide">
                {proposal}
              </p>
              {corrected !== proposal && (
                <button
                  className="petit secondaire"
                  onClick={() => {
                    setCorrected(proposal);
                    textArea.current?.focus();
                  }}
                >
                  Partir de ce texte
                </button>
              )}
            </div>
          )}
          {pending === 'corrige' && (
            <TexteForm
              label={
                toTranscribe(item)
                  ? `Transcription : écrivez en ${langue.name_fr.toLowerCase()} exactement ce qui est dit`
                  : 'Texte exactement comme il est dit dans l’audio'
              }
              value={corrected}
              onChange={setCorrected}
              french={
                item.phrase.mode === 'traduction_orale' ? item.phrase.texte : item.phrase.traduction
              }
              decisions={decisions}
              onDecided={onDecided}
              saveLabel={
                toTranscribe(item) ? 'Enregistrer la transcription' : 'Enregistrer la correction'
              }
              busy={busy}
              onSave={saveText}
              inputRef={textArea}
            />
          )}
          {pending === 'rejete' && (
            <div className="complement">
              <label htmlFor="motif">Motif du rejet</label>
              <select id="motif" value={reason} onChange={(e) => setReason(e.target.value)}>
                <option value="">Choisir…</option>
                {Object.entries(REASONS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <CommentField value={comment} onChange={setComment} />
              <button onClick={() => void submit('rejete')} disabled={busy || !reason}>
                Rejeter
              </button>
            </div>
          )}
          {pending === 'doute' && (
            <div className="complement">
              <CommentField value={comment} onChange={setComment} />
              <button onClick={() => void submit('doute')} disabled={busy}>
                Envoyer au responsable qualité
              </button>
            </div>
          )}
        </section>
      )}
    </>
  );
}

/** Phrase montrée en français (à dire, ou question) : l'équipe écrit ce qu'elle entend. */
function toTranscribe(item: Item): boolean {
  return item.phrase.mode === 'traduction_orale' || item.phrase.mode === 'libre';
}

/** « Doute » : seulement en première écoute (pas sur un doute, ni en double écoute). */
function canDoubt(item: Item): boolean {
  return item.statut !== 'doute' && !item.double_ecoute;
}

function CommentField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <>
      <label htmlFor="commentaire">Commentaire (facultatif)</label>
      <input
        id="commentaire"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={300}
      />
    </>
  );
}

/** Nombre à la française, avec N décimales : « 3,1 ». */
function fr(n: number, digits: number): string {
  return n.toLocaleString('fr-FR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** Indicateurs automatiques : mesures du navigateur, puis vérifications du serveur. */
function Indicators({ item }: { item: Item }) {
  const m = item.mesures_navigateur ?? {};
  const seconds = (item.duree_ms ?? 0) / 1000;
  // Une réponse libre est plus longue, et n'a pas de texte auquel comparer la vitesse.
  const free = item.phrase.mode === 'libre';
  const wordsPerSecond = seconds > 0 && !free ? item.phrase.mots / seconds : null;
  const facts: [string, string, boolean][] = [
    ['Durée', `${fr(seconds, 1)} s`, seconds < 1 || seconds > (free ? 36 : 20)],
    ['Voix', m.voix_dbfs !== undefined ? `${m.voix_dbfs} dB` : '—', false],
    [
      'Écart avec le bruit',
      m.voix_dbfs !== undefined && m.bruit_dbfs !== undefined
        ? `${Math.round(m.voix_dbfs - m.bruit_dbfs)} dB`
        : '—',
      m.voix_dbfs !== undefined && m.bruit_dbfs !== undefined && m.voix_dbfs - m.bruit_dbfs < 15,
    ],
    [
      'Saturation',
      m.saturation !== undefined ? `${fr(m.saturation * 100, 2)} %` : '—',
      (m.saturation ?? 0) > 0.001,
    ],
    [
      'Silence avant / après',
      `${m.silence_avant_ms ?? '—'} / ${m.silence_apres_ms ?? '—'} ms`,
      false,
    ],
    ...(wordsPerSecond
      ? [['Mots par seconde (approx.)', fr(wordsPerSecond, 1), false] as [string, string, boolean]]
      : []),
  ];
  // Replié par défaut : on voit d'un coup d'œil si le son pose problème, le détail sur demande.
  const warning =
    facts.some(([, , warn]) => warn) ||
    Boolean(m.valide_quand_meme) ||
    Boolean(item.verifications_serveur?.alertes.length);
  return (
    <details className={`mesures${warning ? ' a-surveiller' : ''}`}>
      <summary>{warning ? 'Son à surveiller' : 'Son correct'} · voir le détail</summary>
      <div className="indicateurs">
        {facts.map(([label, value, warn]) => (
          <span key={label} className={warn ? 'attention' : ''}>
            {label} : <strong>{value}</strong>
          </span>
        ))}
        {m.valide_quand_meme && (
          <span className="attention">Validé par la voix malgré une alerte</span>
        )}
        <ServerIndicators checks={item.verifications_serveur} />
      </div>
    </details>
  );
}

function ServerIndicators({ checks }: { checks: ServerChecks | null }) {
  if (!checks) {
    return (
      <span className="aide">
        Vérifications serveur : en attente (le worker passe toutes les 15 min)
      </span>
    );
  }
  const details = [
    checks.rsb_db !== undefined && `écart voix/bruit ${Math.round(checks.rsb_db)} dB`,
    checks.mots_par_seconde != null && `${checks.mots_par_seconde.toLocaleString('fr-FR')} mots/s`,
    checks.format?.frequence && `${checks.format.frequence / 1000} kHz`,
  ].filter(Boolean);
  return (
    <span className="serveur">
      Serveur :{' '}
      {checks.alertes.length === 0 ? (
        <span className="etape succes">✓ Aucune alerte</span>
      ) : (
        checks.alertes.map((a) => (
          <span key={a} className="etape alerte">
            ⚠ {SERVER_ALERTS[a] ?? a}
          </span>
        ))
      )}{' '}
      {details.length > 0 && <span className="aide">({details.join(' · ')})</span>}
    </span>
  );
}
