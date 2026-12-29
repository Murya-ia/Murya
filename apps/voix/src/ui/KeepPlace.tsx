// « Garder ma place » : la personne s'envoie son lien personnel sur WhatsApp, pour reprendre plus
// tard, même sur un autre téléphone. Sans compte, ce lien est la seule clé de sa participation :
// on dit clairement qu'il est à elle seule.

import { useState } from 'react';
import { copyText } from '@murya/commun/copy';
import { useT } from '../i18n/i18n';
import { Icon } from './icons';
import { Pastille, Tuile } from './Pastille';

export function KeepPlace({ token, title = true }: { token: string; title?: boolean }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const link = `${location.origin}/i/${token}`;
  const message = t('place.message', { lien: link });

  async function copy() {
    if (await copyText(link)) setCopied(true);
    // Copie refusée par le navigateur : on montre le lien, à copier à la main.
    else window.prompt(t('place.copier'), link);
  }

  return (
    <section className="carte garder-place">
      {title && (
        <div className="carte-tete">
          <Tuile icone="place" />
          <h2>{t('place.titre')}</h2>
        </div>
      )}
      <p>{t('place.texte')}</p>
      <a
        className="bouton secondaire"
        href={`https://wa.me/?text=${encodeURIComponent(message)}`}
        target="_blank"
        rel="noreferrer"
      >
        {t('place.whatsapp')} <Pastille icone="whatsapp" />
      </a>
      <button className="lien avec-icone" onClick={() => void copy()}>
        <Icon name={copied ? 'valider' : 'copier'} size={20} />
        {t(copied ? 'place.copie' : 'place.copier')}
      </button>
      <p className="aide">{t('place.personnel')}</p>
    </section>
  );
}

/** Même chose, repliée derrière un lien discret : pendant l'enregistrement. */
export function KeepPlaceToggle({ token }: { token: string }) {
  const t = useT();
  return (
    <details className="garder-place-replie">
      <summary>
        <Icon name="place" size={20} /> {t('place.titre')}
      </summary>
      <KeepPlace token={token} title={false} />
    </details>
  );
}
