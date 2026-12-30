// Onglet « Classement » de la page Voix : ce que les participants voient à la fin d'une série.
// Les surnoms sont choisis par les participants ; l'équipe peut en masquer un (mot déplacé, vrai
// nom de famille) : la personne redevient alors « Voix anonyme » pour les autres.

import { useCallback, useEffect, useState } from 'react';
import { Squelette } from '../components/Squelette';
import { useMemoire } from '../lib/memoire';
import { errorText, useTeam } from '../lib/team';
import '../voix.css';

interface RankedVoice {
  id: string;
  /** Vide : une voix invitée par un autre membre. */
  numero: string | null;
  groupe: string | null;
  surnom: string | null;
  masque: boolean;
  semaine: number;
  total: number;
}

interface Ranking {
  participants: number;
  surnoms: number;
  lignes: RankedVoice[];
}

type Period = 'semaine' | 'total';

const nb = (n: number) => n.toLocaleString('fr-FR');

export function ClassementVoix() {
  const { client, member, langue } = useTeam();
  const [ranking, setRanking] = useMemoire<Ranking>(`classement:${member.user_id}:${langue.code}`);
  const [period, setPeriod] = useState<Period>('semaine');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: rpcError } = await client.rpc('ranking_overview', {
      p_language: langue.code,
    });
    if (rpcError) return setError(errorText(rpcError));
    setError(null);
    setRanking(data as Ranking);
  }, [client, langue.code, setRanking]);

  useEffect(() => {
    void load();
  }, [load]);

  async function setHidden(voice: RankedVoice, hidden: boolean) {
    const { error: rpcError } = await client.rpc('set_nickname_hidden', {
      p_speaker_id: voice.id,
      p_hidden: hidden,
    });
    if (rpcError) setError(errorText(rpcError));
    else void load();
  }

  const lines = (ranking?.lignes ?? [])
    .filter((v) => v[period] > 0)
    .sort((a, b) => b[period] - a[period]);

  return (
    <section className="carte">
      <h2>Classement des participants</h2>
      <p className="aide">
        Chaque participant le voit à la fin d’une série. Il choisit un surnom, ou reste « Voix
        anonyme » : son vrai nom ne s’affiche jamais. Un surnom gêne ? Masquez-le.
      </p>
      {error && <p className="message erreur">{error}</p>}
      <div className="filtres" role="group" aria-label="Période du classement">
        {(
          [
            ['semaine', 'Cette semaine'],
            ['total', 'Depuis le début'],
          ] as const
        ).map(([p, label]) => (
          <button
            key={p}
            aria-pressed={period === p}
            className={period === p ? 'actif' : ''}
            onClick={() => setPeriod(p)}
          >
            {label}
          </button>
        ))}
      </div>
      {!ranking ? (
        !error && <Squelette largeur="60%" />
      ) : lines.length === 0 ? (
        <p className="aide">
          {period === 'semaine'
            ? 'Personne n’a encore enregistré cette semaine.'
            : 'Personne n’a encore enregistré.'}
        </p>
      ) : (
        <ol className="rangs">
          {lines.map((voice) => (
            <li key={voice.id}>
              {/* À égalité, le même rang. */}
              <span className="rang">
                {lines.findIndex((v) => v[period] === voice[period]) + 1}
              </span>
              <span className="qui">
                <strong className={voice.masque ? 'masque' : ''}>
                  {voice.surnom ?? 'Voix anonyme'}
                </strong>
                <small>
                  {[voice.masque && 'surnom masqué', voice.numero, voice.groupe]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </span>
              <span className="phrases">{nb(voice[period])}</span>
              {voice.surnom && (
                <button
                  className="petit lien"
                  aria-label={`${voice.masque ? 'Remettre' : 'Masquer'} le surnom ${voice.surnom}`}
                  onClick={() => void setHidden(voice, !voice.masque)}
                >
                  {voice.masque ? 'Remettre' : 'Masquer'}
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
