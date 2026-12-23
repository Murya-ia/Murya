import { useEffect, useState } from 'react';
import type { DecidedWord } from '@murya/commun';
import { useTeam } from './team';

/** Mots décidés de la langue (page Phrases) : ils passent avant les règles d'écriture. */
export function useDecidedWords(): DecidedWord[] {
  const { client, langue } = useTeam();
  const [words, setWords] = useState<DecidedWord[]>([]);
  useEffect(() => {
    let cancelled = false;
    void client
      .from('orthography_decisions')
      .select('word, chosen_spelling, rejected_variants')
      .eq('language_code', langue.code)
      .then(({ data }) => {
        if (!cancelled) setWords((data as DecidedWord[] | null) ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, [client, langue.code]);
  return words;
}
