// Inviter des voix (spec §5.3) et partager le lien sur WhatsApp en un clic :
//   - lien de groupe (le cas courant) : un seul lien pour un groupe WhatsApp, une classe ou une
//     association. Il reste visible dans l'onglet « Liens » ;
//   - lien personnel : une seule personne (voix principale, personne qui ne lit pas). Il n'est
//     affiché qu'UNE fois : la base ne garde que son empreinte. S'il est perdu, on en crée un
//     nouveau.

import { useState, type FormEvent } from 'react';
import { Partage } from '../components/Partage';
import { groupLink, groupMessage, personalLink, personalMessage, readGoal } from '../lib/liens';
import { errorText, useTeam } from '../lib/team';

type Mode = 'groupe' | 'personnel';

const MODES: Record<
  Mode,
  { tab: string; help: string; name: string; example: string; count: string; byDefault: number }
> = {
  groupe: {
    tab: 'Lien de groupe',
    help:
      'Un seul lien pour un groupe WhatsApp, une classe ou une association. Chaque personne ' +
      'qui l’ouvre participe sans compte. À la fin d’une série, elle peut en demander une autre.',
    name: 'Nom du groupe (visible seulement par vous et les admins)',
    example: 'Ex. : Classe de Niamey',
    count: 'Phrases par série (laisser vide = 20)',
    byDefault: 20,
  },
  personnel: {
    tab: 'Lien personnel',
    help:
      'Pour une seule personne : la voix principale, ou quelqu’un qui ne lit pas (accord oral, ' +
      '« écouter puis répéter »).',
    name: 'Nom ou surnom (visible seulement par vous et les admins)',
    example: 'Ex. : Hadiza',
    count: 'Nombre de phrases (laisser vide = 150)',
    byDefault: 150,
  },
};

interface Created {
  mode: Mode;
  label: string;
  link: string;
  message: string;
  count: number;
  /** Lien personnel : date limite. Un lien de groupe reste ouvert jusqu'à ce qu'on le ferme. */
  expires?: string;
}

export function InviteForm({ onCreated }: { onCreated?: () => void }) {
  const { client, langue } = useTeam();
  const [mode, setMode] = useState<Mode>('groupe');
  const [label, setLabel] = useState('');
  const [quota, setQuota] = useState('');
  const [goal, setGoal] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Created | null>(null);
  const texts = MODES[mode];

  async function submit(event: FormEvent) {
    event.preventDefault();
    // Nombre de phrases facultatif : vide = réglage par défaut. Sinon un entier de 1 à 5000.
    const count = quota.trim() === '' ? null : Number(quota.trim());
    if (count !== null && (!Number.isInteger(count) || count < 1 || count > 5000)) {
      setError('Le nombre de phrases doit être un entier entre 1 et 5000 (ou vide).');
      return;
    }
    const goalCount = readGoal(goal);
    if (goalCount === undefined) return setError(errorText({ message: 'objectif_invalide' }));
    setBusy(true);
    setError(null);
    const args = { p_label: label.trim(), p_language: langue.code, p_quota: count };
    const common = { mode, label: label.trim(), count: count ?? texts.byDefault };
    if (mode === 'groupe') {
      const { data, error: rpcError } = await client.rpc('create_group_link', {
        ...args,
        p_goal: goalCount,
      });
      setBusy(false);
      if (rpcError) return setError(errorText(rpcError));
      const link = groupLink((data as { code: string }).code);
      setCreated({ ...common, link, message: groupMessage(link, langue) });
    } else {
      const { data, error: rpcError } = await client
        .rpc('create_invite', args)
        .single<{ token: string; expires_at: string }>();
      setBusy(false);
      if (rpcError) return setError(errorText(rpcError));
      const link = personalLink(data.token);
      setCreated({
        ...common,
        link,
        message: personalMessage(link),
        expires: new Date(data.expires_at).toLocaleDateString('fr-FR'),
      });
    }
    setLabel('');
    setQuota('');
    setGoal('');
    onCreated?.();
  }

  function changeMode(next: Mode) {
    setMode(next);
    setError(null);
    setCreated(null);
  }

  return (
    <section className="carte">
      <h2>Inviter des voix</h2>
      <div className="segments" role="tablist" aria-label="Type de lien">
        {(['groupe', 'personnel'] as const).map((m) => (
          <button
            key={m}
            role="tab"
            aria-selected={mode === m}
            className={mode === m ? 'actif' : ''}
            onClick={() => changeMode(m)}
          >
            {MODES[m].tab}
          </button>
        ))}
      </div>
      <p className="aide intro">{texts.help}</p>
      <form className="ligne-formulaire" onSubmit={(e) => void submit(e)}>
        <div>
          <label htmlFor="libelle">{texts.name}</label>
          <input
            id="libelle"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={texts.example}
            maxLength={100}
            required
          />
        </div>
        <div>
          <label htmlFor="quota">{texts.count}</label>
          <input
            id="quota"
            type="number"
            inputMode="numeric"
            min={1}
            max={5000}
            placeholder={String(texts.byDefault)}
            value={quota}
            onChange={(e) => setQuota(e.target.value)}
          />
        </div>
        {mode === 'groupe' && (
          <div>
            <label htmlFor="objectif">Objectif du groupe, en phrases (facultatif)</label>
            <input
              id="objectif"
              type="number"
              inputMode="numeric"
              min={1}
              max={1_000_000}
              placeholder="Ex. : 500"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
            />
          </div>
        )}
        <button type="submit" disabled={busy || !label.trim()}>
          {busy ? 'Création…' : 'Créer le lien'}
        </button>
      </form>
      {error && <p className="message erreur">{error}</p>}

      {created && (
        <div className="lien-cree">
          <p>
            Lien pour <strong>{created.label}</strong> ·{' '}
            {created.mode === 'groupe'
              ? `${created.count} phrases par série`
              : `${created.count} phrases, valable jusqu’au ${created.expires}`}{' '}
            :
          </p>
          <code className="lien-invitation">{created.link}</code>
          <div className="boutons">
            <Partage key={created.link} link={created.link} message={created.message} />
          </div>
          <p className="aide">
            {created.mode === 'groupe'
              ? 'Vous retrouvez ce lien dans l’onglet « Liens », avec le nombre de personnes et de phrases.'
              : 'Ce lien ne sera plus affiché : envoyez-le maintenant. S’il est perdu, créez-en un nouveau.'}
          </p>
        </div>
      )}
    </section>
  );
}
