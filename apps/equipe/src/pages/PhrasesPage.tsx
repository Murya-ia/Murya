// Gestion des phrases (spec §5.2) : import CSV depuis Google Sheets (admin), liste avec les
// lectures validées et les signalements « je n'arrive pas à lire », désactivation, et règles
// d'écriture (ReglesEcriture.tsx).

import { useCallback, useEffect, useMemo, useState } from 'react';
import { csvToObjects, orthographyAlerts, parseCsv } from '@murya/commun';
import { errorText, useTeam } from '../lib/team';
import { ImageForm, ParlerLibrement } from './ParlerLibrement';
import { ReglesEcriture } from './ReglesEcriture';

interface SentenceRow {
  id: number;
  code: string;
  text: string;
  translation_fr: string | null;
  theme: string | null;
  active: boolean;
  is_test: boolean;
  collection_mode: 'lecture' | 'traduction_orale' | 'libre';
  image_key: string | null;
  version: number;
  validated_reads: number;
  pending_reads: number;
}

const PAGE_SIZE = 1000; // limite de Supabase par requête

export function PhrasesPage() {
  const { client, has, langue } = useTeam();
  const [sentences, setSentences] = useState<SentenceRow[] | null>(null);
  const [flags, setFlags] = useState<Map<number, number>>(new Map());
  const [search, setSearch] = useState('');
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleteResult, setDeleteResult] = useState<string | null>(null);
  const [imageOf, setImageOf] = useState<SentenceRow | null>(null);

  const load = useCallback(async () => {
    const all: SentenceRow[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error: loadError } = await client
        .from('sentences')
        .select(
          'id, code, text, translation_fr, theme, active, is_test, collection_mode, image_key, version, validated_reads, pending_reads',
        )
        .eq('language_code', langue.code)
        .order('code')
        .range(from, from + PAGE_SIZE - 1);
      if (loadError) return setError(errorText(loadError));
      all.push(...(data as SentenceRow[]));
      if (data.length < PAGE_SIZE) break;
    }
    setSentences(all);
    const { data: flagRows } = await client
      .from('sentence_flags')
      .select('sentence_id, sentences!inner(language_code)')
      .eq('sentences.language_code', langue.code);
    const counts = new Map<number, number>();
    for (const row of flagRows ?? []) {
      counts.set(row.sentence_id as number, (counts.get(row.sentence_id as number) ?? 0) + 1);
    }
    setFlags(counts);
  }, [client, langue.code]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (sentences ?? []).filter(
      (s) =>
        (!onlyFlagged || flags.has(s.id)) &&
        (!needle ||
          s.code.toLowerCase().includes(needle) ||
          s.text.toLowerCase().includes(needle) ||
          (s.translation_fr ?? '').toLowerCase().includes(needle)),
    );
  }, [sentences, search, onlyFlagged, flags]);

  async function toggleActive(sentence: SentenceRow) {
    const { error: updateError } = await client
      .from('sentences')
      .update({ active: !sentence.active })
      .eq('id', sentence.id);
    if (updateError) setError(errorText(updateError));
    else void load();
  }

  async function deleteFiltered() {
    const codes = visible.map((s) => s.code);
    if (codes.length === 0) return;
    if (
      !confirm(
        `Supprimer définitivement ${codes.length} phrase(s) ? ` +
          `Les phrases déjà enregistrées seront conservées. Action irréversible.`,
      )
    )
      return;
    setError(null);
    setDeleteResult(null);
    const { data, error: delError } = await client.rpc('delete_sentences', {
      p_language: langue.code,
      p_codes: codes,
    });
    if (delError) return setError(errorText(delError));
    const r = data as { supprimees: number; ignorees_avec_audio: number };
    setDeleteResult(
      `${r.supprimees} phrase(s) supprimée(s)` +
        (r.ignorees_avec_audio
          ? ` · ${r.ignorees_avec_audio} conservée(s) (déjà enregistrée(s))`
          : '') +
        '.',
    );
    void load();
  }

  const stats = useMemo(() => {
    const active = (sentences ?? []).filter((s) => s.active && !s.is_test);
    const list = active.filter((s) => s.collection_mode !== 'libre');
    const byReads = [0, 1, 2, 3].map(
      (n) =>
        list.filter((s) => (n === 3 ? s.validated_reads >= 3 : s.validated_reads === n)).length,
    );
    return { total: list.length, byReads, questions: active.length - list.length };
  }, [sentences]);

  return (
    <>
      <h1>Phrases</h1>
      {has('admin') && <CsvImport onImported={() => void load()} />}
      {has('admin') && sentences && <ParlerLibrement questions={stats.questions} />}
      {error && <p className="message erreur">{error}</p>}

      <section className="carte">
        <h2>Phrases · {langue.name_fr.toLowerCase()}</h2>
        {sentences && (
          <p className="aide">
            {stats.total} phrases actives · lectures validées : 0 → {stats.byReads[0]}, 1 →{' '}
            {stats.byReads[1]}, 2 → {stats.byReads[2]}, 3 ou plus → {stats.byReads[3]}
          </p>
        )}
        <div className="filtres">
          <input
            placeholder={`Chercher (code, ${langue.name_fr.toLowerCase()}, français)…`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <label className="case-ligne">
            <input
              type="checkbox"
              checked={onlyFlagged}
              onChange={(e) => setOnlyFlagged(e.target.checked)}
            />
            Seulement les phrases signalées ({flags.size})
          </label>
          {has('admin') && search.trim() !== '' && visible.length > 0 && (
            <button className="petit lien" onClick={() => void deleteFiltered()}>
              Supprimer définitivement ces {visible.length}
            </button>
          )}
        </div>
        {deleteResult && <p className="message succes">{deleteResult}</p>}
        {!sentences ? (
          <p>Chargement…</p>
        ) : (
          <div className="tableau-defilant haut">
            <table className="tableau">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>{langue.name_fr}</th>
                  <th>Français</th>
                  <th>Lectures</th>
                  <th>Signalée</th>
                  <th>État</th>
                </tr>
              </thead>
              <tbody>
                {visible.slice(0, 500).map((s) => (
                  <tr key={s.id} className={s.active ? '' : 'inactive'}>
                    <td>
                      {s.code}
                      {s.is_test && (
                        <span
                          className="pastille-discrete"
                          title="Ancienne phrase d’essai : elle n’est plus proposée aux voix."
                        >
                          ancien test
                        </span>
                      )}
                      {s.collection_mode === 'traduction_orale' && (
                        <span className="pastille-discrete">prompt oral</span>
                      )}
                      {s.collection_mode === 'libre' && (
                        <span className="pastille-discrete">parole libre</span>
                      )}
                      {s.version > 1 && <span className="pastille-discrete">v{s.version}</span>}
                    </td>
                    <td lang={s.collection_mode === 'lecture' ? langue.code : 'fr'}>
                      {s.text}
                      {s.collection_mode === 'libre' && (has('admin') || s.image_key) && (
                        <button className="petit lien image-lien" onClick={() => setImageOf(s)}>
                          {s.image_key ? 'Voir l’image' : 'Ajouter une image'}
                        </button>
                      )}
                    </td>
                    <td className="aide">{s.translation_fr}</td>
                    <td>
                      {s.validated_reads}
                      {s.pending_reads > 0 && <span className="aide"> (+{s.pending_reads})</span>}
                    </td>
                    <td>{flags.get(s.id) ? `${flags.get(s.id)} fois` : ''}</td>
                    <td>
                      {has('admin') ? (
                        <button className="petit lien" onClick={() => void toggleActive(s)}>
                          {s.active ? 'Désactiver' : 'Réactiver'}
                        </button>
                      ) : s.active ? (
                        'Active'
                      ) : (
                        'Inactive'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {visible.length > 500 && (
              <p className="aide">
                500 premières phrases affichées sur {visible.length} : affinez la recherche.
              </p>
            )}
          </div>
        )}
      </section>

      {imageOf && (
        <ImageForm
          sentence={imageOf}
          onClose={() => setImageOf(null)}
          onChanged={() => void load()}
        />
      )}
      <ReglesEcriture />
    </>
  );
}

/** Import d'un CSV exporté de Google Sheets, avec aperçu et alertes d'orthographe. */
function CsvImport({ onImported }: { onImported: () => void }) {
  const { client, langue } = useTeam();
  // Le texte est dans la colonne qui porte le nom de la langue (« zarma », « kanouri »…).
  const column = langue.mother_tongue_code;
  const [rows, setRows] = useState<Record<string, string>[] | null>(null);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isValidated = (row: Record<string, string>) =>
    ['validee', 'valide'].includes(
      (row.statut ?? '')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, ''),
    );

  async function readFile(file: File) {
    setResult(null);
    setError(null);
    setFileName(file.name);
    const objects = csvToObjects(parseCsv(await file.text()));
    // Un fichier de textes à dire (« mode » et « francais ») peut se passer de la colonne de la
    // langue : le même sert alors pour toutes les langues.
    const first = objects[0] ?? {};
    const spokenOnly = 'mode' in first && 'francais' in first;
    const missing = ['id', ...(spokenOnly ? [] : [column]), 'statut'].filter(
      (k) => objects.length > 0 && !(k in first),
    );
    if (missing.length > 0) {
      setRows(null);
      return setError(`Colonnes manquantes dans le fichier : ${missing.join(', ')}.`);
    }
    setRows(objects);
  }

  const validated = rows?.filter(isValidated) ?? [];
  const alerts = validated
    .map((row) => ({ row, alerts: orthographyAlerts(row[column] ?? '', langue.code) }))
    .filter((a) => a.alerts.length > 0);

  async function runImport() {
    if (!rows) return;
    setBusy(true);
    setError(null);
    const { data, error: rpcError } = await client.rpc('import_sentences', {
      p_language: langue.code,
      // Seules les lignes « Validée » comptent : les autres partent vides (elles gardent leur
      // place, pour que les numéros de ligne des erreurs restent justes). Un fichier de
      // milliers de phrases à écrire reste ainsi léger à envoyer.
      p_rows: rows.map((row) => (isValidated(row) ? row : {})),
    });
    setBusy(false);
    if (rpcError) return setError(errorText(rpcError));
    setResult(data as Record<string, unknown>);
    setRows(null);
    onImported();
  }

  return (
    <section className="carte">
      <h2>Importer des phrases</h2>
      <p className="aide">
        Dans Google Sheets : Fichier → Télécharger → CSV. Colonnes attendues : id, {column},
        francais, theme, auteur, relu_par, statut. Seules les lignes au statut « Validée » sont
        importées ; une phrase existante est mise à jour par son id, avec une nouvelle version si
        son texte change.
      </p>
      <p className="aide">
        Colonne <strong>mode</strong> facultative : laissez vide pour une phrase à lire ; mettez{' '}
        <strong>oral</strong> pour un prompt oral (la personne voit le <strong>français</strong> et
        le dit en {langue.name_fr.toLowerCase()} à voix haute — l'équipe transcrit ensuite à
        l'écoute). Pour un prompt oral, le texte montré vient de la colonne{' '}
        <strong>francais</strong> ; la colonne {column} reste vide. Mettez <strong>libre</strong>{' '}
        pour une question de « Parler librement » : la question s’écrit dans la colonne{' '}
        <strong>francais</strong>.
      </p>
      <input
        type="file"
        accept=".csv,text/csv"
        onChange={(e) => e.target.files?.[0] && void readFile(e.target.files[0])}
      />
      {error && <p className="message erreur">{error}</p>}

      {rows && (
        <div className="apercu">
          <p>
            <strong>{fileName}</strong> : {rows.length} lignes, dont{' '}
            <strong>{validated.length}</strong> « Validée ».
          </p>
          {alerts.length > 0 ? (
            <div className="message alerte">
              <p>
                {alerts.length} phrase(s) à vérifier avant l’import (orthographe officielle de 1999)
                :
              </p>
              <ul>
                {alerts.slice(0, 30).map(({ row, alerts: list }) => (
                  <li key={row.id}>
                    <strong>{row.id}</strong> <span lang={langue.code}>« {row[column]} »</span> —{' '}
                    {list.join(' ; ')}
                  </li>
                ))}
              </ul>
              {alerts.length > 30 && <p>… et {alerts.length - 30} autre(s).</p>}
            </div>
          ) : (
            <p className="message succes">Aucune alerte d’orthographe.</p>
          )}
          <button onClick={() => void runImport()} disabled={busy || validated.length === 0}>
            {busy ? 'Import…' : `Importer ${validated.length} phrase(s)`}
          </button>
        </div>
      )}

      {result && (
        <div className="message succes">
          <p>
            Import terminé : {String(result.ajoutees)} ajoutée(s), {String(result.modifiees)}{' '}
            modifiée(s) (dont {String(result.nouvelles_versions)} nouvelle(s) version(s)),{' '}
            {String(result.inchangees)} inchangée(s), {String(result.ignorees)} ignorée(s) (pas «
            Validée »).
          </p>
          {(result.erreurs as { ligne: number; id: string; erreur: string }[]).map((e) => (
            <p key={e.ligne} className="erreur-ligne">
              Ligne {e.ligne} ({e.id || 'sans id'}) :{' '}
              {e.erreur === 'id_invalide' ? 'identifiant invalide' : 'texte vide'}
            </p>
          ))}
        </div>
      )}
    </section>
  );
}
