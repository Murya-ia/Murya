// « Garder ma place » : la personne s'envoie son lien personnel sur WhatsApp, pour reprendre plus
// tard, même sur un autre téléphone. Sans compte, ce lien est la seule clé de sa participation :
// on dit clairement qu'il est à elle seule.

import { useState } from 'react';
import { useT } from '../i18n/i18n';
import { Icon } from './icons';

export function KeepPlace({ token }: { token: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const link = `${location.origin}/i/${token}`;
  const message = t('place.message', { lien: link });

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // Copie refusée par le navigateur : on montre le lien, à copier à la main.
      window.prompt(t('place.copier'), link);
    }
  }

  return (
    <section className="carte garder-place">
      <p>{t('place.texte')}</p>
      <a
        className="bouton secondaire avec-icone"
        href={`https://wa.me/?text=${encodeURIComponent(message)}`}
        target="_blank"
        rel="noreferrer"
      >
        <Icon name="whatsapp" /> {t('place.whatsapp')}
      </a>
      <button className="lien" onClick={() => void copy()}>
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
      <summary>{t('place.titre')}</summary>
      <KeepPlace token={token} />
    </details>
  );
}
