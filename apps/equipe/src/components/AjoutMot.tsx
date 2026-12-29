// Ajouter un mot au dictionnaire de l'équipe sans quitter la transcription : Murya le connaît
// aussitôt, et le propose à tout le monde quand quelqu'un l'écrit autrement.

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { guessFrench, readNote, type Sorte } from '@murya/commun';
import { decideWord, type Decision } from '../lib/motsDecides';
import { useTeam } from '../lib/team';

/** « Kwizino » → « kwizino », mais « WhatsApp » et « ONG » restent comme ils sont. */
const lower = (word: string) =>
  word.slice(1) === word.slice(1).toLowerCase() ? word.toLowerCase() : word;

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
              name="sorte"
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
          <label htmlFor="mot-en-francais">
            {sorte === 'modifie' ? 'Le mot français d’origine' : 'Ce mot en français (facultatif)'}
          </label>
          <input
            id="mot-en-francais"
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
  mot,
  marque,
  nom,
  decisions,
  onClose,
  onAdded,
}: {
  /** Le mot tel qu'il est écrit dans le texte. */
  mot: string;
  /** Le mot est déjà marqué [fr] : c'est du français. */
  marque: boolean;
  /** Une majuscule au milieu de la phrase : sans doute un nom propre. */
  nom: boolean;
  decisions: Decision[];
  onClose: () => void;
  onAdded: (spelling: string, sorte: Sorte) => void;
}) {
  const { client, member, langue } = useTeam();
  const known = decisions.find((d) => d.chosen_spelling.toLowerCase() === mot.toLowerCase());
  const before = readNote(known?.note);
  const guess = guessFrench(mot);
  // La majuscule du début de la phrase ne fait pas partie du mot.
  const [spelling, setSpelling] = useState(known?.chosen_spelling ?? (nom ? mot : lower(mot)));
  const [sorte, setSorte] = useState<Sorte>(() => {
    if (known) return before.sorte;
    if (nom) return 'nom';
    if (guess?.modifie) return 'modifie';
    return marque || guess ? 'francais' : 'langue';
  });
  const [francais, setFrancais] = useState(
    before.francais ?? (sorte === 'modifie' ? (guess?.mot ?? '') : ''),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const frame = useRef<HTMLDivElement | null>(null);
  const input = useRef<HTMLInputElement | null>(null);

  // Sur un téléphone, le clavier cacherait les choix : il ne s'ouvre que si on touche la case.
  useEffect(() => {
    const keyboard = matchMedia('(pointer: fine)').matches;
    (keyboard ? input : frame).current?.focus({ preventScroll: true });
    frame.current?.scrollIntoView({ block: 'nearest' });
  }, []);

  function chooseSorte(next: Sorte) {
    setSorte(next);
    // L'origine devinée ne vaut que pour un mot français modifié.
    if (!francais || francais === guess?.mot) {
      setFrancais(next === 'modifie' ? (guess?.mot ?? '') : '');
    }
    setError(null);
    if (next === 'nom') setSpelling(spelling.slice(0, 1).toUpperCase() + spelling.slice(1));
    else if (sorte === 'nom') setSpelling(lower(spelling));
  }

  async function add() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const problem = await decideWord(client, {
      decisions,
      language: langue.code,
      author: member.user_id,
      spelling,
      variants: [mot],
      info: { sorte, francais, reste: '' },
    });
    setBusy(false);
    if (problem) return setError(problem);
    onAdded(spelling.replace(/\s+/g, ' ').trim().normalize('NFC'), sorte);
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
        <label htmlFor="bonne-ecriture">Bonne écriture du mot</label>
        <input
          id="bonne-ecriture"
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
      </div>
      <ChoixSorte
        sorte={sorte}
        onSorte={chooseSorte}
        francais={francais}
        onFrancais={(text) => {
          setFrancais(text);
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
