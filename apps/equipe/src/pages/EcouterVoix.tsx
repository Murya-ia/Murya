// Écouter une voix : toutes ses phrases enregistrées, dans une fenêtre. Toute l'équipe peut
// l'ouvrir, quel que soit celui qui a envoyé le lien. Un toucher sur une phrase la fait
// entendre ; « Tout écouter » les enchaîne. On écoute seulement : les décisions se prennent dans
// la page Écoute.

import { useCallback, useEffect, useRef, useState } from 'react';
import { withoutMarks } from '@murya/commun';
import { Feuille } from '../components/Feuille';
import { IconeLecture, IconePause } from '../components/Icones';
import { Onde } from '../components/Onde';
import { Squelette } from '../components/Squelette';
import { TexteMarque } from '../components/TexteMarque';
import { useLecteur } from '../lib/lecteur';
import { errorText, useTeam } from '../lib/team';

/** Un enregistrement d'une voix (`voice_recordings` en base). */
interface Recording {
  id: string;
  /** Code de la phrase (« S0012 »). */
  phrase: string;
  test: boolean;
  prise: number;
  /** Phrase montrée en français, que la personne a dite dans sa langue. */
  oral: boolean;
  texte: string;
  traduction: string | null;
  /** Ce que l'équipe a écrit en écoutant. */
  transcription: string | null;
  duree_ms: number | null;
  statut: 'a_verifier' | 'valide' | 'corrige' | 'rejete' | 'doute';
}

const STATUS: Record<Recording['statut'], { label: string; className: string }> = {
  a_verifier: { label: 'À vérifier', className: 'gris' },
  valide: { label: 'Validé', className: 'succes' },
  corrige: { label: 'Validé', className: 'succes' },
  rejete: { label: 'Rejeté', className: 'refus' },
  doute: { label: 'Doute', className: 'alerte' },
};

const PAGE = 50;

export function EcouterVoix({
  speaker,
  origin,
  onClose,
}: {
  speaker: { id: string; number: string };
  /** D'où vient la voix : son nom si on a le droit de le voir, sinon celui qui l'a invitée. */
  origin: string;
  onClose: () => void;
}) {
  const { client, session, langue } = useTeam();
  const [rows, setRows] = useState<Recording[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  /** « Tout écouter » : à la fin d'une phrase, la suivante part toute seule. */
  const [chain, setChain] = useState(false);
  const lecteur = useLecteur(session);
  const { choisi, son, etat, jouer, preparer } = lecteur;
  const current = useRef<HTMLLIElement | null>(null);

  /** Charge la page suivante. Renvoie les phrases ajoutées. */
  const loadMore = useCallback(
    async (known: Recording[]): Promise<Recording[]> => {
      const { data, error: rpcError } = await client.rpc('voice_recordings', {
        p_speaker_id: speaker.id,
        p_limit: PAGE,
        p_offset: known.length,
      });
      if (rpcError) {
        setError(errorText(rpcError));
        return [];
      }
      setError(null);
      const page = data as { total: number; lignes: Recording[] };
      // Un audio arrivé entre-temps décale les pages : on n'affiche jamais le même deux fois.
      const seen = new Set(known.map((r) => r.id));
      const added = page.lignes.filter((r) => !seen.has(r.id));
      setTotal(page.total);
      setRows([...known, ...added]);
      return added;
    },
    [client, speaker.id],
  );

  useEffect(() => {
    void loadMore([]);
  }, [loadMore]);

  const index = rows?.findIndex((r) => r.id === choisi) ?? -1;

  // Pendant « Tout écouter » : la phrase en cours reste à l'écran, et la suivante est prête.
  useEffect(() => {
    if (chain) current.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [chain, choisi]);
  const next = rows?.[index + 1]?.id;
  useEffect(() => {
    if (chain && etat === 'lecture' && next) preparer(next);
  }, [chain, etat, next, preparer]);

  async function ended() {
    if (!chain || !rows) return;
    const following = rows[index + 1] ?? (rows.length < total ? (await loadMore(rows))[0] : null);
    if (following) void jouer(following.id);
    else setChain(false);
  }

  function toggle(id: string) {
    if (id !== choisi || etat === 'erreur') void jouer(id);
    else if (etat === 'pause') lecteur.reprendre();
    else lecteur.pause();
  }

  function toggleAll() {
    if (!chain || etat === 'erreur') {
      setChain(true);
      if (rows?.[0]) void jouer(etat === 'erreur' && choisi ? choisi : rows[0].id);
    } else if (etat === 'pause') lecteur.reprendre();
    else lecteur.pause();
  }

  const running = etat === 'lecture' || etat === 'chargement';

  return (
    <Feuille label={`Écouter la voix ${speaker.number}`} onClose={onClose} large>
      <div className="ecoute-voix-tete">
        <div>
          <h2 className="feuille-titre">Voix {speaker.number}</h2>
          <p className="aide">{origin}</p>
        </div>
        <button className="petit lien" onClick={onClose}>
          Fermer
        </button>
      </div>
      {error && <p className="message erreur">{error}</p>}
      {rows && rows.length > 0 && (
        <div className="ecoute-voix-tout">
          <button onClick={toggleAll}>
            {chain && running ? <IconePause /> : <IconeLecture />}
            {!chain ? 'Tout écouter' : running ? 'Pause' : 'Reprendre'}
          </button>
          <span className="aide" aria-live="polite">
            {chain && index >= 0
              ? `${index + 1} sur ${total}`
              : `${total} enregistrement${total > 1 ? 's' : ''}`}
          </span>
        </div>
      )}
      {rows === null && !error && (
        <div aria-busy="true" aria-label="Chargement des enregistrements">
          <Squelette largeur="70%" />
          <br />
          <Squelette largeur="45%" />
        </div>
      )}
      {rows?.length === 0 && <p className="vide">Aucun enregistrement pour le moment.</p>}
      {rows && rows.length > 0 && (
        <ul className="liste-audios">
          {rows.map((r) => {
            const active = r.id === choisi;
            const status = STATUS[r.statut];
            // Ce que la voix dit, dans sa langue ; à défaut, la phrase française à traduire.
            const said = r.transcription ?? (r.oral ? null : r.texte);
            const french = r.oral ? r.texte : r.traduction;
            const main = said ?? french ?? r.phrase;
            const playing = active && running;
            return (
              <li
                key={r.id}
                ref={active ? current : undefined}
                className={active ? 'actif' : undefined}
              >
                <button
                  className="ligne-audio"
                  aria-label={`${playing ? 'Pause' : 'Écouter'} : ${withoutMarks(main)}`}
                  onClick={() => toggle(r.id)}
                >
                  <span
                    className={`rond-lecture${active && etat === 'chargement' ? ' attente' : ''}`}
                  >
                    {playing ? <IconePause /> : <IconeLecture />}
                  </span>
                  <span className="ligne-texte">
                    <span lang={said ? langue.code : 'fr'}>
                      <TexteMarque texte={main} />
                    </span>
                    {said && french && <small>{french}</small>}
                    {!said && <small>Dit en {langue.name_fr.toLowerCase()}</small>}
                  </span>
                </button>
                {active && son && (
                  <Onde
                    peaks={son.peaks}
                    audio={lecteur.audio}
                    playing={etat === 'lecture'}
                    height={48}
                  />
                )}
                {active && etat === 'erreur' && (
                  <p className="message erreur">
                    Impossible de charger cet audio. Touchez la phrase pour réessayer.
                  </p>
                )}
                <div className="infos-audio">
                  <span className="aide">
                    {r.phrase}
                    {r.duree_ms !== null &&
                      ` · ${Math.max(1, Math.round(r.duree_ms / 1000)).toLocaleString('fr-FR')} s`}
                    {r.prise > 1 && ` · prise ${r.prise}`}
                    {r.test && ' · test'}
                  </span>
                  <span className={`etape ${status.className}`}>{status.label}</span>
                </div>
              </li>
            );
          })}
          {rows.length < total && (
            <li className="suite">
              <button className="petit secondaire" onClick={() => void loadMore(rows)}>
                Afficher la suite
              </button>
            </li>
          )}
        </ul>
      )}
      <audio
        ref={lecteur.audio}
        onPlay={lecteur.suivre}
        onPause={lecteur.suivre}
        onEnded={() => void ended()}
      />
    </Feuille>
  );
}
