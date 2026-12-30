import { useEffect, useState } from 'react';
import { voicesCanArrive } from '../lib/api';

/** Rien n'arrive plus, et les personnes ne le voient pas : à dire à l'équipe tout de suite. */
export function AlerteReception() {
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    let current = true;
    void voicesCanArrive().then((ok) => {
      if (current) setBlocked(!ok);
    });
    return () => {
      current = false;
    };
  }, []);
  if (!blocked) return null;
  return (
    <div className="message erreur pleine" role="alert">
      <p>
        ⚠ Les enregistrements n’arrivent plus : le stockage refuse les envois des téléphones. Ils
        restent gardés dans les téléphones et partiront tout seuls après la réparation. Prévenez
        vite la personne qui gère le site.
      </p>
    </div>
  );
}
