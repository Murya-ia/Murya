// Partager un lien d'un geste : WhatsApp avec le message déjà écrit, ou copie du lien.

import { useState } from 'react';
import { copyText } from '@murya/commun/copy';

export function Partage({
  link,
  message,
  compact = false,
}: {
  link: string;
  /** Message proposé dans WhatsApp (il contient le lien). */
  message: string;
  /** Petits boutons, pour une ligne de tableau. */
  compact?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (await copyText(link)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } else {
      // Copie refusée par le navigateur : on montre le lien, à copier à la main.
      window.prompt('Copiez ce lien :', link);
    }
  }

  return (
    <>
      <a
        className={compact ? 'bouton petit' : 'bouton'}
        href={`https://wa.me/?text=${encodeURIComponent(message)}`}
        target="_blank"
        rel="noreferrer"
      >
        {compact ? 'WhatsApp' : 'Envoyer sur WhatsApp'}
      </a>
      <button
        type="button"
        className={compact ? 'petit secondaire' : 'secondaire'}
        onClick={() => void copy()}
      >
        {copied ? 'Copié ✓' : compact ? 'Copier' : 'Copier le lien'}
      </button>
    </>
  );
}
