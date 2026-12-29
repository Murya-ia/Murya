// Petit bandeau discret en haut de l'écran : réseau absent, audios en attente d'envoi (spec §3.8).

import { useEffect, useState } from 'react';
import type { QueueState } from '../data/queue';
import { useT } from '../i18n/i18n';
import { Icon } from './icons';

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

/** Un envoi normal prend une ou deux secondes : on n'en parle que s'il traîne. */
const SLOW_SENDING_MS = 6000;

/** Vrai quand des audios attendent depuis un moment. Sans ça, le bandeau apparaîtrait à chaque
 *  phrase validée, et ferait sauter tout l'écran. */
function useSlowSending(sending: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!sending) return setSlow(false);
    const timer = setTimeout(() => setSlow(true), SLOW_SENDING_MS);
    return () => clearTimeout(timer);
  }, [sending]);
  return slow;
}

export function Banner({ queue }: { queue: QueueState }) {
  const t = useT();
  const online = useOnline();
  const sending = queue.pending - queue.blocked;
  const slow = useSlowSending(sending > 0);
  const showSending = sending > 0 && (slow || !online);
  if (online && !showSending && queue.blocked === 0 && queue.unsaved === 0) return null;
  return (
    <div className="reseau" role="status">
      {!online && (
        <p>
          <Icon name="hors_ligne" size={20} /> {t('commun.hors_ligne')}
        </p>
      )}
      {showSending && (
        <p>
          <Icon name="envoi" size={20} /> {t('commun.en_attente', { n: sending })}
        </p>
      )}
      {queue.unsaved > 0 && (
        <p>
          <Icon name="attention" size={20} /> {t('commun.telephone_plein')}
        </p>
      )}
      {queue.blocked > 0 && (
        <p>
          <Icon name="attention" size={20} /> {t('commun.envoi_bloque', { n: queue.blocked })}
        </p>
      )}
    </div>
  );
}
