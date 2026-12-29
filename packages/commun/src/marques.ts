// Marques que l'équipe met dans un texte : [fr]voisin[/fr] pour un mot dit en français, et
// [bruit], [rire], [inaudible] pour ce qu'on entend à côté des mots. Elles font partie du texte
// gardé ; l'export donne le texte avec et sans elles.

/** Mêmes motifs, écrits pareil, dans worker/murya_worker/orthographe.py. */
export const FRENCH_TAG = String.raw`\[ *(/?) *fr *\]`;
export const FRENCH_MARK = String.raw`\[fr\] *((?:(?!\[/?fr\]).)*?) *\[/fr\]`;
export const SOUND_MARK = String.raw`\[ *(bruit|rire|inaudible) *\]`;

const OPEN = '[fr]';
const CLOSE = '[/fr]';
const LETTER = /[\p{L}\p{M}'’-]/u;

export interface Edited {
  text: string;
  /** Où remettre le curseur (ou la sélection). */
  start: number;
  end: number;
}

/** Morceaux d'un texte, pour montrer les mots français en couleur au lieu des crochets. */
export function splitFrench(text: string): { texte: string; francais: boolean }[] {
  const parts: { texte: string; francais: boolean }[] = [];
  let last = 0;
  for (const match of text.matchAll(new RegExp(FRENCH_MARK, 'giu'))) {
    if (match.index > last) parts.push({ texte: text.slice(last, match.index), francais: false });
    parts.push({ texte: match[1] ?? '', francais: true });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ texte: text.slice(last), francais: false });
  return parts;
}

/** La marque [fr]…[/fr] qui contient cet endroit du texte, s'il y en a une. */
function markAround(text: string, start: number, end: number) {
  for (const match of text.matchAll(new RegExp(FRENCH_MARK, 'giu'))) {
    const to = match.index + match[0].length;
    if (match.index <= start && end <= to) return { from: match.index, to, inside: match[1] ?? '' };
  }
  return null;
}

/**
 * Marque en français le mot sous le curseur, le mot qu'on vient d'écrire, ou la sélection. Déjà
 * marqué : la marque s'enlève. Rien à marquer : null.
 */
export function toggleFrench(text: string, start: number, end: number): Edited | null {
  const around = markAround(text, start, end);
  if (around) {
    return {
      text: text.slice(0, around.from) + around.inside + text.slice(around.to),
      start: around.from,
      end: around.from + around.inside.length,
    };
  }
  const word = wordAt(text, start, end);
  if (!word) return null;
  const { from, to } = word;
  const after = from + OPEN.length + (to - from) + CLOSE.length;
  return {
    text: text.slice(0, from) + OPEN + text.slice(from, to) + CLOSE + text.slice(to),
    start: after,
    end: after,
  };
}

/** Le mot sous le curseur, celui qu'on vient d'écrire, ou les mots sélectionnés. */
export function wordAt(
  text: string,
  start: number,
  end: number,
): { from: number; to: number } | null {
  let from = start;
  let to = end;
  if (from === to) {
    // Juste après un espace : c'est le mot d'avant, celui qu'on vient d'écrire.
    const touches = LETTER.test(text.charAt(from)) || LETTER.test(text.charAt(from - 1));
    if (!touches) while (from > 0 && /\s/.test(text.charAt(from - 1))) from--;
    to = from;
  } else {
    while (from < to && !LETTER.test(text.charAt(from))) from++;
    while (to > from && !LETTER.test(text.charAt(to - 1))) to--;
    if (from === to) return null;
  }
  while (from > 0 && LETTER.test(text.charAt(from - 1))) from--;
  while (to < text.length && LETTER.test(text.charAt(to))) to++;
  const word = text.slice(from, to);
  // Une sélection à cheval sur une marque : on ne devine pas.
  if (!word || /[[\]]/.test(text.slice(from, to))) return null;
  // Le mot est entre crochets ([bruit]…) : ce n'est pas un mot dit.
  if (text.charAt(from - 1) === '[' || text.charAt(from - 1) === '/') return null;
  return { from, to };
}

/** Marque d'un coup tous ces mots, partout où ils ne le sont pas encore. */
export function markFrench(text: string, words: string[]): string {
  const wanted = new Set(words.map((word) => word.toLowerCase()));
  return splitFrench(text)
    .map((part) =>
      part.francais
        ? OPEN + part.texte + CLOSE
        : part.texte.replace(/[\p{L}\p{M}]+/gu, (word) =>
            wanted.has(word.toLowerCase()) ? OPEN + word + CLOSE : word,
          ),
    )
    .join('');
}
