import { describe, expect, it } from 'vitest';
import { hearFrench, prepareFrench } from './emprunts';
import { readFrench, readLocal } from './lecture';

const heard = (word: string, sentence?: string[]) =>
  hearFrench(word, sentence).map((h) => (h.modifie ? `${h.ecriture} < ${h.mot}` : h.ecriture));

describe('lire à voix haute', () => {
  it.each([
    ['cuisine', 'kwizin'],
    ['voisin', 'vwazin'],
    ['chargeur', 'sarzer'],
    ['téléphone', 'telefon'],
    ['question', 'kestion'],
    ['travail', 'travai'],
    ['bouteille', 'butei'],
    ['parking', 'parkin'],
  ])('%s → %s', (word, sound) => {
    expect(readFrench(word)[0]).toBe(sound);
  });

  it('dit la dernière consonne ou non', () => {
    expect(readFrench('crédit')).toEqual(['kredi', 'kredit']);
  });

  it('lit pareil un mot écrit avec les lettres de la langue', () => {
    expect(readLocal('vwazin')).toBe(readFrench('voisin')[0]);
    expect(readLocal('sarjer')).toBe(readFrench('chargeur')[0]);
  });
});

describe('un mot français écrit comme on l’entend', () => {
  it.each([
    ['vwatir', 'voiture'],
    ['prezidan', 'président'],
    ['korupsiyon', 'corruption'],
    ['taksi', 'taxi'],
    ['sikar', 'sucre'],
    ['lopital', "l'hôpital"],
    ['aparey', 'appareil'],
  ])('dit tel quel : %s → %s', (word, french) => {
    expect(heard(word)[0]).toBe(french);
  });

  it.each([
    ['kwizino', 'cuisino < cuisine'],
    ['vwazino', 'voisino < voisin'],
    ['telefoney', 'téléphoney < téléphone'],
    ['krediti', 'créditi < crédit'],
    ['lampi', 'lampi < lampe'],
    ['lineti', 'lunetti < lunettes'],
  ])('avec une terminaison : %s → %s', (word, french) => {
    expect(heard(word)).toEqual([french]);
  });

  it('montre deux mots quand ils se disent pareil, jamais plus', () => {
    expect(heard('vwazin')).toEqual(['voisin', 'voisine']);
  });

  it('ne prend pas un mot zarma pour du français', () => {
    for (const word of ['kaci', 'nise', 'dinga', 'gan', 'sabili', 'hinka', 'ŋwaari', 'karkashi']) {
      expect(heard(word), word).toEqual([]);
    }
  });

  it('est moins prudent avec un mot de la phrase française affichée', () => {
    expect(heard('robu')).toEqual([]);
    expect(heard('robu', ['robe', 'rouge'])).toEqual(['robu < robe']);
  });

  it('se prépare par petits morceaux, sans rien changer', () => {
    expect([...prepareFrench()].length).toBeGreaterThan(10);
    expect(heard('kwizino')).toEqual(['cuisino < cuisine']);
  });
});
