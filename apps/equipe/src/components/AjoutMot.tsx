// Ajouter un mot au dictionnaire de l'équipe sans quitter la page : Murya le connaît aussitôt, et
// le propose à tout le monde quand quelqu'un l'écrit autrement. La fiche s'ouvre avec un mot du
// texte, ou vide ; Murya devine la sorte du mot, la personne garde ou change.

import {
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { guessWord, readNote, type Sorte, type WordGuess } from '@murya/commun';
import { decideWord, type Decision } from '../lib/motsDecides';
import { useTeam } from '../lib/team';

/** « Kwizino » → « kwizino », mais « WhatsApp » et « ONG » restent comme ils sont. */
const lower = (word: string) =>
  word.slice(1) === word.slice(1).toLowerCase() ? word.toLowerCase() : word;
const capital = (word: string) => word.slice(0, 1).toUpperCase() + word.slice(1);
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim().normalize('NFC');

/** Pendant l'ajout d'un mot, les raccourcis du clavier ne décident rien pour l'audio. */
export const isAddingWord = () => document.querySelector('.ajout-mot') !== null;

const SORTES: Record<Sorte, string> = {
  langue: '',
  francais: ' (mot français)',
  modifie: ' (mot français modifié)',
  nom: ' (nom propre)',
};
/** Ce que l'on dit quand un mot vient d'être ajouté. */
export const addedMessage = (spelling: string, sorte: Sorte) =>
  `« ${spelling} »${SORTES[sorte]} est dans le dictionnaire de l’équipe.`;

/** La sorte du mot, et ce mot en français. */
export function ChoixSorte({
  sorte,
  onSorte,
  francais,
  onFrancais,
}: {
  sorte: Sorte;
  onSorte: (sorte: Sorte) => void;
  francais: string;
  onFrancais: (francais: string) => void;
}) {
  const { langue } = useTeam();
  const id = useId();
  const name = langue.name_fr.toLowerCase();
  const choices: [Sorte, string, string][] = [
    ['langue', `Mot ${name}`, 'Un mot de la langue.'],
    ['francais', 'Mot français', 'Dit tel quel, comme «\u00a0aider\u00a0».'],
    ['modifie', 'Mot français modifié', 'Comme «\u00a0cuisino\u00a0», de «\u00a0cuisine\u00a0».'],
    ['nom', 'Nom propre', 'Une personne, une ville… «\u00a0Ousmane\u00a0».'],
  ];
  return (
    <>
      <fieldset className="choix-sorte">
        <legend>C’est un…</legend>
        {choices.map(([value, label, help]) => (
          <label key={value} className={sorte === value ? 'choisi' : undefined}>
            <input
              type="radio"
              name={`${id}-sorte`}
              checked={sorte === value}
              onChange={() => onSorte(value)}
            />
            <span>
              <strong>{label}</strong>
              <small>{help}</small>
            </span>
          </label>
        ))}
      </fieldset>
      {(sorte === 'langue' || sorte === 'modifie') && (
        <div>
          <label htmlFor={`${id}-francais`}>
            {sorte === 'modifie' ? 'Le mot français d’origine' : 'Ce mot en français (facultatif)'}
          </label>
          <input
            id={`${id}-francais`}
            value={francais}
            onChange={(e) => onFrancais(e.target.value)}
            placeholder={sorte === 'modifie' ? 'cuisine' : 'enfant'}
            lang="fr"
            autoCapitalize="off"
          />
        </div>
      )}
    </>
  );
}

export function AjoutMot({
  mot = '',
  marque = false,
  nom = false,
  french = null,
  decisions,
  onClose,
  onAdded,
}: {
  /** Le mot tel qu'il est écrit dans le texte ; vide : la personne l'écrit elle-même. */
  mot?: string;
  /** Le mot est déjà marqué [fr] : c'est du français. */
  marque?: boolean;
  /** Une majuscule au milieu de la phrase : sans doute un nom propre. */
  nom?: boolean;
  /** La phrase française : elle aide à deviner de quel mot il vient. */
  french?: string | null;
  decisions: Decision[];
  onClose: () => void;
  onAdded: (spelling: string, sorte: Sorte) => void;
}) {
  const { client, member, langue } = useTeam();
  const id = useId();
  const same = (word: string) =>
    decisions.find((d) => d.chosen_spelling.toLowerCase() === word.toLowerCase());
  // La majuscule du début de la phrase ne fait pas partie du mot.
  const [spelling, setSpelling] = useState(
    () => same(mot)?.chosen_spelling ?? (nom ? mot : lower(mot)),
  );
  const [variants, setVariants] = useState(mot ? [mot] : []);
  // Ce que la personne a choisi elle-même ; sinon, ce que Murya devine.
  const [chosen, setChosen] = useState<Sorte | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const frame = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLInputElement | null>(null);

  // Deviner prend un instant sur un téléphone modeste : la case reste fluide pendant ce temps.
  const word = useDeferredValue(mot || oneLine(spelling));
  const known = same(word);
  const guess = useMemo(
    () => guessWord(word, langue.code, { decisions, french }),
    [word, langue.code, decisions, french],
  );
  const before = readNote(known?.note);
  const looksName = nom || (!mot && word !== lower(word) && capital(lower(word)) === word);
  const sorte = chosen ?? guessedSorte();
  const francais =
    typed ??
    (sorte === before.sorte ? before.francais : null) ??
    (sorte === 'modifie' ? (guess.francais?.mot ?? '') : '');
  const asFrench = guess.entendus.filter((h) => h.ecriture !== spelling.toLowerCase());

  function guessedSorte(): Sorte {
    if (known) return before.sorte;
    if (nom) return 'nom';
    if (guess.francais) return guess.francais.modifie ? 'modifie' : 'francais';
    if (marque) return 'francais';
    return looksName ? 'nom' : 'langue';
  }

  // Sur un téléphone, le clavier cacherait les choix : il ne s'ouvre que si on touche la case,
  // ou si le mot est à écrire.
  useEffect(() => {
    const keyboard = !mot || matchMedia('(pointer: fine)').matches;
    (keyboard ? input : frame).current?.focus({ preventScroll: true });
    frame.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [mot]);

  function chooseSorte(next: Sorte) {
    setChosen(next);
    setError(null);
    if (next === 'nom') setSpelling(capital(spelling));
    else if (sorte === 'nom') setSpelling(lower(spelling));
  }

  /** Prend l'écriture du français ; celle d'avant sera remplacée par elle. */
  function writeAsFrench(heard: WordGuess['entendus'][number]) {
    const old = oneLine(spelling);
    if (old) setVariants([...variants, old]);
    setSpelling(heard.ecriture);
    setChosen(heard.modifie ? 'modifie' : 'francais');
    setTyped(heard.modifie ? heard.mot : '');
    setError(null);
  }

  async function add() {
    const good = oneLine(spelling);
    if (busy || !good) return;
    setBusy(true);
    setError(null);
    const problem = await decideWord(client, {
      decisions,
      language: langue.code,
      author: member.user_id,
      spelling: good,
      variants,
      info: { sorte, francais, reste: '' },
    });
    setBusy(false);
    if (problem) return setError(problem);
    onAdded(good, sorte);
  }

  // Ce cadre est dans le formulaire du texte : « Entrée » ajoute le mot, sans enregistrer le texte.
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault();
      void add();
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
    }
  }

  return (
    <div
      className="ajout-mot"
      role="group"
      aria-label="Ajouter un mot"
      ref={frame}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <div>
        <label htmlFor={`${id}-ecriture`}>
          {mot ? 'Bonne écriture du mot' : 'Le mot, bien écrit'}
        </label>
        <input
          id={`${id}-ecriture`}
          ref={input}
          value={spelling}
          onChange={(e) => {
            setSpelling(e.target.value);
            setError(null);
          }}
          lang={langue.code}
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
        />
        {asFrench.length > 0 && (
          <p className="ecritures-francaises">
            Écrit comme en français :{' '}
            {asFrench.map((heard) => (
              <button
                key={heard.ecriture}
                type="button"
                className="proposition francais"
                onClick={() => writeAsFrench(heard)}
              >
                {heard.ecriture}
              </button>
            ))}
          </p>
        )}
        {word && (known || guess.connu) && (
          <p className="aide">
            {known
              ? 'Ce mot est déjà dans le dictionnaire de l’équipe : vous pouvez le compléter.'
              : 'Murya connaît déjà ce mot. Vous pouvez quand même dire ce que c’est.'}
          </p>
        )}
      </div>
      <ChoixSorte
        sorte={sorte}
        onSorte={chooseSorte}
        francais={francais}
        onFrancais={(text) => {
          setTyped(text);
          setError(null);
        }}
      />
      {error && (
        <p className="message erreur" role="alert">
          {error}
        </p>
      )}
      <div className="boutons">
        <button type="button" disabled={busy || !spelling.trim()} onClick={() => void add()}>
          Ajouter pour toute l’équipe
        </button>
        <button type="button" className="secondaire" onClick={onClose}>
          Annuler
        </button>
      </div>
    </div>
  );
}
