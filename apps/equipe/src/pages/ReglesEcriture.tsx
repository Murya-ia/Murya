// Règles d'écriture de la langue (page Phrases) : celles de l'orthographe officielle, à essayer
// tout de suite avec une phrase, et les mots décidés par l'équipe. À l'écoute, Murya propose la
// bonne écriture ; à l'export, elle est appliquée aux mots de la langue, jamais aux mots français.

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { correctOrthography, orthographyRules } from '@murya/commun';
import { errorText, useTeam } from '../lib/team';

interface Decision {
  id: number;
  word: string;
  chosen_spelling: string;
  rejected_variants: string[];
  note: string | null;
  decided_at: string;
}

const clean = (text: string) => text.replace(/\s+/g, ' ').trim().normalize('NFC');
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Les écritures qu'un mot décidé remplace. */
const replaced = (d: Decision) =>
  [...new Set([d.word, ...d.rejected_variants])].filter((w) => !same(w, d.chosen_spelling));

export function ReglesEcriture() {
  const { client, langue } = useTeam();
  const [decisions, setDecisions] = useState<Decision[] | null>(null);

  const load = useCallback(async () => {
    const { data } = await client
      .from('orthography_decisions')
      .select('id, word, chosen_spelling, rejected_variants, note, decided_at')
      .eq('language_code', langue.code)
      .order('word');
    setDecisions((data as Decision[]) ?? []);
  }, [client, langue.code]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <>
      <OfficialRules decisions={decisions ?? []} />
      <DecidedWords decisions={decisions} onChanged={() => void load()} />
    </>
  );
}

function OfficialRules({ decisions }: { decisions: Decision[] }) {
  const { langue } = useTeam();
  const rules = useMemo(() => orthographyRules(langue.code), [langue.code]);
  const [text, setText] = useState('');
  const result = useMemo(
    () => correctOrthography(text, langue.code, { decisions }),
    [text, langue.code, decisions],
  );
  const name = langue.name_fr.toLowerCase();
  if (rules.length === 0) return null;

  return (
    <section className="carte">
      <h2>Règles d’écriture · {name}</h2>
      <p className="aide">
        Murya connaît l’orthographe officielle (arrêtés de 1999). À l’écoute, il propose la bonne
        écriture ; à l’export, il l’applique aux mots en {name}. Les mots français dits dans l’audio
        (« voisin », « porte ») ne sont jamais changés. Ce que l’équipe a écrit reste gardé à côté.
      </p>
      <div className="complement">
        <label htmlFor="essai-regles">Essayez : écrivez une phrase comme elle vient</label>
        <input
          id="essai-regles"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={`Par exemple : ${rules[rules.length - 1]?.exemple}`}
          lang={langue.code}
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
        />
        {text.trim() && (
          <div className="message succes suggestion-ortho" aria-live="polite">
            <p className="texte-propose" lang={langue.code}>
              {result.texte}
            </p>
            {result.francais.length > 0 && (
              <p>Mots français, gardés tels quels : {result.francais.join(', ')}</p>
            )}
            {result.a_verifier.map((check) => (
              <p key={check} className="a-regarder">
                {check.slice(0, 1).toUpperCase() + check.slice(1)}
              </p>
            ))}
          </div>
        )}
      </div>
      <details className="mesures regles">
        <summary>Voir les {rules.length} règles</summary>
        <div className="tableau-defilant">
          <table className="tableau empile">
            <thead>
              <tr>
                <th>On écrit</th>
                <th>Au lieu de</th>
                <th>Exemple</th>
              </tr>
            </thead>
            <tbody>
              {rules.map((rule) => (
                <tr key={rule.on_ecrit}>
                  <td className="titre-ligne-tableau">
                    <strong>{rule.on_ecrit}</strong>
                  </td>
                  <td data-label="Au lieu de">{rule.au_lieu_de}</td>
                  <td data-label="Exemple" lang={langue.code}>
                    <span>
                      <s>{rule.exemple}</s> → <strong>{rule.corrige}</strong>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

/** Mots décidés (spec §5.2) : tenus par le responsable qualité et les admins. */
function DecidedWords({
  decisions,
  onChanged,
}: {
  decisions: Decision[] | null;
  onChanged: () => void;
}) {
  const { client, member, has, langue } = useTeam();
  const canEdit = has('qualite') || has('admin');
  const [spelling, setSpelling] = useState('');
  const [variants, setVariants] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function add(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const good = clean(spelling);
    const others = variants
      .split(',')
      .map(clean)
      .filter((word) => word && !same(word, good));
    const known = decisions?.find((d) => same(d.chosen_spelling, good));
    // Un mot ne peut pas être à la fois bien écrit sur une ligne et remplacé sur une autre.
    const clash = decisions?.find(
      (d) =>
        d !== known &&
        [d.chosen_spelling, ...replaced(d)].some((w) => [good, ...others].some((x) => same(w, x))),
    );
    if (clash) {
      return setError(
        `Déjà décidé : « ${clash.chosen_spelling} » remplace « ${replaced(clash).join(' », « ')} ». ` +
          'Retirez d’abord cette ligne si vous changez d’avis.',
      );
    }
    const values = {
      chosen_spelling: good,
      rejected_variants: [...new Set([...(known ? replaced(known) : []), ...others])],
      note: note.trim() || known?.note || null,
      decided_by: member.user_id,
      decided_at: new Date().toISOString(),
    };
    const table = client.from('orthography_decisions');
    const { error: writeError } = known
      ? await table.update(values).eq('id', known.id)
      : await table.insert({ ...values, language_code: langue.code, word: good });
    if (writeError) return setError(errorText(writeError));
    setSpelling('');
    setVariants('');
    setNote('');
    onChanged();
  }

  async function remove(decision: Decision) {
    if (!confirm(`Retirer « ${decision.chosen_spelling} » des mots décidés ?`)) return;
    setError(null);
    const { error: deleteError } = await client
      .from('orthography_decisions')
      .delete()
      .eq('id', decision.id);
    if (deleteError) return setError(errorText(deleteError));
    onChanged();
  }

  return (
    <section className="carte">
      <h2>Mots décidés</h2>
      <p className="aide">
        Pour un mot que l’équipe écrit de plusieurs façons, ou un mot emprunté au français : décidez
        une fois de la bonne écriture. Murya remplace ensuite les autres partout, à l’écoute et dans
        les prochains exports.
      </p>
      {canEdit && (
        <form className="ligne-formulaire mots-decides" onSubmit={(e) => void add(e)}>
          <div>
            <label htmlFor="retenue">Bonne écriture</label>
            <input
              id="retenue"
              value={spelling}
              onChange={(e) => setSpelling(e.target.value)}
              required
              lang={langue.code}
              autoCapitalize="off"
              spellCheck={false}
            />
          </div>
          <div>
            <label htmlFor="variantes">Écritures à remplacer (séparées par des virgules)</label>
            <input
              id="variantes"
              value={variants}
              onChange={(e) => setVariants(e.target.value)}
              lang={langue.code}
              autoCapitalize="off"
              spellCheck={false}
            />
          </div>
          <div>
            <label htmlFor="note">Note (facultatif)</label>
            <input id="note" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <button type="submit">Ajouter</button>
        </form>
      )}
      {error && <p className="message erreur">{error}</p>}
      {decisions && decisions.length === 0 && (
        <p className="aide">Aucun mot décidé pour le moment.</p>
      )}
      {decisions && decisions.length > 0 && (
        <div className="tableau-defilant">
          <table className="tableau empile">
            <thead>
              <tr>
                <th>Bonne écriture</th>
                <th>Écritures remplacées</th>
                <th>Note</th>
                <th>Décidé le</th>
                {canEdit && <th aria-label="Actions" />}
              </tr>
            </thead>
            <tbody>
              {decisions.map((d) => (
                <tr key={d.id}>
                  <td className="titre-ligne-tableau" lang={langue.code}>
                    <strong>{d.chosen_spelling}</strong>
                  </td>
                  <td data-label="Remplace" lang={langue.code}>
                    {replaced(d).join(', ') || '—'}
                  </td>
                  <td data-label="Note">{d.note || '—'}</td>
                  <td data-label="Décidé le">
                    {new Date(d.decided_at).toLocaleDateString('fr-FR')}
                  </td>
                  {canEdit && (
                    <td className="actions">
                      <button className="petit lien" onClick={() => void remove(d)}>
                        Retirer
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
