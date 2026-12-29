// Ce que l'équipe sait d'un mot qu'elle ajoute au dictionnaire : sa sorte, et ce mot en français.
//   - un mot de la langue (« zanka », en français « enfant ») ;
//   - un mot français dit tel quel (« aider ») ;
//   - un mot français modifié (« cuisino », qui vient de « cuisine ») ;
//   - un nom propre (« Ousmane »).
// C'est écrit en clair dans la note du mot décidé : lisible par tous, et sans changer la base.
// L'export lit la même note (worker/murya_worker/dictionnaire.py) : changer les deux ensemble.

export type Sorte = 'langue' | 'francais' | 'modifie' | 'nom';

export interface WordNote {
  sorte: Sorte;
  /** Ce mot en français : son sens, ou le mot français d'où il vient. */
  francais: string | null;
  /** Le reste de la note, écrit librement par l'équipe. */
  reste: string;
}

const MEANING = 'En français : ';
const CHANGED = 'Mot français modifié : ';
const FRENCH = 'Mot français';
const NAME = 'Nom propre';
const BETWEEN = ' · ';

/** « Mot français modifié : cuisine · entendu à Boukoki » ; rien à noter : null. */
export function writeNote({ sorte, francais, reste }: WordNote): string | null {
  const french = francais?.trim() ?? '';
  const kinds: Record<Sorte, string> = {
    langue: french && MEANING + french,
    francais: FRENCH,
    modifie: CHANGED + french,
    nom: NAME,
  };
  return [kinds[sorte], reste.trim()].filter(Boolean).join(BETWEEN) || null;
}

export function readNote(note: string | null | undefined): WordNote {
  const [kind = '', ...others] = (note ?? '').split(BETWEEN);
  const reste = others.join(BETWEEN);
  if (kind.startsWith(CHANGED)) {
    return { sorte: 'modifie', francais: kind.slice(CHANGED.length), reste };
  }
  if (kind.startsWith(MEANING)) {
    return { sorte: 'langue', francais: kind.slice(MEANING.length), reste };
  }
  if (kind === FRENCH) return { sorte: 'francais', francais: null, reste };
  if (kind === NAME) return { sorte: 'nom', francais: null, reste };
  return { sorte: 'langue', francais: null, reste: note ?? '' };
}
