import { useState } from 'react';
import { Logo } from '@murya/commun/logo';
import { selfRegister } from './data/api';
import { saveToken } from './data/session';
import { Mascotte } from './ui/Mascotte';

// Accueil sans lien d'invitation : on peut participer tout de suite (inscription libre) ou
// rouvrir son lien personnel. (Pas encore de choix de langue ici : textes en français en
// attendant la traduction ; la langue de la collecte du pilote est le zarma.)
export function Home() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function participate() {
    setBusy(true);
    setError(false);
    try {
      const token = await selfRegister('dje');
      saveToken(token);
      location.reload(); // repart sur le parcours : consentement → fiche → test → lot
    } catch {
      setError(true);
      setBusy(false);
    }
  }

  return (
    <main className="page centre-vertical">
      <Logo size={56} />
      <Mascotte humeur="salut" taille={120} />
      <p className="devise">
        Votre langue.
        <br />
        Votre voix.
        <br />
        Votre intelligence.
      </p>
      <button onClick={() => void participate()} disabled={busy}>
        {busy ? 'Un instant…' : 'Participer maintenant'}
      </button>
      {error && (
        <p className="message erreur">Un problème est survenu. Réessayez dans un moment.</p>
      )}
      <p className="gris">
        Vous avez reçu un lien personnel sur WhatsApp ? Ouvrez-le pour reprendre votre
        participation.
      </p>
    </main>
  );
}
