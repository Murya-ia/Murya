import { useState } from 'react';
import { createApi } from './data/api';
import { cache, readLanguage, readToken, saveToken, TOKEN_RE, type Session } from './data/session';
import { Home } from './Home';
import { LanguageProvider, type UiLanguage } from './i18n/i18n';
import { canRecord, hostApp } from './phone';
import { ProofPage } from './proof/ProofPage';
import { OtherBrowserScreen } from './screens/OtherBrowserScreen';
import { VoiceApp } from './VoiceApp';

/**
 * Lit l'adresse ouverte :
 *   - `/i/<jeton>` : lien personnel (spec §3.1). On garde le jeton dans le téléphone, puis on le
 *     retire de la barre d'adresse (il n'apparaît plus si la personne partage son écran). Elle
 *     peut ensuite revenir par le même lien, ou simplement rouvrir l'app ;
 *   - `/g/<code>` : lien de groupe, le même pour tout le monde. Si ce téléphone participe déjà,
 *     on reprend sa participation : jamais une deuxième voix pour la même personne.
 */
function readAddress(): { token: string | null; groupCode: string | null } {
  const [, kind, value = ''] = location.pathname.match(/^\/([ig])\/([^/]+)\/?$/) ?? [];
  if (kind === 'i' && TOKEN_RE.test(value)) {
    saveToken(value);
    history.replaceState(null, '', '/');
    return { token: value, groupCode: null };
  }
  const token = readToken();
  if (token && kind === 'g') history.replaceState(null, '', '/');
  return { token, groupCode: kind === 'g' ? value : null };
}

export function App() {
  // Essai du son sur de vrais téléphones, pour l'équipe : jamais dans l'appli publique (ce serait
  // du poids en plus pour tout le monde). « npm run dev », ou « vite build --mode preuve ».
  if (import.meta.env.MODE !== 'production' && location.pathname.startsWith('/preuve')) {
    return <ProofPage />;
  }
  return <Participation />;
}

function Participation() {
  const [address] = useState(readAddress);
  const [token, setToken] = useState(address.token);
  // Langue choisie à l'instant sur l'accueil (gardée ici aussi : le téléphone peut être plein).
  const [language, setLanguage] = useState<UiLanguage | null>(null);
  const [app] = useState(hostApp);
  const [stay, setStay] = useState(false);
  if (!canRecord() || (app && !stay)) {
    const { groupCode } = address;
    const path = token ? `/i/${token}` : groupCode ? `/g/${groupCode}` : '/';
    return (
      <LanguageProvider language={readLanguage() ?? 'fr'}>
        <OtherBrowserScreen
          link={location.origin + path}
          app={app}
          onStay={canRecord() ? () => setStay(true) : undefined}
        />
      </LanguageProvider>
    );
  }
  if (token) return <VoiceApp token={token} language={language} />;
  return (
    <Home
      groupCode={address.groupCode}
      onRegistered={async (created, chosen) => {
        saveToken(created);
        history.replaceState(null, '', '/');
        // La page de bienvenue reste affichée le temps que l'accord arrive.
        await createApi(created)
          .get<Session>('/voix/session')
          .then(cache.saveSession, () => {});
        setLanguage(chosen);
        setToken(created);
      }}
    />
  );
}
