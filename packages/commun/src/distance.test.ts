import { describe, expect, it } from 'vitest';
import { distance } from './distance';

describe('lettres à changer entre deux mots', () => {
  it.each([
    ['koy', 'koy', 1, 0],
    ['koy', 'kooy', 1, 1],
    ['kway', 'koy', 1, 2],
    ['kway', 'koy', 2, 2],
    ['', 'ko', 2, 2],
    ['abc', 'bcd', 2, 2],
    ['telefon', 'telefone', 1, 1],
    ['aba', 'abaaba', 2, 3],
  ])('%s, %s (au plus %i) : %i', (a, b, max, n) => {
    expect(distance(a, b, max)).toBe(n);
    expect(distance(b, a, max)).toBe(n);
  });
});
