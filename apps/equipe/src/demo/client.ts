// Mode démo (développement seulement) : l'espace équipe avec des données d'exemple, sans
// compte ni base, pour travailler l'interface sur grand et petit écran.
//   npm run dev:equipe   puis   http://localhost:5174/?demo   (ou ?demo=bachir, ?demo=mariama)
// Jamais inclus dans la version en ligne (voir main.tsx). Les filtres sont ignorés et les
// écritures ne font rien, sauf un mot ajouté au dictionnaire, gardé jusqu'au rechargement.

import type { SupabaseClient } from '@supabase/supabase-js';
import { addRow, chooseMember, demoMember, demoSession, rpcResult, tableRows } from './fixtures';

interface Result {
  data: unknown;
  error: null;
  count?: number;
}

class DemoQuery implements PromiseLike<Result> {
  private head = false;
  private single = false;
  private start = 0;
  private end = Infinity;

  constructor(private readonly table: string) {}

  select(_columns?: string, options?: { head?: boolean }) {
    this.head = options?.head ?? false;
    return this;
  }
  range(from: number, to: number) {
    this.start = from;
    this.end = to;
    return this;
  }
  maybeSingle() {
    this.single = true;
    return this;
  }
  eq() {
    return this;
  }
  not() {
    return this;
  }
  limit() {
    return this;
  }
  in() {
    return this;
  }
  order() {
    return this;
  }
  insert(row: Record<string, unknown>) {
    addRow(this.table, row);
    return this;
  }
  update() {
    return this;
  }
  delete() {
    return this;
  }
  returns() {
    return this;
  }

  then<A = Result, B = never>(
    resolve?: ((value: Result) => A | PromiseLike<A>) | null,
    reject?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    const rows = tableRows(this.table).slice(this.start, this.end + 1);
    const result: Result = this.head
      ? { data: null, error: null, count: rows.length }
      : this.single
        ? { data: (this.table === 'team_members' ? demoMember() : rows[0]) ?? null, error: null }
        : { data: rows, error: null, count: rows.length };
    // Un petit délai, comme un vrai réseau : on voit les états « Chargement… ».
    return new Promise<Result>((r) => setTimeout(() => r(result), 150)).then(resolve, reject);
  }
}

export function createDemoClient(name: string): SupabaseClient {
  chooseMember(name);
  const client = {
    from: (table: string) => new DemoQuery(table),
    // Comme supabase-js : une promesse, qui accepte aussi `.single()` (même résultat ici).
    rpc: (name: string, args: Record<string, unknown> = {}) => {
      const result = new Promise((r) => setTimeout(r, 150)).then(() => ({
        data: rpcResult(name, args),
        error: null,
      }));
      return Object.assign(result, { single: () => result });
    },
    auth: {
      getSession: async () => ({ data: { session: demoSession() } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      signOut: async () => {
        sessionStorage.removeItem('murya-demo');
        location.href = '/';
      },
      signInWithPassword: async () => ({ error: null }),
    },
  };
  return client as unknown as SupabaseClient;
}
