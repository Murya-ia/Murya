// Écrire ce qui est dit dans un audio. Ce qui est dans la case est ce qui est enregistré : Murya
// propose une écriture (règles de la langue, mots décidés par l'équipe), la personne la prend ou
// non. Les mots français ne sont jamais corrigés ; un bouton les marque [fr]…[/fr].

import {
  Fragment,
  useLayoutEffect,
  useMemo,
  useRef,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { correctOrthography, markFrench, toggleFrench, type DecidedWord } from '@murya/commun';
import { useTeam } from '../lib/team';

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();
const bare = (word: string) => word.toLowerCase().replace(/[.,;:!?…«»"()]/g, '');

export function TexteForm({
  label,
  value,
  onChange,
  french,
  decisions,
  saveLabel,
  busy,
  onSave,
  inputRef,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** La phrase française : elle aide à reconnaître les mots français dits dans l'audio. */
  french: string | null;
  decisions: DecidedWord[];
  saveLabel: string;
  busy: boolean;
  onSave: (text: string) => void;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
}) {
  const { langue } = useTeam();
  const ownRef = useRef<HTMLTextAreaElement | null>(null);
  const area = inputRef ?? ownRef;
  const selection = useRef<[number, number] | null>(null);
  const proposal = useMemo(
    () => correctOrthography(value, langue.code, { decisions, french }),
    [value, langue.code, decisions, french],
  );
  const own = oneLine(value);
  const corrected = own !== '' && proposal.texte !== own;
  const ownWords = new Set(own.split(' ').map(bare));

  // Après une marque, React réécrit la case : on remet le curseur où il était.
  useLayoutEffect(() => {
    if (!selection.current) return;
    area.current?.setSelectionRange(...selection.current);
    selection.current = null;
  }, [value, area]);

  function save(event?: FormEvent) {
    event?.preventDefault();
    if (own && !busy) onSave(own);
  }

  // Un texte tient sur une seule ligne : « Entrée » enregistre au lieu d'aller à la ligne.
  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    save();
  }

  function replaceText(text: string) {
    onChange(text);
    area.current?.focus();
  }

  function markWord() {
    const input = area.current;
    if (!input) return;
    const edited = toggleFrench(value, input.selectionStart, input.selectionEnd);
    if (edited) {
      selection.current = [edited.start, edited.end];
      onChange(edited.text);
    }
    input.focus();
  }

  return (
    <form className="complement" onSubmit={save}>
      <label htmlFor="texte-audio">{label}</label>
      <textarea
        id="texte-audio"
        ref={area}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        rows={2}
        lang={langue.code}
        // Sans la correction automatique du téléphone, qui remplace les mots par du français.
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
      />
      <div className="outils-texte">
        <button
          type="button"
          className="petit secondaire"
          // Garde le curseur dans la case, et le clavier ouvert sur un téléphone.
          onMouseDown={(e) => e.preventDefault()}
          onClick={markWord}
          disabled={!own}
        >
          Mot français <span className="etiquette-fr">[fr]</span>
        </button>
        <span className="aide">Touchez un mot dans le texte, puis ce bouton.</span>
      </div>
      {own && proposal.francais.length > 0 && (
        <p className="aide mots-reconnus">
          Mots français, gardés tels quels : <strong>{proposal.francais.join(', ')}</strong>{' '}
          <button
            type="button"
            className="lien"
            onClick={() => replaceText(markFrench(value, proposal.francais))}
          >
            {proposal.francais.length > 1 ? 'Les marquer [fr]' : 'Le marquer [fr]'}
          </button>
        </p>
      )}
      {own && (corrected || proposal.a_verifier.length > 0) && (
        <div className="message alerte suggestion-ortho" aria-live="polite">
          {corrected && (
            <>
              <p>Écriture proposée :</p>
              <p className="texte-propose" lang={langue.code}>
                {proposal.texte.split(' ').map((word, i) => (
                  <Fragment key={i}>
                    {i > 0 && ' '}
                    {ownWords.has(bare(word)) ? word : <mark>{word}</mark>}
                  </Fragment>
                ))}
              </p>
              <button
                type="button"
                className="petit secondaire"
                onClick={() => replaceText(proposal.texte)}
              >
                Prendre cette écriture
              </button>
            </>
          )}
          {proposal.a_verifier.map((check) => (
            <p key={check} className="a-regarder">
              {check.slice(0, 1).toUpperCase() + check.slice(1)}
              {check.startsWith('mots à vérifier') && '. Du français ? Marquez-le [fr].'}
            </p>
          ))}
        </div>
      )}
      <div className="boutons">
        <button type="submit" disabled={busy || !own}>
          {saveLabel} <kbd>Entrée</kbd>
        </button>
      </div>
      {corrected && (
        <p className="aide">
          Murya enregistre ce que vous avez écrit, sans le changer. Une écriture mal proposée ? Elle
          se décide dans Phrases → Mots décidés.
        </p>
      )}
    </form>
  );
}
