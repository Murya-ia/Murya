// Les mots décidés par l'équipe : une seule écriture par mot, pour tout le monde. On les ajoute en
// transcrivant (« + Ajouter ») ou dans Phrases → Mots décidés ; ils passent avant les règles
// d'écriture et complètent le dictionnaire.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { prepareWords, readNote, writeNote, type DecidedWord, type WordNote } from '@murya/commun';
import { errorText, useTeam } from './team';

export interface Decision extends DecidedWord {
  id: number;
  word: string;
  rejected_variants: string[];
  note: string | null;
  decided_at: string;
}

const clean = (text: string) => text.replace(/\s+/g, ' ').trim().normalize('NFC');
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** La base donne au plus 1000 lignes à la fois. */
const PAGE = 1000;

/** Les écritures qu'un mot décidé remplace. */
export const replaced = (d: Decision) =>
  [...new Set([d.word, ...d.rejected_variants])].filter((w) => !same(w, d.chosen_spelling));

async function fetchDecisions(client: SupabaseClient, language: string): Promise<Decision[]> {
  const all: Decision[] = [];
  for (;;) {
    const { data } = await client
      .from('orthography_decisions')
      .select('id, word, chosen_spelling, rejected_variants, note, decided_at')
      .eq('language_code', language)
      .order('word')
      .range(all.length, all.length + PAGE - 1);
    all.push(...((data as Decision[] | null) ?? []));
    if (!data || data.length < PAGE) return all;
  }
}

/** Mots décidés de la langue. `null` : pas encore chargés. */
export function useDecidedWords(): { decisions: Decision[] | null; reload: () => Promise<void> } {
  const { client, langue } = useTeam();
  const [decisions, setDecisions] = useState<Decision[] | null>(null);
  const current = useRef(langue.code);
  current.current = langue.code;
  const reload = useCallback(async () => {
    const found = await fetchDecisions(client, langue.code);
    if (current.current === langue.code) setDecisions(found);
  }, [client, langue.code]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { decisions, reload };
}

/** Prépare le dictionnaire pendant que la personne écoute : rien ne bloque quand elle écrit. */
export function usePreparedWords() {
  const { langue } = useTeam();
  useEffect(() => {
    const steps = prepareWords(langue.code);
    const next = () => {
      if (!steps.next().done) timer = setTimeout(next, 80);
    };
    let timer = setTimeout(next, 800);
    return () => clearTimeout(timer);
  }, [langue.code]);
}

/** Un mot sans rien de neuf à en dire garde ce que l'équipe en savait déjà. */
function mergedNote(info: WordNote, before: WordNote): string | null {
  const told = info.sorte !== 'langue' || !!info.francais?.trim();
  return writeNote({ ...(told ? info : before), reste: info.reste.trim() || before.reste });
}

/** Enregistre la bonne écriture d'un mot. Rend un message si ce n'est pas possible, sinon null. */
export async function decideWord(
  client: SupabaseClient,
  {
    decisions,
    language,
    author,
    spelling,
    variants,
    info,
  }: {
    decisions: Decision[];
    language: string;
    author: string;
    spelling: string;
    variants: string[];
    /** Sa sorte, et ce mot en français. */
    info: WordNote;
  },
): Promise<string | null> {
  const good = clean(spelling);
  if (!good) return 'Écrivez le mot.';
  if (info.sorte === 'modifie' && !info.francais?.trim()) {
    return 'De quel mot français vient-il ? Par exemple : cuisine.';
  }
  const others = variants.map(clean).filter((word) => word && !same(word, good));
  const known = decisions.find((d) => same(d.chosen_spelling, good));
  // Un mot ne peut pas être à la fois bien écrit sur une ligne et remplacé sur une autre.
  const clash = decisions.find(
    (d) =>
      d !== known &&
      [d.chosen_spelling, ...replaced(d)].some((w) => [good, ...others].some((x) => same(w, x))),
  );
  if (clash) {
    const old = replaced(clash);
    return (
      `Déjà décidé : « ${clash.chosen_spelling} »` +
      (old.length > 0 ? ` remplace « ${old.join(' », « ')} »` : ' est la bonne écriture') +
      '. Pour changer d’avis, un responsable qualité ou un admin retire d’abord cette ligne dans Phrases → Mots décidés.'
    );
  }
  const values = {
    chosen_spelling: good,
    rejected_variants: [...new Set([...(known ? replaced(known) : []), ...others])],
    note: mergedNote(info, readNote(known?.note)),
    decided_by: author,
    decided_at: new Date().toISOString(),
  };
  const table = client.from('orthography_decisions');
  const { error } = known
    ? await table.update(values).eq('id', known.id)
    : await table.insert({ ...values, language_code: language, word: good });
  return error ? errorText(error) : null;
}
