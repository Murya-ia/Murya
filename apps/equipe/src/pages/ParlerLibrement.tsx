// « Parler librement » : combien de questions sont ajoutées à la fin de chaque série, et l'image
// de chaque question. Éteint tant qu'un admin n'a pas confirmé que l'accord des participants
// couvre la parole libre.

import { useCallback, useEffect, useState } from 'react';
import { Feuille } from '../components/Feuille';
import { ImageQuestion } from '../components/ImageQuestion';
import { setQuestionImage } from '../lib/api';
import { shrinkImage } from '../lib/image';
import { errorText, useTeam } from '../lib/team';

const CHOICES = [1, 2, 3, 5];

export function ParlerLibrement({ questions }: { questions: number }) {
  const { client, langue } = useTeam();
  const [count, setCount] = useState<number | null>(null);
  const [wanted, setWanted] = useState(1);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: loadError } = await client
      .from('settings')
      .select('scope, value')
      .eq('key', 'free_questions')
      .in('scope', ['*', langue.code]);
    if (loadError) return setError(errorText(loadError));
    const rows = data as { scope: string; value: number }[];
    const own = rows.find((r) => r.scope === langue.code) ?? rows.find((r) => r.scope === '*');
    const current = Number(own?.value ?? 0);
    setCount(current);
    if (current > 0) setWanted(current);
  }, [client, langue.code]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(next: number) {
    setBusy(true);
    setError(null);
    const { error: rpcError } = await client.rpc('set_free_questions', {
      p_language: langue.code,
      p_count: next,
      p_confirmed: next > 0,
    });
    setBusy(false);
    if (rpcError) return setError(errorText(rpcError));
    setCount(next);
    setConfirmed(false);
  }

  const on = count !== null && count > 0;
  return (
    <section className="carte">
      <h2>Parler librement</h2>
      <p className="aide">
        À la fin de chaque série, la personne répond à une question ou décrit une image avec ses
        propres mots, pendant 35 secondes au plus. Vous écrivez ensuite ce qu’elle dit, à l’écoute.
      </p>
      {count !== null && (
        <p>
          <span className={`etape ${on ? 'succes' : ''}`}>{on ? 'Allumé' : 'Éteint'}</span>{' '}
          {on && `${count} question${count > 1 ? 's' : ''} par série · `}
          {questions === 0
            ? 'Aucune question importée pour le moment.'
            : `${questions} question${questions > 1 ? 's' : ''} active${questions > 1 ? 's' : ''}.`}
        </p>
      )}
      {error && <p className="message erreur">{error}</p>}
      {count !== null && questions > 0 && (
        <>
          <div className="ligne-formulaire">
            <div>
              <label htmlFor="questions-par-serie">Questions par série</label>
              <select
                id="questions-par-serie"
                value={wanted}
                onChange={(e) => setWanted(Number(e.target.value))}
              >
                {CHOICES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {!on && (
            <label className="case-ligne">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              Notre juriste a confirmé que l’accord signé par les participants couvre la parole
              libre
            </label>
          )}
          <div className="actions-libre">
            <button
              onClick={() => void save(wanted)}
              disabled={busy || (on ? wanted === count : !confirmed)}
            >
              {on ? 'Enregistrer' : 'Allumer'}
            </button>
            {on && (
              <button className="secondaire" onClick={() => void save(0)} disabled={busy}>
                Éteindre
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** Voir, poser, remplacer ou enlever l'image d'une question. */
export function ImageForm({
  sentence,
  onClose,
  onChanged,
}: {
  sentence: { id: number; code: string; text: string; image_key: string | null };
  onClose: () => void;
  onChanged: () => void;
}) {
  const { session, has } = useTeam();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function change(file: File | null) {
    setBusy(true);
    setError(null);
    try {
      await setQuestionImage(session, sentence.id, file && (await shrinkImage(file)));
      onChanged();
      onClose();
    } catch (e) {
      setError(errorText(e as Error));
      setBusy(false);
    }
  }

  return (
    <Feuille label={`Image de la question ${sentence.code}`} onClose={onClose}>
      <h2>Image · {sentence.code}</h2>
      <p>{sentence.text}</p>
      {sentence.image_key && <ImageQuestion sentenceId={sentence.id} />}
      {has('admin') && (
        <>
          <label htmlFor="image-question">
            {sentence.image_key ? 'Remplacer l’image' : 'Choisir une image'}
          </label>
          <input
            id="image-question"
            type="file"
            accept="image/*"
            disabled={busy}
            onChange={(e) => e.target.files?.[0] && void change(e.target.files[0])}
          />
          <p className="aide">
            Une image à vous, ou libre de droits, sans visage reconnaissable. Elle est réduite toute
            seule avant l’envoi.
          </p>
        </>
      )}
      {error && <p className="message erreur">{error}</p>}
      <div className="actions-libre">
        {has('admin') && sentence.image_key && (
          <button
            className="secondaire danger-texte"
            onClick={() => void change(null)}
            disabled={busy}
          >
            Enlever l’image
          </button>
        )}
        <button className="secondaire" onClick={onClose}>
          Fermer
        </button>
      </div>
    </Feuille>
  );
}
