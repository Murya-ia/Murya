// Reconnaître un mot français au son. Les gens l'écrivent comme ils l'entendent (« kwizin »), et la
// langue lui ajoute souvent une terminaison (« kwizino ») : c'est « cuisine », pas un mot inconnu.
// On compare ce que l'équipe a écrit, lu à voix haute, avec les mots français, lus pareil.
//
// Un son court ne prouve presque rien (« kaci » n'est pas « cash ») : plus le mot français est
// courant, moins il faut de lettres. Un mot de la phrase française affichée est le plus probable.

import { distance } from './distance';
import { readFrench, readLocal } from './lecture';
import { frenchWordLists } from './orthography';
import rulesFile from './orthographe.json';

export interface Heard {
  /** Le mot français d'où il vient : « cuisine ». */
  mot: string;
  /** La langue a ajouté quelque chose à la fin : « cuisino ». Sinon, le mot est dit tel quel. */
  modifie: boolean;
  /** Le même mot, écrit comme en français : « cuisino », « téléphone ». */
  ecriture: string;
}

interface FrenchWord {
  mot: string;
  /** « l' », pour un mot que l'on dit avec son article : « lopital », l'hôpital. */
  article: string;
}
/** Son → les mots français qui se disent ainsi, du plus au moins courant. */
type BySound = Map<string, FrenchWord[]>;

interface Source {
  /** Les mots français dont le son peut commencer comme celui-ci. */
  sounds: (key: string) => BySound;
  /** Lettres qu'un son doit avoir pour que le même son ne soit pas un hasard. */
  same: number;
  /** Pareil, à une lettre près. */
  near: number;
  /** Pareil, quand la langue a ajouté une terminaison. Un verbe ou un petit mot n'en prend pas. */
  modified: number;
}

const MAX_CHOICES = 2;
/** Les mots à une lettre près passent après tous les autres, puis chaque liste après la précédente. */
const NEAR = 100;
const NEXT_LIST = 20;

function bySound(words: string[], withArticle: boolean): BySound {
  const sounds: BySound = new Map();
  const add = (key: string, word: FrenchWord) => {
    const list = sounds.get(key);
    if (!list) sounds.set(key, [word]);
    else if (!list.some((w) => w.mot === word.mot)) list.push(word);
  };
  const [muted, spoken] = readFrench(words.join(' ')).map((text) => text.split(' ')) as [
    string[],
    string[],
  ];
  words.forEach((mot, i) => {
    for (const key of new Set([muted[i]!, spoken[i]!])) {
      if (key.length < 3) continue;
      add(key, { mot, article: '' });
      if (withArticle && key.length >= 4 && /^[aeiou]/.test(key)) {
        add(`l${key}`, { mot, article: "l'" });
      }
    }
  });
  // « Cuisines » se dit comme « cuisine » : le singulier suffit.
  for (const list of sounds.values()) {
    const singular = list.filter(
      ({ mot }) => !/[sx]$/.test(mot) || !list.some((w) => w.mot === mot.slice(0, -1)),
    );
    if (singular.length < list.length) list.splice(0, list.length, ...singular);
  }
  return sounds;
}

/** Les sons « k », « s », « z », « g » s'écrivent les uns comme les autres (« c », « g »…), et les
 *  voyelles aussi (« oi » se dit « wa »). */
const firstSound = (word: string) =>
  word
    .replace(/^ph/, 'f')
    .charAt(0)
    .replace(/[cçkqsgjz]/, 'k')
    .replace(/[^bdfklmnprtvx]/, 'a');

/** Une longue liste, préparée par morceaux : un téléphone modeste n'a pas à tout lire d'un coup. */
function inParts(words: string[]): Source['sounds'] {
  const parts = new Map<string, string[]>();
  for (const word of words) {
    const list = parts.get(firstSound(word));
    if (list) list.push(word);
    else parts.set(firstSound(word), [word]);
  }
  const ready = new Map<string, BySound>();
  return (key) => {
    const part = firstSound(key);
    if (!ready.has(part)) ready.set(part, bySound(parts.get(part) ?? [], false));
    return ready.get(part)!;
  };
}
const whole = (words: string[], withArticle: boolean): Source['sounds'] => {
  const sounds = bySound(words, withArticle);
  return () => sounds;
};

/** Préparées au premier besoin, une seule fois. */
let lists: Source[] | null = null;
function frenchLists(): Source[] {
  if (!lists) {
    const { noms, autres, courants } = frenchWordLists();
    lists = [
      { sounds: whole(noms, true), same: 4, near: 6, modified: 4 },
      { sounds: whole(autres, false), same: 4, near: 6, modified: Infinity },
      // 26 000 mots : une lettre d'écart y serait presque toujours un hasard.
      { sounds: inParts(courants), same: 6, near: Infinity, modified: 7 },
    ];
  }
  return lists;
}

/** Ce que la langue ajoute à un mot français : ses terminaisons, ou une voyelle (« lampi »). */
const ENDINGS = ['', ...new Set([...rulesFile.langues.dje.terminaisons, 'i', 'u', 'e'])].sort(
  (a, b) => a.length - b.length,
);
const consonants = (key: string) => key.replace(/[aeiouw]/g, '');

/** Un « h » s'entend en zarma, pas en français : « hinka » ne peut pas être « unique ». */
const HEARD_H = /(^|[aeiouy])h/;

/** Les façons de lire un mot écrit par l'équipe : à la zarma (« kart »), à la française (« cart »),
 *  avec « en » pour « in » (« maten », matin), et sans la voyelle que la langue glisse avant un « r » ou un « l » (« sikar », sucre). */
function readings(stem: string, bare: boolean): string[] {
  const local = readLocal(stem);
  const keys = [local, local.replace(/en(?![aeiou])/g, 'in'), ...readFrench(stem)];
  if (bare) keys.push(...keys.map((key) => key.replace(/([bdfgkptv])[aeiou]([rl])$/, '$1$2')));
  return [...new Set(keys)];
}

/** « cuisine » + « o » → « cuisino » ; « marché » + « o » → « marchéo ». */
const withEnding = ({ mot, article }: FrenchWord, end: string) =>
  article + (end ? mot.replace(/es?$/, '') + end : mot);

/** Les mots français que l'on entend dans ce mot, du plus au moins probable : deux au plus.
 *  `sentence` : les mots de la phrase française affichée. */
export function hearFrench(word: string, sentence: string[] = []): Heard[] {
  const lower = word.toLowerCase().normalize('NFC');
  if (lower.startsWith('ŋ')) return []; // aucun mot français
  const sources = [
    { sounds: whole(sentence, true), same: 3, near: 4, modified: 3 },
    ...frenchLists(),
  ];
  const found: (Heard & { note: number })[] = [];
  ENDINGS.forEach((end, order) => {
    if (!lower.endsWith(end) || lower.length - end.length < 3) return;
    for (const key of readings(lower.slice(0, lower.length - end.length), end === '')) {
      sources.forEach(({ sounds, same, near, modified }, rank) => {
        const keep = (words: FrenchWord[], gap: number) =>
          words.forEach((w, i) => {
            if (HEARD_H.test(lower) && !w.mot.includes('h')) return;
            const note = gap + rank * NEXT_LIST + order + i / 100;
            found.push({ mot: w.mot, modifie: end !== '', ecriture: withEnding(w, end), note });
          });
        if (end && key.length < modified) return;
        if (key.length >= same) keep(sounds(key).get(key) ?? [], 0);
        if (key.length < near) return;
        for (const [other, words] of sounds(key)) {
          if (other[0] !== key[0] || other === key || distance(key, other, 1) > 1) continue;
          if (key.length < 8 && consonants(key) !== consonants(other)) continue;
          keep(words, NEAR);
        }
      });
    }
  });
  found.sort((a, b) => a.note - b.note);
  const best = new Map<string, Heard>();
  for (const { mot, modifie, ecriture, note } of found) {
    // Un deuxième choix, seulement s'il est aussi probable (« sarjer » : charger, chargeur).
    if (note >= found[0]!.note + NEXT_LIST) break;
    if (!best.has(ecriture)) best.set(ecriture, { mot, modifie, ecriture });
  }
  return [...best.values()].slice(0, MAX_CHOICES);
}
