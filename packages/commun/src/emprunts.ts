// Reconnaître un mot français au son. Les gens l'écrivent comme ils l'entendent (« kwizin »), et la
// langue lui ajoute souvent une terminaison (« kwizino ») : c'est « cuisine », pas un mot inconnu.
// On compare ce que l'équipe a écrit, lu à voix haute, avec les mots français, lus pareil.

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
  /** Exactement le même son, et assez long pour ne pas être un hasard. */
  sur: boolean;
}

interface FrenchWord {
  mot: string;
  /** « l' », pour un mot que l'on dit avec son article : « lekol », l'école. */
  article: string;
  /** Rang : les mots choisis à la main (« voisin », « téléphone ») passent avant les autres. */
  rang: number;
}
interface Index {
  /** Son → les mots français qui se disent ainsi, du plus au moins courant. */
  exact: Map<string, FrenchWord[]>;
  /** Première lettre du son → les sons, pour chercher à une lettre près. */
  byLetter: Map<string, string[]>;
}

let index: Index | null = null;
function frenchIndex(): Index {
  if (index) return index;
  const exact = new Map<string, FrenchWord[]>();
  const add = (key: string, word: FrenchWord) => {
    if (key.length < 3) return;
    const list = exact.get(key);
    if (!list) exact.set(key, [word]);
    else if (!list.some((w) => w.mot === word.mot)) list.push(word);
  };
  frenchWordLists().forEach((words, rang) => {
    const readings = readFrench(words.join(' ')).map((text) => text.split(' '));
    words.forEach((mot, i) => {
      for (const keys of readings) {
        const key = keys[i]!;
        add(key, { mot, article: '', rang });
        if (rang === 0 && /^[aeiou]/.test(key)) add(`l${key}`, { mot, article: "l'", rang });
      }
    });
  });
  const byLetter = new Map<string, string[]>();
  for (const key of exact.keys()) {
    const list = byLetter.get(key[0]!);
    if (list) list.push(key);
    else byLetter.set(key[0]!, [key]);
  }
  return (index = { exact, byLetter });
}

/** Ce que la langue ajoute à un mot français : ses terminaisons, ou une voyelle (« lampi »). */
const ENDINGS = ['', ...new Set([...rulesFile.langues.dje.terminaisons, 'i', 'u', 'e'])].sort(
  (a, b) => a.length - b.length,
);
const consonants = (key: string) => key.replace(/[aeiouw]/g, '');

/** « cuisine » + « o » → « cuisino » ; « marché » + « o » → « marchéo ». */
const withEnding = ({ mot, article }: FrenchWord, end: string) =>
  article + (end ? mot.replace(/e$/, '') + end : mot);

/** Les mots français que l'on entend dans ce mot, du plus au moins probable. */
export function hearFrench(word: string): Heard[] {
  const lower = word.toLowerCase().normalize('NFC');
  const { exact, byLetter } = frenchIndex();
  const found: (Heard & { note: number })[] = [];
  ENDINGS.forEach((end, order) => {
    if (!lower.endsWith(end) || lower.length - end.length < 3) return;
    const stem = lower.slice(0, lower.length - end.length);
    for (const key of new Set([readLocal(stem), ...readFrench(stem)])) {
      const keep = (words: FrenchWord[], gap: number) =>
        words.slice(0, 3).forEach((w, i) => {
          found.push({
            mot: w.mot,
            modifie: end !== '',
            ecriture: withEnding(w, end),
            sur: gap === 0 && key.length >= (w.rang === 0 ? 5 : 6),
            note: gap * 100 + w.rang * 20 + order + i / 10,
          });
        });
      // Un son très court ne prouve presque rien : seulement les mots les plus courants.
      const same = exact.get(key) ?? [];
      keep(key.length > 3 ? same : same.filter((w) => w.rang === 0), 0);
      if (key.length < 5) continue;
      for (const other of byLetter.get(key[0]!) ?? []) {
        if (other === key || distance(key, other, 1) > 1) continue;
        if (key.length < 7 && consonants(key) !== consonants(other)) continue;
        keep(exact.get(other)!, 1);
      }
    }
  });
  const best = new Map<string, Heard>();
  for (const { note, ...heard } of found.sort((a, b) => a.note - b.note)) {
    void note;
    if (!best.has(heard.ecriture)) best.set(heard.ecriture, heard);
  }
  return [...best.values()];
}
