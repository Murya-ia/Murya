// Textes déjà validés (responsable qualité et admins) : retrouver un audio, le réécouter et
// corriger son texte. L'audio ne change pas ; la correction part dans l'export suivant.
// « À régler » : ceux où il reste un mot que Murya ne connaît pas. Une fois le mot ajouté ou
// corrigé, la phrase est cochée, puis quitte la liste.

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { adviseText, correctOrthography } from '@murya/commun';
import { AudioPlayer } from '../components/AudioPlayer';
import { MotsAAjouter } from '../components/MotsSignales';
import { Squelette } from '../components/Squelette';
import { TexteForm } from '../components/TexteForm';
import { TexteMarque } from '../components/TexteMarque';
import type { Decision } from '../lib/motsDecides';
import { errorText, useTeam } from '../lib/team';

interface ValidatedText {
  id: string;
  phrase: string;
  voix: string;
  verifie_le: string | null;
  texte: string;
  francais: string | null;
  /** « Parler librement » : la question à laquelle la personne répond. */
  question?: string | null;
}

/** Le plus que la base donne à la fois. */
const LIMIT = 100;

type View = 'a_regler' | 'tous';

/** Le temps de voir qu'une phrase est réglée, puis de la laisser s'effacer (doux.css). */
const SETTLED_MS = 1100;
const LEAVING_MS = 420;

export function TextesValides({
  decisions,
  ready,
  onDecided,
  onWriting,
}: {
  decisions: Decision[];
  /** Les mots décidés par l'équipe sont arrivés. */
  ready: boolean;
  onDecided: () => Promise<void>;
  onWriting: (writing: boolean) => void;
}) {
  const { client, langue } = useTeam();
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<ValidatedText[] | null>(null);
  /** Change à chaque réponse de la base : une nouvelle liste, pas des phrases réglées. */
  const [loaded, setLoaded] = useState(0);
  const [open, setOpen] = useState<{ id: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [view, setView] = useState<View>('a_regler');
  /** Les mots cherchés : tous les textes trouvés s'affichent, réglés ou non. */
  const [searched, setSearched] = useState('');
  /** Réglées à l'instant : cochées, pas encore parties de la liste. */
  const [leaving, setLeaving] = useState<string[]>([]);

  const load = useCallback(
    async (words: string) => {
      setError(null);
      const { data, error: rpcError } = await client.rpc('validated_texts', {
        p_language: langue.code,
        p_search: words,
        p_limit: LIMIT,
      });
      if (rpcError) setError(errorText(rpcError));
      setLeaving([]);
      setLoaded((n) => n + 1);
      setRows((data as ValidatedText[] | null) ?? []);
    },
    [client, langue.code],
  );

  useEffect(() => {
    setOpen(null);
    setSearched('');
    void load('');
  }, [load]);

  const writing = open !== null;
  useLayoutEffect(() => {
    onWriting(writing);
    return () => onWriting(false);
  }, [writing, onWriting]);

  // Ce que l'export en fera, et les mots à regarder. Calculé une fois, pas à chaque lettre tapée.
  const arranged = useMemo(
    () =>
      new Map(
        rows?.map((row) => {
          const options = { decisions, french: row.francais };
          const { texte } = correctOrthography(row.texte, langue.code, options);
          const { inconnus, a_verifier } = adviseText(row.texte, langue.code, options);
          return [row.id, { texte, inconnus, a_verifier }];
        }),
      ),
    [rows, decisions, langue.code],
  );

  const toSettle = useMemo(
    () => (rows ?? []).filter((r) => arranged.get(r.id)!.inconnus.length > 0).map((r) => r.id),
    [rows, arranged],
  );
  // Une phrase qui vient d'être réglée (mot ajouté ou texte corrigé) reste un instant, cochée. Vu
  // pendant l'affichage, pas après : sinon elle disparaîtrait un instant avant de revenir.
  const [last, setLast] = useState({ loaded: -1, ready: false, ids: toSettle });
  if (last.loaded !== loaded || last.ready !== ready || last.ids !== toSettle) {
    setLast({ loaded, ready, ids: toSettle });
    // Une nouvelle liste, ou les mots de l'équipe qui arrivent : rien n'a été réglé.
    const settled =
      last.loaded === loaded && last.ready ? last.ids.filter((id) => !toSettle.includes(id)) : [];
    if (settled.length > 0) setLeaving([...new Set([...leaving, ...settled])]);
  }
  const gone = useCallback((id: string) => setLeaving((list) => list.filter((x) => x !== id)), []);

  const filtered = !searched && view === 'a_regler';
  const shown = filtered
    ? rows?.filter((r) => toSettle.includes(r.id) || leaving.includes(r.id) || open?.id === r.id)
    : rows;

  function find(event: FormEvent) {
    event.preventDefault();
    setSearched(search.trim());
    setSaved(null);
    setOpen(null);
    void load(search);
  }

  async function save(row: ValidatedText, text: string) {
    setBusy(true);
    setError(null);
    const { error: rpcError } = await client.rpc('correct_validated_text', {
      p_recording_id: row.id,
      p_text: text,
    });
    setBusy(false);
    if (rpcError) return setError(errorText(rpcError));
    setRows((list) => list?.map((r) => (r.id === row.id ? { ...r, texte: text } : r)) ?? null);
    setOpen(null);
    setSaved(row.id);
  }

  return (
    <section className="carte">
      <h2>Textes validés</h2>
      <p className="aide">
        Une faute vue après coup ? Retrouvez l’audio, réécoutez-le et corrigez son texte.
        L’enregistrement ne change pas ; la correction sera dans l’export suivant.
      </p>
      <form className="ligne-formulaire recherche-textes" onSubmit={find}>
        <div>
          <label htmlFor="recherche-texte">Numéro de phrase, voix ou mot</label>
          <input
            id="recherche-texte"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="1529, V001, marché…"
          />
        </div>
        <button type="submit" className="secondaire">
          Chercher
        </button>
      </form>
      {!searched && ready && rows && rows.length > 0 && (
        <div className="filtres" role="group" aria-label="Textes à montrer">
          {(
            [
              ['a_regler', `À régler · ${toSettle.length}`],
              ['tous', 'Tous'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              aria-pressed={view === value}
              className={view === value ? 'actif' : ''}
              onClick={() => {
                setView(value);
                setOpen(null);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {error && <p className="message erreur">{error}</p>}
      {!rows || !shown || !ready ? (
        <div aria-busy="true" aria-label="Chargement des textes">
          <Squelette largeur="100%" hauteur="5rem" />
          <br />
          <Squelette largeur="100%" hauteur="5rem" />
        </div>
      ) : rows.length === 0 ? (
        <p className="vide">Aucun texte validé trouvé.</p>
      ) : shown.length === 0 ? (
        <div className="vide-regle">
          <p>
            <strong>✓ Tout est réglé.</strong>
          </p>
          <p className="aide">
            Aucun mot inconnu dans les{' '}
            {rows.length > 1 ? `${rows.length} derniers textes` : 'textes'}.
          </p>
          <button className="petit secondaire" onClick={() => setView('tous')}>
            Voir tous les textes
          </button>
        </div>
      ) : (
        <ul className="liste-textes">
          {shown.map((row) => {
            const { texte, inconnus, a_verifier } = arranged.get(row.id)!;
            const editing = open?.id === row.id;
            return (
              <Ligne
                key={row.id}
                settled={filtered && leaving.includes(row.id) && !editing}
                onGone={() => gone(row.id)}
              >
                <div className="entete-audio">
                  <strong>{row.phrase}</strong>
                  <span className="aide">
                    {row.voix}
                    {row.verifie_le &&
                      ` · validé le ${new Date(row.verifie_le).toLocaleDateString('fr-FR')}`}
                  </span>
                  {filtered && leaving.includes(row.id) ? (
                    <span className="etape succes">✓ Réglée</span>
                  ) : (
                    saved === row.id && <span className="etape succes">✓ Corrigé</span>
                  )}
                  <button
                    className="petit secondaire"
                    aria-expanded={editing}
                    onClick={() => setOpen(editing ? null : { id: row.id, text: row.texte })}
                  >
                    {editing ? 'Fermer' : 'Corriger'}
                  </button>
                </div>
                {row.francais && <p className="aide">{row.francais}</p>}
                {row.question && <p className="aide">Question : {row.question}</p>}
                <p lang={langue.code} className="texte-valide">
                  <TexteMarque texte={row.texte} />
                </p>
                {!editing && texte !== row.texte && (
                  <p className="aide">
                    Dans l’export :{' '}
                    <strong lang={langue.code}>
                      <TexteMarque texte={texte} />
                    </strong>
                  </p>
                )}
                {!editing &&
                  a_verifier.map((check) => (
                    <p key={check} className="a-regarder">
                      {check.slice(0, 1).toUpperCase() + check.slice(1)}
                    </p>
                  ))}
                {!editing && (
                  <MotsAAjouter
                    inconnus={inconnus}
                    french={row.francais}
                    decisions={decisions}
                    onDecided={onDecided}
                  />
                )}
                {editing && (
                  <>
                    <AudioPlayer recordingId={row.id} />
                    <TexteForm
                      label="Texte exactement comme il est dit dans l’audio"
                      value={open.text}
                      onChange={(text) => setOpen({ id: row.id, text })}
                      french={row.francais}
                      decisions={decisions}
                      onDecided={onDecided}
                      saveLabel="Enregistrer"
                      busy={busy}
                      onSave={(text) => void save(row, text)}
                    />
                  </>
                )}
              </Ligne>
            );
          })}
        </ul>
      )}
      {rows && rows.length >= LIMIT && (
        <p className="aide">
          Ce sont les {LIMIT} plus récents : cherchez un numéro pour voir les autres.
        </p>
      )}
    </section>
  );
}

/** Une phrase de la liste. Réglée, elle reste le temps qu'on le voie, puis se referme. */
function Ligne({
  settled,
  onGone,
  children,
}: {
  settled: boolean;
  onGone: () => void;
  children: ReactNode;
}) {
  const line = useRef<HTMLLIElement | null>(null);
  const [closing, setClosing] = useState(false);
  const done = useRef(onGone);
  done.current = onGone;

  useEffect(() => {
    if (!settled) return;
    const wait = setTimeout(() => {
      // La hauteur doit être écrite en chiffres pour pouvoir descendre jusqu'à zéro.
      const element = line.current!;
      element.style.height = `${element.offsetHeight}px`;
      void element.offsetHeight;
      element.style.height = '0px';
      setClosing(true);
    }, SETTLED_MS);
    const end = setTimeout(() => done.current(), SETTLED_MS + LEAVING_MS);
    return () => {
      clearTimeout(wait);
      clearTimeout(end);
      setClosing(false);
      if (line.current) line.current.style.height = '';
    };
  }, [settled]);

  return (
    <li ref={line} className={closing ? 'reglee part' : settled ? 'reglee' : ''}>
      {children}
    </li>
  );
}
