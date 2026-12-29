// Dictionnaire commun : les quatre personnes qui écoutent écrivent le même mot de la même façon.
//
// Après les règles de lettres (orthography.ts), chaque mot est cherché dans le dictionnaire de la
// langue (dictionnaire-dje.json, fabriqué par scripts/dictionnaire.py à partir de recueils libres) :
//   1. un mot connu ne change jamais, un mot marqué [fr] non plus ;
//   2. « kwara » se prononce comme « kwaara », seul mot connu à ce son : c'est la même chose, écrite
//      autrement → on propose « kwaara ». Pareil pour « haykulu » → « hay kulu », « reseau » → « réseau » ;
//   3. dans le doute (mot court, autre écriture courante, plusieurs mots possibles, une lettre
//      d'écart), on montre les mots possibles, et la personne touche le bon ;
//   4. un mot inconnu qui se dit comme un mot français (« kwizino », de « cuisine ») est montré comme
//      un mot français : voir emprunts.ts.
//
// Rien n'est jamais remplacé tout seul dans un texte validé : la personne qui écoute décide. C'est
// pourquoi l'export n'utilise pas ce fichier : un mot inconnu peut être un vrai mot d'un quartier
// ou d'un village, et on écrit ce qui est dit.
//
// L'équipe complète le dictionnaire en transcrivant (« + Ajouter ») : ses mots, les « mots
// décidés », comptent ici comme des mots sûrs, et Murya les propose dès l'audio suivant.

import dictionary from './dictionnaire-dje.json';
import { distance } from './distance';
import { hearFrench, prepareFrench, type Heard } from './emprunts';
import { FRENCH_MARK, SOUND_MARK } from './marques';
import { readNote } from './origine';
import {
  correctOrthography,
  frenchForms,
  frenchPart,
  frenchWordLists,
  simple,
  splitChecks,
  teamFrench,
  type DecidedWord,
} from './orthography';
import rulesFile from './orthographe.json';

export interface UnknownWord {
  mot: string;
  /** Les mots de la langue qui lui ressemblent. */
  propositions: string[];
  /** Les mots français que l'on y entend, écrits comme en français. */
  francais: Heard[];
}

export interface SpellingAdvice {
  /** Le texte avec les écritures sûres. */
  texte: string;
  /** Mots que le dictionnaire n'a pas, et les mots connus qui leur ressemblent (ou aucun). */
  inconnus: UnknownWord[];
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
  /** Les mêmes, pour les reconnaître avec une terminaison : « whatsappo ». */
  team: Set<string>;
}

const LETTERS = String.raw`[a-z\u00c0-\u024f\u0250-\u02af\u0300-\u036f\u1e00-\u1eff]+`;
/** Fréquences en puissances de 2 : 8 fois plus courant que l'autre écriture, on est sûr de nous.
 *  Séparer un mot en deux demande plus : 16 fois. */
const SURE = 3;
const SURE_SPLIT = 4;
const MAX_CHOICES = 3;
/** Un mot ajouté par l'équipe vaut un mot très courant. */
const TEAM_LEVEL = 12;
const DJE = rulesFile.langues.dje;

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
    // Les villes et les mots confirmés des règles d'écriture : connus aussi.
    for (const word of [...DJE.gardes, ...DJE.mots_confirmes]) {
      if (!level.has(word.toLowerCase())) level.set(word.toLowerCase(), TEAM_LEVEL);
    }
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
      team: new Set(),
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
      team: teamFrench(decisions),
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

/** « haykulu » → « hay kulu » : la coupure la plus courante, et sa fréquence. */
function split(word: string, words: Words): [string, number] | null {
  let best: [string, number] | null = null;
  for (let i = 2; i <= word.length - 2; i++) {
    const n = words.pairs.get(`${word.slice(0, i)}+${word.slice(i)}`);
    if (n && (!best || n > best[1])) best = [`${word.slice(0, i)} ${word.slice(i)}`, n];
  }
  return best;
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
  return found
    .sort((a, b) => a[1] - b[1] || b[2] - a[2] || (a[0] < b[0] ? -1 : 1))
    .slice(0, MAX_CHOICES)
    .map(([w]) => w);
}

type Advice = { ecrire?: string; proches?: string[]; entendus?: Heard[] };

function adviseWord(word: string, words: Words, sentence: string[]): Advice {
  const lower = word.toLowerCase();
  if (words.level.has(lower)) return {};
  const french = frenchPart(lower, sentence.map(simple), DJE.terminaisons, words.team);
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
  // Un mot de la langue au même son passe avant un mot français.
  if (choices.length > 0) return { proches: choices };
  return { proches: nearest(lower, words), entendus: hearFrench(lower, sentence) };
}

let handPicked: { mots: Set<string>; noms: Map<string, string> } | null = null;
/** Les mots français choisis à la main : tous, et les noms sans accents, avec et sans leur « e »
 *  (« cart » → « carte »). */
function commonFrench() {
  if (!handPicked) {
    const { noms, autres } = frenchWordLists();
    handPicked = { mots: new Set([...noms, ...autres]), noms: new Map() };
    // À l'envers : le premier de la liste reste (« équipe » avant « équipé »).
    for (const word of [...noms].reverse()) {
      const bare = simple(word);
      handPicked.noms.set(bare, word);
      if (bare.endsWith('e')) handPicked.noms.set(bare.slice(0, -1), word);
    }
  }
  return handPicked;
}

/** « cuisino » → « cuisine » ; « aider » → null (dit tel quel) ; undefined : pas un mot français. */
function frenchOrigin(word: string, words: Words, sentence: string[]): string | null | undefined {
  if (words.french.has(word)) return words.french.get(word);
  // Un mot aussi zarma (« talent ») se marque à la main.
  if (words.level.has(word)) return undefined;
  const { mots, noms } = commonFrench();
  // Un mot très court ne prouve rien, sauf s'il est très courant (« sac », « bus », « riz ») et
  // écrit exactement comme en français (« ane » n'est pas « âne »).
  if (word.length < 4) return word.length === 3 && mots.has(word) ? null : undefined;
  const length = frenchPart(word, sentence.map(simple), DJE.terminaisons, words.team);
  if (length === word.length) return null;
  for (const end of DJE.terminaisons) {
    if (length ? length !== word.length - end.length : !word.endsWith(end)) continue;
    const stem = word.slice(0, -end.length);
    // « cart(o) » : quatre lettres suffisent pour un nom courant, écrit exactement comme en français.
    const noun = stem.length >= 4 ? noms.get(simple(stem)) : undefined;
    if (noun && (length || noun === stem || noun === `${stem}e`)) return noun;
    if (length) {
      const forms = [stem, `${stem}e`].flatMap((form) => frenchForms().get(simple(form)) ?? []);
      return forms.find((form) => !form.endsWith('é')) ?? forms[0] ?? stem;
    }
  }
  return undefined;
}

/** Les mots de la phrase française affichée, sans les petits. */
const sentenceWords = (french: string | null | undefined): string[] => [
  ...new Set(
    ((french ?? '').toLowerCase().match(new RegExp(LETTERS, 'giu')) ?? []).filter(
      (word) => word.length >= 4,
    ),
  ),
];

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
  const borrowed = sentenceWords(french);
  const unknown = new Map<string, UnknownWord>();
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
    const guess = advice.proches?.[0] ?? advice.entendus?.[0]?.ecriture;
    const spelling = advice.ecrire ?? (oser ? guess : undefined);
    // Un nom propre au milieu de la phrase, ou une lettre seule : rien à dire.
    if (isName(text, groups.at(-2) as number) || word.length === 1) return whole;
    if (!spelling) {
      const { proches, entendus = [] } = advice;
      if (proches && origin === undefined) {
        unknown.set(word, { mot: word, propositions: proches, francais: entendus });
      }
      return whole;
    }
    const upper = word.slice(0, 1) !== word.slice(0, 1).toLowerCase();
    return upper ? spelling.slice(0, 1).toUpperCase() + spelling.slice(1) : spelling;
  });
  return {
    texte,
    inconnus: [...unknown.values()],
    francais: [...borrowedWords].map(([mot, origine]) => ({ mot, origine })),
  };
}

/** Prépare le dictionnaire et les listes françaises à l'avance, un morceau à chaque pas : le
 *  premier texte n'attend pas, même sur un téléphone modeste. */
export function* prepareWords(language: string): Generator<void> {
  if (!wordsOf(language)) return;
  yield;
  frenchForms();
  yield;
  adviseText('a', language);
  yield;
  yield* prepareFrench();
}

/**
 * Tout ce que Murya dit d'un texte : les règles d'écriture, puis le dictionnaire. Un mot que les
 * règles ne comprennent pas est inconnu lui aussi, même dans une langue sans dictionnaire.
 */
export function adviseText(
  text: string,
  language: string,
  options: { decisions?: DecidedWord[]; french?: string | null } = {},
): SpellingAdvice & { a_verifier: string[] } {
  const rules = correctOrthography(text, language, options);
  const advice = adviseSpelling(rules.texte, language, options);
  const { mots, autres } = splitChecks(rules.a_verifier);
  const lower = (word: string) => word.toLowerCase();
  const said = new Set([...advice.inconnus, ...advice.francais].map(({ mot }) => lower(mot)));
  const left = new Set(lower(advice.texte).match(new RegExp(LETTERS, 'giu')) ?? []);
  const odd = mots.filter((mot) => !said.has(lower(mot)) && left.has(lower(mot)));
  return {
    ...advice,
    inconnus: [...advice.inconnus, ...odd.map((mot) => ({ mot, propositions: [], francais: [] }))],
    a_verifier: autres,
  };
}

/** Ce que Murya sait déjà d'un mot, avant de l'ajouter. */
export interface WordGuess {
  /** Le dictionnaire de la langue l'a déjà. */
  connu: boolean;
  /** Le mot français d'où il vient, s'il en vient ; `modifie` : il ne s'écrit pas comme lui
   *  (« cuisino » et « kwizin », de « cuisine »). */
  francais: { mot: string; modifie: boolean } | null;
  /** Écrit au son : le même mot, écrit comme en français (« kwizino » : « cuisino »). */
  entendus: Heard[];
}

export function guessWord(
  word: string,
  language: string,
  { decisions = NO_DECISION, french }: { decisions?: DecidedWord[]; french?: string | null } = {},
): WordGuess {
  const lower = word.trim().toLowerCase();
  const base = wordsOf(language);
  if (!base) {
    const forms = frenchForms().get(simple(lower));
    const francais = forms ? { mot: forms[0]!, modifie: false } : null;
    return { connu: false, francais, entendus: [] };
  }
  const words = wordsWith(decisions, base);
  const sentence = sentenceWords(french);
  const connu = words.level.has(lower);
  const origin = lower ? frenchOrigin(lower, words, sentence) : undefined;
  if (origin !== undefined) {
    return { connu, francais: { mot: origin ?? lower, modifie: origin !== null }, entendus: [] };
  }
  // Un mot de la langue au même son passe avant.
  const heard = words.bySound.has(sound(lower)) ? [] : hearFrench(lower, sentence);
  const francais = heard[0] ? { mot: heard[0].mot, modifie: true } : null;
  return { connu, francais, entendus: heard };
}

/** Remplace un mot entier partout dans le texte, en gardant sa majuscule, sauf s'il est marqué [fr].
 *  `french` : marque aussi le mot. */
export function replaceWord(text: string, word: string, spelling: string, french = false): string {
  const pieces = new RegExp(`${FRENCH_MARK}|${SOUND_MARK}|(${LETTERS})`, 'giu');
  return text.replace(pieces, (whole: string, ...groups: unknown[]) => {
    const found = groups.slice(0, -2).at(-1) as string | undefined;
    if (found?.toLowerCase() !== word.toLowerCase()) return whole;
    const upper = found.slice(0, 1) !== found.slice(0, 1).toLowerCase();
    const written = upper ? spelling.slice(0, 1).toUpperCase() + spelling.slice(1) : spelling;
    return french ? `[fr]${written}[/fr]` : written;
  });
}
