// Écrire ce qui est dit dans un audio. Murya propose tout de suite la bonne écriture (règles de
// la langue et mots décidés par l'équipe) : la personne la valide d'un clic, ou garde son texte.

import { Fragment, useMemo, type FormEvent, type KeyboardEvent, type RefObject } from 'react';
import { correctOrthography, type DecidedWord } from '@murya/commun';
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
  /** La phrase française : elle aide à reconnaître les mots français restés dans le texte. */
  french: string | null;
  decisions: DecidedWord[];
  saveLabel: string;
  busy: boolean;
  onSave: (text: string) => void;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
}) {
  const { langue } = useTeam();
  const proposal = useMemo(
    () => correctOrthography(value, langue.code, { decisions, french }),
    [value, langue.code, decisions, french],
  );
  const own = oneLine(value);
  const corrected = own !== '' && proposal.texte !== own;
  const ownWords = new Set(own.split(' ').map(bare));

  function save(event?: FormEvent) {
    event?.preventDefault();
    if (own && !busy) onSave(corrected ? proposal.texte : own);
  }

  // Un texte tient sur une seule ligne : « Entrée » valide au lieu d'aller à la ligne.
  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    save();
  }

  return (
    <form className="complement" onSubmit={save}>
      <label htmlFor="texte-audio">{label}</label>
      <textarea
        id="texte-audio"
        ref={inputRef}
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
      {own && (corrected || proposal.a_verifier.length > 0) && (
        <div className="message alerte suggestion-ortho" aria-live="polite">
          {corrected && (
            <>
              <p>Bonne écriture proposée :</p>
              <p className="texte-propose" lang={langue.code}>
                {proposal.texte.split(' ').map((word, i) => (
                  <Fragment key={i}>
                    {i > 0 && ' '}
                    {ownWords.has(bare(word)) ? word : <mark>{word}</mark>}
                  </Fragment>
                ))}
              </p>
            </>
          )}
          {proposal.a_verifier.map((check) => (
            <p key={check} className="a-regarder">
              {check.slice(0, 1).toUpperCase() + check.slice(1)}
            </p>
          ))}
        </div>
      )}
      <div className="boutons">
        <button type="submit" disabled={busy || !own}>
          {corrected ? 'Valider la correction' : saveLabel} <kbd>Entrée</kbd>
        </button>
        {corrected && (
          <>
            <button
              type="button"
              className="secondaire"
              onClick={() => onSave(own)}
              disabled={busy}
            >
              Garder mon texte
            </button>
            <button type="button" className="lien" onClick={() => onChange(proposal.texte)}>
              Modifier la correction
            </button>
          </>
        )}
      </div>
      {corrected && (
        <p className="aide">
          Un mot mal corrigé ? Sa bonne écriture se décide dans Phrases → Mots décidés. Elle vaut
          ensuite partout, aussi à l’export.
        </p>
      )}
    </form>
  );
}
