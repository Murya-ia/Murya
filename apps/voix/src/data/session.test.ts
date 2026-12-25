import { describe, expect, it } from 'vitest';
import { invitePath, recordedCount, type Sentences } from './session';

const lot = (total: number | undefined, done: boolean[]): Sentences => ({
  etape: 'lot',
  total,
  phrases: done.map((enregistree, i) => ({
    id: i + 1,
    code: `S${i + 1}`,
    texte: 'Phrase',
    version: 1,
    enregistree,
  })),
});

describe('invitePath', () => {
  const group = { code: 'k7mpq2x', ouvert: true, objectif: null, phrases: 3 };

  it('partage le lien du groupe tant qu’il est ouvert, sinon l’adresse publique', () => {
    expect(invitePath(group, 'dje')).toBe('/g/k7mpq2x');
    expect(invitePath({ ...group, ouvert: false }, 'dje')).toBe('/');
    expect(invitePath(null, 'dje')).toBe('/');
  });

  it('ne propose rien dans une langue que l’adresse publique n’enregistre pas', () => {
    expect(invitePath(group, 'kby')).toBe('/g/k7mpq2x');
    expect(invitePath(null, 'kby')).toBeNull();
    expect(invitePath(undefined, 'ttq')).toBeNull();
  });
});

describe('recordedCount', () => {
  it('ajoute au total du serveur les phrases faites depuis sur ce téléphone', () => {
    // 25 reçues (test et série 1), dont une de cette série ; deux de plus sur le téléphone.
    expect(recordedCount(lot(25, [true, false, false, false]), new Set([1, 2, 3]))).toBe(27);
  });

  it('compte les phrases du lot si le serveur n’a pas donné de total', () => {
    expect(recordedCount(lot(undefined, [true, true, false]), new Set())).toBe(2);
  });

  it('ne compte pas une phrase d’une autre série', () => {
    expect(recordedCount(lot(5, [false]), new Set([99]))).toBe(5);
  });
});
