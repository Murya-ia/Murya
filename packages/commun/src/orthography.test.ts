import { describe, expect, it } from 'vitest';
import cases from './orthographe.cas.json';
import {
  correctOrthography,
  orthographyAlerts,
  orthographyRules,
  type DecidedWord,
} from './orthography';

interface Case {
  cas: string;
  langue: string;
  texte: string;
  francais?: string;
  decisions?: DecidedWord[];
  attendu: string;
  a_verifier?: string[];
  francais_reconnus?: string[];
}

// Les mêmes exemples sont vérifiés côté export (worker/tests/test_orthographe.py).
describe("règles d'écriture (exemples communs avec l'export)", () => {
  it.each(cases as Case[])('$cas : $texte', (c) => {
    const result = correctOrthography(c.texte, c.langue, {
      french: c.francais,
      decisions: c.decisions,
    });
    expect(result.texte).toBe(c.attendu);
    expect(result.a_verifier).toEqual(c.a_verifier ?? []);
    if (c.francais_reconnus) expect(result.francais).toEqual(c.francais_reconnus);
  });

  it.each(cases as Case[])('$cas : corriger deux fois ne change plus rien', (c) => {
    const options = { french: c.francais, decisions: c.decisions };
    expect(correctOrthography(c.attendu, c.langue, options).texte).toBe(c.attendu);
  });
});

describe('correctOrthography', () => {
  it('dit quelles règles ont servi, et si un mot décidé a servi', () => {
    expect(correctOrthography('Ay ga koy.').regles).toEqual([]);
    expect(correctOrthography('Tchino kang.').regles).toEqual(['c', 'ŋ']);
    const decisions = [{ chosen_spelling: 'lokkol', rejected_variants: ['lekkol'] }];
    expect(correctOrthography('lekkol', 'dje', { decisions }).regles).toEqual([
      "mots décidés par l'équipe",
    ]);
    // Le mot est déjà bien écrit : rien à signaler.
    expect(correctOrthography('Lokkol', 'dje', { decisions }).regles).toEqual([]);
  });
});

describe('orthographyRules', () => {
  it("corrige l'exemple de chaque règle", () => {
    for (const language of ['dje', 'kby', 'ttq']) {
      const rules = orthographyRules(language);
      expect(rules.length).toBeGreaterThan(1);
      for (const rule of rules) expect(rule.corrige, rule.exemple).not.toBe(rule.exemple);
    }
    expect(orthographyRules('hau')).toEqual([]);
  });
});

describe('orthographyAlerts (import de phrases)', () => {
  it("ne dit rien d'une phrase bien écrite", () => {
    expect(orthographyAlerts('Ay ga koy ɲaŋ do, a̰ ḛ ṵ.')).toEqual([]);
    expect(orthographyAlerts('Nyǝ shiro ɍa Ǝ Ɍ.', 'kby')).toEqual([]);
    expect(orthographyAlerts('âăǝḍêǧîǰɣḷŋôṣšṭûẓ ÂĂƎḌÊǦÎJ̌ƔḶŊÔṢŠṬÛẒ qx.', 'ttq')).toEqual([]);
    expect(orthographyAlerts('nya bang é', 'hau')).toEqual([]);
  });

  it('dit ce qui ne suit pas les règles', () => {
    expect(orthographyAlerts('Nẽ ga ka.')).toEqual(['on écrit a̰ ḛ ḭ o̰ ṵ, pas ã ẽ ĩ õ ũ']);
    expect(orthographyAlerts('A bang.')[0]).toMatch(/^on écrit ŋ, pas ng/);
    expect(orthographyAlerts('kə', 'kby')[0]).toMatch(/^on écrit ǝ/);
    expect(orthographyAlerts('kéla', 'kby')).toEqual(['signes inattendus : é']);
    expect(orthographyAlerts('A ga koy  habu.')).toEqual([
      'espaces, apostrophes ou signes à remettre en ordre',
    ]);
    expect(orthographyAlerts('A ga koy @.')).toEqual(['signes inattendus : @']);
  });
});
