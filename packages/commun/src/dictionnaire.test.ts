import { describe, expect, it } from 'vitest';
import { adviseSpelling, adviseText, guessWord, isName, replaceWord, sound } from './dictionnaire';
import { readNote, writeNote, type WordNote } from './origine';
import { correctOrthography, type DecidedWord } from './orthography';

/** Comme à l'écran : les règles d'écriture, puis le dictionnaire. */
function advise(text: string, options: { decisions?: DecidedWord[]; oser?: boolean } = {}) {
  const { texte } = correctOrthography(text, 'dje', options);
  return adviseSpelling(texte, 'dje', options);
}
const unknown = (text: string, decisions?: DecidedWord[]) =>
  Object.fromEntries(advise(text, { decisions }).inconnus.map((w) => [w.mot, w.propositions]));
const word = (spelling: string, note: string | null = null, ...variants: string[]) => ({
  word: spelling,
  chosen_spelling: spelling,
  rejected_variants: variants,
  note,
});

describe('dictionnaire', () => {
  it('écrit de la même façon un mot qui se prononce pareil', () => {
    expect(sound('kwaara')).toBe(sound('kwara'));
    expect(advise('ay koy kwara ra').texte).toBe('Ay koy kwaara ra');
    expect(advise('Kwara ga boori').texte).toBe('Kwaara ga boori');
  });

  it('remet les accents des mots français, sans changer le mot', () => {
    expect(advise('reseau ga boori').texte).toBe('Réseau ga boori');
    expect(advise('voisin kaa, porte di do').texte).toBe('Voisin kaa, porte di do');
  });

  it('dans le doute, montre des choix et ne change rien', () => {
    expect(advise('ay ga kway').texte).toBe('Ay ga kway');
    expect(unknown('ay ga kway').kway).toContain('koy');
    expect(unknown('ay ga haykulu te').haykulu).toEqual(['hay kulu']);
  });

  it('« dine » est zarma, pas « dîner »', () => {
    expect(advise('bora dine kaa')).toEqual({ texte: 'Bora dine kaa', inconnus: [], francais: [] });
  });

  it('ne touche ni un mot marqué, ni un nom propre dans la phrase', () => {
    expect(advise('ay na [fr]reseau[/fr] di [bruit]').texte).toBe(
      'Ay na [fr]reseau[/fr] di [bruit]',
    );
    const names = advise('ay nda Hadiza koy Kwara');
    expect(names).toMatchObject({ texte: 'Ay nda Hadiza koy Kwara', inconnus: [] });
    expect(isName('Ay kaa. Bora koy', 8)).toBe(false);
    expect(isName('[bruit] Bora koy', 8)).toBe(false);
  });

  it("dans le texte proposé par l'IA, prend le mot le plus proche", () => {
    expect(advise('ay ga haykulu te', { oser: true }).texte).toBe('Ay ga hay kulu te');
  });

  it("n'a rien à dire pour une langue sans dictionnaire", () => {
    expect(adviseSpelling('kway', 'ttq')).toEqual({ texte: 'kway', inconnus: [], francais: [] });
  });
});

describe('les mots français', () => {
  const french = (text: string) =>
    Object.fromEntries(advise(text).francais.map((f) => [f.mot, f.origine]));

  it('dits tels quels : reconnus, même courts', () => {
    expect(french('ay na sac nda riz day marché ra')).toEqual({
      sac: null,
      riz: null,
      marché: null,
    });
    // Écrit sans accent, un mot de trois lettres ne prouve rien.
    expect(french('ane wane no')).toEqual({});
  });

  it('modifiés à la fin : reconnus, avec le mot d’où ils viennent', () => {
    expect(french('voisino go cuisino ra, a na routo gana nda carto')).toEqual({
      Voisino: 'voisin',
      cuisino: 'cuisine',
      routo: 'route',
      carto: 'carte',
    });
    expect(french('équipo nda classo')).toEqual({ Équipo: 'équipe', classo: 'classe' });
  });

  it('écrits comme on les entend : montrés avec leur écriture, jamais changés', () => {
    const { texte, inconnus } = advise('ay go kwizino ra');
    expect(texte).toBe('Ay go kwizino ra');
    expect(inconnus).toEqual([
      {
        mot: 'kwizino',
        propositions: [],
        francais: [{ mot: 'cuisine', modifie: true, ecriture: 'cuisino' }],
      },
    ]);
  });

  it('un mot de la langue au même son passe avant', () => {
    const [word] = advise('lokol').inconnus;
    expect(word ?? advise('lokol').texte).toBe('Lokkol');
  });

  it('les villes, les sigles et les mots de l’arrêté sont connus', () => {
    expect(unknown('airtel nda ONG go lokkol ra')).toEqual({});
  });
});

describe("les mots ajoutés par l'équipe", () => {
  it('ne sont plus inconnus, et sont proposés à celui qui les écrit autrement', () => {
    expect(unknown('zankariya kaa')).toHaveProperty('Zankariya');
    const team = [word('zankariya')];
    expect(unknown('zankariya kaa', team)).toEqual({});
    expect(advise('zankkariya kaa', { decisions: team }).texte).toBe('Zankariya kaa');
    expect(unknown('zankarya kaa', team).Zankarya![0]).toBe('zankariya');
  });

  it('un mot français modifié montre le mot d’où il vient', () => {
    const team = [word('kwizino', writeNote({ sorte: 'modifie', francais: 'cuisine', reste: '' }))];
    expect(advise('ay go kwizino ra', { decisions: team })).toEqual({
      texte: 'Ay go kwizino ra',
      inconnus: [],
      francais: [{ mot: 'kwizino', origine: 'cuisine' }],
    });
    // Sans l'équipe, quand il s'écrit presque comme en français.
    expect(advise('ay go cuisino ra').francais).toEqual([{ mot: 'cuisino', origine: 'cuisine' }]);
  });

  it('un mot français de l’équipe est reconnu aussi avec une terminaison', () => {
    const team = [word('taxito', writeNote({ sorte: 'francais', francais: null, reste: '' }))];
    expect(advise('taxitowey kaa', { decisions: team })).toMatchObject({
      texte: 'Taxitowey kaa',
      inconnus: [],
      francais: [{ mot: 'Taxitowey', origine: 'taxito' }],
    });
  });

  it('devine d’où vient un mot qu’on ajoute', () => {
    expect(guessWord('kwizino', 'dje')).toMatchObject({
      connu: false,
      francais: { mot: 'cuisine', modifie: true },
      entendus: [{ ecriture: 'cuisino', modifie: true }],
    });
    // Écrit au son : ce n'est pas l'écriture du français, même si le mot est dit tel quel.
    expect(guessWord('vwazin', 'dje')).toMatchObject({
      francais: { mot: 'voisin', modifie: true },
      entendus: [
        { ecriture: 'voisin', modifie: false },
        { ecriture: 'voisine', modifie: false },
      ],
    });
    expect(guessWord('aider', 'dje').francais).toEqual({ mot: 'aider', modifie: false });
    expect(guessWord('cuisino', 'dje').francais).toEqual({ mot: 'cuisine', modifie: true });
    expect(guessWord('robu', 'dje', { french: 'Ma robe est rouge.' }).francais).toMatchObject({
      mot: 'robe',
    });
    expect(guessWord('kwaara', 'dje')).toEqual({ connu: true, francais: null, entendus: [] });
    expect(guessWord('zankariya', 'dje').francais).toBeNull();
    expect(guessWord('', 'dje')).toEqual({ connu: false, francais: null, entendus: [] });
    expect(guessWord('téléphone', 'ttq').francais).toEqual({ mot: 'téléphone', modifie: false });
  });

  it('remplace un mot entier, sans toucher aux mots marqués', () => {
    expect(replaceWord('Kway kway kwaya [fr]kway[/fr]', 'kway', 'koy')).toBe(
      'Koy koy kwaya [fr]kway[/fr]',
    );
    expect(replaceWord('Kwizino ra', 'kwizino', 'cuisino', true)).toBe('[fr]Cuisino[/fr] ra');
  });
});

describe('tout ce que Murya dit d’un texte', () => {
  it('met ensemble les mots que les règles et le dictionnaire ne connaissent pas', () => {
    const advice = adviseText('barfoya xavo 12', 'dje');
    expect(advice.inconnus.map((w) => w.mot)).toEqual(['Barfoya', 'xavo']);
    expect(advice.a_verifier).toEqual(['chiffres à écrire en lettres : 12']);
  });

  it('ne signale aucun mot dans une langue sans dictionnaire', () => {
    expect(adviseText('kə xavo 3', 'kby')).toMatchObject({
      inconnus: [],
      a_verifier: ['chiffres à écrire en lettres : 3'],
    });
  });
});

// Ces phrases sont lues par l'export (worker/murya_worker/dictionnaire.py et son essai).
describe('la note d’un mot', () => {
  const cases: [WordNote, string | null][] = [
    [{ sorte: 'langue', francais: null, reste: '' }, null],
    [{ sorte: 'langue', francais: null, reste: 'Arrêté de 1999' }, 'Arrêté de 1999'],
    [
      { sorte: 'langue', francais: 'enfants', reste: 'vu à Boukoki' },
      'En français : enfants · vu à Boukoki',
    ],
    [{ sorte: 'francais', francais: null, reste: '' }, 'Mot français'],
    [{ sorte: 'modifie', francais: 'cuisine', reste: '' }, 'Mot français modifié : cuisine'],
    [{ sorte: 'nom', francais: null, reste: '' }, 'Nom propre'],
  ];
  it.each(cases)('%o ↔ %s', (note, text) => {
    expect(writeNote(note)).toBe(text);
    expect(readNote(text)).toEqual(note);
  });
});
