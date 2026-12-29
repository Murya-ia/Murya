// Écrire ce qui est dit dans un audio. Ce qui est dans la case est ce qui est enregistré : Murya
// propose une écriture (règles de la langue, dictionnaire, mots décidés par l'équipe), la personne
// la prend ou non. Les mots français ne sont jamais corrigés ; un bouton les marque [fr]…[/fr]. Un
// mot que Murya ne connaît pas s'ajoute ici au dictionnaire de l'équipe.

import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import {
  adviseSpelling,
  correctOrthography,
  isName,
  markFrench,
  replaceWord,
  toggleFrench,
  wordAt,
  type Sorte,
} from '@murya/commun';
import type { Decision } from '../lib/motsDecides';
import { useTeam } from '../lib/team';
import { AjoutMot } from './AjoutMot';

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();
/** Mots inconnus montrés à la fois : au-delà, l'écran d'un téléphone ne suffit plus. */
const MAX_UNKNOWN = 4;
const SORTES: Record<Sorte, string> = {
  langue: '',
  francais: ' (mot français)',
  modifie: ' (mot français modifié)',
  nom: ' (nom propre)',
};

/** Le texte, une fois que la personne arrête de taper : rien ne bouge sous ses doigts. */
function useSettled(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), 350);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

const bare = (word: string) => word.toLowerCase().replace(/[.,;:!?…«»"()]/g, '');

export function TexteForm({
  label,
  value,
  onChange,
  french,
  decisions,
  onDecided,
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
  decisions: Decision[];
  /** Un mot vient d'être ajouté : relire la liste de l'équipe. */
  onDecided: () => Promise<void>;
  saveLabel: string;
  busy: boolean;
  onSave: (text: string) => void;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
}) {
  const { langue, has } = useTeam();
  const canDecide = has('verificateur') || has('qualite') || has('admin');
  const ownRef = useRef<HTMLTextAreaElement | null>(null);
  const area = inputRef ?? ownRef;
  const selection = useRef<[number, number] | null>(null);
  const [adding, setAdding] = useState<{ mot: string; marque: boolean; nom: boolean } | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const settled = useSettled(value);
  const proposal = useMemo(() => {
    const rules = correctOrthography(settled, langue.code, { decisions, french });
    const advice = adviseSpelling(rules.texte, langue.code, { decisions, french });
    // Les mots inconnus ont leur propre liste, avec de quoi choisir : on ne les dit pas deux fois.
    const checks = rules.a_verifier.filter(
      (check) => advice.inconnus.length === 0 || !check.startsWith('mots à vérifier'),
    );
    return { ...advice, checks };
  }, [settled, langue.code, decisions, french]);
  const own = oneLine(value);
  const corrected = own !== '' && proposal.texte !== oneLine(settled);
  const ownWords = new Set(oneLine(settled).split(' ').map(bare));
  const borrowed = proposal.francais.map((f) => f.mot);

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

  function startAdding(mot?: string) {
    setAdded(null);
    const input = area.current;
    if (mot) return setAdding({ mot, marque: false, nom: false });
    const at = input && wordAt(value, input.selectionStart, input.selectionEnd);
    if (!at) return input?.focus();
    setAdding({
      mot: value.slice(at.from, at.to),
      marque: value.slice(at.to).startsWith('[/fr]'),
      nom: isName(value, at.from),
    });
  }

  /** Change ce mot seulement ; s'il n'est que dans l'écriture proposée, prend celle-ci avec. */
  function choose(word: string, spelling: string) {
    const changed = replaceWord(value, word, spelling);
    replaceText(changed === value ? replaceWord(proposal.texte, word, spelling) : changed);
  }

  function onAdded(spelling: string, sorte: Sorte) {
    if (!adding) return;
    const { mot, marque } = adding;
    const text = marque
      ? value.replaceAll(`[fr]${mot}[/fr]`, `[fr]${spelling}[/fr]`)
      : replaceWord(value, mot, spelling);
    // On vient de dire que c'est du français : le mot est marqué dans ce texte.
    const isFrench = sorte === 'francais' || sorte === 'modifie';
    replaceText(isFrench ? markFrench(text, [spelling]) : text);
    setAdding(null);
    setAdded(`« ${spelling} »${SORTES[sorte]} est dans le dictionnaire de l’équipe.`);
    void onDecided();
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
        {canDecide && (
          <button
            type="button"
            className="petit secondaire"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => startAdding()}
            disabled={!own}
          >
            + Ajouter un mot
          </button>
        )}
        <span className="aide">
          Touchez un mot dans le texte, puis {canDecide ? 'un bouton' : 'ce bouton'}.
        </span>
      </div>
      {adding && (
        <AjoutMot
          key={adding.mot}
          mot={adding.mot}
          marque={adding.marque}
          nom={adding.nom}
          decisions={decisions}
          onClose={() => {
            setAdding(null);
            area.current?.focus();
          }}
          onAdded={onAdded}
        />
      )}
      {added && (
        <p className="message succes" role="status">
          {added}
        </p>
      )}
      {own && borrowed.length > 0 && (
        <p className="aide mots-reconnus">
          Mots français, gardés tels quels :{' '}
          {proposal.francais.map(({ mot, origine }, i) => (
            <Fragment key={mot}>
              {i > 0 && ', '}
              <strong>{mot}</strong>
              {origine && ` (de « ${origine} »)`}
            </Fragment>
          ))}{' '}
          <button
            type="button"
            className="lien"
            onClick={() => replaceText(markFrench(value, borrowed))}
          >
            {borrowed.length > 1 ? 'Les marquer [fr]' : 'Le marquer [fr]'}
          </button>
        </p>
      )}
      {own && (corrected || proposal.checks.length > 0) && (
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
          {proposal.checks.map((check) => (
            <p key={check} className="a-regarder">
              {check.slice(0, 1).toUpperCase() + check.slice(1)}
              {check.startsWith('mots à vérifier') && '. Du français ? Marquez-le [fr].'}
            </p>
          ))}
        </div>
      )}
      {own && proposal.inconnus.length > 0 && !adding && (
        <div className="mots-inconnus">
          <p>Mots que Murya ne connaît pas</p>
          <ul>
            {proposal.inconnus.slice(0, MAX_UNKNOWN).map(({ mot, propositions }) => (
              <li key={mot} lang={langue.code}>
                <strong>{mot}</strong>
                {propositions.map((choice) => (
                  <button
                    key={choice}
                    type="button"
                    className="proposition"
                    aria-label={`Écrire « ${choice} » au lieu de « ${mot} »`}
                    onClick={() => choose(mot, choice)}
                  >
                    {choice}
                  </button>
                ))}
                {canDecide && (
                  <button
                    type="button"
                    className="lien"
                    aria-label={`Ajouter « ${mot} » au dictionnaire`}
                    onClick={() => startAdding(mot)}
                  >
                    + Ajouter
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p className="aide">
            {proposal.inconnus.length > MAX_UNKNOWN &&
              `Et ${proposal.inconnus.length - MAX_UNKNOWN} de plus. `}
            {proposal.inconnus.some((w) => w.propositions.length > 0) &&
              'Touchez la bonne écriture pour la prendre. '}
            Le mot est juste ? Laissez-le{canDecide && ', ou ajoutez-le'}.
          </p>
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
