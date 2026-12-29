// « Inviter un proche » : à la fin d'une série, la personne partage le lien de son groupe (ou le
// lien public), jamais son lien personnel. Celui qui l'ouvre a sa propre participation.

import { useState } from 'react';
import { copyText } from '@murya/commun/copy';
import { useT } from '../i18n/i18n';
import { Icon } from './icons';
import { Pastille, Tuile } from './Pastille';

export function InviteSomeone({ path }: { path: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const link = location.origin + path;

  async function copy() {
    if (await copyText(link)) setCopied(true);
    // Copie refusée par le navigateur : on montre le lien, à copier à la main.
    else window.prompt(t('partage.copier'), link);
  }

  return (
    <section className="carte chaude garder-place">
      <div className="carte-tete">
        <Tuile icone="inviter" orange />
        <h2>{t('partage.titre')}</h2>
      </div>
      <p>{t('partage.texte')}</p>
      <a
        className="bouton"
        href={`https://wa.me/?text=${encodeURIComponent(t('partage.message', { lien: link }))}`}
        target="_blank"
        rel="noreferrer"
      >
        {t('partage.whatsapp')} <Pastille icone="whatsapp" />
      </a>
      <button className="lien avec-icone" onClick={() => void copy()}>
        <Icon name={copied ? 'valider' : 'copier'} size={20} />
        {t(copied ? 'place.copie' : 'partage.copier')}
      </button>
    </section>
  );
}
