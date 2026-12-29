// Dictionnaire commun : les quatre personnes qui écoutent écrivent le même mot de la même façon.
//
// Après les règles de lettres (orthography.ts), chaque mot est cherché dans le dictionnaire de la
// langue (dictionnaire-dje.json, fabriqué par scripts/dictionnaire.py à partir de recueils libres) :
//   1. un mot connu ne change jamais, un mot marqué [fr] non plus ;
//   2. « kwara » se prononce comme « kwaara », seul mot connu à ce son : c'est la même chose, écrite
//      autrement → on propose « kwaara ». Pareil pour « haykulu » → « hay kulu », « reseau » → « réseau » ;
//   3. dans le doute (mot court, autre écriture courante, plusieurs mots possibles, une lettre
//      d'écart), on montre les mots possibles, et la personne touche le bon.
//
// Rien n'est jamais remplacé tout seul dans un texte validé : la personne qui écoute décide. C'est
// pourquoi l'export n'utilise pas ce fichier : un mot inconnu peut être un vrai mot d'un quartier
// ou d'un village, et on écrit ce qui est dit.
//
// L'équipe complète le dictionnaire en transcrivant (« + Ajouter ») : ses mots, les « mots
// décidés », comptent ici comme des mots sûrs, et Murya les propose dès l'audio suivant.

import dictionary from './dictionnaire-dje.json';
import { readNote } from './origine';
import { FRENCH_MARK, SOUND_MARK } from './marques';
import { frenchForms, simple, frenchPart, type DecidedWord } from './orthography';
import rulesFile from './orthographe.json';

export interface SpellingAdvice {
  /** Le texte avec les écritures sûres. */
  texte: string;
  /** Mots que le dictionnaire n'a pas, et les mots connus qui leur ressemblent (ou aucun). */
  inconnus: { mot: string; propositions: string[] }[];
  /** Mots français pas encore marqués [fr] ; `origine` : « cuisine », pour « cuisino ». */
  francais: { mot: string; origine: string | null }[];
}

interface Words {
  /** Mot → sa fréquence (puissance de 2). */
  level: Map<string, number>;
  /** Son → les mots qui se prononcent ainsi, du plus au moins fréquent. */
  bySound: Map<string, string[]>;
  /** « hay+kulu » → fréquence de la suite. */
  pairs: Map<string, number>;
  /** Autres écritures vues dans les recueils → fréquence. */
  seen: Map<string, number>;
  /** Mots déjà cherchés : la même réponse, sans refaire le calcul à chaque lettre tapée. */
  known: Map<string, Advice>;
  /** Mots français de l'équipe → le mot d'origine, ou null s'il se dit tel quel. */
  french: Map<string, string | null>;
}

const LETTERS = String.raw`[a-z\u00c0-\u024f\u0250-\u02af\u0300-\u036f\u1e00-\u1eff]+`;
/** Fréquences en puissances de 2 : 8 fois plus courant que l'autre écriture, on est sûr de nous.
 *  Séparer un mot en deux demande plus : 16 fois. */
const SURE = 3;
const SURE_SPLIT = 4;
const MAX_CHOICES = 3;
/** Un mot ajouté par l'équipe vaut un mot très courant. */
const TEAM_LEVEL = 12;

/** Deux écritures du même mot ont le même « son » (même calcul dans scripts/dictionnaire.py). */
export function sound(word: string): string {
  return word
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[ŋɲ]/g, 'n')
    .replace(/(.)\1/g, '$1')
    .replace(/m(?=[bp])/g, 'n')
    .replace(/sh/g, 's')
    .replace(/ch/g, 'c')
    .replace(/([kg])way(?![aeiou])/g, '$1oy')
    .replace(/ay(?![aeiou])/g, 'ey');
}

/** « 14 » : "boro iri", « 13 » : "…" → chaque mot et sa fréquence, du plus au moins fréquent. */
const levels = (groups: Record<string, string>) =>
  new Map(
    Object.entries(groups)
      .sort((a, b) => +b[0] - +a[0])
      .flatMap(([n, list]) => list.split(' ').map((word) => [word, +n] as const)),
  );

const loaded = new Map<string, Words>();
function wordsOf(language: string): Words | null {
  if (language !== 'dje') return null; // les autres langues auront leur dictionnaire
  let words = loaded.get(language);
  if (!words) {
    const level = levels(dictionary.mots);
    const bySound = new Map<string, string[]>();
    for (const word of level.keys()) {
      const same = bySound.get(sound(word));
      if (same) same.push(word);
      else bySound.set(sound(word), [word]);
    }
    words = {
      level,
      bySound,
      pairs: levels(dictionary.suites),
      seen: levels(dictionary.autres),
      known: new Map(),
      french: new Map(),
    };
    loaded.set(language, words);
  }
  return words;
}

const NO_DECISION: DecidedWord[] = [];
const withTeam = new WeakMap<DecidedWord[], Words>();

/** Le dictionnaire de la langue, avec les mots décidés par l'équipe. */
function wordsWith(decisions: DecidedWord[], words: Words): Words {
  if (decisions.length === 0) return words;
  let all = withTeam.get(decisions);
  if (!all) {
    all = {
      ...words,
      level: new Map(words.level),
      bySound: new Map(words.bySound),
      known: new Map(),
      french: new Map(),
    };
    for (const decision of decisions) {
      const spelling = decision.chosen_spelling.toLowerCase();
      for (const word of spelling.match(new RegExp(LETTERS, 'giu')) ?? []) {
        all.level.set(word, Math.max(TEAM_LEVEL, all.level.get(word) ?? 0));
      }
      const { sorte, francais } = readNote(decision.note);
      if (sorte === 'francais' || sorte === 'modifie') all.french.set(spelling, francais);
      if (/[^\p{L}\p{M}]/u.test(spelling)) continue;
      const key = sound(spelling);
      const others = (all.bySound.get(key) ?? []).filter((word) => word !== spelling);
      all.bySound.set(key, [spelling, ...others]);
    }
    withTeam.set(decisions, all);
  }
  return all;
}

/** Nombre de lettres à changer pour passer d'un mot à l'autre, ou plus de `max`. */
export function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const change = row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1);
      next.push(Math.min(change, row[j]! + 1, next[j - 1]! + 1));
    }
    if (Math.min(...next) > max) return max + 1;
    row = next;
  }
  return row[b.length]!;
}

/** « haykulu » → « hay kulu » : la coupure la plus courante, et sa fréquence. */
function split(word: string, words: Words): [string, number] | null {
  let best: [string, number] | null = null;
  for (let i = 2; i <= word.length - 2; i++) {
    const n = words.pairs.get(`${word.slice(0, i)}+${word.slice(i)}`);
    if (n && (!best || n > best[1])) best = [`${word.slice(0, i)} ${word.slice(i)}`, n];
  }
  return best;
}

let byFirstLetter: Map<string, [string, string][]> | null = null;
function frenchStartingWith(letter: string): [string, string][] {
  if (!byFirstLetter) {
    byFirstLetter = new Map();
    for (const [bare, [form = '']] of frenchForms()) {
      const list = byFirstLetter.get(bare[0]!);
      if (list) list.push([bare, form]);
      else byFirstLetter.set(bare[0]!, [[bare, form]]);
    }
  }
  return byFirstLetter.get(letter) ?? [];
}

const consonants = (key: string) => key.replace(/[aeiouwy]/g, '');

/** Les mots connus les plus proches : d'abord une lettre d'écart, puis les plus fréquents. Dans un
 *  mot court, une consonne changée donne un tout autre mot : seules les voyelles peuvent différer. */
function nearest(word: string, words: Words): string[] {
  const key = sound(word);
  if (key.length < 4) return [];
  const max = key.length >= 9 ? 2 : 1;
  const found: [string, number, number][] = [];
  for (const [other, [first = '']] of words.bySound) {
    const d = distance(key, other, max);
    if (d > max || (key.length < 6 && consonants(key) !== consonants(other))) continue;
    found.push([first, d, words.level.get(first)!]);
  }
  const bare = simple(word);
  if (bare.length >= 6) {
    for (const [other, form] of frenchStartingWith(bare[0]!)) {
      if (distance(bare, other, 1) === 1) found.push([form, 1, 2]);
    }
  }
  return found
    .sort((a, b) => a[1] - b[1] || b[2] - a[2] || (a[0] < b[0] ? -1 : 1))
    .slice(0, MAX_CHOICES)
    .map(([w]) => w);
}

type Advice = { ecrire?: string; proches?: string[] };

function adviseWord(word: string, words: Words, sentence: string[]): Advice {
  const lower = word.toLowerCase();
  if (words.level.has(lower)) return {};
  const french = frenchPart(lower, sentence, rulesFile.langues.dje.terminaisons);
  if (french) {
    if (french < 5) return {};
    // « reseau » → « réseau » : le mot français garde ses accents.
    const forms = frenchForms().get(simple(lower.slice(0, french)));
    if (!forms || forms.includes(lower.slice(0, french))) return {};
    if (forms.length > 1) return { proches: forms.map((f) => f + lower.slice(french)) };
    return { ecrire: forms[0]! + lower.slice(french) };
  }
  // Une autre écriture souvent vue dans les recueils demande plus de preuves.
  const usual = words.seen.get(lower) ?? 0;
  const same = words.bySound.get(sound(lower)) ?? [];
  const two = split(lower, words);
  if (two && two[1] - usual >= SURE_SPLIT && lower.length >= 6) return { ecrire: two[0] };
  if (same[0] && !two) {
    const best = words.level.get(same[0])!;
    const rival = Math.max(usual, words.level.get(same[1] ?? '') ?? 0);
    if (sound(lower).length >= 4 && best - rival >= SURE) return { ecrire: same[0] };
  }
  const choices = [...same, ...(two ? [two[0]] : [])].slice(0, MAX_CHOICES);
  const proches = choices.length > 0 ? choices : nearest(lower, words);
  return { proches };
}

/** « cuisino » → « cuisine » ; « aider » → null (dit tel quel) ; undefined : pas un mot français. */
function frenchOrigin(word: string, words: Words, sentence: string[]): string | null | undefined {
  if (words.french.has(word)) return words.french.get(word);
  // Un mot très court ne prouve rien, et un mot aussi zarma (« talent ») se marque à la main.
  if (word.length < 4 || words.level.has(word)) return undefined;
  const length = frenchPart(word, sentence, rulesFile.langues.dje.terminaisons);
  if (!length) return undefined;
  if (length === word.length) return null;
  const stem = simple(word.slice(0, length));
  return (frenchForms().get(stem) ?? frenchForms().get(`${stem}e`))?.[0] ?? null;
}

/** Une majuscule ailleurs qu'au début d'une phrase : c'est un nom propre. */
export function isName(text: string, start: number): boolean {
  const first = text.charAt(start);
  if (first === first.toLowerCase()) return false;
  const before = text.slice(0, start).replace(/\[\/?[a-z]+\]/gi, '');
  return !/(^|[.?!])[\s"'(«]*$/.test(before);
}

/**
 * Ce que le dictionnaire dit d'un texte déjà passé par `correctOrthography`.
 * `oser` : prendre aussi le premier mot ressemblant. Pour le texte proposé par l'IA, que la
 * personne écoute et corrige de toute façon, c'est plus souvent juste que faux.
 */
export function adviseSpelling(
  text: string,
  language = 'dje',
  {
    decisions = NO_DECISION,
    french,
    oser = false,
  }: { decisions?: DecidedWord[]; french?: string | null; oser?: boolean } = {},
): SpellingAdvice {
  const base = wordsOf(language);
  if (!base) return { texte: text, inconnus: [], francais: [] };
  const words = wordsWith(decisions, base);
  const sentence = (french ?? '').match(new RegExp(LETTERS, 'giu')) ?? [];
  const borrowed = [...new Set(sentence.filter((w) => w.length >= 4).map(simple))];
  const unknown = new Map<string, string[]>();
  const borrowedWords = new Map<string, string | null>();
  // Les marques d'abord : ce qui est marqué est laissé tel quel.
  const pieces = new RegExp(`${FRENCH_MARK}|${SOUND_MARK}|(${LETTERS})`, 'giu');
  const texte = text.replace(pieces, (whole: string, ...groups: unknown[]) => {
    const word = groups.slice(0, -2).at(-1) as string | undefined;
    if (!word) return whole;
    const origin = frenchOrigin(word.toLowerCase(), words, borrowed);
    if (origin !== undefined) borrowedWords.set(word, origin);
    const question = `${word.toLowerCase()} ${borrowed.join(' ')}`;
    let advice = words.known.get(question);
    if (!advice) {
      advice = adviseWord(word, words, borrowed);
      if (words.known.size > 5000) words.known.clear();
      words.known.set(question, advice);
    }
    const spelling = advice.ecrire ?? (oser ? advice.proches?.[0] : undefined);
    // Un nom propre au milieu de la phrase, ou une lettre seule : rien à dire.
    if (isName(text, groups.at(-2) as number) || word.length === 1) return whole;
    if (!spelling) {
      if (advice.proches) unknown.set(word, advice.proches);
      return whole;
    }
    const upper = word.slice(0, 1) !== word.slice(0, 1).toLowerCase();
    return upper ? spelling.slice(0, 1).toUpperCase() + spelling.slice(1) : spelling;
  });
  return {
    texte,
    inconnus: [...unknown].map(([mot, propositions]) => ({ mot, propositions })),
    francais: [...borrowedWords].map(([mot, origine]) => ({ mot, origine })),
  };
}

/** De quel mot français ce mot peut venir : « kwisino » → rien, « cuisinno » → « cuisine », modifié. */
export function guessFrench(word: string): { mot: string; modifie: boolean } | null {
  const lower = word.toLowerCase();
  const forms = frenchForms().get(simple(lower));
  if (forms) return { mot: forms[0]!, modifie: false };
  for (const end of ['', ...rulesFile.langues.dje.terminaisons]) {
    if (!lower.endsWith(end)) continue;
    const stem = simple(lower.slice(0, lower.length - end.length));
    if (stem.length < 5) continue;
    for (const candidate of end ? [stem, `${stem}e`] : []) {
      const exact = frenchForms().get(candidate);
      if (exact) return { mot: exact[0]!, modifie: true };
    }
    if (stem.length < 6) continue;
    const near = frenchStartingWith(stem[0]!).find(([other]) => distance(stem, other, 1) === 1);
    if (near) return { mot: near[1], modifie: true };
  }
  return null;
}

/** Remplace un mot entier partout dans le texte, en gardant sa majuscule, sauf s'il est marqué [fr]. */
export function replaceWord(text: string, word: string, spelling: string): string {
  const pieces = new RegExp(`${FRENCH_MARK}|${SOUND_MARK}|(${LETTERS})`, 'giu');
  return text.replace(pieces, (whole: string, ...groups: unknown[]) => {
    const found = groups.slice(0, -2).at(-1) as string | undefined;
    if (found?.toLowerCase() !== word.toLowerCase()) return whole;
    const upper = found.slice(0, 1) !== found.slice(0, 1).toLowerCase();
    return upper ? spelling.slice(0, 1).toUpperCase() + spelling.slice(1) : spelling;
  });
}
