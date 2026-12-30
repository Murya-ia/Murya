// Suivi des voix, page par page (des milliers de personnes peuvent participer) :
//   - chaque voix : contactée → d'accord → en cours → série finie ;
//   - toute l'équipe voit toutes les voix de ses langues et les écoute (EcouterVoix.tsx) ; le nom
//     d'une personne reste visible seulement par celui qui l'a invitée et par les admins ;
//   - enregistrer un consentement oral, révoquer un lien (derrière « Plus », comme les autres
//     actions rares : la liste reste courte, surtout sur téléphone) ;
//   - demander le retrait d'une voix (recruteur), la retirer (admin) — voir RetraitVoix.tsx.

import { useCallback, useEffect, useState } from 'react';
import { Squelette } from '../components/Squelette';
import { sendOralConsent } from '../lib/api';
import { useMemoire } from '../lib/memoire';
import { errorText, useTeam } from '../lib/team';
import { IconeLecture } from '../components/Icones';
import { EcouterVoix } from './EcouterVoix';
import {
  CancelRequestButton,
  IdentityButton,
  RequestWithdrawalButton,
  SpeakerSearch,
  type WithdrawalRequest,
  type WithdrawTarget,
} from './RetraitVoix';
import '../voix.css';

interface Speaker {
  id: string;
  number: string;
  status: 'inscrite' | 'active' | 'terminee';
  assisted_reading: boolean;
}

/** Une participation : lien personnel, inscription par un lien de groupe, ou inscription libre. */
interface VoiceRow {
  id: string;
  /** Nom de la personne ou du groupe. Vide si un autre membre l'a invitée (sauf pour un admin). */
  label: string | null;
  created_at: string;
  /** Fin du lien : vide aussi pour les voix des autres. */
  expires_at: string | null;
  revoked_at: string | null;
  /** Vide : inscription libre. */
  recruiter_id: string | null;
  group_link_id: string | null;
  /** Vide : lien personnel envoyé, accord pas encore donné. */
  speaker: Speaker | null;
  progress: { total: number; enregistrees: number; sautees: number } | null;
  /** Enregistrements reçus, à écouter. */
  audios: number;
}

type Filter = 'toutes' | 'miennes' | 'actives' | 'personnels';
type Counts = Record<Filter, number>;

interface VoicesPage {
  total: number;
  compteurs: Counts;
  lignes: VoiceRow[];
}

const STAGES: Record<string, { label: string; className: string }> = {
  invitee: { label: 'Contactée', className: 'gris' },
  inscrite: { label: 'D’accord', className: '' },
  active: { label: 'En cours', className: 'succes' },
  terminee: { label: 'Série finie', className: 'succes' },
};

const FILTERS: [Filter, string][] = [
  ['toutes', 'Toutes'],
  ['miennes', 'Mes voix'],
  ['actives', 'En cours'],
  ['personnels', 'Liens personnels'],
];
/** Les autres filtres ne servent qu'à ceux qui invitent des voix. */
const FILTERS_FOR_ALL: Filter[] = ['toutes', 'actives'];

const PAGE = 25;

const nb = (n: number) => n.toLocaleString('fr-FR');

export function SuiviVoix({
  names,
  requests,
  version,
  onChanged,
  onWithdraw,
}: {
  /** Nom de chaque membre, par identifiant. */
  names: Map<string, string>;
  requests: WithdrawalRequest[];
  /** Change quand la liste doit être relue (lien créé, voix retirée…). */
  version: number;
  onChanged: () => void;
  onWithdraw: (target: WithdrawTarget) => void;
}) {
  const { client, member, has, langue } = useTeam();
  const invites = has('recruteur') || has('admin');
  const [filter, setFilter] = useState<Filter>('toutes');
  const [offset, setOffset] = useState(0);
  // La dernière page connue s'affiche tout de suite ; la base la met à jour ensuite.
  const memory = `voix:${member.user_id}:${langue.code}`;
  const [page, setPage] = useMemoire<VoicesPage>(`${memory}:${filter}:${offset}`);
  const [counts, setCounts] = useMemoire<Counts>(`${memory}:compteurs`);
  const [oral, setOral] = useState<VoiceRow | null>(null);
  const [listening, setListening] = useState<{ id: string; number: string; origin: string }>();
  /** La voix dont on a touché « Plus ». */
  const [opened, setOpened] = useState<string>();
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    // Toutes les voix de la langue de travail ; la RLS cache le nom de celles des autres.
    const { data, error: rpcError } = await client.rpc('voices_page', {
      p_language: langue.code,
      p_filter: filter,
      p_limit: PAGE,
      p_offset: offset,
    });
    if (rpcError) return setError(errorText(rpcError));
    const result = data as VoicesPage;
    setError(null);
    setCounts(result.compteurs);
    // Plus rien sur cette page (dernière voix retirée, autre langue) : on revient en arrière.
    if (result.lignes.length === 0 && offset > 0) setOffset(Math.max(0, offset - PAGE));
    else setPage(result);
  }, [client, langue.code, filter, offset, setPage, setCounts]);

  useEffect(() => {
    void load();
  }, [load, version]);

  async function revoke(invite: VoiceRow) {
    const { error: updateError } = await client
      .from('invites')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', invite.id);
    if (updateError) setError(errorText(updateError));
    else void load();
  }

  async function toggleAssisted(speakerId: string, value: boolean) {
    const { error: rpcError } = await client.rpc('set_assisted_reading', {
      p_speaker_id: speakerId,
      p_value: value,
    });
    if (rpcError) setError(errorText(rpcError));
    else void load();
  }

  function goTo(next: number) {
    setOffset(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openOralConsent(invite: VoiceRow) {
    setOral(invite);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function closeOralConsent(changed: boolean) {
    setOral(null);
    if (changed) void load();
  }

  /** Celui qui a invité la voix, ou le lien public. */
  const inviterOf = (invite: VoiceRow) =>
    invite.recruiter_id ? (names.get(invite.recruiter_id) ?? '—') : 'Lien public';

  const requestOf = new Map(requests.map((r) => [r.speaker_id, r]));
  const total = page?.total ?? counts?.[filter] ?? 0;

  return (
    <>
      {error && <p className="message erreur">{error}</p>}
      {oral && <OralConsentForm key={oral.id} invite={oral} onClose={closeOralConsent} />}
      {listening && (
        <EcouterVoix
          speaker={listening}
          origin={listening.origin}
          onClose={() => setListening(undefined)}
        />
      )}
      {has('admin') && <SpeakerSearch onWithdraw={onWithdraw} onListen={setListening} />}
      {counts && counts.toutes > 0 && (
        <div className="filtres" role="group" aria-label="Filtrer les voix">
          {FILTERS.filter(([f]) => invites || FILTERS_FOR_ALL.includes(f)).map(([f, label]) => (
            <button
              key={f}
              aria-pressed={filter === f}
              className={filter === f ? 'actif' : ''}
              onClick={() => {
                setFilter(f);
                setOffset(0);
              }}
            >
              {label} · {nb(counts[f])}
            </button>
          ))}
        </div>
      )}

      <section className="carte">
        {!page ? (
          <div aria-busy="true" aria-label="Chargement des voix">
            <Squelette largeur="60%" />
            <br />
            <Squelette largeur="40%" />
          </div>
        ) : page.compteurs.toutes === 0 ? (
          <p className="aide">Aucune voix pour le moment.</p>
        ) : page.lignes.length === 0 ? (
          <p className="aide">Aucune voix dans ce filtre.</p>
        ) : (
          <div className="tableau-defilant">
            <table className="tableau empile voix">
              <thead>
                <tr>
                  <th>Voix</th>
                  <th>Étape</th>
                  <th>Avancement</th>
                  <th>Invitée par</th>
                  {invites && <th>Lien</th>}
                  <th />
                </tr>
              </thead>
              <tbody>
                {page.lignes.map((invite) => {
                  const { speaker, progress } = invite;
                  const stage = STAGES[speaker?.status ?? 'invitee']!;
                  const linkState = !invite.expires_at
                    ? '—'
                    : invite.revoked_at
                      ? 'révoqué'
                      : new Date(invite.expires_at) < new Date()
                        ? 'expiré'
                        : `jusqu’au ${new Date(invite.expires_at).toLocaleDateString('fr-FR')}`;
                  const mine =
                    has('admin') || (has('recruteur') && invite.recruiter_id === member.user_id);
                  const request = speaker ? requestOf.get(speaker.id) : undefined;
                  const open = opened === invite.id;
                  return (
                    <tr key={invite.id} className={open ? 'ouverte' : ''}>
                      <td className="titre-ligne-tableau">
                        <span className="nom-voix">
                          <strong>{speaker?.number ?? invite.label}</strong>
                          {invite.group_link_id && (
                            <span className="pastille-discrete" title="Venue par un lien de groupe">
                              groupe
                            </span>
                          )}
                          {speaker?.assisted_reading && (
                            <span
                              className="pastille-discrete"
                              title="L’appli lui fait entendre chaque phrase avant qu’elle la dise."
                            >
                              répète
                            </span>
                          )}
                        </span>
                        {speaker && invite.label && <small>{invite.label}</small>}
                      </td>
                      <td data-label="Étape" className="etape-voix">
                        <span className={`etape ${stage.className}`}>{stage.label}</span>
                      </td>
                      <td data-label="Avancement" className="avancement">
                        {progress && progress.total > 0
                          ? `${progress.enregistrees + progress.sautees} / ${progress.total}`
                          : '—'}
                      </td>
                      <td data-label="Invitée par" className="detail">
                        {inviterOf(invite)}
                      </td>
                      {invites && (
                        <td data-label="Lien" className="aide detail">
                          {linkState}
                        </td>
                      )}
                      <td className="actions">
                        {speaker && invite.audios > 0 && (
                          <button
                            className="petit ecouter"
                            aria-label={`Écouter la voix ${speaker.number}`}
                            onClick={() =>
                              setListening({
                                id: speaker.id,
                                number: speaker.number,
                                origin:
                                  invite.label ??
                                  (invite.recruiter_id
                                    ? `Invitée par ${inviterOf(invite)}`
                                    : inviterOf(invite)),
                              })
                            }
                          >
                            <IconeLecture /> Écouter
                          </button>
                        )}
                        {mine && !speaker && !invite.revoked_at && (
                          <button
                            className="petit secondaire"
                            onClick={() => openOralConsent(invite)}
                          >
                            Consentement oral
                          </button>
                        )}
                        {speaker && request && (
                          <span className="etape alerte">Retrait demandé</span>
                        )}
                        <button
                          className="petit lien plus"
                          aria-expanded={open}
                          aria-label={`${open ? 'Moins' : 'Plus'} pour la voix ${speaker?.number ?? invite.label}`}
                          onClick={() => setOpened(open ? undefined : invite.id)}
                        >
                          {open ? 'Moins' : 'Plus'}
                        </button>
                        {open && (
                          <div className="rares">
                            {/* Mode réservé aux voix qui ont un recruteur pour les accompagner. */}
                            {mine &&
                              invite.recruiter_id &&
                              speaker &&
                              speaker.status !== 'terminee' && (
                                <button
                                  className="petit secondaire"
                                  title="Pour une personne qui ne lit pas : l’appli lui fait entendre chaque phrase avant qu’elle la dise."
                                  onClick={() =>
                                    void toggleAssisted(speaker.id, !speaker.assisted_reading)
                                  }
                                >
                                  {speaker.assisted_reading
                                    ? 'Ne plus faire répéter'
                                    : 'Faire répéter'}
                                </button>
                              )}
                            {mine && !invite.revoked_at && (
                              <RevokeButton onConfirm={() => void revoke(invite)} />
                            )}
                            {speaker &&
                              request &&
                              (has('admin') || request.requested_by === member.user_id) && (
                                <CancelRequestButton speakerId={speaker.id} onDone={onChanged} />
                              )}
                            {speaker && !request && !has('admin') && mine && (
                              <RequestWithdrawalButton speakerId={speaker.id} onDone={onChanged} />
                            )}
                            {speaker && has('admin') && (
                              <>
                                <IdentityButton speakerId={speaker.id} />
                                <button
                                  className="petit lien danger-texte"
                                  onClick={() =>
                                    onWithdraw({
                                      id: speaker.id,
                                      number: speaker.number,
                                      label: invite.label ?? speaker.number,
                                    })
                                  }
                                >
                                  Retirer…
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {total > PAGE && (
          <nav className="pagination" aria-label="Pages de la liste">
            <button
              className="petit secondaire"
              disabled={offset === 0}
              onClick={() => goTo(offset - PAGE)}
            >
              ← Précédentes
            </button>
            <span className="aide">
              {nb(offset + 1)} à {nb(Math.min(offset + PAGE, total))} sur {nb(total)}
            </span>
            <button
              className="petit secondaire"
              disabled={offset + PAGE >= total}
              onClick={() => goTo(offset + PAGE)}
            >
              Suivantes →
            </button>
          </nav>
        )}
      </section>
    </>
  );
}

/** Révocation en deux clics, pour éviter les erreurs. */
function RevokeButton({ onConfirm }: { onConfirm: () => void }) {
  const [confirming, setConfirming] = useState(false);
  return confirming ? (
    <button className="petit danger" onClick={onConfirm}>
      Confirmer la révocation
    </button>
  ) : (
    <button className="petit lien" onClick={() => setConfirming(true)}>
      Révoquer
    </button>
  );
}

/** Consentement oral (spec §3.2) pour une personne qui lit peu. */
function OralConsentForm({
  invite,
  onClose,
}: {
  invite: VoiceRow;
  onClose: (changed: boolean) => void;
}) {
  const { session } = useTeam();
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set('invite_id', invite.id);
    form.set('nom', name.trim());
    form.set('contact', contact.trim());
    form.set('fichier', file);
    try {
      await sendOralConsent(session, form);
      onClose(true);
    } catch (e) {
      setError(errorText(e as Error));
      setBusy(false);
    }
  }

  return (
    <section className="carte panneau">
      <div className="panneau-titre">
        <h2>Consentement oral — {invite.label}</h2>
        <button className="petit lien" onClick={() => onClose(false)}>
          Fermer
        </button>
      </div>
      <p className="aide">
        Lisez le texte du consentement à la personne, enregistrez son accord avec votre téléphone,
        puis envoyez le fichier ici. Il est rangé avec les identités, jamais avec les voix.
      </p>
      <form className="formulaire" onSubmit={(e) => void submit(e)}>
        <div>
          <label htmlFor="oral-nom">Nom de la personne</label>
          <input id="oral-nom" value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div>
          <label htmlFor="oral-contact">Téléphone ou WhatsApp (facultatif)</label>
          <input id="oral-contact" value={contact} onChange={(e) => setContact(e.target.value)} />
        </div>
        <div>
          <label htmlFor="oral-fichier">Enregistrement de l'accord</label>
          <input
            id="oral-fichier"
            type="file"
            accept="audio/*"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            required
          />
        </div>
        {error && <p className="message erreur">{error}</p>}
        <button type="submit" disabled={busy || !file || !name.trim()}>
          {busy ? 'Envoi…' : 'Enregistrer le consentement oral'}
        </button>
      </form>
    </section>
  );
}
