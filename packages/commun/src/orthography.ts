// Règles d'écriture : remet un texte selon l'orthographe officielle de la langue, d'après les
// arrêtés du 19/10/1999 du ministère de l'Éducation nationale du Niger (zarma : n° 0215,
// kanouri : n° 0213, tamasheq : n° 0214 ; voir docs/architecture.md, « Orthographe »).
//
// Les règles sont dans UN SEUL fichier, orthographe.json, lu aussi par l'export
// (worker/murya_worker/orthographe.py, qui fait exactement les mêmes étapes). Les deux
// programmes sont vérifiés sur la même liste d'exemples (orthographe.cas.json) : un changement
// ici se fait aussi là-bas.
//
// Dans l'espace équipe, la correction est PROPOSÉE à la personne qui écoute. À l'export, elle est
// appliquée, et le texte écrit par l'équipe reste à côté.
//
// Les gens mélangent leur langue et le français : ce n'est pas une faute. Un mot français reste
// exactement comme l'équipe l'a écrit, qu'il soit marqué [fr]…[/fr], dans la phrase française, ou
// dans les listes mots-francais.json (faite à la main) et mots-francais-courants.json.

import { FRENCH_MARK, FRENCH_TAG, SOUND_MARK } from './marques';
import commonFrench from './mots-francais-courants.json';
import frenchFile from './mots-francais.json';
import rulesFile from './orthographe.json';
import { readNote } from './origine';

interface Rule {
  on_ecrit: string;
  au_lieu_de: string;
  exemple: string;
  si?: string;
  remplacements: string[][];
}

interface LanguageRules {
  alphabet?: string;
  gardes?: string[];
  a_relire?: string;
  semble_francais?: string;
  mots_confirmes?: string[];
  terminaisons?: string[];
  regles: Rule[];
}

const LANGUAGES: Record<string, LanguageRules | undefined> = rulesFile.langues;
const CLASSES: Record<string, string> = rulesFile.classes;

/** Une ligne des « mots décidés » par l'équipe (page Phrases). */
export interface DecidedWord {
  word?: string | null;
  chosen_spelling: string;
  rejected_variants?: string[] | null;
  /** « Mot français », « Mot français modifié : cuisine »… (voir origine.ts) */
  note?: string | null;
}

export interface CorrectedText {
  texte: string;
  /** Ce qui a été corrigé (« on_ecrit » des règles qui ont servi), dans l'ordre. */
  regles: string[];
  /** Ce qu'une personne doit regarder : mot inconnu, chiffre, signe inattendu. */
  a_verifier: string[];
  /** Mots français reconnus, pas encore marqués [fr], tels qu'ils sont écrits. */
  francais: string[];
}

const DECIDED = "mots décidés par l'équipe";
const TO_CHECK = 'mots à vérifier : ';

/** Les règles ont besoin de « (?<! », inconnu des vieux iPhone (avant iOS 16.4). Là, on ne
 *  propose rien, au lieu de planter ; l'export, lui, arrange tous les textes de toute façon. */
const CAN_CORRECT = (() => {
  try {
    return new RegExp('(?<!a)b').test('b');
  } catch {
    return false;
  }
})();

// Mêmes motifs, écrits pareil, dans orthographe.py.
const SPACE = String.raw`[\t\n\r\f\v \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+`;
const APOSTROPHE = String.raw`[\u2018\u2019\u02bc\u0060\u00b4\u2032]`;
const INVISIBLE = String.raw`[\u00ad\u200b-\u200f\u2060\ufeff\ue000-\uf8ff]`;
const PUNCTUATION = String.raw` .,;:!?'\u2026\u00ab\u00bb\u201c\u201d\u0022()\-\u2013\u20140-9\ue000-\uf8ff`;

/** Mots mis de côté pendant que les règles de lettres s'appliquent : chacun est remplacé par un
 *  caractère de la zone « privée » d'Unicode (jamais utilisée dans un vrai texte). */
class Aside {
  private readonly words: string[] = [];

  put(word: string): string {
    this.words.push(word);
    return String.fromCharCode(0xe000 + this.words.length - 1);
  }

  restore(text: string): string {
    return this.words.reduce(
      (s, word, i) => s.replaceAll(String.fromCharCode(0xe000 + i), () => word),
      text,
    );
  }
}

const expand = (pattern: string) =>
  Object.entries(CLASSES).reduce((p, [name, value]) => p.replaceAll(`{${name}}`, value), pattern);

const cache = new Map<string, RegExp>();
function regex(pattern: string, caseMatters = false): RegExp {
  const key = `${caseMatters ? 'casse' : ''}|${pattern}`;
  let found = cache.get(key);
  if (!found) {
    found = new RegExp(expand(pattern), caseMatters ? 'gu' : 'giu');
    cache.set(key, found);
  }
  found.lastIndex = 0;
  return found;
}

const has = (pattern: string, text: string) => regex(pattern).test(text);
const findAll = (pattern: string, text: string) => text.match(regex(pattern)) ?? [];
const unique = (items: string[]) => [...new Set(items)];
const capital = (text: string) => text.slice(0, 1).toUpperCase() + text.slice(1);
const startsWithCapital = (text: string) => text.slice(0, 1) !== text.slice(0, 1).toLowerCase();

/** Remplace en gardant la majuscule : « Tch » → « C », « tch » → « c ». */
function replaceKeepingCase(pattern: RegExp, replacement: string, text: string): string {
  return text.replace(pattern, (match: string, ...groups: unknown[]) => {
    const out = replacement.replace(/\$([1-9])/g, (_, n: string) => String(groups[Number(n) - 1]));
    return startsWithCapital(match) ? capital(out) : out;
  });
}

/** Ce qui est vrai dans toutes les langues : espaces, apostrophes, signes invisibles. */
export function cleanText(text: string): string {
  return (
    text
      .normalize('NFC')
      // Des « i » et « s » étrangers que chaque programme lirait à sa façon.
      .replace(/ı/g, 'i')
      .replace(/İ/g, 'I')
      .replace(/ſ/g, 's')
      .replace(regex(INVISIBLE), '')
      .replace(regex(APOSTROPHE), "'")
      .replace(regex(SPACE), ' ')
      .replace(/^ +| +$/g, '')
      .replace(regex(String.raw` +([.,;:!?\u2026])`), '$1')
      .replace(regex(String.raw`([!?])\1+`), '$1')
  );
}

/** Mots décidés : chaque écriture refusée → l'orthographe retenue (elle-même protégée). */
function decidedWords(
  decisions: DecidedWord[],
): { pattern: RegExp; table: Map<string, string> } | null {
  const refused = new Map<string, string>();
  const chosen = new Map<string, string>();
  for (const decision of decisions) {
    const spelling = cleanText(decision.chosen_spelling);
    if (!spelling) continue;
    chosen.set(spelling.toLowerCase(), spelling);
    for (const variant of [decision.word ?? '', ...(decision.rejected_variants ?? [])]) {
      const clean = cleanText(variant);
      if (clean) refused.set(clean.toLowerCase(), spelling);
    }
  }
  const table = new Map([...refused, ...chosen]);
  if (table.size === 0) return null;
  // Les plus longs d'abord : « han fo » avant « han ».
  const words = [...table.keys()]
    .sort((a, b) => b.length - a.length || (a < b ? -1 : 1))
    .map((word) => word.replace(/[\\^$.*+?()[\]{}|/]/g, String.raw`\$&`))
    .join('|');
  return {
    pattern: new RegExp(`${expand('(?<!{L})(?:')}${words}${expand(')(?!{L})')}`, 'giu'),
    table,
  };
}

/** Le mot en minuscules et sans accents, pour comparer (« Réseau » = « reseau »). */
export const simple = (word: string) =>
  word
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const FRENCH_ENDINGS: string[] = frenchFile.verbes_en_er;
let frenchWords: Map<string, string[]> | null = null;

/** Les mots des deux listes : sans accents → comment ils s'écrivent (« peche » → « pêche »…). */
export function frenchForms(): Map<string, string[]> {
  if (!frenchWords) {
    frenchWords = new Map();
    for (const text of [...Object.values<string>(frenchFile.mots), commonFrench.mots]) {
      for (const word of text.split(' ')) {
        const forms = frenchWords.get(simple(word));
        if (!forms) frenchWords.set(simple(word), [word]);
        else if (!forms.includes(word)) forms.push(word);
      }
    }
  }
  return frenchWords;
}

/** Les mots français : ceux choisis à la main, noms d'abord (« voisin » prend les terminaisons de
 *  la langue, « avec » non), puis les autres mots courants. */
export function frenchWordLists(): Record<'noms' | 'autres' | 'courants', string[]> {
  const hand = (alone: boolean) =>
    Object.entries<string>(frenchFile.mots)
      .filter(([group]) => frenchFile.sans_terminaison.includes(group) === alone)
      .flatMap(([, words]) => words.split(' '));
  return { noms: hand(false), autres: hand(true), courants: commonFrench.mots.split(' ') };
}

let nouns: Set<string> | null = null;
const isFrenchNoun = (word: string) =>
  (nouns ??= new Set(frenchWordLists().noms.map(simple))).has(word);

/** « Voisins », « demandé » : le mot de la liste, son pluriel, ou une forme de son verbe. */
function inFrenchList(word: string): boolean {
  const words = frenchForms();
  if (words.has(word)) return true;
  if (word.length > 4 && /[sx]$/.test(word) && words.has(word.slice(0, -1))) return true;
  return FRENCH_ENDINGS.some(
    (end) =>
      word.endsWith(end) &&
      word.length - end.length >= 4 &&
      words.has(`${word.slice(0, -end.length)}er`),
  );
}

const CONFIRMED = new Set<string>(
  Object.values(LANGUAGES).flatMap((rules) => rules?.mots_confirmes ?? []),
);

/** Les mots français ajoutés par l'équipe (« WhatsApp »), et ceux d'où viennent ses mots modifiés
 *  (« cuisine », pour « cuisino ») : reconnus aussi avec une terminaison (« whatsappo »). */
export function teamFrench(decisions: DecidedWord[]): Set<string> {
  const words = decisions.map(({ chosen_spelling, note }) => {
    const { sorte, francais } = readNote(note);
    return sorte === 'francais' ? chosen_spelling : sorte === 'modifie' ? (francais ?? '') : '';
  });
  return new Set(words.map((word) => simple(cleanText(word))).filter((word) => word.length >= 4));
}

/** Longueur du mot français au début de ce mot, 0 sinon : 6 pour « voisino » (« voisin », et la
 *  terminaison zarma « o », qui suit les règles). `sentence` : les mots de la phrase française ;
 *  `team` : ceux de l'équipe. */
export function frenchPart(
  word: string,
  sentence: string[],
  endings: string[],
  team: Set<string>,
): number {
  const bare = simple(word);
  if (CONFIRMED.has(word.toLowerCase())) return 0; // « dine » est zarma, pas « dîne »
  if (inFrenchList(bare) || team.has(bare)) return word.length;
  for (const end of endings) {
    if (!word.toLowerCase().endsWith(end)) continue;
    const stem = simple(word.slice(0, -end.length));
    const known = (form: string) =>
      team.has(form) ||
      (stem.length >= 5 && inFrenchList(form)) ||
      (stem.length === 4 && isFrenchNoun(form));
    if (known(stem) || known(`${stem}e`)) return word.length - end.length;
  }
  return sentence.some((w) => bare.startsWith(w)) ? word.length : 0;
}

/** Règles de lettres, dans l'ordre du fichier : texte corrigé, et règles qui ont servi. */
function letterRules(text: string, rules: Rule[]): { s: string; used: string[] } {
  let s = text;
  const used: string[] = [];
  for (const rule of rules) {
    if (rule.si && !has(rule.si, text)) continue;
    const before = s;
    for (const [pattern = '', replacement = '', option] of rule.remplacements) {
      s = replaceKeepingCase(regex(pattern, option === 'casse'), replacement, s);
    }
    if (s !== before) used.push(rule.on_ecrit);
  }
  return { s: s.normalize('NFC'), used };
}

/**
 * Remet un texte selon les règles de sa langue et les mots décidés par l'équipe.
 * `french` : la phrase française, si on l'a. Elle aide à reconnaître les mots français dits dans
 * la langue (gardés tels quels), les sigles, et à mettre la ponctuation de fin.
 */
export function correctOrthography(
  text: string,
  language = 'dje',
  { decisions = [], french }: { decisions?: DecidedWord[]; french?: string | null } = {},
): CorrectedText {
  if (!CAN_CORRECT) return { texte: text, regles: [], a_verifier: [], francais: [] };
  const rules = LANGUAGES[language];
  const letters = rules?.regles ?? [];
  const odd = rules?.a_relire;
  const looksFrench = rules?.semble_francais;
  const sentence = cleanText(french ?? '');
  const sentenceWords = findAll('{L}+', sentence);
  const aside = new Aside();
  let decided = false;
  const toCheck: string[] = [];
  const recognized: string[] = [];
  let s = cleanText(text);

  // 0. Ce que l'équipe a marqué : un mot [fr]…[/fr] ne change jamais, même pas par un mot décidé.
  s = s
    .replace(regex(FRENCH_TAG), (_, slash: string) => `[${slash}fr]`)
    .replace(regex(FRENCH_MARK), (_, word: string) => (word ? aside.put(`[fr]${word}[/fr]`) : ''))
    .replace(regex(SOUND_MARK), (_, name: string) => aside.put(`[${name.toLowerCase()}]`));

  // 1. Mots décidés par l'équipe : la bonne écriture, à l'abri des règles de lettres.
  const team = decidedWords(decisions);
  const decide = (found: string) => {
    const word = team!.table.get(found.toLowerCase())!;
    decided ||= found.toLowerCase() !== word.toLowerCase();
    const shouted = found.length > 1 && found === found.toUpperCase();
    return aside.put(startsWithCapital(found) && !shouted ? capital(word) : word);
  };
  if (team) s = s.replace(team.pattern, decide);

  // 2. Noms gardés tels quels ; mots TOUT EN MAJUSCULES (un sigle de la phrase française reste,
  //    le reste passe en minuscules) ; mots français : gardés tels quels. Un mot inconnu qui a
  //    l'air français reste aussi comme il est, et une personne le regarde.
  for (const name of rules?.gardes ?? []) {
    s = s.replace(regex(`(?<!{L})${name}(?!{L})`), () => aside.put(name));
  }
  const shouting = s === s.toUpperCase();
  const acronyms = new Set(
    sentenceWords.filter((w) => w.length > 1 && w === w.toUpperCase() && w !== w.toLowerCase()),
  );
  const borrowed = unique(sentenceWords.filter((w) => w.length >= 4).map(simple));
  const teamWords = teamFrench(decisions);
  s = s.replace(regex('{L}+'), (found) => {
    let word = found;
    if (word === word.toUpperCase() && word !== word.toLowerCase()) {
      if (acronyms.has(word)) return aside.put(word);
      if (word.length > 1 || shouting) word = word.toLowerCase();
    }
    if (letters.length === 0) return word;
    const length = frenchPart(word, borrowed, rules?.terminaisons ?? [], teamWords);
    if (length > 0) {
      recognized.push(word);
      return aside.put(word.slice(0, length)) + word.slice(length);
    }
    if (looksFrench && has(looksFrench, word)) {
      if ((odd && has(odd, word)) || letterRules(word, letters).used.length > 0) {
        toCheck.push(word);
        return aside.put(word);
      }
    }
    return word;
  });

  // 3. Règles de lettres. Un mot décidé peut apparaître grâce à elles (« koubey » → « kubey »).
  const corrected = letterRules(s, letters);
  s = corrected.s;
  if (team) s = s.replace(team.pattern, decide);
  const used = decided ? [...corrected.used, DECIDED] : corrected.used;

  // 4. Ce qu'une personne doit regarder (les mots mis de côté sont déjà réglés).
  const checks: string[] = [];
  const strange = odd ? findAll('{L}+', s).filter((w) => has(odd, w)) : [];
  if (toCheck.length > 0 || strange.length > 0) {
    checks.push(TO_CHECK + unique([...toCheck, ...strange]).join(', '));
  }
  const numbers = findAll('[0-9]+', s);
  if (numbers.length > 0) {
    checks.push(`chiffres à écrire en lettres : ${unique(numbers).join(', ')}`);
  }
  if (rules?.alphabet) {
    const rest = s.replace(regex('{L}+'), (w) => (strange.includes(w) ? '' : w));
    const signs = findAll(`[^${rules.alphabet}${PUNCTUATION}]`, rest);
    if (signs.length > 0) checks.push(`signes inattendus : ${unique(signs).join(' ')}`);
  }

  // 5. Majuscule au début et après . ? ! (sauf « iPhone ») ; ponctuation de la phrase française.
  s = aside
    .restore(s)
    .replace(
      regex(
        String.raw`(^|[?!](?:\[/fr\])? |[^.]\.(?:\[/fr\])? )` +
          String.raw`((?:\[[a-z]+\] )*[\u0022'(\u00ab]?(?:\[fr\])?)({L})({L}*)`,
      ),
      (match: string, before: string, quote: string, first: string, end: string) =>
        end === end.toLowerCase() ? before + quote + first.toUpperCase() + end : match,
    );
  const last = sentence.slice(-1);
  if (s && ['.', '?', '!'].includes(last)) {
    s = s.replace(regex(String.raw`[ ,;:\-]+$`), '');
    if (!has(String.raw`[.?!\u2026](?:[\u0022')\u00bb]| ?\[/?[a-z]+\])*$`, s)) s += last;
  }
  // Un mot très court (« ou », « pas ») ne prouve rien : on ne propose pas de le marquer.
  const shown = unique(recognized.filter((word) => word.length >= 4));
  return { texte: s, regles: used, a_verifier: checks, francais: shown };
}

/** Range les remarques d'un texte : les mots à regarder, un par un, et le reste. */
export function splitChecks(checks: string[]): { mots: string[]; autres: string[] } {
  return {
    mots: checks
      .filter((check) => check.startsWith(TO_CHECK))
      .flatMap((check) => check.slice(TO_CHECK.length).split(', ')),
    autres: checks.filter((check) => !check.startsWith(TO_CHECK)),
  };
}

/** Le texte sans [fr], [/fr], [bruit], [rire] ni [inaudible]. */
export function withoutMarks(text: string): string {
  return cleanText(text.replace(regex(FRENCH_TAG), '').replace(regex(SOUND_MARK), ' '));
}

/** Règles d'une langue, pour les montrer à l'équipe, avec un exemple corrigé. */
export function orthographyRules(
  language: string,
): { on_ecrit: string; au_lieu_de: string; exemple: string; corrige: string }[] {
  const rules = CAN_CORRECT ? (LANGUAGES[language]?.regles ?? []) : [];
  return rules.map(({ on_ecrit, au_lieu_de, exemple }) => ({
    on_ecrit,
    au_lieu_de,
    exemple,
    corrige: letterRules(exemple, rules).s,
  }));
}

/** Remarques sur une phrase qu'on importe : ce que les règles changeraient, et ce qu'il faut
 *  regarder. Liste vide = rien à signaler. */
export function orthographyAlerts(text: string, language = 'dje'): string[] {
  const { regles, a_verifier } = correctOrthography(text, language);
  const rules = LANGUAGES[language]?.regles ?? [];
  const alerts = rules
    .filter((rule) => regles.includes(rule.on_ecrit))
    .map((rule) => `on écrit ${rule.on_ecrit}, pas ${rule.au_lieu_de}`);
  const nfc = text.normalize('NFC');
  if (cleanText(nfc) !== nfc) alerts.push('espaces, apostrophes ou signes à remettre en ordre');
  return [...alerts, ...a_verifier];
}
