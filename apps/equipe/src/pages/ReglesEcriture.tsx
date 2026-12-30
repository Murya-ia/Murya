// Règles d'écriture de la langue (page Phrases) : celles de l'orthographe officielle, à essayer
// tout de suite avec une phrase, et les mots décidés par l'équipe. À l'écoute, Murya propose la
// bonne écriture ; à l'export, elle est appliquée aux mots de la langue, jamais aux mots français.

import { useDeferredValue, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  adviseText,
  correctOrthography,
  orthographyRules,
  readNote,
  type Sorte,
} from '@murya/commun';
import { ChoixSorte } from '../components/AjoutMot';
import { MotsAAjouter } from '../components/MotsSignales';
import { decideWord, replaced, useDecidedWords, type Decision } from '../lib/motsDecides';
import { errorText, useTeam } from '../lib/team';

/** Toujours la même liste vide, le temps que les mots décidés arrivent. */
const NONE: Decision[] = [];

export function ReglesEcriture() {
  const { decisions, reload } = useDecidedWords();
  return (
    <>
      <OfficialRules decisions={decisions ?? NONE} onDecided={reload} />
      <DecidedWords decisions={decisions} onChanged={() => void reload()} />
    </>
  );
}

function OfficialRules({
  decisions,
  onDecided,
}: {
  decisions: Decision[];
  onDecided: () => Promise<void>;
}) {
  const { langue } = useTeam();
  const rules = useMemo(() => orthographyRules(langue.code), [langue.code]);
  const [text, setText] = useState('');
  const result = useMemo(
    () => correctOrthography(text, langue.code, { decisions }),
    [text, langue.code, decisions],
  );
  const settled = useDeferredValue(text);
  const { inconnus, a_verifier } = useMemo(
    () => adviseText(settled, langue.code, { decisions }),
    [settled, langue.code, decisions],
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
            {a_verifier.map((check) => (
              <p key={check} className="a-regarder">
                {check.slice(0, 1).toUpperCase() + check.slice(1)}
              </p>
            ))}
          </div>
        )}
        <MotsAAjouter inconnus={inconnus} decisions={decisions} onDecided={onDecided} />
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

const SORTES: Record<Sorte, string> = {
  langue: '',
  francais: 'mot français',
  modifie: 'mot français modifié',
  nom: 'nom propre',
};

/** Mots décidés (spec §5.2) : ceux qui écoutent ajoutent ; responsable qualité et admins retirent. */
function DecidedWords({
  decisions,
  onChanged,
}: {
  decisions: Decision[] | null;
  onChanged: () => void;
}) {
  const { client, member, has, langue } = useTeam();
  const canRemove = has('qualite') || has('admin');
  const canEdit = canRemove || has('verificateur');
  const [spelling, setSpelling] = useState('');
  const [variants, setVariants] = useState('');
  const [note, setNote] = useState('');
  const [sorte, setSorte] = useState<Sorte>('langue');
  const [francais, setFrancais] = useState('');
  const field = useRef<HTMLInputElement | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function add(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const problem = await decideWord(client, {
      decisions: decisions ?? [],
      language: langue.code,
      author: member.user_id,
      spelling,
      variants: variants.split(','),
      info: { sorte, francais, reste: note },
    });
    if (problem) return setError(problem);
    setSpelling('');
    setVariants('');
    setNote('');
    setSorte('langue');
    setFrancais('');
    onChanged();
  }

  /** Reprend un mot dans les cases, pour le compléter. */
  function edit(decision: Decision) {
    const info = readNote(decision.note);
    setSpelling(decision.chosen_spelling);
    setVariants(replaced(decision).join(', '));
    setSorte(info.sorte);
    setFrancais(info.francais ?? '');
    setNote(info.reste);
    setError(null);
    // La case peut être loin au-dessus de la liste : on y va en douceur.
    field.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    field.current?.focus({ preventScroll: true });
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
        Le dictionnaire de l’équipe : un mot que Murya ne connaît pas, un mot écrit de plusieurs
        façons, ou un mot emprunté au français. Décidez une fois de la bonne écriture : Murya la
        propose à tout le monde, et remplace les autres dans les prochains exports. On peut aussi
        ajouter un mot en transcrivant, avec « + Ajouter un mot ». L’export en fait un vrai petit
        dictionnaire : le mot, et ce mot en français.
      </p>
      {canEdit && (
        <form className="ligne-formulaire mots-decides" onSubmit={(e) => void add(e)}>
          <div>
            <label htmlFor="retenue">Bonne écriture</label>
            <input
              id="retenue"
              ref={field}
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
          <ChoixSorte
            sorte={sorte}
            onSorte={setSorte}
            francais={francais}
            onFrancais={setFrancais}
          />
          <button type="submit">Enregistrer le mot</button>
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
                <th>En français</th>
                <th>Écritures remplacées</th>
                <th>Note</th>
                <th>Décidé le</th>
                {canEdit && <th aria-label="Actions" />}
              </tr>
            </thead>
            <tbody>
              {decisions.map((d) => {
                const info = readNote(d.note);
                return (
                  <tr key={d.id}>
                    <td className="titre-ligne-tableau">
                      <strong lang={langue.code}>{d.chosen_spelling}</strong>
                      {info.sorte !== 'langue' && (
                        <small className="sorte">{SORTES[info.sorte]}</small>
                      )}
                    </td>
                    <td data-label="En français" lang="fr">
                      {info.francais ?? (info.sorte === 'francais' ? d.chosen_spelling : '—')}
                    </td>
                    <td data-label="Remplace" lang={langue.code}>
                      {replaced(d).join(', ') || '—'}
                    </td>
                    <td data-label="Note">{info.reste || '—'}</td>
                    <td data-label="Décidé le">
                      {new Date(d.decided_at).toLocaleDateString('fr-FR')}
                    </td>
                    {canEdit && (
                      <td className="actions">
                        <button className="petit lien" onClick={() => edit(d)}>
                          Compléter
                        </button>
                        {canRemove && (
                          <button className="petit lien" onClick={() => void remove(d)}>
                            Retirer
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
