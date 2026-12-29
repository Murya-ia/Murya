// Textes déjà validés (responsable qualité et admins) : retrouver un audio, le réécouter et
// corriger son texte. L'audio ne change pas ; la correction part dans l'export suivant.

import { useCallback, useEffect, useLayoutEffect, useMemo, useState, type FormEvent } from 'react';
import { adviseText, correctOrthography } from '@murya/commun';
import { AudioPlayer } from '../components/AudioPlayer';
import { MotsAAjouter } from '../components/MotsSignales';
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

const LIMIT = 50;

export function TextesValides({
  decisions,
  onDecided,
  onWriting,
}: {
  decisions: Decision[];
  onDecided: () => Promise<void>;
  onWriting: (writing: boolean) => void;
}) {
  const { client, langue } = useTeam();
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<ValidatedText[] | null>(null);
  const [open, setOpen] = useState<{ id: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const load = useCallback(
    async (words: string) => {
      setError(null);
      const { data, error: rpcError } = await client.rpc('validated_texts', {
        p_language: langue.code,
        p_search: words,
        p_limit: LIMIT,
      });
      if (rpcError) setError(errorText(rpcError));
      setRows((data as ValidatedText[] | null) ?? []);
    },
    [client, langue.code],
  );

  useEffect(() => {
    setOpen(null);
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

  function find(event: FormEvent) {
    event.preventDefault();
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
      {error && <p className="message erreur">{error}</p>}
      {rows === null ? (
        <p>Chargement…</p>
      ) : rows.length === 0 ? (
        <p className="vide">Aucun texte validé trouvé.</p>
      ) : (
        <ul className="liste-textes">
          {rows.map((row) => {
            const { texte, inconnus, a_verifier } = arranged.get(row.id)!;
            const editing = open?.id === row.id;
            return (
              <li key={row.id}>
                <div className="entete-audio">
                  <strong>{row.phrase}</strong>
                  <span className="aide">
                    {row.voix}
                    {row.verifie_le &&
                      ` · validé le ${new Date(row.verifie_le).toLocaleDateString('fr-FR')}`}
                  </span>
                  {saved === row.id && <span className="etape succes">✓ Corrigé</span>}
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
              </li>
            );
          })}
        </ul>
      )}
      {rows && rows.length >= LIMIT && (
        <p className="aide">
          Les {LIMIT} plus récents sont affichés : cherchez un numéro pour voir les autres.
        </p>
      )}
    </section>
  );
}
