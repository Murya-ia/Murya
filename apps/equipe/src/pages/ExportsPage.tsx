// Exports du jeu de données (spec §5.9), pour les admins :
//   1. les voix « examen » (à partir de 10 voix : 10 % proposés par Murya, l'admin ajuste) ;
//   2. lancer un export (le worker le construit en 15 à 30 minutes) ;
//   3. les versions : chiffres, téléchargements, dépôt Hugging Face.
// Les identités ne sont jamais dans un export : une voix n'y est connue que par son numéro.

import { useCallback, useEffect, useState } from 'react';
import { exportLink, type ExportFile } from '../lib/api';
import { formatHours } from '../lib/dashboard';
import { errorText, useTeam } from '../lib/team';

interface ExamVoice {
  id: string;
  numero: string;
  sexe: string | null;
  age: string | null;
  region: string | null;
  figee?: boolean;
}

interface ExamOverview {
  voix_eligibles: number;
  cible: number;
  examen: ExamVoice[];
  proposition: ExamVoice[];
}

interface Part {
  audios: number;
  heures: number;
  voix: number;
}

interface ExportRow {
  id: number;
  kind: 'varie' | 'principale';
  version: number;
  status: 'en_attente' | 'en_cours' | 'pret' | 'echec';
  requested_at: string;
  finished_at: string | null;
  stats:
    | (Part & {
        train: Part;
        test: Part;
        archive_octets?: number;
        /** Depuis la version qui arrange les textes (absents des tout premiers exports). */
        textes?: { arranges: number; a_verifier: number };
        /** Depuis la version qui trie les audios : prêts, texte à corriger, essais en trop. */
        pret?: Part;
        a_corriger?: Part;
        en_double?: Part;
        fichiers?: string[];
      })
    | null;
  hf_repo: string | null;
  error: string | null;
}

const KINDS = { varie: 'Voix variées', principale: 'Voix principale' } as const;

const STATUS: Record<ExportRow['status'], { label: string; className: string }> = {
  en_attente: { label: 'En attente', className: 'etape' },
  en_cours: { label: 'En préparation', className: 'etape alerte' },
  pret: { label: 'Prêt', className: 'etape succes' },
  echec: { label: 'Échec', className: 'etape danger-texte' },
};

const date = (iso: string) =>
  new Date(iso).toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

const voiceLabel = (v: ExamVoice) =>
  [v.sexe ?? 'sexe ?', v.age ?? 'âge ?', v.region ?? 'région ?'].join(' · ');

function size(bytes: number | undefined): string {
  if (!bytes) return '';
  const gb = bytes / 1e9;
  return gb >= 1
    ? `${gb.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Go`
    : `${Math.max(1, Math.round(bytes / 1e6)).toLocaleString('fr-FR')} Mo`;
}

export function ExportsPage() {
  const [overview, setOverview] = useState<ExamOverview | null>(null);
  const [exports, setExports] = useState<ExportRow[] | null>(null);
  const { client, langue } = useTeam();
  const [error, setError] = useState<string | null>(null);
  // Cases cochées par l'admin ; null = pas encore touchées (voix actuelles + proposition).
  const [choice, setChoice] = useState<Set<string> | null>(null);

  const load = useCallback(async () => {
    const [exam, list] = await Promise.all([
      client.rpc('exam_overview', { p_language: langue.code }),
      client
        .from('exports')
        .select('id, kind, version, status, requested_at, finished_at, stats, hf_repo, error')
        .eq('language_code', langue.code)
        .order('id', { ascending: false }),
    ]);
    if (exam.error || list.error) setError(errorText(exam.error ?? list.error));
    setOverview(exam.data as ExamOverview);
    setExports((list.data as ExportRow[]) ?? []);
  }, [client, langue.code]);

  useEffect(() => {
    setChoice(null);
    void load();
  }, [load]);

  const checked =
    choice ?? new Set(overview && [...overview.examen, ...overview.proposition].map((v) => v.id));
  const add = overview?.proposition.filter((v) => checked.has(v.id)).map((v) => v.id) ?? [];
  const remove = overview?.examen.filter((v) => !checked.has(v.id)).map((v) => v.id) ?? [];

  /** Enregistre les cases cochées. Renvoie un message d'erreur, ou null si c'est fait. */
  async function saveExam(): Promise<string | null> {
    if (add.length + remove.length === 0) return null;
    const { error: saveError } = await client.rpc('set_exam_speakers', {
      p_language: langue.code,
      p_add: add,
      p_remove: remove,
    });
    if (saveError) return errorText(saveError);
    setChoice(null);
    await load();
    return null;
  }

  // Tant qu'un export se prépare, on regarde où il en est toutes les 30 secondes.
  const busy = exports?.some((e) => e.status === 'en_attente' || e.status === 'en_cours');
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => void load(), 30_000);
    return () => clearInterval(timer);
  }, [busy, load]);

  return (
    <>
      <span className="etiquette">Jeu de données</span>
      <h1>
        Exports. <span className="doux">Des versions prêtes à entraîner.</span>
      </h1>
      <p className="intro gris">
        C’est avec ces fichiers qu’on entraîne l’IA. Murya prend les audios validés, monte le volume
        des enregistrements trop faibles, écrit les textes dans la bonne orthographe et met la
        phrase française à côté. Les mots français dits dans l’audio restent tels quels, et le
        dictionnaire de l’équipe est joint. Dans l’archive, le dossier « pret » s’utilise tel quel ;
        les textes encore douteux attendent dans « a_corriger ». Aucune identité n’y figure : une
        voix n’est connue que par son numéro.
      </p>
      {error && <p className="message erreur">{error}</p>}
      {overview && (
        <ExamPartition
          overview={overview}
          checked={checked}
          onCheck={setChoice}
          add={add.length}
          remove={remove.length}
          save={saveExam}
        />
      )}
      <NewExport
        // Murya propose des voix « examen », mais aucune n'est cochée.
        noExam={!!overview?.proposition.length && checked.size === 0}
        busy={!!busy}
        beforeStart={saveExam}
        onStarted={load}
      />
      <ExportList exports={exports} />
    </>
  );
}

function ExamPartition({
  overview,
  checked,
  onCheck,
  add,
  remove,
  save,
}: {
  overview: ExamOverview;
  checked: Set<string>;
  onCheck: (checked: Set<string>) => void;
  /** Nombre de voix à ajouter et à retirer quand on enregistre. */
  add: number;
  remove: number;
  save: () => Promise<string | null>;
}) {
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const pending = add + remove > 0;
  const choices = overview.examen.length + overview.proposition.length;

  function toggle(id: string) {
    const next = new Set(checked);
    if (!next.delete(id)) next.add(id);
    onCheck(next);
  }

  async function saveNow() {
    setSaving(true);
    setMessage(null);
    const failure = await save();
    setSaving(false);
    setMessage(
      failure ? { ok: false, text: failure } : { ok: true, text: 'Voix examen enregistrées.' },
    );
  }

  const row = (voice: ExamVoice, proposed: boolean) => (
    <li key={voice.id}>
      <label className="case-ligne">
        <input
          type="checkbox"
          checked={checked.has(voice.id)}
          disabled={voice.figee}
          onChange={() => toggle(voice.id)}
        />
        <strong>{voice.numero}</strong>
        <span className="gris">{voiceLabel(voice)}</span>
      </label>
      {voice.figee ? (
        <span className="etape" title="Déjà dans un export : sa partie ne change plus.">
          figée
        </span>
      ) : proposed ? (
        <span className="etape succes">proposée</span>
      ) : null}
    </li>
  );

  return (
    <section className="carte">
      <div className="titre-ligne">
        <h2>Voix examen</h2>
        <span className="etape">
          {overview.examen.length} sur {overview.voix_eligibles} voix · cible {overview.cible}
        </span>
      </div>
      <p className="aide">
        Tous les audios des voix examen vont dans la partie « test », jamais dans l’entraînement :
        c’est sur elles qu’on note l’IA. À partir de 10 voix, Murya en propose 10&nbsp;%, réparties
        par sexe, âge et région ; cochez ou décochez avant d’enregistrer. Une voix déjà exportée
        garde sa partie.
      </p>
      {choices === 0 ? (
        <p className="gris">
          {overview.voix_eligibles === 0
            ? 'Aucune voix exportable pour le moment.'
            : overview.cible === 0
              ? 'Rien à choisir pour le moment : avec moins de 10 voix, tous les audios servent à entraîner l’IA.'
              : 'Rien à choisir pour le moment : toutes ces voix ont déjà servi à l’entraînement. Murya proposera les prochaines.'}
        </p>
      ) : (
        <ul className="liste-voix-examen">
          {overview.examen.map((v) => row(v, false))}
          {overview.proposition.map((v) => row(v, true))}
        </ul>
      )}
      {message && <p className={`message ${message.ok ? 'succes' : 'erreur'}`}>{message.text}</p>}
      {choices > 0 && (
        <div className="boutons">
          <button onClick={() => void saveNow()} disabled={!pending || saving}>
            {saving ? 'Enregistrement…' : 'Enregistrer la sélection'}
          </button>
          {pending && (
            <span className="gris">
              {add} à ajouter, {remove} à retirer
            </span>
          )}
        </div>
      )}
    </section>
  );
}

function NewExport({
  noExam,
  busy,
  beforeStart,
  onStarted,
}: {
  noExam: boolean;
  busy: boolean;
  /** Enregistre d'abord les voix examen cochées : l'export fixe leur partie pour toujours. */
  beforeStart: () => Promise<string | null>;
  onStarted: () => void;
}) {
  const { client, langue } = useTeam();
  const [kind, setKind] = useState<keyof typeof KINDS>('varie');
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function start() {
    setSending(true);
    setMessage(null);
    const failure = await beforeStart();
    if (failure) {
      setSending(false);
      return setMessage({ ok: false, text: failure });
    }
    const { data, error } = await client.rpc('request_export', {
      p_language: langue.code,
      p_kind: kind,
    });
    setSending(false);
    if (error) setMessage({ ok: false, text: errorText(error) });
    else {
      const version = String((data as { version: number }).version).padStart(3, '0');
      setMessage({
        ok: true,
        text: `Export v${version} demandé : il sera prêt dans 15 à 30 minutes. Cette page se met à jour toute seule.`,
      });
      onStarted();
    }
  }

  return (
    <section className="carte">
      <h2>Nouvel export</h2>
      <div className="ligne-formulaire">
        <div>
          <label htmlFor="type-export">Type d’audios</label>
          <select
            id="type-export"
            value={kind}
            onChange={(e) => setKind(e.target.value as keyof typeof KINDS)}
          >
            {Object.entries(KINDS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <button className="avec-fleche" onClick={() => void start()} disabled={sending || busy}>
          {sending ? 'Demande…' : 'Lancer l’export'}
          <span className="rond" aria-hidden="true">
            →
          </span>
        </button>
      </div>
      {noExam && (
        <p className="message alerte">
          Aucune voix examen cochée : la partie « test » de l’export sera vide. Cochez-les d’abord.
        </p>
      )}
      {busy && !message && <p className="aide">Un export est en préparation.</p>}
      {message && <p className={`message ${message.ok ? 'succes' : 'erreur'}`}>{message.text}</p>}
    </section>
  );
}

const DOWNLOADS: { file: ExportFile; label: string }[] = [
  { file: 'archive.zip', label: 'Archive' },
  { file: 'phrases.xlsx', label: 'Excel' },
  { file: 'README.md', label: 'Fiche' },
  { file: 'metadata.csv', label: 'CSV' },
  { file: 'metadata.jsonl', label: 'JSONL' },
];

/** Ce que l'export a trié : « 420 prêts pour l'IA · 12 à corriger ». */
function Sorted({ stats }: { stats: NonNullable<ExportRow['stats']> }) {
  const count = (n: number) => n.toLocaleString('fr-FR');
  if (!stats.pret)
    return stats.textes ? (
      <span className="gris">
        {count(stats.textes.arranges)} textes arrangés · {count(stats.textes.a_verifier)} à vérifier
      </span>
    ) : null;
  const toFix = stats.a_corriger?.audios ?? 0;
  const repeated = stats.en_double?.audios ?? 0;
  return (
    <span className="tri-export">
      <span className="etape succes">{count(stats.pret.audios)} prêts pour l’IA</span>
      {toFix > 0 && <span className="etape alerte">{count(toFix)} à corriger</span>}
      {repeated > 0 && (
        <span className="etape gris" title="Phrases d’essai déjà dites par assez de voix.">
          {count(repeated)} en double
        </span>
      )}
    </span>
  );
}

function ExportList({ exports }: { exports: ExportRow[] | null }) {
  const { session } = useTeam();
  const [error, setError] = useState<string | null>(null);

  async function download(id: number, file: ExportFile) {
    setError(null);
    try {
      // Lien signé, valable 15 minutes : le navigateur télécharge directement le fichier.
      window.location.assign(await exportLink(session, id, file));
    } catch (e) {
      setError(errorText(e as Error));
    }
  }

  return (
    <section className="carte">
      <h2>Versions</h2>
      {error && <p className="message erreur">{error}</p>}
      {exports === null ? (
        <p className="gris">Chargement…</p>
      ) : exports.length === 0 ? (
        <p className="gris">Aucun export pour le moment.</p>
      ) : (
        <div className="tableau-defilant">
          <table className="tableau empile">
            <thead>
              <tr>
                <th>Version</th>
                <th>Demandé le</th>
                <th>État</th>
                <th>Contenu</th>
                <th>Fichiers</th>
              </tr>
            </thead>
            <tbody>
              {exports.map((e) => (
                <tr key={e.id}>
                  <td className="titre-ligne-tableau">
                    v{String(e.version).padStart(3, '0')} · {KINDS[e.kind]}
                  </td>
                  <td data-label="Demandé le">{date(e.requested_at)}</td>
                  <td data-label="État">
                    <span className={STATUS[e.status].className}>{STATUS[e.status].label}</span>
                    {e.status === 'echec' && e.error && (
                      <small className="aide erreur-export">{e.error}</small>
                    )}
                  </td>
                  <td data-label="Contenu">
                    {e.stats ? (
                      <span className="contenu-export">
                        <strong>{formatHours(e.stats.heures)}</strong>
                        <span>
                          {e.stats.audios.toLocaleString('fr-FR')} audios · {e.stats.voix} voix
                        </span>
                        <span className="gris">
                          entraînement {formatHours(e.stats.train.heures)} · examen{' '}
                          {formatHours(e.stats.test.heures)}
                        </span>
                        <Sorted stats={e.stats} />
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="actions">
                    {e.status === 'pret' &&
                      // Les tout premiers exports n'ont pas de fichier Excel.
                      DOWNLOADS.filter(
                        (d) => d.file !== 'phrases.xlsx' || e.stats?.fichiers?.includes(d.file),
                      ).map((d) => (
                        <button
                          key={d.file}
                          className={`petit ${d.file === 'archive.zip' ? '' : 'secondaire'}`}
                          onClick={() => void download(e.id, d.file)}
                        >
                          {d.label}
                          {d.file === 'archive.zip' && e.stats?.archive_octets
                            ? ` (${size(e.stats.archive_octets)})`
                            : ''}
                        </button>
                      ))}
                    {e.hf_repo && (
                      <a
                        className="lien-hf"
                        href={`https://huggingface.co/datasets/${e.hf_repo.replace('@', '/tree/')}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Hugging Face ↗
                      </a>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
