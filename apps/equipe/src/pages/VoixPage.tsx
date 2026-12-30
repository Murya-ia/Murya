// Les voix (spec §5.3), en onglets :
//   - Suivi : la liste des voix, que toute l'équipe peut écouter, et leurs actions
//     (SuiviVoix.tsx) ;
//   - Liens : le lien public et les liens de groupe (LiensVoix.tsx), pour ceux qui invitent ;
//   - Classement : ce que voient les participants, et leurs surnoms (ClassementVoix.tsx) ;
//   - Principale, Retraits, Accord : selon le rôle.
// « + Inviter » crée un lien de groupe ou un lien personnel (InviteForm.tsx).

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useMemoire } from '../lib/memoire';
import { scrollToTop } from '../lib/router';
import { errorText, useTeam } from '../lib/team';
import { InviteForm } from './InviteForm';
import { AccordAudios } from './AccordAudios';
import { ClassementVoix } from './ClassementVoix';
import { LiensVoix } from './LiensVoix';
import { SuiviVoix } from './SuiviVoix';
import { VoixPrincipale } from './VoixPrincipale';
import {
  WithdrawalRequests,
  WithdrawPanel,
  type WithdrawalRequest,
  type WithdrawTarget,
} from './RetraitVoix';

interface VoixData {
  names: { user_id: string; display_name: string }[];
  requests: WithdrawalRequest[];
}

type Tab = 'suivi' | 'liens' | 'classement' | 'principale' | 'retraits' | 'accord';

export function VoixPage() {
  const { client, member, has } = useTeam();
  const invites = has('recruteur') || has('admin');
  const [data, setData] = useMemoire<VoixData>(`voix:${member.user_id}`);
  const names = useMemo(() => new Map(data?.names.map((m) => [m.user_id, m.display_name])), [data]);
  const requests = useMemo(() => data?.requests ?? [], [data]);
  const [withdrawTarget, setWithdrawTarget] = useState<WithdrawTarget | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('suivi');
  const [inviting, setInviting] = useState(false);
  // Augmente quand quelque chose a changé : les onglets relisent la base.
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    void Promise.all([
      client.from('team_members').select('user_id, display_name'),
      client
        .from('withdrawal_requests')
        .select('speaker_id, requested_by, requested_at, note, speakers(number, invites(label))')
        .order('requested_at')
        .returns<WithdrawalRequest[]>(),
    ]).then(([membersResult, requestsResult]) => {
      const failure = membersResult.error ?? requestsResult.error;
      setError(failure ? errorText(failure) : null);
      if (failure) return;
      setData({
        names: (membersResult.data as VoixData['names'] | null) ?? [],
        requests: (requestsResult.data as WithdrawalRequest[] | null) ?? [],
      });
    });
  }, [client, setData, version]);

  function openWithdraw(target: WithdrawTarget) {
    setWithdrawTarget(target);
    scrollToTop();
  }

  const tabs: { id: Tab; label: string; badge?: number }[] = [
    { id: 'suivi', label: 'Suivi' },
    ...(invites
      ? [
          { id: 'liens' as const, label: 'Liens' },
          { id: 'classement' as const, label: 'Classement' },
        ]
      : []),
    ...(has('admin') || has('qualite') ? [{ id: 'principale' as const, label: 'Principale' }] : []),
    ...(has('admin')
      ? [
          { id: 'retraits' as const, label: 'Retraits', badge: requests.length },
          { id: 'accord' as const, label: 'Accord' },
        ]
      : []),
  ];

  return (
    <>
      <div className="titre-page">
        <h1>Voix</h1>
        {invites && (
          <button className="bouton-ajout" onClick={() => setInviting((v) => !v)}>
            {inviting ? 'Fermer' : '+ Inviter'}
          </button>
        )}
      </div>
      {withdrawTarget && (
        <WithdrawPanel
          key={withdrawTarget.id}
          target={withdrawTarget}
          onClose={(changed) => {
            setWithdrawTarget(null);
            if (changed) refresh();
          }}
        />
      )}
      {inviting && <InviteForm onCreated={refresh} />}
      {tabs.length > 1 && (
        <div className="segments" role="tablist" aria-label="Parties de la page Voix">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              className={tab === t.id ? 'actif' : ''}
              onClick={() => setTab(t.id)}
            >
              {t.label}
              {t.badge ? <span className="badge">{t.badge}</span> : null}
            </button>
          ))}
        </div>
      )}
      {error && <p className="message erreur">{error}</p>}
      {tab === 'suivi' && (
        <SuiviVoix
          names={names}
          requests={requests}
          version={version}
          onChanged={refresh}
          onWithdraw={openWithdraw}
        />
      )}
      {tab === 'liens' && <LiensVoix version={version} />}
      {tab === 'classement' && <ClassementVoix />}
      {tab === 'principale' && <VoixPrincipale />}
      {tab === 'accord' && <AccordAudios />}
      {tab === 'retraits' &&
        (requests.length === 0 ? (
          <p className="vide">Aucune demande de retrait à confirmer.</p>
        ) : (
          <WithdrawalRequests
            requests={requests}
            names={names}
            onWithdraw={openWithdraw}
            onChanged={refresh}
          />
        ))}
    </>
  );
}
