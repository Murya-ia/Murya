// « Ouvrez Murya dans Chrome » : montré dès l'ouverture quand la page est dans une application
// (Facebook, TikTok…) ou dans un navigateur qui ne peut pas enregistrer. Mieux vaut le dire avant
// l'accord et la fiche qu'au moment de parler.

import { useT } from '../i18n/i18n';
import { goodBrowser, phoneKind } from '../phone';
import { OpenElsewhere } from '../ui/OpenElsewhere';
import { MessageScreen } from './MessageScreen';

export function OtherBrowserScreen({
  link,
  app,
  onStay,
}: {
  /** Lien à ouvrir ailleurs : la personne y retrouve sa place. */
  link: string;
  /** Application qui affiche la page ; null : navigateur sans micro. */
  app: string | null;
  /** Continuer ici quand même ; absent si l'enregistrement est impossible. */
  onStay?: () => void;
}) {
  const t = useT();
  const kind = phoneKind();
  const browser = goodBrowser(kind);
  return (
    <MessageScreen
      mascotte="salut"
      title={t('navigateur.titre', { navigateur: browser })}
      footer={
        onStay ? (
          <button className="lien" onClick={onStay}>
            {t('navigateur.rester')}
          </button>
        ) : (
          <p className="aide">
            {t(kind === 'iphone' ? 'navigateur.a_jour_iphone' : 'navigateur.a_jour_android')}
          </p>
        )
      }
    >
      <p>
        {app
          ? t('navigateur.dans_application', { application: app, navigateur: browser })
          : t('navigateur.sans_micro', { navigateur: browser })}
      </p>
      <OpenElsewhere link={link} />
    </MessageScreen>
  );
}
