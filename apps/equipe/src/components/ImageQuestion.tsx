// L'image d'une question « Parler librement », telle que la voix la voit.

import { useEffect, useState } from 'react';
import { questionImageUrl } from '../lib/api';
import { useTeam } from '../lib/team';

export function ImageQuestion({ sentenceId }: { sentenceId: number }) {
  const { session } = useTeam();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    setUrl(null);
    setFailed(false);
    questionImageUrl(session, sentenceId)
      .then((address) => current && setUrl(address))
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [session, sentenceId]);

  if (failed) return <p className="aide">L’image n’a pas pu s’afficher.</p>;
  if (!url) return <p className="aide">Chargement de l’image…</p>;
  return (
    <img
      className="image-question"
      src={url}
      alt="Image montrée avec la question"
      onError={() => setFailed(true)}
    />
  );
}
