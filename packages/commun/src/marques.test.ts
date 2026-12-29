import { describe, expect, it } from 'vitest';
import { markFrench, splitFrench, toggleFrench } from './marques';
import { withoutMarks } from './orthography';

/** « | » montre le curseur, « [» et « ]» seraient ambigus : deux « | » montrent une sélection. */
function toggle(marked: string) {
  const start = marked.indexOf('|');
  const end = marked.lastIndexOf('|');
  const text = marked.replaceAll('|', '');
  return toggleFrench(text, start, end === start ? end : end - 1);
}

describe('toggleFrench (bouton « Mot français »)', () => {
  it.each([
    ['le mot sous le curseur', 'Ay voi|sin kaa', 'Ay [fr]voisin[/fr] kaa'],
    ["le mot qu'on vient d'écrire", 'Ay voisin|', 'Ay [fr]voisin[/fr]'],
    ["le mot d'avant, après un espace", 'Ay voisin |', 'Ay [fr]voisin[/fr] '],
    ['le premier mot', '|porte di', '[fr]porte[/fr] di'],
    ['le mot sélectionné', 'Ay |voisin| kaa', 'Ay [fr]voisin[/fr] kaa'],
    ['plusieurs mots', 'a no |carte bleue| ra', 'a no [fr]carte bleue[/fr] ra'],
    ['une sélection qui coupe les mots ou déborde', 'a no ca|rte bleue | ra', null],
    ['un mot avec accents et ponctuation', 'téléph|one.', '[fr]téléphone[/fr].'],
    ['un mot avec une apostrophe', "d'acc|ord", "[fr]d'accord[/fr]"],
  ])('marque %s', (_, before, after) => {
    // Une espace en trop dans la sélection est laissée dehors.
    expect(toggle(before)?.text).toBe(after ?? 'a no [fr]carte bleue[/fr]  ra');
  });

  it('enlève la marque quand le mot est déjà marqué', () => {
    expect(toggle('Ay [fr]voi|sin[/fr] kaa')).toEqual({ text: 'Ay voisin kaa', start: 3, end: 9 });
    expect(toggle('Ay |[fr]voisin[/fr]| kaa')?.text).toBe('Ay voisin kaa');
    expect(toggle('Ay [fr]voisin[/fr]| kaa')?.text).toBe('Ay voisin kaa');
  });

  it('met le curseur après le mot marqué', () => {
    const edited = toggle('Ay voisin| kaa')!;
    expect(edited.text.slice(0, edited.start)).toBe('Ay [fr]voisin[/fr]');
    expect(edited.end).toBe(edited.start);
  });

  it('ne fait rien quand il n’y a rien à marquer', () => {
    expect(toggle('|')).toBeNull();
    expect(toggle('  |  ')).toBeNull();
    expect(toggle('ay | ... | kaa')).toBeNull();
    expect(toggle('ay [bru|it] kaa')).toBeNull();
    expect(toggle('ay |kaa [fr]voisin[/fr]| ra')).toBeNull();
  });
});

describe('markFrench (marquer d’un coup)', () => {
  it('marque chaque mot, une seule fois, sans toucher au reste', () => {
    expect(markFrench('Voisin, ay voisin [fr]voisin[/fr] kaa voisino', ['voisin'])).toBe(
      '[fr]Voisin[/fr], ay [fr]voisin[/fr] [fr]voisin[/fr] kaa voisino',
    );
    expect(markFrench('ay kaa', [])).toBe('ay kaa');
  });
});

describe('splitFrench et withoutMarks', () => {
  it('sépare les mots français du reste', () => {
    expect(splitFrench('Ay [fr]voisin[/fr] kaa')).toEqual([
      { texte: 'Ay ', francais: false },
      { texte: 'voisin', francais: true },
      { texte: ' kaa', francais: false },
    ]);
    expect(splitFrench('Ay kaa')).toEqual([{ texte: 'Ay kaa', francais: false }]);
  });

  it('enlève toutes les marques, jamais les mots', () => {
    expect(withoutMarks('[rire] Ay [fr]voisin[/fr]o kaa [bruit].')).toBe('Ay voisino kaa.');
    expect(withoutMarks('Ay kaa')).toBe('Ay kaa');
  });
});
