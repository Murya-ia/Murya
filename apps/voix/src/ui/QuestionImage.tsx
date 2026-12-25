// « Parler librement » : l'image à décrire. L'adresse vient de l'API (signée, valable une heure).

import { useEffect, useState } from 'react';
import type { Api } from '../data/api';
import { useT } from '../i18n/i18n';

export function QuestionImage({ api, sentenceId }: { api: Api; sentenceId: number }) {
  const t = useT();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setUrl(null);
    setFailed(false);
    api
      .get<{ url: string }>(`/voix/image/${sentenceId}`)
      .then((answer) => current && setUrl(answer.url))
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [api, sentenceId, attempt]);

  if (failed) {
    return (
      <div className="message alerte">
        <p>{t('libre.image_absente')}</p>
        <button className="lien" onClick={() => setAttempt((n) => n + 1)}>
          {t('libre.reafficher')}
        </button>
      </div>
    );
  }
  return (
    <div className="image-question">
      {url ? (
        <img src={url} alt={t('libre.image')} onError={() => setFailed(true)} />
      ) : (
        <p className="aide">{t('commun.chargement')}</p>
      )}
    </div>
  );
}
