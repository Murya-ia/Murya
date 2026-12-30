import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cache,
  invitePath,
  recordedCount,
  remainingCount,
  saveToken,
  type Sentences,
} from './session';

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

describe('markDone', () => {
  const token = 'a'.repeat(43);

  beforeEach(() => {
    const memory = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => void memory.set(key, value),
      removeItem: (key: string) => void memory.delete(key),
    });
    saveToken(token);
    cache.saveSentences({ ...lot(40, [false, false, false]), a_refaire: [] });
    return () => vi.unstubAllGlobals();
  });

  it('au retour sans réseau, une phrase envoyée ou passée n’est plus à faire', () => {
    cache.markDone(token, 1);
    cache.markDone(token, 2, 'sautee');
    const data = cache.sentences()!;
    expect(remainingCount(data, new Set())).toBe(1);
    expect(recordedCount(data, new Set())).toBe(41);
    // Le même audio confirmé deux fois ne compte qu'une fois.
    cache.markDone(token, 1);
    expect(cache.sentences()!.total).toBe(41);
  });

  it('ne touche pas aux phrases d’une autre voix', () => {
    cache.markDone('b'.repeat(43), 1);
    expect(remainingCount(cache.sentences(), new Set())).toBe(3);
  });
});
