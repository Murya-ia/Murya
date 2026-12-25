// Onglet « Liens » de la page Voix : le lien public et les liens de groupe, avec ce que chacun a
// apporté (personnes, phrases). On les copie, on les partage, on les ferme ou on les rouvre.
// Un groupe peut avoir un objectif, que les participants voient avancer à la fin d'une série.
// Un lien fermé n'accepte plus de nouvelles personnes ; celles qui ont commencé continuent.

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Partage } from '../components/Partage';
import { Squelette } from '../components/Squelette';
import { groupLink, groupMessage, PUBLIC_LANGUAGE, PUBLIC_LINK, readGoal } from '../lib/liens';
import { useMemoire } from '../lib/memoire';
import { errorText, languageName, useTeam } from '../lib/team';

interface Counts {
  /** Personnes qui ont donné leur accord. */
  inscrits: number;
  /** Parmi elles, celles qui ont enregistré au moins une phrase après le test. */
  actifs: number;
  phrases: number;
  dernier_audio: string | null;
}

interface GroupLink extends Counts {
  id: string;
  code: string;
  libelle: string;
  /** Vide : le réglage par défaut. */
  phrases_par_serie: number | null;
  /** Objectif du groupe, en phrases, montré aux participants à la fin d'une série. */
  objectif: number | null;
  recruteur: string;
  cree_le: string;
  ferme_le: string | null;
}

interface Overview {
  serie_par_defaut: number;
  liens: GroupLink[];
  /** Inscriptions libres, sans lien de groupe (admins seulement). */
  public: Counts | null;
}

const nb = (n: number) => n.toLocaleString('fr-FR');
const day = (date: string) => new Date(date).toLocaleDateString('fr-FR');

export function LiensVoix({ version }: { version: number }) {
  const { client, member, has, langue } = useTeam();
  const [overview, setOverview] = useMemoire<Overview>(`liens:${member.user_id}:${langue.code}`);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: rpcError } = await client.rpc('group_links_overview', {
      p_language: langue.code,
    });
    if (rpcError) return setError(errorText(rpcError));
    setError(null);
    setOverview(data as Overview);
  }, [client, langue.code, setOverview]);

  // `version` change quand un lien vient d'être créé.
  useEffect(() => {
    void load();
  }, [load, version]);

  async function setClosed(link: GroupLink, closed: boolean) {
    const { error: rpcError } = await client.rpc('close_group_link', {
      p_id: link.id,
      p_closed: closed,
    });
    if (rpcError) setError(errorText(rpcError));
    else void load();
  }

  /** Renvoie un message d'erreur, ou null si c'est fait. */
  async function setGoal(link: GroupLink, goal: number | null): Promise<string | null> {
    const { error: rpcError } = await client.rpc('set_group_goal', {
      p_id: link.id,
      p_goal: goal,
    });
    if (rpcError) return errorText(rpcError);
    await load();
    return null;
  }

  return (
    <>
      {error && <p className="message erreur">{error}</p>}
      {overview?.public &&
        (langue.code === PUBLIC_LANGUAGE ? (
          <PublicLink counts={overview.public} />
        ) : (
          <p className="aide intro">
            Le lien public enregistre une autre langue pour le moment. Pour le{' '}
            {languageName(langue).toLowerCase()}, créez un lien de groupe.
          </p>
        ))}

      <section className="carte">
        <h2>Liens de groupe</h2>
        {!overview ? (
          !error && (
            <div aria-busy="true" aria-label="Chargement des liens">
              <Squelette largeur="60%" />
              <br />
              <Squelette largeur="40%" />
            </div>
          )
        ) : overview.liens.length === 0 ? (
          <p className="aide">
            Aucun lien de groupe pour le moment. Touchez « + Inviter » pour en créer un : un seul
            lien suffit pour toute une classe ou tout un groupe WhatsApp.
          </p>
        ) : (
          <div className="tableau-defilant">
            <table className="tableau empile">
              <thead>
                <tr>
                  <th>Groupe</th>
                  <th>Code</th>
                  <th>Personnes</th>
                  <th>Ont enregistré</th>
                  <th>Phrases</th>
                  <th>Dernier audio</th>
                  {has('admin') && <th>Recruteur</th>}
                  <th>État</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {overview.liens.map((link) => (
                  <tr key={link.id}>
                    <td className="titre-ligne-tableau">{link.libelle}</td>
                    <td
                      data-label="Code"
                      title={`Créé le ${day(link.cree_le)}, séries de ${link.phrases_par_serie ?? overview.serie_par_defaut} phrases`}
                    >
                      <code>{link.code}</code>
                    </td>
                    <td data-label="Personnes">{nb(link.inscrits)}</td>
                    <td data-label="Ont enregistré">{nb(link.actifs)}</td>
                    <td data-label="Phrases">
                      <Goal link={link} save={(goal) => setGoal(link, goal)} />
                    </td>
                    <td data-label="Dernier audio">
                      {link.dernier_audio ? day(link.dernier_audio) : '—'}
                    </td>
                    {has('admin') && <td data-label="Recruteur">{link.recruteur}</td>}
                    <td data-label="État">
                      {link.ferme_le ? (
                        <span className="etape gris">Fermé</span>
                      ) : (
                        <span className="etape succes">Ouvert</span>
                      )}
                    </td>
                    <td className="actions">
                      {link.ferme_le ? (
                        <button
                          className="petit secondaire"
                          onClick={() => void setClosed(link, false)}
                        >
                          Rouvrir
                        </button>
                      ) : (
                        <>
                          <Partage
                            compact
                            link={groupLink(link.code)}
                            message={groupMessage(groupLink(link.code), langue)}
                          />
                          <CloseButton onConfirm={() => void setClosed(link, true)} />
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

/** Le lien public : une seule adresse, pour tout le monde. */
function PublicLink({ counts }: { counts: Counts }) {
  const { langue } = useTeam();
  return (
    <section className="carte">
      <h2>Lien public</h2>
      <p className="aide">
        Toute personne qui ouvre cette adresse peut participer, sans compte et sans invitation.
      </p>
      <div className="lien-cree">
        <code className="lien-invitation">{PUBLIC_LINK}</code>
        <p>
          <strong>{nb(counts.inscrits)}</strong> personne(s) · <strong>{nb(counts.actifs)}</strong>{' '}
          ont enregistré · <strong>{nb(counts.phrases)}</strong> phrase(s)
          {counts.dernier_audio && ` · dernier audio le ${day(counts.dernier_audio)}`}
        </p>
        <div className="boutons">
          <Partage link={PUBLIC_LINK} message={groupMessage(PUBLIC_LINK, langue)} />
        </div>
      </div>
    </section>
  );
}

/** « 702 sur 1 000 », sa barre, et de quoi fixer ou changer l'objectif du groupe. */
function Goal({
  link,
  save,
}: {
  link: GroupLink;
  save: (goal: number | null) => Promise<string | null>;
}) {
  const [typed, setTyped] = useState<string | null>(null); // null : on ne modifie pas
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const goal = readGoal(typed ?? '');
    const failure =
      goal === undefined ? errorText({ message: 'objectif_invalide' }) : await save(goal);
    setError(failure);
    if (!failure) setTyped(null);
  }

  if (typed !== null) {
    return (
      <form className="objectif" onSubmit={(e) => void submit(e)}>
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={1_000_000}
          autoFocus
          aria-label={`Objectif de « ${link.libelle} », en phrases`}
          placeholder="Aucun"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
        <button className="petit" type="submit">
          OK
        </button>
        {error && <small className="erreur-export">{error}</small>}
      </form>
    );
  }
  return (
    <div className="objectif">
      <span>
        <strong>{nb(link.phrases)}</strong>
        {link.objectif && ` sur ${nb(link.objectif)}`}
      </span>
      {link.objectif && (
        <progress
          value={Math.min(link.phrases, link.objectif)}
          max={link.objectif}
          aria-label={`Avancée de « ${link.libelle} »`}
        />
      )}
      {!link.ferme_le && (
        <button className="petit lien" onClick={() => setTyped(String(link.objectif ?? ''))}>
          {link.objectif ? 'Changer l’objectif' : 'Fixer un objectif'}
        </button>
      )}
    </div>
  );
}

/** Fermeture en deux clics, pour éviter les erreurs. */
function CloseButton({ onConfirm }: { onConfirm: () => void }) {
  const [confirming, setConfirming] = useState(false);
  return confirming ? (
    <button
      className="petit danger"
      title="Plus de nouvelles personnes ; celles qui ont commencé continuent."
      onClick={onConfirm}
    >
      Confirmer
    </button>
  ) : (
    <button className="petit lien" onClick={() => setConfirming(true)}>
      Fermer
    </button>
  );
}
